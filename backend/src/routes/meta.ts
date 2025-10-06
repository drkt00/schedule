import { Router, Response } from "express";
import { getDb } from "../db.js";
import { authenticateToken } from "../middleware/auth.js";
import type { AuthenticatedRequest, LessonType } from "../types.js";

interface AcademicGroupRow {
  code: string;
  displayName: string;
}

interface SubjectRow {
  name: string;
  defaultLessonType: LessonType;
}

interface TeacherRow {
  username: string;
  fullName: string | null;
}

const router = Router();

router.use(authenticateToken);

router.get("/groups", async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const db = await getDb();
    const groups = await db.all<AcademicGroupRow[]>(
      `SELECT code, displayName FROM academic_groups ORDER BY displayName ASC`
    );
    return res.json(groups);
  } catch (error) {
    console.error("Meta groups fetch error", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

router.get("/subjects", async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const db = await getDb();
    const subjects = await db.all<SubjectRow[]>(
      `SELECT name, defaultLessonType FROM subjects ORDER BY name COLLATE NOCASE ASC`
    );
    return res.json(subjects);
  } catch (error) {
    console.error("Meta subjects fetch error", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

router.get(
  "/teachers",
  async (
    req: AuthenticatedRequest<unknown, Record<string, string>, { q?: string; limit?: string }>,
    res: Response
  ) => {
    try {
      const db = await getDb();
  const rawQ = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const q = rawQ.length > 100 ? rawQ.slice(0, 100) : rawQ;
  const search = q.length > 0 ? `%${q}%` : "%";
  const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 100);

      const rows = await db.all<TeacherRow[]>(
        `SELECT username, fullName
           FROM users
          WHERE role = 'teacher'
            AND (
              username LIKE ?
              OR (fullName IS NOT NULL AND fullName LIKE ?)
            )
          ORDER BY COALESCE(NULLIF(TRIM(fullName), ''), username) COLLATE NOCASE ASC
          LIMIT ?`,
        search,
        search,
        limit
      );

      return res.json(rows);
    } catch (error) {
      console.error("Meta teachers fetch error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

export default router;
