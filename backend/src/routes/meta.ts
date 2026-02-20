import { Router, Response } from "express";
import { getDb } from "../db.js";
import { authenticateToken } from "../middleware/auth.js";
import type { AuthenticatedRequest, LessonType, WeekVariant } from "../types.js";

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

const DEFAULT_STUDY_START_DATE = "2025-09-01";
const DEFAULT_START_WEEK_VARIANT: WeekVariant = "variant1";
const VALID_WEEK_VARIANTS = new Set<WeekVariant>(["variant1", "variant2"]);

const normalizeStudyStartDate = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return null;
  }
  const parsed = new Date(`${trimmed}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return trimmed;
};

const normalizeStartWeekVariant = (value: unknown): WeekVariant | null => {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim() as WeekVariant;
  return VALID_WEEK_VARIANTS.has(trimmed) ? trimmed : null;
};

const router = Router();

router.use(authenticateToken);

router.get(
  "/groups",
  async (
    req: AuthenticatedRequest<unknown, Record<string, string>, { q?: string; limit?: string }>,
    res: Response
  ) => {
    try {
      const db = await getDb();
      const rawQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
      const normalizedQuery = rawQuery.length > 120 ? rawQuery.slice(0, 120) : rawQuery;
      const rawLimit = Number(req.query.limit);
      const hasSearch = normalizedQuery.length > 0;
      const limit = Math.min(
        Math.max(Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : hasSearch ? 25 : 200, 1),
        500
      );

      let rows: AcademicGroupRow[];

      if (hasSearch) {
        const tokens = normalizedQuery
          .split(/\s+/)
          .map((token) => token.trim())
          .filter((token) => token.length > 0);
        const likePattern = `%${tokens.join("%")}%`;
        rows = await db.all<AcademicGroupRow[]>(
          `SELECT code, displayName
             FROM academic_groups
            WHERE code LIKE ?
               OR displayName LIKE ?
            ORDER BY displayName COLLATE NOCASE ASC
            LIMIT ?`,
          likePattern,
          likePattern,
          limit
        );
      } else {
        rows = await db.all<AcademicGroupRow[]>(
          `SELECT code, displayName
             FROM academic_groups
            ORDER BY displayName COLLATE NOCASE ASC
            LIMIT ?`,
          limit
        );
      }

      return res.json(rows);
    } catch (error) {
      console.error("Meta groups fetch error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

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

router.get("/study-calendar", async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const db = await getDb();
    const row = await db.get<{ startDate: string; startWeekVariant: string }>(
      `SELECT startDate, startWeekVariant
         FROM study_calendar_settings
        WHERE id = 1`
    );

    const studyStartDate = normalizeStudyStartDate(row?.startDate) ?? DEFAULT_STUDY_START_DATE;
    const startWeekVariant =
      normalizeStartWeekVariant(row?.startWeekVariant) ?? DEFAULT_START_WEEK_VARIANT;

    return res.json({ studyStartDate, startWeekVariant });
  } catch (error) {
    console.error("Meta study-calendar fetch error", error);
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
