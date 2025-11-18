import { NextFunction, Response } from "express";
import jwt from "jsonwebtoken";
import { AuthenticatedRequest, AuthenticatedUser, Role } from "../types.js";
import { getGuestById } from "../guestSessions.js";

const JWT_SECRET = process.env.JWT_SECRET ?? "supersecret";

export function authenticateToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.split(" ")[1];

  if (!token) {
    return res.status(401).json({ message: "Token is missing" });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET) as AuthenticatedUser;
    if (payload.isGuest) {
      const guest = getGuestById(payload.id);
      if (!guest) {
        return res.status(401).json({ message: "Сесію завершено" });
      }
      payload.groupId = guest.groupId;
      payload.fullName = guest.fullName;
      payload.mustChangePassword = false;
      payload.isGuest = true;
    } else {
      payload.isGuest = false;
    }
    req.user = payload;
    next();
  } catch (error) {
    return res.status(401).json({ message: "Invalid token" });
  }
}

export function requireRoles(...allowed: Role[]) {
  const unique = Array.from(new Set(allowed));

  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    if (!unique.includes(req.user.role)) {
      return res.status(403).json({ message: "Forbidden" });
    }

    next();
  };
}

export const requireAdminRole = requireRoles("admin");
export const requireDeanRole = requireRoles("dean");
export const requireDeanOrAdmin = requireRoles("admin", "dean");
export const requireTeacherRole = requireRoles("teacher");
