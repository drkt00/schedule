import { Request, Response, Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getDb } from "../db.js";
import { AuthenticatedRequest, AuthenticatedUser } from "../types.js";
import { authenticateToken } from "../middleware/auth.js";
import { recordAuditLog } from "../utils/audit.js";

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET ?? "supersecret";
const TOKEN_EXPIRY = "2h";

interface RegisterBody {
  username: string;
  password: string;
}

interface LoginBody {
  username: string;
  password: string;
}

interface ChangePasswordBody {
  currentPassword: string;
  newPassword: string;
}

interface ProfileUpdateBody {
  fullName?: string | null;
  groupId?: string | null;
}

const DEFAULT_REGISTER_ROLE = "student";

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
      mustChangePassword: Boolean(user.mustChangePassword)
    };

    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });

    return res.json({ token, user: payload });
  } catch (error) {
    console.error("Login error", error);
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
        mustChangePassword: false
      };

      const token = jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });

      await recordAuditLog(db, req.user, "change_password", "user", existing.id);

      return res.json({ token, user: payload });
    } catch (error) {
      console.error("Change password error", error);
      return res.status(500).json({ message: "Внутрішня помилка сервера" });
    }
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
