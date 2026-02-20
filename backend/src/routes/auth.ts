import { Request, Response, Router } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getDb } from "../db.js";
import { AuthenticatedRequest, AuthenticatedUser } from "../types.js";
import { authenticateToken } from "../middleware/auth.js";
import { recordAuditLog } from "../utils/audit.js";
import {
  createGuestAccount,
  getGuestById,
  getGuestBySessionHash,
  removeGuestSessionByHash,
  updateGuestProfile as updateGuestAccount,
  updateGuestSessionToken
} from "../guestSessions.js";
import type { Database } from "sqlite";

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET ?? "supersecret";
const TOKEN_EXPIRY = "2h";
const SESSION_TTL_DAYS = Number(process.env.SESSION_TTL_DAYS ?? "1");
const REMEMBER_SESSION_TTL_DAYS = Number(process.env.REMEMBER_SESSION_TTL_DAYS ?? "30");
const SESSION_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
const REMEMBER_SESSION_TTL_MS = REMEMBER_SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;

type AnyRequest = Request<any, any, any, any>;

const hashSessionToken = (token: string) =>
  crypto.createHash("sha256").update(token).digest("hex");

const generateSessionToken = (ttlMs: number = SESSION_TTL_MS) => {
  const raw = crypto.randomBytes(48).toString("hex");
  const hash = hashSessionToken(raw);
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  return { raw, hash, expiresAt };
};

const pruneExpiredSessions = async (db: Database) => {
  await db.run(`DELETE FROM user_sessions WHERE expiresAt < ?`, new Date().toISOString());
};

const getClientIp = (req: AnyRequest) => {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim().length > 0) {
    return forwarded.split(",")[0]?.trim() ?? req.ip;
  }
  return Array.isArray(forwarded) && forwarded.length > 0
    ? forwarded[0]?.trim() ?? req.ip
    : req.ip;
};

const getSessionTokenFromHeader = (req: AnyRequest) => {
  const header = req.header("x-session-token");
  if (!header) {
    return null;
  }
  const trimmed = header.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const createSession = async (
  db: Database,
  userId: number,
  userAgent: string | undefined,
  ipAddress: string | undefined,
  rememberMe = false
) => {
  await pruneExpiredSessions(db);
  const token = generateSessionToken(rememberMe ? REMEMBER_SESSION_TTL_MS : SESSION_TTL_MS);
  await db.run(
    `INSERT INTO user_sessions (userId, tokenHash, expiresAt, rememberMe, userAgent, ipAddress) VALUES (?, ?, ?, ?, ?, ?)`,
    userId,
    token.hash,
    token.expiresAt,
    rememberMe ? 1 : 0,
    userAgent ?? null,
    ipAddress ?? null
  );
  return {
    sessionToken: token.raw,
    sessionExpiresAt: token.expiresAt
  };
};

const rotateSession = async (
  db: Database,
  userId: number,
  existingToken: string | null,
  userAgent: string | undefined,
  ipAddress: string | undefined
) => {
  await pruneExpiredSessions(db);
  if (existingToken) {
    const hash = hashSessionToken(existingToken);
    const session = await db.get<{ id: number; rememberMe: number | null }>(
      `SELECT id, rememberMe FROM user_sessions WHERE tokenHash = ? AND userId = ?`,
      hash,
      userId
    );
    if (session) {
      const shouldRemember = Boolean(session.rememberMe);
      const token = generateSessionToken(shouldRemember ? REMEMBER_SESSION_TTL_MS : SESSION_TTL_MS);
      const nowIso = new Date().toISOString();
      await db.run(
        `UPDATE user_sessions
         SET tokenHash = ?, lastUsedAt = ?, expiresAt = ?, rememberMe = ?, userAgent = ?, ipAddress = ?
         WHERE id = ?`,
        token.hash,
        nowIso,
        token.expiresAt,
        shouldRemember ? 1 : 0,
        userAgent ?? null,
        ipAddress ?? null,
        session.id
      );
      return {
        sessionToken: token.raw,
        sessionExpiresAt: token.expiresAt
      };
    }
  }
  return createSession(db, userId, userAgent, ipAddress);
};

const refreshSessionById = async (
  db: Database,
  sessionId: number,
  rememberMe: boolean,
  userAgent: string | undefined,
  ipAddress: string | undefined
) => {
  const token = generateSessionToken(rememberMe ? REMEMBER_SESSION_TTL_MS : SESSION_TTL_MS);
  const nowIso = new Date().toISOString();
  await db.run(
    `UPDATE user_sessions
     SET tokenHash = ?, lastUsedAt = ?, expiresAt = ?, rememberMe = ?, userAgent = ?, ipAddress = ?
     WHERE id = ?`,
    token.hash,
    nowIso,
    token.expiresAt,
    rememberMe ? 1 : 0,
    userAgent ?? null,
    ipAddress ?? null,
    sessionId
  );
  return {
    sessionToken: token.raw,
    sessionExpiresAt: token.expiresAt
  };
};

const findSessionByToken = async (db: Database, sessionToken: string) => {
  const hash = hashSessionToken(sessionToken);
  return db.get<{ id: number; userId: number; expiresAt: string; rememberMe: number | null }>(
    `SELECT id, userId, expiresAt, rememberMe FROM user_sessions WHERE tokenHash = ?`,
    hash
  );
};

const deleteSessionByToken = async (db: Database, sessionToken: string) => {
  const hash = hashSessionToken(sessionToken);
  await db.run(`DELETE FROM user_sessions WHERE tokenHash = ?`, hash);
};

interface RegisterBody {
  username: string;
  password: string;
}

interface LoginBody {
  username: string;
  password: string;
  rememberMe?: boolean;
}

interface GuestLoginBody {
  groupId?: unknown;
}

interface ChangePasswordBody {
  currentPassword: string;
  newPassword: string;
}

interface ProfileUpdateBody {
  fullName?: string | null;
  groupId?: string | null;
}

interface RefreshBody {
  sessionToken?: string;
}

interface LogoutBody {
  sessionToken?: string;
}

const DEFAULT_REGISTER_ROLE = "student";
const GUEST_ROLE = "student";

router.post("/register", async (req: Request<unknown, unknown, RegisterBody>, res: Response) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ message: "Missing required fields" });
  }
  if (typeof username !== "string" || username.trim().length === 0 || username.length > 100) {
    return res.status(400).json({ message: "Invalid username" });
  }

  try {
    const db = await getDb();
    const stats = await db.get<{ count: number }>("SELECT COUNT(*) as count FROM users");
  const assignedRole = stats?.count === 0 ? "admin" : DEFAULT_REGISTER_ROLE;
    const existing = await db.get(
      "SELECT id FROM users WHERE username = ?",
      username
    );

    if (existing) {
      return res.status(409).json({ message: "User already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const result = await db.run(
      "INSERT INTO users (username, password, role, groupId, fullName, mustChangePassword) VALUES (?, ?, ?, ?, ?, 0)",
      username,
      hashedPassword,
      assignedRole,
      null,
      null
    );

    return res.status(201).json({
      id: result.lastID,
      username,
      role: assignedRole,
      groupId: null,
      fullName: null
    });
  } catch (error) {
    console.error("Register error", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

router.post("/login", async (req: Request<unknown, unknown, LoginBody>, res: Response) => {
  const { username, password } = req.body;
  const rememberMe = req.body?.rememberMe === true;

  if (!username || !password) {
    return res.status(400).json({ message: "Missing credentials" });
  }

  try {
    const db = await getDb();
    const user = await db.get(
      "SELECT id, username, password, role, groupId, fullName, mustChangePassword FROM users WHERE username = ?",
      username
    );

    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const payload: AuthenticatedUser = {
      id: user.id,
      username: user.username,
      role: user.role,
      groupId: user.groupId,
      fullName: user.fullName ?? null,
      mustChangePassword: Boolean(user.mustChangePassword),
      isGuest: false
    };

    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });
    const userAgent = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined;
    const clientIp = getClientIp(req);
    const { sessionToken, sessionExpiresAt } = await createSession(
      db,
      user.id,
      userAgent,
      clientIp,
      rememberMe
    );

    return res.json({ token, user: payload, sessionToken, sessionExpiresAt });
  } catch (error) {
    console.error("Login error", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

router.post("/guest", async (req: Request<unknown, unknown, GuestLoginBody>, res: Response) => {
  const rawGroupId = req.body?.groupId;
  let normalizedGroupId: string | null = null;

  if (rawGroupId !== undefined && rawGroupId !== null) {
    if (typeof rawGroupId !== "string") {
      return res.status(400).json({ message: "Некоректне значення групи" });
    }
    const trimmed = rawGroupId.trim();
    if (trimmed.length === 0) {
      return res.status(400).json({ message: "Група не може бути порожньою" });
    }
    normalizedGroupId = trimmed;
  }

  try {
    if (normalizedGroupId) {
      const db = await getDb();
      const exists = await db.get(
        `SELECT code FROM academic_groups WHERE code = ?`,
        normalizedGroupId
      );
      if (!exists) {
        return res.status(400).json({ message: "Такої групи не існує" });
      }
    }

    const token = generateSessionToken();
    const guest = createGuestAccount(token.hash, token.expiresAt, normalizedGroupId);

    const payload: AuthenticatedUser = {
      id: guest.id,
      username: guest.username,
      role: GUEST_ROLE,
      groupId: guest.groupId,
      fullName: guest.fullName,
      mustChangePassword: false,
      isGuest: true
    };

    const jwtToken = jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });

    return res.json({
      token: jwtToken,
      user: payload,
      sessionToken: token.raw,
      sessionExpiresAt: token.expiresAt
    });
  } catch (error) {
    console.error("Guest login error", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

router.post(
  "/change-password",
  authenticateToken,
  async (req: AuthenticatedRequest<ChangePasswordBody>, res: Response) => {
    if (!req.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    if (req.user.isGuest) {
      return res.status(403).json({ message: "Гостьовий акаунт не підтримує зміну пароля" });
    }

    const currentPassword = req.body?.currentPassword ?? "";
    const newPassword = req.body?.newPassword ?? "";

    if (typeof currentPassword !== "string" || currentPassword.trim().length === 0) {
      return res.status(400).json({ message: "Поточний пароль є обов'язковим" });
    }

    if (typeof newPassword !== "string" || newPassword.trim().length < 6) {
      return res.status(400).json({ message: "Новий пароль має містити щонайменше 6 символів" });
    }

    try {
      const db = await getDb();
      const existing = await db.get(
        `SELECT id, username, password, role, groupId, fullName, mustChangePassword FROM users WHERE id = ?`,
        req.user.id
      );

      if (!existing) {
        return res.status(404).json({ message: "Користувача не знайдено" });
      }

      const matches = await bcrypt.compare(currentPassword, existing.password);
      if (!matches) {
        return res.status(400).json({ message: "Невірний поточний пароль" });
      }

      const hashed = await bcrypt.hash(newPassword.trim(), 10);
      await db.run(
        `UPDATE users SET password = ?, mustChangePassword = 0 WHERE id = ?`,
        hashed,
        existing.id
      );

      const payload: AuthenticatedUser = {
        id: existing.id,
        username: existing.username,
        role: existing.role,
        groupId: existing.groupId,
        fullName: existing.fullName ?? null,
        mustChangePassword: false,
        isGuest: false
      };

      const token = jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });
      const userAgent = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined;
      const clientIp = getClientIp(req);
      const headerSessionToken = getSessionTokenFromHeader(req);
      const { sessionToken, sessionExpiresAt } = await rotateSession(
        db,
        existing.id,
        headerSessionToken,
        userAgent,
        clientIp
      );

      await recordAuditLog(db, req.user, "change_password", "user", existing.id);

      return res.json({ token, user: payload, sessionToken, sessionExpiresAt });
    } catch (error) {
      console.error("Change password error", error);
      return res.status(500).json({ message: "Внутрішня помилка сервера" });
    }
  }
);

router.post(
  "/refresh",
  async (req: Request<unknown, unknown, RefreshBody>, res: Response) => {
    const sessionToken = req.body?.sessionToken?.trim();
    if (!sessionToken) {
      return res.status(400).json({ message: "Некоректний токен сесії" });
    }

    try {
      const tokenHash = hashSessionToken(sessionToken);
      const guest = getGuestBySessionHash(tokenHash);
      if (guest) {
        const expiresAt = Date.parse(guest.sessionExpiresAt);
        if (Number.isNaN(expiresAt) || expiresAt <= Date.now()) {
          removeGuestSessionByHash(tokenHash);
          return res.status(401).json({ message: "Сесію завершено" });
        }

        const nextToken = generateSessionToken();
        updateGuestSessionToken(guest.id, nextToken.hash, nextToken.expiresAt);

        const payload: AuthenticatedUser = {
          id: guest.id,
          username: guest.username,
          role: GUEST_ROLE,
          groupId: guest.groupId,
          fullName: guest.fullName,
          mustChangePassword: false,
          isGuest: true
        };

        const jwtToken = jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });

        return res.json({
          token: jwtToken,
          user: payload,
          sessionToken: nextToken.raw,
          sessionExpiresAt: nextToken.expiresAt
        });
      }

      const db = await getDb();
      await pruneExpiredSessions(db);
      const session = await findSessionByToken(db, sessionToken);

      if (!session) {
        return res.status(401).json({ message: "Сесію не знайдено" });
      }

      const expiresAt = Date.parse(session.expiresAt);
      if (Number.isNaN(expiresAt) || expiresAt <= Date.now()) {
        await db.run(`DELETE FROM user_sessions WHERE id = ?`, session.id);
        return res.status(401).json({ message: "Сесію завершено" });
      }

      const user = await db.get(
        `SELECT id, username, role, groupId, fullName, mustChangePassword FROM users WHERE id = ?`,
        session.userId
      );

      if (!user) {
        await db.run(`DELETE FROM user_sessions WHERE id = ?`, session.id);
        return res.status(401).json({ message: "Користувача не знайдено" });
      }

      const payload: AuthenticatedUser = {
        id: user.id,
        username: user.username,
        role: user.role,
        groupId: user.groupId,
        fullName: user.fullName ?? null,
        mustChangePassword: Boolean(user.mustChangePassword),
        isGuest: false
      };

      const token = jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });
      const userAgent = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined;
      const clientIp = getClientIp(req);
      const { sessionToken: nextSessionToken, sessionExpiresAt } = await refreshSessionById(
        db,
        session.id,
        Boolean(session.rememberMe),
        userAgent,
        clientIp
      );

      return res.json({ token, user: payload, sessionToken: nextSessionToken, sessionExpiresAt });
    } catch (error) {
      console.error("Refresh session error", error);
      return res.status(500).json({ message: "Внутрішня помилка сервера" });
    }
  }
);

router.post(
  "/logout",
  async (req: Request<unknown, unknown, LogoutBody>, res: Response) => {
    const sessionToken = req.body?.sessionToken?.trim();

    if (!sessionToken) {
      return res.status(204).send();
    }

    try {
      const tokenHash = hashSessionToken(sessionToken);
      const removedGuest = removeGuestSessionByHash(tokenHash);
      if (removedGuest) {
        return res.status(204).send();
      }

      const db = await getDb();
      await deleteSessionByToken(db, sessionToken);
    } catch (error) {
      console.error("Logout error", error);
      return res.status(500).json({ message: "Внутрішня помилка сервера" });
    }

    return res.status(204).send();
  }
);

router.patch(
  "/profile",
  authenticateToken,
  async (req: AuthenticatedRequest<ProfileUpdateBody>, res: Response) => {
    if (!req.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const { fullName, groupId } = req.body ?? {};

    if (req.user.isGuest) {
      let normalizedGuestFullName: string | null | undefined;
      if (fullName !== undefined) {
        if (fullName === null) {
          normalizedGuestFullName = null;
        } else if (typeof fullName === "string") {
          const trimmed = fullName.trim();
          if (trimmed.length < 3) {
            return res.status(400).json({ message: "ПІБ має містити щонайменше 3 символи" });
          }
          if (trimmed.length > 200) {
            return res.status(400).json({ message: "ПІБ задовгий" });
          }
          normalizedGuestFullName = trimmed;
        } else {
          return res.status(400).json({ message: "Некоректне значення ПІБ" });
        }
      }

      let normalizedGuestGroupId: string | null | undefined;
      if (groupId !== undefined) {
        if (groupId === null) {
          normalizedGuestGroupId = null;
        } else if (typeof groupId === "string") {
          const trimmedGroup = groupId.trim();
          if (trimmedGroup.length === 0) {
            return res.status(400).json({ message: "Група не може бути порожньою" });
          }
          normalizedGuestGroupId = trimmedGroup;
        } else {
          return res.status(400).json({ message: "Некоректне значення групи" });
        }
      }

      if (normalizedGuestFullName === undefined && normalizedGuestGroupId === undefined) {
        return res.status(400).json({ message: "Немає полів для оновлення" });
      }

      if (normalizedGuestGroupId && normalizedGuestGroupId.length > 0) {
        const db = await getDb();
        const group = await db.get(
          `SELECT code FROM academic_groups WHERE code = ?`,
          normalizedGuestGroupId
        );
        if (!group) {
          return res.status(400).json({ message: "Такої групи не існує" });
        }
      }

      const updatedGuest = updateGuestAccount(req.user.id, {
        ...(normalizedGuestFullName !== undefined ? { fullName: normalizedGuestFullName } : {}),
        ...(normalizedGuestGroupId !== undefined ? { groupId: normalizedGuestGroupId ?? null } : {})
      });

      if (!updatedGuest) {
        return res.status(401).json({ message: "Сесію завершено" });
      }

      const responsePayload: AuthenticatedUser = {
        id: updatedGuest.id,
        username: updatedGuest.username,
        role: GUEST_ROLE,
        groupId: updatedGuest.groupId,
        fullName: updatedGuest.fullName,
        mustChangePassword: false,
        isGuest: true
      };

      return res.json(responsePayload);
    }

    const updates: string[] = [];
    const params: Array<string | null> = [];
    const changed: Record<string, unknown> = {};

    if (fullName !== undefined) {
      if (fullName === null) {
        updates.push("fullName = NULL");
        changed.fullName = null;
      } else if (typeof fullName === "string") {
        const trimmed = fullName.trim();
        if (trimmed.length < 3) {
          return res.status(400).json({ message: "ПІБ має містити щонайменше 3 символи" });
        }
        if (trimmed.length > 200) {
          return res.status(400).json({ message: "ПІБ задовгий" });
        }
        updates.push("fullName = ?");
        params.push(trimmed);
        changed.fullName = trimmed;
      } else {
        return res.status(400).json({ message: "Некоректне значення ПІБ" });
      }
    }

    let normalizedGroupId: string | null | undefined;
    if (groupId !== undefined) {
      if (groupId === null) {
        normalizedGroupId = null;
      } else if (typeof groupId === "string") {
        const trimmed = groupId.trim();
        if (trimmed.length === 0) {
          return res.status(400).json({ message: "Група не може бути порожньою" });
        }
        normalizedGroupId = trimmed;
      } else {
        return res.status(400).json({ message: "Некоректне значення групи" });
      }

      updates.push("groupId = ?");
      params.push(normalizedGroupId);
      changed.groupId = normalizedGroupId ?? null;
    }

    if (updates.length === 0) {
      return res.status(400).json({ message: "Немає полів для оновлення" });
    }

    try {
      const db = await getDb();

      if (normalizedGroupId && normalizedGroupId.length > 0) {
        const group = await db.get(
          `SELECT code FROM academic_groups WHERE code = ?`,
          normalizedGroupId
        );
        if (!group) {
          return res.status(400).json({ message: "Такої групи не існує" });
        }
      }

      const result = await db.run(
        `UPDATE users SET ${updates.join(", ")} WHERE id = ?`,
        ...params,
        req.user.id
      );

      if (result.changes === 0) {
        return res.status(404).json({ message: "Користувача не знайдено" });
      }

      const refreshed = await db.get(
        `SELECT id, username, role, groupId, fullName, mustChangePassword FROM users WHERE id = ?`,
        req.user.id
      );

      if (!refreshed) {
        return res.status(404).json({ message: "Користувача не знайдено" });
      }

      const responsePayload: AuthenticatedUser = {
        id: refreshed.id,
        username: refreshed.username,
        role: refreshed.role,
        groupId: refreshed.groupId,
        fullName: refreshed.fullName ?? null,
        mustChangePassword: Boolean(refreshed.mustChangePassword)
      };

      await recordAuditLog(db, req.user, "update", "profile", req.user.id, {
        updated: changed
      });

      return res.json(responsePayload);
    } catch (error) {
      console.error("Profile update error", error);
      return res.status(500).json({ message: "Внутрішня помилка сервера" });
    }
  }
);

export default router;
