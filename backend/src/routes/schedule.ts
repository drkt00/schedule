import { Response, Router } from "express";
import PDFDocument from "pdfkit";
import type PDFKit from "pdfkit";
import { ParsedQs } from "qs";
import { getDb } from "../db.js";
import { authenticateToken, requireDeanOrAdmin, requireTeacherRole } from "../middleware/auth.js";
import { notifyGroupScheduleRefresh, notifyScheduleChange } from "../notifications/push.js";
import {
  AuthenticatedRequest,
  ChangeRequestStatus,
  LessonType,
  ScheduleApplyMode,
  ScheduleChangeDiff,
  ScheduleChangeRequest,
  ScheduleEntry,
  ScheduleSubgroup,
  TimeSlot,
  TIME_SLOTS,
  WeekVariant,
  WEEK_VARIANTS
} from "../types.js";
import { recordAuditLog } from "../utils/audit.js";

type ScheduleBody = Omit<ScheduleEntry, "id">;
type ScheduleRow = Omit<ScheduleEntry, "subgroups"> & { subgroups?: string | null };
type DbClient = Awaited<ReturnType<typeof getDb>>;
type SubgroupDefinition = { name: string; position: number };

interface ScheduleListQuery extends ParsedQs {
  groupId?: string | string[];
  teacherId?: string | string[];
}

interface TeacherSuggestionQuery extends ParsedQs {
  groupId?: string | string[];
  subject?: string | string[];
}

interface EntrySuggestionQuery extends ParsedQs {
  groupId?: string | string[];
  weekType?: string | string[];
  dayOfWeek?: string | string[];
  timeSlot?: string | string[];
}

interface CopyWeekBody {
  groupId?: unknown;
  sourceWeekType?: unknown;
  targetWeekType?: unknown;
}

interface ScheduleExportQuery extends ParsedQs {
  groupId?: string | string[];
  groupIds?: string | string[];
  weekVariant?: string | string[];
  weekVariants?: string | string[];
}

interface SchedulePdfGroupData {
  groupId: string;
  groupName?: string | null;
  entries: ScheduleEntry[];
}

type ChangeRequestRow = {
  id: number;
  scheduleId: number;
  teacherId: string;
  status: string;
  payload: string;
  note: string | null;
  subgroupName: string | null;
  stream: string | null;
  originalEntry: string;
  resolutionNote: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
};

interface ChangeRequestQuery extends ParsedQs {
  status?: string | string[];
}

type ChangeRequestPayloadBody = {
  classroom?: unknown;
  dayOfWeek?: unknown;
  timeSlot?: unknown;
  weekType?: unknown;
  lessonType?: unknown;
};

interface CreateChangeRequestBody extends ChangeRequestPayloadBody {
  scheduleId?: number | string;
  note?: unknown;
  subgroupName?: unknown;
  changes?: ChangeRequestPayloadBody;
  remove?: unknown;
  allowClassroomOverlap?: unknown;
}

interface ChangeRequestActionBody {
  resolutionNote?: string;
}

interface UpdateLessonCommentBody {
  comment?: unknown;
}

const router = Router();

const ALLOWED_TIME_SLOTS = new Set<string>(TIME_SLOTS);
const ALLOWED_WEEK_VARIANTS = new Set<string>(WEEK_VARIANTS);
const DAY_LABELS = ["Понеділок", "Вівторок", "Середа", "Четвер", "П'ятниця"] as const;
const WEEK_VARIANT_LABEL: Record<WeekVariant, string> = {
  variant1: "1-й варіант",
  variant2: "2-й варіант"
};

router.use(authenticateToken);

router.get(
  "/",
  async (
    req: AuthenticatedRequest<unknown, Record<string, string>, ScheduleListQuery>,
    res: Response
  ) => {
    try {
      const db = await getDb();
      const rawGroupId = pickSingleQueryValue(req.query.groupId);
      const rawTeacherId = pickSingleQueryValue(req.query.teacherId);

      const requestUser = req.user;
      let teacherFilter: string | undefined;

      if (requestUser?.role === "teacher") {
        teacherFilter = requestUser.username;
      } else if (rawTeacherId === "self" || rawTeacherId === "me") {
        teacherFilter = requestUser?.username ?? undefined;
      } else if (rawTeacherId) {
        teacherFilter = rawTeacherId;
      }

      let normalized: ScheduleEntry[];

      if (rawGroupId) {
        normalized = await fetchScheduleEntriesForGroup(db, rawGroupId);
      } else {
        const rows = await db.all<ScheduleRow[]>("SELECT * FROM schedule");
        normalized = rows.map(mapScheduleRow);
      }

      if (teacherFilter) {
        normalized = normalized
          .map((entry) => matchEntryForTeacher(entry, teacherFilter!))
          .filter((entry): entry is ScheduleEntry => entry !== null);
      }

      const enriched = await decorateScheduleEntries(db, normalized);
      return res.json(enriched);
    } catch (error) {
      console.error("Schedule list error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.delete(
  "/:id(\\d+)",
  requireDeanOrAdmin,
  async (req: AuthenticatedRequest<unknown, { id: string }>, res: Response) => {
    const id = Number(req.params.id);

    if (Number.isNaN(id)) {
      return res.status(400).json({ message: "Invalid schedule id" });
    }

    try {
      const db = await getDb();
      const existing = await db.get<ScheduleRow | undefined>(
        "SELECT * FROM schedule WHERE id = ?",
        id
      );

      if (!existing) {
        return res.status(404).json({ message: "Schedule entry not found" });
      }

      const existingMapped = mapScheduleRow(existing);
      const [decoratedExisting] = await decorateScheduleEntries(db, [existingMapped]);

      await db.run("DELETE FROM schedule WHERE id = ?", id);

      await recordAuditLog(db, req.user, "delete", "schedule", id, existingMapped);

      void notifyScheduleChange({
        type: "deleted",
        entry: decoratedExisting ?? existingMapped,
        previousEntry: decoratedExisting ?? existingMapped,
        actor: req.user?.username ?? null
      }).catch((error) => {
        console.error("Push notify error (delete)", error);
      });

      return res.status(204).send();
    } catch (error) {
      console.error("Schedule delete error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.get(
  "/:id(\\d+)",
  async (req: AuthenticatedRequest<unknown, { id: string }>, res: Response) => {
    const id = Number(req.params.id);

    if (Number.isNaN(id)) {
      return res.status(400).json({ message: "Invalid schedule id" });
    }

    try {
      const db = await getDb();
      const row = await db.get<ScheduleRow | undefined>("SELECT * FROM schedule WHERE id = ?", id);

      if (!row) {
        return res.status(404).json({ message: "Schedule entry not found" });
      }

  const enriched = await decorateScheduleEntries(db, [mapScheduleRow(row)]);
  return res.json(enriched[0]);
    } catch (error) {
      console.error("Schedule detail error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.post(
  "/",
  requireDeanOrAdmin,
  async (
    req: AuthenticatedRequest<ScheduleBody, Record<string, string>, { applyMode?: string }>,
    res: Response
  ) => {
    try {
      const db = await getDb();
      const entry = await normalizeScheduleBody(db, req.body);

      if (!entry) {
        return res.status(400).json({ message: "Invalid schedule entry" });
      }

      const conflicts = await findScheduleConflicts(db, entry);
      if (conflicts.length > 0) {
        return res.status(409).json({
          message: "Вибраний час конфліктує з існуючим розкладом",
          conflicts
        });
      }

      const applyMode = resolveApplyMode(req.query?.applyMode);

      await db.run("BEGIN");
      try {
        await ensureSubjectsForEntry(db, entry);
        const result = await db.run(
          `INSERT INTO schedule (groupId, subject, teacherId, classroom, comment, dayOfWeek, timeSlot, weekType, lessonType, subgroups, isStreamLecture)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          entry.groupId,
          entry.subject,
          entry.teacherId,
          entry.classroom,
          entry.comment ?? null,
          entry.dayOfWeek,
          entry.timeSlot,
          entry.weekType,
          entry.lessonType,
          serializeSubgroups(entry.subgroups),
          entry.isStreamLecture ? 1 : 0
        );

        let syncedRows = 0;
        if (applyMode === "following") {
          syncedRows = await syncFollowingVariants(db, entry);
        }

        await recordAuditLog(db, req.user, "create", "schedule", result.lastID, {
          groupId: entry.groupId,
          dayOfWeek: entry.dayOfWeek,
          timeSlot: entry.timeSlot,
          weekType: entry.weekType,
          applyMode,
          syncedRows
        });

        await db.run("COMMIT");
        const [responseEntry] = await decorateScheduleEntries(db, [
          { ...entry, id: result.lastID }
        ]);

        if (responseEntry) {
          void notifyScheduleChange({
            type: "created",
            entry: responseEntry,
            actor: req.user?.username ?? null
          }).catch((error) => {
            console.error("Push notify error (create)", error);
          });
        }

        return res.status(201).json(responseEntry);
      } catch (error) {
        await db.run("ROLLBACK");
        throw error;
      }
    } catch (error) {
      console.error("Schedule create error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.post(
  "/copy-week",
  requireDeanOrAdmin,
  async (req: AuthenticatedRequest<CopyWeekBody>, res: Response) => {
    const groupId = ensureString(req.body?.groupId);
    const sourceWeekType = ensureWeekVariant((req.body as any)?.sourceWeekType);
    const targetWeekType = ensureWeekVariant((req.body as any)?.targetWeekType);

    if (!groupId || !sourceWeekType || !targetWeekType) {
      return res
        .status(400)
        .json({ message: "Некоректні дані для копіювання тижня" });
    }

    if (sourceWeekType === targetWeekType) {
      return res
        .status(400)
        .json({ message: "Тижні для копіювання мають відрізнятися" });
    }

    try {
      const db = await getDb();
      await db.run("BEGIN");

      let inserted = 0;
      let removed = 0;

      try {
        const sourceRows = await db.all<ScheduleRow[]>(
          "SELECT * FROM schedule WHERE groupId = ? AND weekType = ?",
          groupId,
          sourceWeekType
        );

        if (sourceRows.length === 0) {
          await db.run("ROLLBACK");
          return res
            .status(404)
            .json({ message: "Для обраного тижня немає занять" });
        }

        const targetRows = await db.all<ScheduleRow[]>(
          "SELECT id FROM schedule WHERE groupId = ? AND weekType = ?",
          groupId,
          targetWeekType
        );
        removed = targetRows.length;

        if (removed > 0) {
          await db.run(
            "DELETE FROM schedule WHERE groupId = ? AND weekType = ?",
            groupId,
            targetWeekType
          );
        }

        for (const row of sourceRows) {
          const entry = mapScheduleRow(row);
          const normalizedSubgroups =
            entry.subgroups && entry.subgroups.length > 0
              ? entry.subgroups.map(({ teacherName: _ignoredName, isActive: _ignoredActive, ...rest }) => rest)
              : null;

          const candidate: ScheduleBody = {
            groupId: entry.groupId,
            subject: entry.subject,
            teacherId: entry.teacherId,
            classroom: entry.classroom,
            comment: entry.comment ?? null,
            dayOfWeek: entry.dayOfWeek,
            timeSlot: entry.timeSlot,
            weekType: targetWeekType,
            lessonType: entry.lessonType,
            subgroups: normalizedSubgroups,
            isStreamLecture: entry.isStreamLecture ? true : undefined
          };

          const conflicts = await findScheduleConflicts(db, candidate);
          if (conflicts.length > 0) {
            await db.run("ROLLBACK");
            return res.status(409).json({
              message: "Не вдалося скопіювати розклад через конфлікти",
              conflicts
            });
          }

          await ensureSubjectsForEntry(db, candidate);
          await db.run(
            `INSERT INTO schedule (groupId, subject, teacherId, classroom, comment, dayOfWeek, timeSlot, weekType, lessonType, subgroups, isStreamLecture)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            candidate.groupId,
            candidate.subject,
            candidate.teacherId,
            candidate.classroom,
            candidate.comment ?? null,
            candidate.dayOfWeek,
            candidate.timeSlot,
            candidate.weekType,
            candidate.lessonType,
            serializeSubgroups(candidate.subgroups ?? undefined),
            candidate.isStreamLecture ? 1 : 0
          );
          inserted += 1;
        }

        await recordAuditLog(db, req.user, "copy", "schedule", null, {
          groupId,
          sourceWeekType,
          targetWeekType,
          removed,
          inserted
        });

        await db.run("COMMIT");

        void notifyGroupScheduleRefresh({
          groupId,
          reason: `Розклад скопійовано з ${WEEK_VARIANT_LABEL[sourceWeekType]} до ${WEEK_VARIANT_LABEL[targetWeekType]}`,
          actor: req.user?.username ?? null
        }).catch((error) => {
          console.error("Push notify error (copy-week)", error);
        });
      } catch (error) {
        await db.run("ROLLBACK");
        throw error;
      }

      const updatedRows = await db.all<ScheduleRow[]>(
        "SELECT * FROM schedule WHERE groupId = ? ORDER BY weekType, dayOfWeek, timeSlot",
        groupId
      );
      const decorated = await decorateScheduleEntries(
        db,
        updatedRows.map(mapScheduleRow)
      );

      return res.json({ entries: decorated, inserted, removed });
    } catch (error) {
      console.error("Copy week error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.get(
  "/export/pdf",
  requireDeanOrAdmin,
  async (
    req: AuthenticatedRequest<unknown, Record<string, string>, ScheduleExportQuery>,
    res: Response
  ) => {
    const groupIds = extractGroupIds(req.query.groupIds ?? req.query.groupId);
    if (groupIds.length === 0) {
      return res.status(400).json({ message: "Потрібно обрати щонайменше одну групу." });
    }

    const weekVariants = extractWeekVariants(req.query.weekVariants ?? req.query.weekVariant);

    try {
      const db = await getDb();
      const groups: SchedulePdfGroupData[] = [];

      for (const groupId of groupIds) {
        const entriesRaw = await fetchScheduleEntriesForGroup(db, groupId);
        const entries = entriesRaw.length > 0 ? await decorateScheduleEntries(db, entriesRaw) : [];
        const meta = await db.get<{ displayName: string } | undefined>(
          "SELECT displayName FROM academic_groups WHERE code = ?",
          groupId
        );

        groups.push({
          groupId,
          groupName: meta?.displayName ?? null,
          entries
        });
      }

      if (groups.length === 0) {
        return res.status(404).json({ message: "Не знайдено даних для експорту." });
      }

      const generatedAt = new Date();
      const fileName = resolvePdfFileName(groups, generatedAt);
      const createdBy = req.user?.username ?? undefined;

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
      res.setHeader("Cache-Control", "no-store, max-age=0");

      const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 36 });
      doc.info.Title = "Витяг з розкладу";
      if (createdBy) {
        doc.info.Author = createdBy;
      }

      doc.pipe(res);
      renderSchedulePdf(doc, groups, weekVariants, generatedAt, createdBy);
      doc.end();
    } catch (error) {
      console.error("Schedule PDF export error", error);
      if (!res.headersSent) {
        return res.status(500).json({ message: "Не вдалося сформувати PDF." });
      }
      res.end();
    }
  }
);

router.put(
  "/:id(\\d+)",
  requireDeanOrAdmin,
  async (
    req: AuthenticatedRequest<ScheduleBody, { id: string }, { applyMode?: string }>,
    res: Response
  ) => {
    const id = Number(req.params.id);

    if (Number.isNaN(id)) {
      return res.status(400).json({ message: "Invalid schedule entry" });
    }

    try {
      const db = await getDb();
      const existingRow = await db.get<ScheduleRow | undefined>(
        "SELECT * FROM schedule WHERE id = ?",
        id
      );

      if (!existingRow) {
        return res.status(404).json({ message: "Schedule entry not found" });
      }

      const mappedExisting = mapScheduleRow(existingRow);
      const [decoratedExisting] = await decorateScheduleEntries(db, [mappedExisting]);
      const previousEntry = decoratedExisting ?? mappedExisting;
      const normalizedEntry = await normalizeScheduleBody(db, req.body);

      if (!normalizedEntry) {
        return res.status(400).json({ message: "Invalid schedule entry" });
      }

      const entry: ScheduleBody = {
        ...normalizedEntry,
        comment:
          Object.prototype.hasOwnProperty.call(normalizedEntry, "comment")
            ? normalizedEntry.comment ?? null
            : mappedExisting.comment ?? null
      };

      const conflicts = await findScheduleConflicts(db, entry, id);
      if (conflicts.length > 0) {
        return res.status(409).json({
          message: "Вибраний час конфліктує з існуючим розкладом",
          conflicts
        });
      }

      const applyMode = resolveApplyMode(req.query?.applyMode);

      await db.run("BEGIN");
      try {
        await ensureSubjectsForEntry(db, entry);
        const result = await db.run(
          `UPDATE schedule SET groupId = ?, subject = ?, teacherId = ?, classroom = ?, comment = ?, dayOfWeek = ?, timeSlot = ?, weekType = ?, lessonType = ?, subgroups = ?, isStreamLecture = ?
           WHERE id = ?`,
          entry.groupId,
          entry.subject,
          entry.teacherId,
          entry.classroom,
          entry.comment ?? null,
          entry.dayOfWeek,
          entry.timeSlot,
          entry.weekType,
          entry.lessonType,
          serializeSubgroups(entry.subgroups),
          entry.isStreamLecture ? 1 : 0,
          id
        );

        if (result.changes === 0) {
          await db.run("ROLLBACK");
          return res.status(404).json({ message: "Schedule entry not found" });
        }

        let syncedRows = 0;
        if (applyMode === "following") {
          syncedRows = await syncFollowingVariants(db, entry, id);
        }

        await recordAuditLog(db, req.user, "update", "schedule", id, {
          groupId: entry.groupId,
          dayOfWeek: entry.dayOfWeek,
          timeSlot: entry.timeSlot,
          weekType: entry.weekType,
          applyMode,
          syncedRows
        });

        await db.run("COMMIT");
        const [responseEntry] = await decorateScheduleEntries(db, [{ ...entry, id }]);
        if (responseEntry) {
          void notifyScheduleChange({
            type: "updated",
            entry: responseEntry,
            previousEntry,
            actor: req.user?.username ?? null
          }).catch((error) => {
            console.error("Push notify error (update)", error);
          });
        }
        return res.json(responseEntry);
      } catch (error) {
        await db.run("ROLLBACK");
        throw error;
      }
    } catch (error) {
      console.error("Schedule update error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.patch(
  "/:id(\\d+)/comment",
  requireTeacherRole,
  async (
    req: AuthenticatedRequest<UpdateLessonCommentBody, { id: string }>,
    res: Response
  ) => {
    const id = Number(req.params.id);

    if (Number.isNaN(id)) {
      return res.status(400).json({ message: "Invalid schedule entry" });
    }

    const comment = ensureScheduleComment(req.body?.comment);
    if (comment === undefined) {
      return res.status(400).json({ message: "Невірний формат коментаря" });
    }

    try {
      const db = await getDb();
      const existingRow = await db.get<ScheduleRow | undefined>(
        "SELECT * FROM schedule WHERE id = ?",
        id
      );

      if (!existingRow) {
        return res.status(404).json({ message: "Schedule entry not found" });
      }

      const mappedExisting = mapScheduleRow(existingRow);
      const teacherId = req.user?.username;
      if (!teacherId || !canTeacherUpdateComment(mappedExisting, teacherId)) {
        return res.status(403).json({ message: "Forbidden" });
      }

      const [decoratedExisting] = await decorateScheduleEntries(db, [mappedExisting]);
      const previousEntry = decoratedExisting ?? mappedExisting;
      const nextComment = comment ?? null;

      await db.run("UPDATE schedule SET comment = ? WHERE id = ?", nextComment, id);

      await recordAuditLog(db, req.user, "update_comment", "schedule", id, {
        comment: nextComment
      });

      const refreshed = await db.get<ScheduleRow | undefined>(
        "SELECT * FROM schedule WHERE id = ?",
        id
      );
      if (!refreshed) {
        return res.status(404).json({ message: "Schedule entry not found" });
      }

      const [responseEntry] = await decorateScheduleEntries(db, [mapScheduleRow(refreshed)]);

      if (responseEntry) {
        void notifyScheduleChange({
          type: "updated",
          entry: responseEntry,
          previousEntry,
          actor: req.user?.username ?? null
        }).catch((error) => {
          console.error("Push notify error (teacher-comment)", error);
        });
      }

      return res.json(responseEntry);
    } catch (error) {
      console.error("Teacher comment update error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.get(
  "/groups/:groupId/subgroups",
  async (req: AuthenticatedRequest<unknown, { groupId: string }>, res: Response) => {
    try {
      const db = await getDb();
      const definitions = await getSubgroupDefinitions(db, req.params.groupId);
      return res.json(definitions);
    } catch (error) {
      console.error("Subgroup definition error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.get(
  "/suggestions/teacher",
  requireDeanOrAdmin,
  async (
    req: AuthenticatedRequest<unknown, Record<string, string>, TeacherSuggestionQuery>,
    res: Response
  ) => {
    const groupId = pickSingleQueryValue(req.query.groupId);
    const subject = pickSingleQueryValue(req.query.subject);

    if (!groupId || !subject) {
      return res.status(400).json({ message: "Параметри groupId та subject є обов'язковими" });
    }

    try {
      const db = await getDb();
      const suggestion = await determineTeacherSuggestion(db, groupId, subject);
      return res.json(suggestion);
    } catch (error) {
      console.error("Teacher suggestion error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.get(
  "/suggestions/entry",
  requireDeanOrAdmin,
  async (
    req: AuthenticatedRequest<unknown, Record<string, string>, EntrySuggestionQuery>,
    res: Response
  ) => {
    const groupId = pickSingleQueryValue(req.query.groupId);
    const timeSlot = pickSingleQueryValue(req.query.timeSlot);
    const rawDayOfWeek = pickSingleQueryValue(req.query.dayOfWeek);
    const weekType = ensureWeekVariant(pickSingleQueryValue(req.query.weekType));

    if (!groupId || !timeSlot) {
      return res.status(400).json({ message: "Параметри groupId та timeSlot є обов'язковими" });
    }

    const dayOfWeek = Number(rawDayOfWeek);
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 4) {
      return res.status(400).json({ message: "Невірний параметр dayOfWeek" });
    }

    if (!ALLOWED_TIME_SLOTS.has(timeSlot)) {
      return res.status(400).json({ message: "Невірний параметр timeSlot" });
    }

    try {
      const db = await getDb();
      const suggestion = await determineEntrySuggestion(db, {
        groupId,
        timeSlot: timeSlot as TimeSlot,
        dayOfWeek,
        weekType: weekType ?? undefined
      });
      return res.json(suggestion);
    } catch (error) {
      console.error("Entry suggestion error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.get(
  "/change-requests",
  async (
    req: AuthenticatedRequest<unknown, Record<string, string>, ChangeRequestQuery>,
    res: Response
  ) => {
    if (!req.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    try {
      const db = await getDb();
      const isTeacher = req.user.role === "teacher";
      const status = ensureChangeStatus(pickSingleQueryValue(req.query.status));

      let rows: ChangeRequestRow[] = [];
      if (isTeacher) {
        rows = await db.all<ChangeRequestRow[]>(
       `SELECT id, scheduleId, teacherId, status, payload, note, subgroupName, stream, originalEntry, resolutionNote, resolvedBy, resolvedAt, createdAt
         FROM schedule_change_requests
        WHERE teacherId = ?
        ORDER BY createdAt DESC`,
          req.user.username
        );
      } else if (req.user.role === "dean" || req.user.role === "admin") {
        const params: Array<string> = [];
  let query = `SELECT id, scheduleId, teacherId, status, payload, note, subgroupName, stream, originalEntry, resolutionNote, resolvedBy, resolvedAt, createdAt FROM schedule_change_requests`;
        if (status) {
          query += " WHERE status = ?";
          params.push(status);
        }
        query += " ORDER BY createdAt DESC";
        rows = await db.all<ChangeRequestRow[]>(query, ...params);
      } else {
        return res.status(403).json({ message: "Forbidden" });
      }

      // support countOnly param to return only the count for pending requests
  const countOnly = pickSingleQueryValue(req.query.countOnly as any);
      if (countOnly === "1") {
        const cnt = rows.length;
        return res.json({ count: cnt });
      }

      const requests = await Promise.all(
        rows.map(async (row) => mapChangeRequestRow(row, await fetchScheduleEntry(db, row.scheduleId)))
      );

      const decorated = await decorateChangeRequests(db, requests);
      return res.json(decorated);
    } catch (error) {
      console.error("Change request list error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.post(
  "/change-requests",
  requireTeacherRole,
  async (req: AuthenticatedRequest<CreateChangeRequestBody>, res: Response) => {
    if (!req.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const rawScheduleId = req.body.scheduleId;
    const scheduleId = typeof rawScheduleId === "number" ? rawScheduleId : Number(rawScheduleId);
    if (!Number.isInteger(scheduleId) || scheduleId <= 0) {
      return res.status(400).json({ message: "Invalid schedule id" });
    }

    try {
      const db = await getDb();
      const scheduleRow = await db.get<ScheduleRow | undefined>(
        "SELECT * FROM schedule WHERE id = ?",
        scheduleId
      );

      if (!scheduleRow) {
        return res.status(404).json({ message: "Schedule entry not found" });
      }

      const entry = mapScheduleRow(scheduleRow);
      entry.id = scheduleId;

  const normalizedSubgroup = ensureString(req.body.subgroupName);
      const targetSubgroup = normalizedSubgroup
        ? entry.subgroups?.find((item) => item.name === normalizedSubgroup)
        : undefined;

      const ownsEntry = isTeacherLinkedToEntry(entry, req.user.username, normalizedSubgroup ?? undefined);
      if (!ownsEntry) {
        return res.status(403).json({ message: "Ви не можете змінювати цей запис" });
      }

      if (normalizedSubgroup && !targetSubgroup) {
        return res.status(400).json({ message: "Підгрупу не знайдено у записі розкладу" });
      }

      const changes = parseChangeRequestChanges(req.body, entry, targetSubgroup);
      if (!changes || Object.keys(changes).length === 0) {
        return res.status(400).json({ message: "Вкажіть принаймні одну зміну" });
      }

  const note = ensureString(req.body.note);

      const existingPending = await db.get<{ id: number; subgroupName: string | null } | undefined>(
        `SELECT id, subgroupName FROM schedule_change_requests WHERE scheduleId = ? AND teacherId = ? AND status = 'pending'`,
        scheduleId,
        req.user.username
      );

      if (
        existingPending &&
        (existingPending.subgroupName ?? null) === (normalizedSubgroup ?? null)
      ) {
        return res.status(409).json({ message: "Запит уже створено і очікує на розгляд" });
      }

      // wrap changes and flags into a single payload object to allow future extensions
      const envelope = {
        changes,
        remove: Boolean((req.body as any).remove) || undefined,
        allowClassroomOverlap: Boolean((req.body as any).allowClassroomOverlap) || undefined
      };

      const insert = await db.run(
        `INSERT INTO schedule_change_requests (scheduleId, teacherId, status, payload, note, subgroupName, stream, originalEntry)
         VALUES (?, ?, 'pending', ?, ?, ?, ?, ?)`,
        scheduleId,
        req.user.username,
        JSON.stringify(envelope),
        note ?? null,
        normalizedSubgroup ?? null,
        ensureString((req.body as any).stream) ?? null,
        JSON.stringify(entry)
      );

      const newRow = await db.get<ChangeRequestRow | undefined>(
        `SELECT id, scheduleId, teacherId, status, payload, note, subgroupName, stream, originalEntry, resolutionNote, resolvedBy, resolvedAt, createdAt
           FROM schedule_change_requests
          WHERE id = ?`,
        insert.lastID
      );

      if (!newRow) {
        return res.status(500).json({ message: "Не вдалося створити запит" });
      }

  const request = mapChangeRequestRow(newRow, entry);

      await recordAuditLog(db, req.user, "create", "schedule_change_request", insert.lastID, {
        scheduleId,
        changes,
        subgroupName: normalizedSubgroup ?? undefined
      });

  const [decorated] = await decorateChangeRequests(db, [request]);
  return res.status(201).json(decorated);
    } catch (error) {
      console.error("Create change request error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.post(
  "/change-requests/:id/approve",
  requireDeanOrAdmin,
  async (
    req: AuthenticatedRequest<ChangeRequestActionBody, { id: string }>,
    res: Response
  ) => {
    const requestId = Number(req.params.id);
    if (Number.isNaN(requestId)) {
      return res.status(400).json({ message: "Invalid request id" });
    }

    try {
      const db = await getDb();
      const row = await db.get<ChangeRequestRow | undefined>(
        `SELECT id, scheduleId, teacherId, status, payload, note, subgroupName, stream, originalEntry, resolutionNote, resolvedBy, resolvedAt, createdAt
           FROM schedule_change_requests
          WHERE id = ?`,
        requestId
      );

      if (!row) {
        return res.status(404).json({ message: "Запит не знайдено" });
      }

      if (row.status !== "pending") {
        return res.status(409).json({ message: "Запит уже оброблено" });
      }

      const scheduleRow = await db.get<ScheduleRow | undefined>(
        "SELECT * FROM schedule WHERE id = ?",
        row.scheduleId
      );

      if (!scheduleRow) {
        return res.status(404).json({ message: "Запис розкладу не знайдено" });
      }

      const entry = mapScheduleRow(scheduleRow);
      entry.id = row.scheduleId;

  const payload = parseStoredChangePayload(row.payload);
  const resolutionNote = ensureString(req.body.resolutionNote);
      const targetSubgroup = row.subgroupName
        ? entry.subgroups?.find((item) => item.name === row.subgroupName)
        : undefined;

      if (row.subgroupName && !targetSubgroup) {
        return res.status(409).json({ message: "Підгрупу більше не знайдено у розкладі" });
      }

      const updatedEntry = applyChangesToEntry(entry, payload, row.subgroupName ?? undefined);

  // if payload envelope requested allowClassroomOverlap, pass that through to conflict checker
  const envelope = parseStoredChangePayload(row.payload);
  const allowOverlap = (envelope as any).allowClassroomOverlap === true;

  const conflicts = await findScheduleConflicts(
    db,
    updatedEntry,
    row.scheduleId,
    row.stream ?? undefined
  );

      // if allowOverlap is set, filter out classroom conflicts
      const effectiveConflicts = allowOverlap
        ? conflicts.filter((c) => c.type !== "classroom")
        : conflicts;
      if (effectiveConflicts.length > 0) {
        return res.status(409).json({
          message: "Вибраний час конфліктує з існуючим розкладом",
          conflicts: effectiveConflicts
        });
      }

      await db.run("BEGIN");
      try {
        const updateColumns: string[] = [];
        const updateParams: Array<string | number | null> = [];

        if (payload.dayOfWeek !== undefined) {
          updateColumns.push("dayOfWeek = ?");
          updateParams.push(payload.dayOfWeek);
        }
        if (payload.timeSlot !== undefined) {
          updateColumns.push("timeSlot = ?");
          updateParams.push(payload.timeSlot);
        }
        if (payload.weekType !== undefined) {
          updateColumns.push("weekType = ?");
          updateParams.push(payload.weekType);
        }
        if (payload.lessonType !== undefined && !row.subgroupName) {
          updateColumns.push("lessonType = ?");
          updateParams.push(payload.lessonType);
        }
        if (payload.classroom !== undefined && !row.subgroupName) {
          updateColumns.push("classroom = ?");
          updateParams.push(payload.classroom);
        }

        if (row.subgroupName) {
          const serializedSubgroups = serializeSubgroups(updatedEntry.subgroups ?? null);
          updateColumns.push("subgroups = ?");
          updateParams.push(serializedSubgroups);
        }

        if ((envelope as any).remove) {
          // perform removal: either entire entry or subgroup
          if (row.subgroupName) {
            // remove subgroup from schedule
            const serializedSubgroups = serializeSubgroups(updatedEntry.subgroups ?? null);
            await db.run(`UPDATE schedule SET subgroups = ? WHERE id = ?`, serializedSubgroups, row.scheduleId);
          } else {
            // remove whole schedule entry
            await db.run(`DELETE FROM schedule WHERE id = ?`, row.scheduleId);
          }
        } else {
          if (updateColumns.length > 0) {
          updateParams.push(row.scheduleId);
          await db.run(
            `UPDATE schedule SET ${updateColumns.join(", ")} WHERE id = ?`,
            ...updateParams
          );
          }
        }

        await db.run(
          `UPDATE schedule_change_requests
             SET status = 'approved',
                 resolvedAt = CURRENT_TIMESTAMP,
                 resolvedBy = ?,
                 resolutionNote = ?
           WHERE id = ?`,
          req.user?.username ?? null,
          resolutionNote ?? null,
          row.id
        );

        await recordAuditLog(db, req.user, "approve", "schedule_change_request", row.id, {
          scheduleId: row.scheduleId,
          changes: payload,
          resolutionNote: resolutionNote ?? undefined
        });
        await recordAuditLog(db, req.user, "update", "schedule", row.scheduleId, {
          changeRequestId: row.id,
          changes: payload
        });

        await db.run("COMMIT");

        const refreshed = await db.get<ChangeRequestRow | undefined>(
          `SELECT id, scheduleId, teacherId, status, payload, note, subgroupName, stream, originalEntry, resolutionNote, resolvedBy, resolvedAt, createdAt
             FROM schedule_change_requests
            WHERE id = ?`,
          row.id
        );
        if (!refreshed) {
          return res.status(500).json({ message: "Internal server error" });
        }

        const current = await fetchScheduleEntry(db, row.scheduleId);
        const decorated = await decorateChangeRequests(db, [
          mapChangeRequestRow(refreshed, current)
        ]);
        return res.json(decorated[0]);
      } catch (error) {
        await db.run("ROLLBACK");
        throw error;
      }
    } catch (error) {
      console.error("Approve change request error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

router.post(
  "/change-requests/:id/reject",
  requireDeanOrAdmin,
  async (
    req: AuthenticatedRequest<ChangeRequestActionBody, { id: string }>,
    res: Response
  ) => {
    const requestId = Number(req.params.id);
    if (Number.isNaN(requestId)) {
      return res.status(400).json({ message: "Invalid request id" });
    }

    try {
      const db = await getDb();
      const row = await db.get<ChangeRequestRow | undefined>(
        `SELECT id, scheduleId, teacherId, status, payload, note, subgroupName, stream, originalEntry, resolutionNote, resolvedBy, resolvedAt, createdAt
           FROM schedule_change_requests
          WHERE id = ?`,
        requestId
      );

      if (!row) {
        return res.status(404).json({ message: "Запит не знайдено" });
      }

      if (row.status !== "pending") {
        return res.status(409).json({ message: "Запит уже оброблено" });
      }

  const resolutionNote = ensureString(req.body.resolutionNote);

      await db.run(
        `UPDATE schedule_change_requests
           SET status = 'rejected',
               resolvedAt = CURRENT_TIMESTAMP,
               resolvedBy = ?,
               resolutionNote = ?
         WHERE id = ?`,
        req.user?.username ?? null,
        resolutionNote ?? null,
        row.id
      );

      await recordAuditLog(db, req.user, "reject", "schedule_change_request", row.id, {
        scheduleId: row.scheduleId,
        resolutionNote: resolutionNote ?? undefined
      });

      const refreshed = await db.get<ChangeRequestRow | undefined>(
        `SELECT id, scheduleId, teacherId, status, payload, note, subgroupName, stream, originalEntry, resolutionNote, resolvedBy, resolvedAt, createdAt
           FROM schedule_change_requests
          WHERE id = ?`,
        row.id
      );
      if (!refreshed) {
        return res.status(500).json({ message: "Internal server error" });
      }
      const current = await fetchScheduleEntry(db, row.scheduleId);
      const decorated = await decorateChangeRequests(db, [
        mapChangeRequestRow(refreshed, current)
      ]);
      return res.json(decorated[0]);
    } catch (error) {
      console.error("Reject change request error", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }
);

function resolveApplyMode(value: unknown): ScheduleApplyMode {
  if (typeof value === "string") {
    return value === "following" ? "following" : "current";
  }
  if (Array.isArray(value) && value.length > 0) {
    const candidate = value[0];
    if (typeof candidate === "string" && candidate === "following") {
      return "following";
    }
  }
  return "current";
}

async function syncFollowingVariants(
  db: DbClient,
  baseEntry: ScheduleBody,
  baseId?: number
): Promise<number> {
  const serialized = serializeSubgroups(baseEntry.subgroups);
  const params: Array<string | number> = [
    baseEntry.groupId,
    baseEntry.dayOfWeek,
    baseEntry.timeSlot,
    baseEntry.weekType
  ];

  let query =
    "SELECT id FROM schedule WHERE groupId = ? AND dayOfWeek = ? AND timeSlot = ? AND weekType = ?";
  if (typeof baseId === "number") {
    query += " AND id <> ?";
    params.push(baseId);
  }

  const rows = await db.all<{ id: number }[]>(query, ...params);

  if (rows.length === 0) {
    return 0;
  }

  const totalAffected = rows.length;
  for (const row of rows) {
    await db.run(
      `UPDATE schedule SET subject = ?, teacherId = ?, classroom = ?, comment = ?, lessonType = ?, subgroups = ? WHERE id = ?`,
      baseEntry.subject,
      baseEntry.teacherId,
      baseEntry.classroom,
      baseEntry.comment ?? null,
      baseEntry.lessonType,
      serialized,
      row.id
    );
  }

  return totalAffected;
}

function serializeSubgroups(value: ScheduleSubgroup[] | null | undefined): string | null {
  if (!value || value.length === 0) {
    return null;
  }

  const sanitized = value.map(({ teacherName: _ignored, ...rest }) => ({ ...rest }));
  return JSON.stringify(sanitized);
}

function mapScheduleRow(row: ScheduleRow): ScheduleEntry {
  const { subgroups: rawSubgroups, isStreamLecture, ...rest } = row;
  const parsed = parseSubgroupsFromText(rawSubgroups);

  return {
    ...rest,
    subgroups: parsed ?? undefined,
    isStreamLecture:
      isStreamLecture === null || isStreamLecture === undefined ? undefined : Boolean(isStreamLecture)
  };
}

async function normalizeScheduleBody(
  db: DbClient,
  body: Partial<ScheduleBody> | undefined
): Promise<ScheduleBody | null> {
  if (!body || typeof body !== "object") {
    return null;
  }

  const groupId = ensureString(body.groupId);
  if (!groupId) {
    return null;
  }

  const dayOfWeek = Number(body.dayOfWeek);
  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 4) {
    return null;
  }

  const timeSlot = typeof body.timeSlot === "string" ? body.timeSlot : "";
  if (!ALLOWED_TIME_SLOTS.has(timeSlot)) {
    return null;
  }

  const weekType = typeof body.weekType === "string" ? body.weekType : "";
  if (!ALLOWED_WEEK_VARIANTS.has(weekType)) {
    return null;
  }

  const initialLessonType = ensureLessonType((body as any).lessonType);
  if (!initialLessonType) {
    return null;
  }

  const normalizedSubgroups = await normalizeSubgroups(
    db,
    groupId,
    (body as any).subgroups,
    initialLessonType
  );
  if (normalizedSubgroups === null) {
    return null;
  }

  let subject = ensureString(body.subject);
  let teacherId = ensureString(body.teacherId);
  let classroom = ensureString(body.classroom);

  if ((!subject || !teacherId || !classroom) && normalizedSubgroups && normalizedSubgroups.length > 0) {
    const [firstSubgroup] = normalizedSubgroups;
    subject = subject ?? firstSubgroup.subject;
    teacherId = teacherId ?? firstSubgroup.teacherId;
    classroom = classroom ?? firstSubgroup.classroom;
  }

  if (!subject || !teacherId || !classroom) {
    return null;
  }

  const teacherIds = new Set<string>([teacherId]);
  if (normalizedSubgroups) {
    normalizedSubgroups.forEach((item) => teacherIds.add(item.teacherId));
  }

  const teachersValid = await validateTeacherIds(db, Array.from(teacherIds));
  if (!teachersValid) {
    return null;
  }

  const resolvedLessonType = normalizedSubgroups?.[0]?.lessonType ?? initialLessonType;
  const isStreamLecture = Boolean((body as any).isStreamLecture);
  const hasCommentField = Object.prototype.hasOwnProperty.call(body, "comment");
  const comment = ensureScheduleComment((body as any).comment);
  if (comment === undefined) {
    return null;
  }

  return {
    groupId,
    subject,
    teacherId,
    classroom,
    ...(hasCommentField ? { comment: comment ?? null } : {}),
    dayOfWeek,
    timeSlot: timeSlot as ScheduleBody["timeSlot"],
    weekType: weekType as ScheduleBody["weekType"],
    lessonType: resolvedLessonType,
    subgroups: normalizedSubgroups ?? null
    ,isStreamLecture
  };
}

async function normalizeSubgroups(
  db: DbClient,
  groupId: string,
  value: unknown,
  defaultLessonType: LessonType
): Promise<ScheduleSubgroup[] | undefined | null> {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (!Array.isArray(value)) {
    return null;
  }

  const definitions = await getSubgroupDefinitions(db, groupId);
  if (definitions.length === 0) {
    return null;
  }

  const order = new Map<string, number>(definitions.map((definition, index) => [definition.name, index]));
  const normalized: ScheduleSubgroup[] = [];
  const usedNames = new Set<string>();

  for (let index = 0; index < value.length; index += 1) {
    const rawItem = value[index];

    if (rawItem === null || rawItem === undefined) {
      continue;
    }

    if (typeof rawItem !== "object") {
      return null;
    }

    const isActive = (rawItem as any).isActive;
    if (isActive === false) {
      continue;
    }

    const providedName = ensureString((rawItem as any).name);
    let definition: SubgroupDefinition | undefined;

    if (providedName) {
      definition = definitions.find((item) => item.name === providedName);
    } else if (index < definitions.length) {
      definition = definitions[index];
    }

    if (!definition) {
      return null;
    }

    if (usedNames.has(definition.name)) {
      return null;
    }

    const subject = ensureString((rawItem as any).subject);
    const teacherId = ensureString((rawItem as any).teacherId);
    const classroom = ensureString((rawItem as any).classroom);
    const rawLessonType = (rawItem as any).lessonType;
    const lessonType = ensureLessonType(rawLessonType ?? defaultLessonType);

    if (!subject || !teacherId || !classroom || !lessonType) {
      return null;
    }

    normalized.push({
      name: definition.name,
      subject,
      teacherId,
      classroom,
      lessonType
    });
    usedNames.add(definition.name);
  }

  if (normalized.length === 0) {
    return null;
  }

  normalized.sort((a, b) => {
    const aIndex = order.get(a.name) ?? 0;
    const bIndex = order.get(b.name) ?? 0;
    return aIndex - bIndex;
  });

  return normalized;
}

async function ensureSubjectsForEntry(db: DbClient, entry: ScheduleBody) {
  const subjects = new Map<string, LessonType>();
  subjects.set(entry.subject, entry.lessonType);
  if (entry.subgroups) {
    entry.subgroups.forEach((subgroup) => {
      subjects.set(subgroup.subject, subgroup.lessonType);
    });
  }

  for (const [name, lessonType] of subjects.entries()) {
    await db.run(
      `INSERT INTO subjects (name, defaultLessonType) VALUES (?, ?)
       ON CONFLICT(name) DO NOTHING`,
      name,
      lessonType
    );
  }
}

function parseSubgroupsFromText(text: string | null | undefined): ScheduleSubgroup[] | undefined {
  if (!text) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) {
      return undefined;
    }

    const normalized: ScheduleSubgroup[] = parsed
      .map((item, index) => {
        if (!item || typeof item !== "object") {
          return null;
        }
        const subject = ensureString((item as any).subject);
        const teacherId = ensureString((item as any).teacherId);
        const classroom = ensureString((item as any).classroom);
        const name = ensureString((item as any).name) ?? `subgroup-${index + 1}`;
        const lessonType = ensureLessonType((item as any).lessonType);

        if (!subject || !teacherId || !classroom || !lessonType) {
          return null;
        }

        return {
          name,
          subject,
          teacherId,
          classroom,
          lessonType
        } satisfies ScheduleSubgroup;
      })
      .filter((value): value is ScheduleSubgroup => value !== null);

    return normalized.length > 0 ? normalized : undefined;
  } catch (error) {
    console.warn("Failed to parse schedule subgroups", error);
    return undefined;
  }
}

async function getSubgroupDefinitions(db: DbClient, groupId: string): Promise<SubgroupDefinition[]> {
  return db.all<SubgroupDefinition[]>(
    `SELECT name, position FROM group_subgroups WHERE groupId = ? ORDER BY position ASC`,
    groupId
  );
}

async function validateTeacherIds(db: DbClient, teacherIds: string[]): Promise<boolean> {
  if (teacherIds.length === 0) {
    return false;
  }

  const uniqueIds = Array.from(new Set(teacherIds));
  const placeholders = uniqueIds.map(() => "?").join(", ");
  const rows = await db.all<{ username: string }[]>(
    `SELECT username FROM users WHERE username IN (${placeholders}) AND role = 'teacher'`,
    ...uniqueIds
  );

  return rows.length === uniqueIds.length;
}

function ensureLessonType(value: unknown): LessonType | null {
  if (value === null || value === undefined) {
    return "lecture";
  }
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "lecture" || normalized === "seminar") {
    return normalized as LessonType;
  }
  return null;
}

function ensureScheduleComment(value: unknown): string | null | undefined {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  const normalized = value.trim();
  if (!normalized) {
    return null;
  }
  if (normalized.length > 1000) {
    return undefined;
  }
  return normalized;
}

function canTeacherUpdateComment(entry: ScheduleEntry, teacherId: string): boolean {
  if (!teacherId) {
    return false;
  }
  if (entry.teacherId === teacherId) {
    return true;
  }
  return Boolean(entry.subgroups?.some((subgroup) => subgroup.teacherId === teacherId));
}

function ensureWeekVariant(value: unknown): WeekVariant | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!ALLOWED_WEEK_VARIANTS.has(trimmed)) {
    return null;
  }
  return trimmed as WeekVariant;
}

function ensureString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function pickSingleQueryValue(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (Array.isArray(value) && value.length > 0) {
    const [first] = value;
    if (typeof first === "string") {
      const trimmed = first.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }
  }
  return undefined;
}

async function fetchScheduleEntriesForGroup(db: DbClient, groupId: string): Promise<ScheduleEntry[]> {
  const normalizedId = groupId.trim();
  if (normalizedId.length === 0) {
    return [];
  }

  const subgroupDefinitions = await getSubgroupDefinitions(db, normalizedId);
  if (subgroupDefinitions.length > 0) {
    const subgroupNames = subgroupDefinitions.map((definition) => definition.name);
    return fetchEntriesForBaseGroup(db, normalizedId, subgroupNames);
  }

  const parentRow = await db.get<{ groupId: string } | undefined>(
    "SELECT groupId FROM group_subgroups WHERE name = ? LIMIT 1",
    normalizedId
  );

  if (parentRow?.groupId) {
    return fetchEntriesForSubgroup(db, parentRow.groupId, normalizedId);
  }

  const rows = await db.all<ScheduleRow[]>(
    "SELECT * FROM schedule WHERE groupId = ?",
    normalizedId
  );
  return rows.map(mapScheduleRow);
}

async function fetchEntriesForBaseGroup(
  db: DbClient,
  baseGroupId: string,
  subgroupNames: string[]
): Promise<ScheduleEntry[]> {
  const baseRows = await db.all<ScheduleRow[]>(
    "SELECT * FROM schedule WHERE groupId = ?",
    baseGroupId
  );

  let subgroupRows: ScheduleRow[] = [];
  if (subgroupNames.length > 0) {
    const placeholders = subgroupNames.map(() => "?").join(", ");
    subgroupRows = await db.all<ScheduleRow[]>(
      `SELECT * FROM schedule WHERE groupId IN (${placeholders})`,
      ...subgroupNames
    );
  }

  const combined = [...baseRows, ...subgroupRows];
  return combined.map(mapScheduleRow);
}

async function fetchEntriesForSubgroup(
  db: DbClient,
  baseGroupId: string,
  subgroupName: string
): Promise<ScheduleEntry[]> {
  const baseRows = await db.all<ScheduleRow[]>(
    "SELECT * FROM schedule WHERE groupId = ?",
    baseGroupId
  );
  const subgroupRows = await db.all<ScheduleRow[]>(
    "SELECT * FROM schedule WHERE groupId = ?",
    subgroupName
  );

  const baseEntries = baseRows.map(mapScheduleRow);
  const filteredBase = filterEntriesForSubgroup(baseEntries, subgroupName);
  const subgroupEntries = subgroupRows.map(mapScheduleRow);

  return [...filteredBase, ...subgroupEntries];
}

function filterEntriesForSubgroup(entries: ScheduleEntry[], subgroupName: string): ScheduleEntry[] {
  const targetName = subgroupName.trim();
  if (targetName.length === 0) {
    return [];
  }

  return entries.reduce<ScheduleEntry[]>((acc, entry) => {
    if (entry.lessonType === "lecture") {
      const matchingLectureSubgroups = entry.subgroups && entry.subgroups.length > 0
        ? entry.subgroups
            .filter((subgroup) => subgroup.name === targetName)
            .map((subgroup) => ({ ...subgroup }))
        : undefined;

      acc.push({
        ...entry,
        subgroups: matchingLectureSubgroups && matchingLectureSubgroups.length > 0
          ? matchingLectureSubgroups
          : entry.subgroups
          ? entry.subgroups.map((subgroup) => ({ ...subgroup }))
          : entry.subgroups
      });
      return acc;
    }

    if (entry.subgroups && entry.subgroups.length > 0) {
      const matching = entry.subgroups.filter((subgroup) => subgroup.name === targetName);
      if (matching.length > 0) {
        acc.push({
          ...entry,
          subgroups: matching.map((subgroup) => ({ ...subgroup }))
        });
      }
    }

    return acc;
  }, []);
}

const MAX_EXPORT_GROUPS = 25;
const CELL_PADDING = 8;
const MIN_HEADER_ROW_HEIGHT = 28;
const MIN_BODY_ROW_HEIGHT = 32;

function extractGroupIds(value: string | string[] | undefined): string[] {
  const values = Array.isArray(value) ? value : value ? [value] : [];
  const flattened = values
    .flatMap((item) => item.split(","))
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  const unique = Array.from(new Set(flattened));
  return unique.slice(0, MAX_EXPORT_GROUPS);
}

function extractWeekVariants(value: string | string[] | undefined): WeekVariant[] {
  const values = Array.isArray(value) ? value : value ? [value] : [];
  const flattened = values
    .flatMap((item) => item.split(","))
    .map((item) => item.trim())
    .filter((item) => ALLOWED_WEEK_VARIANTS.has(item));
  const unique = Array.from(new Set(flattened)) as WeekVariant[];
  return unique.length > 0 ? unique : [...WEEK_VARIANTS];
}

function resolvePdfFileName(groups: SchedulePdfGroupData[], generatedAt: Date): string {
  const pad = (num: number) => num.toString().padStart(2, "0");
  const year = generatedAt.getFullYear();
  const month = pad(generatedAt.getMonth() + 1);
  const day = pad(generatedAt.getDate());
  const hour = pad(generatedAt.getHours());
  const minute = pad(generatedAt.getMinutes());
  const suffix = groups.length === 1 ? groups[0].groupId : `${groups.length}-groups`;
  return `rozklad-${suffix}-${year}${month}${day}-${hour}${minute}.pdf`;
}

function renderSchedulePdf(
  doc: PDFKit.PDFDocument,
  groups: SchedulePdfGroupData[],
  weekVariants: WeekVariant[],
  generatedAt: Date,
  createdBy?: string
): void {
  const metaParts = [`Створено: ${formatTimestamp(generatedAt)}`];
  if (createdBy) {
    metaParts.push(`Автор: ${createdBy}`);
  }

  doc.font("Helvetica-Bold").fontSize(18).fillColor("#111827").text("Витяг з розкладу");
  doc
    .font("Helvetica")
    .fontSize(10)
    .fillColor("#475569")
    .text(metaParts.join(" • "));
  doc.moveDown(0.8);

  groups.forEach((group) => {
    weekVariants.forEach((variant) => {
      renderScheduleSection(doc, group, variant);
    });
  });

  doc.moveDown(0.6);
  doc
    .font("Helvetica-Oblique")
    .fontSize(9)
    .fillColor("#64748b")
    .text("Документ сформовано автоматично за даними редактора розкладу.");
}

function renderScheduleSection(
  doc: PDFKit.PDFDocument,
  group: SchedulePdfGroupData,
  variant: WeekVariant
): void {
  const sectionTitle = group.groupName ? `${group.groupName} (${group.groupId})` : group.groupId;
  const variantLabel = WEEK_VARIANT_LABEL[variant];
  const columnWidths = computeColumnWidths(doc);
  const bottomLimit = doc.page.height - doc.page.margins.bottom;
  const matrix = buildScheduleMatrix(group.entries, variant);

  if (doc.y + 60 > bottomLimit) {
    doc.addPage({ layout: "landscape" });
  }

  doc.font("Helvetica-Bold").fontSize(14).fillColor("#111827").text(sectionTitle);
  doc.font("Helvetica").fontSize(10).fillColor("#475569").text(`Тиждень: ${variantLabel}`);
  doc.moveDown(0.3);

  if (!matrix.hasContent) {
    if (doc.y + 24 > bottomLimit) {
      doc.addPage({ layout: "landscape" });
      doc
        .font("Helvetica-Bold")
        .fontSize(14)
        .fillColor("#111827")
        .text(sectionTitle);
      doc.font("Helvetica").fontSize(10).fillColor("#475569").text(`Тиждень: ${variantLabel}`);
      doc.moveDown(0.3);
    }
    doc.font("Helvetica").fontSize(10).fillColor("#94a3b8").text("Для обраного тижня відсутні заняття.");
    doc.moveDown(0.8);
    return;
  }

  const headerHeight = computeRowHeight(doc, columnWidths, matrix.headers, true);
  if (doc.y + headerHeight > bottomLimit) {
    doc.addPage({ layout: "landscape" });
    doc.font("Helvetica-Bold").fontSize(14).fillColor("#111827").text(sectionTitle);
    doc.font("Helvetica").fontSize(10).fillColor("#475569").text(`Тиждень: ${variantLabel}`);
    doc.moveDown(0.3);
  }

  drawTableRow(doc, columnWidths, matrix.headers, headerHeight, true);

  for (const row of matrix.rows) {
    const rowHeight = computeRowHeight(doc, columnWidths, row, false);
    if (doc.y + rowHeight > bottomLimit) {
      doc.addPage({ layout: "landscape" });
      doc.font("Helvetica-Bold").fontSize(14).fillColor("#111827").text(sectionTitle);
      doc.font("Helvetica").fontSize(10).fillColor("#475569").text(`Тиждень: ${variantLabel}`);
      doc.moveDown(0.3);
      const repeatedHeaderHeight = computeRowHeight(doc, columnWidths, matrix.headers, true);
      drawTableRow(doc, columnWidths, matrix.headers, repeatedHeaderHeight, true);
    }
    drawTableRow(doc, columnWidths, row, rowHeight, false);
  }

  doc.moveDown(0.8);
}

function computeColumnWidths(doc: PDFKit.PDFDocument): number[] {
  const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const timeColumnWidth = 72;
  const dayColumnWidth = (contentWidth - timeColumnWidth) / DAY_LABELS.length;
  return [timeColumnWidth, ...DAY_LABELS.map(() => dayColumnWidth)];
}

function computeRowHeight(
  doc: PDFKit.PDFDocument,
  widths: number[],
  cells: string[],
  isHeader: boolean
): number {
  doc.font(isHeader ? "Helvetica-Bold" : "Helvetica").fontSize(isHeader ? 11 : 10);
  const heights = cells.map((cell, index) => {
    const text = cell ?? "";
    if (!text) {
      return 0;
    }
    const availableWidth = widths[index] - CELL_PADDING * 2;
    return doc.heightOfString(text, { width: availableWidth, align: "left" });
  });

  const intrinsicHeight = heights.length > 0 ? Math.max(...heights) : 0;
  const withPadding = intrinsicHeight + CELL_PADDING * 2;
  return Math.max(withPadding, isHeader ? MIN_HEADER_ROW_HEIGHT : MIN_BODY_ROW_HEIGHT);
}

function drawTableRow(
  doc: PDFKit.PDFDocument,
  widths: number[],
  cells: string[],
  rowHeight: number,
  isHeader: boolean
): void {
  const baseY = doc.y;
  let cursorX = doc.page.margins.left;

  doc.save();
  doc.lineWidth(0.5);

  for (let index = 0; index < cells.length; index += 1) {
    const width = widths[index];
    const text = cells[index] ?? "";

    doc.strokeColor("#cbd5e1");
    doc.fillColor(isHeader ? "#e2e8f0" : "#ffffff");
    doc.rect(cursorX, baseY, width, rowHeight).fillAndStroke();

    doc
      .fillColor("#1f2937")
      .font(isHeader ? "Helvetica-Bold" : "Helvetica")
      .fontSize(isHeader ? 11 : 10)
      .text(text, cursorX + CELL_PADDING, baseY + CELL_PADDING, {
        width: width - CELL_PADDING * 2,
        height: rowHeight - CELL_PADDING * 2
      });

    cursorX += width;
  }

  doc.restore();
  doc.y = baseY + rowHeight;
  doc.x = doc.page.margins.left;
}

function buildScheduleMatrix(
  entries: ScheduleEntry[],
  variant: WeekVariant
): { headers: string[]; rows: string[][]; hasContent: boolean } {
  const filtered = entries.filter((entry) => entry.weekType === variant);
  const headers = ["Час", ...DAY_LABELS];
  const rows = TIME_SLOTS.map((slot) => {
    const row: string[] = [slot];
    for (let dayIndex = 0; dayIndex < DAY_LABELS.length; dayIndex += 1) {
      const cellEntries = filtered.filter(
        (entry) => entry.dayOfWeek === dayIndex && entry.timeSlot === slot
      );
      row.push(buildCellValue(cellEntries));
    }
    return row;
  });

  const hasContent = rows.some((row) => row.slice(1).some((cell) => cell && cell.trim().length > 0));
  return { headers, rows, hasContent };
}

function formatTimestamp(value: Date): string {
  return value.toLocaleString("uk-UA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatTeacherLabel(teacherId?: string | null, teacherName?: string | null): string {
  if (!teacherId && !teacherName) {
    return "";
  }
  if (teacherName && teacherId) {
    return `${teacherName} (${teacherId})`;
  }
  return teacherName ?? teacherId ?? "";
}

function describeSubgroup(entry: ScheduleEntry, subgroup: ScheduleSubgroup): string {
  if (subgroup.isActive === false) {
    return "";
  }
  const labelPrefix = subgroup.name ? `${subgroup.name}: ` : "";
  const subject = subgroup.subject || entry.subject;
  const teacher = formatTeacherLabel(subgroup.teacherId, subgroup.teacherName);
  const classroom = subgroup.classroom || entry.classroom;
  const lessonType = subgroup.lessonType ? describeLessonType(subgroup.lessonType) : null;
  const parts = [
    lessonType ? `${subject} (${lessonType.toLowerCase()})` : subject,
    teacher,
    classroom ? `Ауд. ${classroom}` : ""
  ].filter((part) => part && part.trim().length > 0);

  if (parts.length === 0) {
    return "";
  }

  return `${labelPrefix}${parts.join(" — ")}`;
}

function describeLesson(entry: ScheduleEntry): string {
  const activeSubgroups = entry.subgroups?.filter((subgroup) => subgroup && subgroup.isActive !== false) ?? [];
  if (activeSubgroups.length > 0) {
    return activeSubgroups
      .map((subgroup) => describeSubgroup(entry, subgroup))
      .filter((line) => line.length > 0)
      .join("\n");
  }

  const teacher = formatTeacherLabel(entry.teacherId, entry.teacherName);
  const classroom = entry.classroom ? `Ауд. ${entry.classroom}` : "";
  const lessonType = entry.lessonType ? describeLessonType(entry.lessonType) : null;
  const baseSubject = lessonType ? `${entry.subject} (${lessonType.toLowerCase()})` : entry.subject;
  const streamLabel = entry.isStreamLecture ? "Потік" : "";
  const parts = [streamLabel, baseSubject, teacher, classroom]
    .filter((part) => part && part.trim().length > 0)
    .map((part) => part.trim());
  return parts.join("\n");
}

function describeLessonType(value: LessonType): string {
  return value === "lecture" ? "Лекція" : "Семінар";
}

function buildCellValue(entries: ScheduleEntry[]): string {
  if (entries.length === 0) {
    return "";
  }
  return entries.map(describeLesson).filter((value) => value.length > 0).join("\n\n");
}

function matchEntryForTeacher(entry: ScheduleEntry, teacherId: string): ScheduleEntry | null {
  const matchesBase = entry.teacherId === teacherId;
  const matchingSubgroups = entry.subgroups?.filter((subgroup) => subgroup.teacherId === teacherId);

  if (!matchesBase && (!matchingSubgroups || matchingSubgroups.length === 0)) {
    return null;
  }

  if (matchesBase) {
    if (matchingSubgroups && matchingSubgroups.length > 0) {
      return {
        ...entry,
        subgroups: matchingSubgroups
      };
    }
    const { subgroups: _ignored, ...rest } = entry;
    return {
      ...rest,
      subgroups: undefined
    };
  }

  return {
    ...entry,
    subgroups: matchingSubgroups && matchingSubgroups.length > 0 ? matchingSubgroups : undefined
  };
}

function ensureChangeStatus(value: string | undefined): ChangeRequestStatus | null {
  if (!value) {
    return null;
  }
  if (value === "pending" || value === "approved" || value === "rejected") {
    return value;
  }
  return null;
}

function isTeacherLinkedToEntry(
  entry: ScheduleEntry,
  teacherId: string,
  subgroupName?: string
): boolean {
  if (entry.teacherId === teacherId) {
    if (!subgroupName) {
      return true;
    }
    const subgroup = entry.subgroups?.find((item) => item.name === subgroupName);
    return !!subgroup && subgroup.teacherId === teacherId;
  }

  const matchingSubgroup = entry.subgroups?.find((item) => item.teacherId === teacherId);
  if (!matchingSubgroup) {
    return false;
  }

  if (!subgroupName) {
    return true;
  }

  return matchingSubgroup.name === subgroupName;
}

function parseChangeRequestChanges(
  body: CreateChangeRequestBody,
  entry: ScheduleEntry,
  targetSubgroup?: ScheduleSubgroup
): ScheduleChangeDiff | null {
  const diff: ScheduleChangeDiff = {};
  let hasChanges = false;

  const nested =
    body.changes && typeof body.changes === "object"
      ? (body.changes as Record<string, unknown>)
      : undefined;

  const classroomSource = nested?.classroom ?? body.classroom;
  if (classroomSource !== undefined) {
    const classroom = ensureString(classroomSource);
    const currentClassroom = targetSubgroup ? targetSubgroup.classroom : entry.classroom;
    if (classroom && classroom !== currentClassroom) {
      diff.classroom = classroom;
      hasChanges = true;
    }
  }

  const daySource = nested?.dayOfWeek ?? body.dayOfWeek;
  const rawDay =
    typeof daySource === "number"
      ? daySource
      : typeof daySource === "string"
      ? Number(daySource)
      : undefined;
  if (rawDay !== undefined && Number.isInteger(rawDay) && rawDay >= 0 && rawDay <= 6) {
    if (rawDay !== entry.dayOfWeek) {
      diff.dayOfWeek = rawDay;
      hasChanges = true;
    }
  }

  const timeSlotSource = nested?.timeSlot ?? body.timeSlot;
  const rawTimeSlot =
    typeof timeSlotSource === "string" ? timeSlotSource.trim() : undefined;
  if (rawTimeSlot && ALLOWED_TIME_SLOTS.has(rawTimeSlot)) {
    if (rawTimeSlot !== entry.timeSlot) {
      diff.timeSlot = rawTimeSlot as ScheduleEntry["timeSlot"];
      hasChanges = true;
    }
  }

  const weekTypeSource = nested?.weekType ?? body.weekType;
  const rawWeekType =
    typeof weekTypeSource === "string" ? weekTypeSource.trim() : undefined;
  if (rawWeekType && ALLOWED_WEEK_VARIANTS.has(rawWeekType)) {
    if (rawWeekType !== entry.weekType) {
      diff.weekType = rawWeekType as ScheduleEntry["weekType"];
      hasChanges = true;
    }
  }

  const lessonTypeSource = nested?.lessonType ?? body.lessonType;
  if (lessonTypeSource !== undefined) {
    const lessonType = ensureLessonType(lessonTypeSource);
    const currentLessonType = targetSubgroup ? targetSubgroup.lessonType : entry.lessonType;
    if (lessonType && lessonType !== currentLessonType) {
      diff.lessonType = lessonType;
      hasChanges = true;
    }
  }

  return hasChanges ? diff : null;
}

function normalizeChangeDiff(raw: unknown): ScheduleChangeDiff {
  if (!raw || typeof raw !== "object") {
    return {};
  }

  const diff: ScheduleChangeDiff = {};
  const record = raw as Record<string, unknown>;

  const classroom = ensureString(record.classroom);
  if (classroom) {
    diff.classroom = classroom;
  }

  if (typeof record.dayOfWeek === "number") {
    diff.dayOfWeek = record.dayOfWeek;
  }

  if (typeof record.timeSlot === "string" && ALLOWED_TIME_SLOTS.has(record.timeSlot)) {
    diff.timeSlot = record.timeSlot as ScheduleEntry["timeSlot"];
  }

  if (typeof record.weekType === "string" && ALLOWED_WEEK_VARIANTS.has(record.weekType)) {
    diff.weekType = record.weekType as ScheduleEntry["weekType"];
  }

  if (typeof record.lessonType === "string") {
    const lessonType = ensureLessonType(record.lessonType);
    if (lessonType) {
      diff.lessonType = lessonType;
    }
  }

  return diff;
}

function parseStoredChangePayload(text: string): ScheduleChangeDiff {
  try {
    const parsed = JSON.parse(text) as unknown;
    // support envelope format { changes: { ... }, remove: bool, allowClassroomOverlap: bool }
    if (parsed && typeof parsed === "object" && (parsed as any).changes && typeof (parsed as any).changes === "object") {
      return normalizeChangeDiff((parsed as any).changes);
    }
    return normalizeChangeDiff(parsed);
  } catch (error) {
    console.warn("Failed to parse stored change payload", error);
    return {};
  }
}

function applyChangesToEntry(
  entry: ScheduleEntry,
  changes: ScheduleChangeDiff,
  subgroupName?: string
): ScheduleEntry {
  const updated: ScheduleEntry = {
    ...entry,
    dayOfWeek: changes.dayOfWeek ?? entry.dayOfWeek,
    timeSlot: (changes.timeSlot ?? entry.timeSlot) as ScheduleEntry["timeSlot"],
    weekType: (changes.weekType ?? entry.weekType) as ScheduleEntry["weekType"],
    classroom: entry.classroom,
    lessonType: entry.lessonType,
    subgroups: entry.subgroups ? entry.subgroups.map((item) => ({ ...item })) : entry.subgroups
  };

  if (!subgroupName) {
    if (changes.classroom !== undefined) {
      updated.classroom = changes.classroom;
    }
    if (changes.lessonType !== undefined) {
      updated.lessonType = changes.lessonType;
    }
  }

  if (subgroupName && updated.subgroups) {
    const index = updated.subgroups.findIndex((item) => item.name === subgroupName);
    if (index >= 0) {
      const subgroup = { ...updated.subgroups[index] };
      if (changes.classroom !== undefined) {
        subgroup.classroom = changes.classroom;
      }
      if (changes.lessonType !== undefined) {
        subgroup.lessonType = changes.lessonType;
      }
      updated.subgroups[index] = subgroup;
    }
  }

  return updated;
}

async function fetchScheduleEntry(db: DbClient, scheduleId: number): Promise<ScheduleEntry | null> {
  const row = await db.get<ScheduleRow | undefined>("SELECT * FROM schedule WHERE id = ?", scheduleId);
  if (!row) {
    return null;
  }
  return mapScheduleRow(row);
}

function parseScheduleEntrySnapshot(text: string, fallbackId: number): ScheduleEntry {
  try {
    const parsed = JSON.parse(text) as Partial<ScheduleEntry>;
    return {
      id: typeof parsed.id === "number" ? parsed.id : fallbackId,
      groupId: typeof parsed.groupId === "string" ? parsed.groupId : "",
      subject: typeof parsed.subject === "string" ? parsed.subject : "",
      teacherId: typeof parsed.teacherId === "string" ? parsed.teacherId : "",
      classroom: typeof parsed.classroom === "string" ? parsed.classroom : "",
      dayOfWeek: typeof parsed.dayOfWeek === "number" ? parsed.dayOfWeek : 0,
      timeSlot: (typeof parsed.timeSlot === "string" ? parsed.timeSlot : TIME_SLOTS[0]) as ScheduleEntry["timeSlot"],
      weekType: (typeof parsed.weekType === "string" ? parsed.weekType : WEEK_VARIANTS[0]) as ScheduleEntry["weekType"],
      lessonType: ensureLessonType(parsed.lessonType) ?? "lecture",
      subgroups: Array.isArray(parsed.subgroups) ? (parsed.subgroups as ScheduleSubgroup[]) : undefined
    };
  } catch (error) {
    console.warn("Failed to parse change request snapshot", error);
    return {
      id: fallbackId,
      groupId: "",
      subject: "",
      teacherId: "",
      classroom: "",
      dayOfWeek: 0,
      timeSlot: TIME_SLOTS[0],
      weekType: WEEK_VARIANTS[0],
      lessonType: "lecture",
      subgroups: undefined
    };
  }
}

function mapChangeRequestRow(
  row: ChangeRequestRow,
  currentEntry?: ScheduleEntry | null
): ScheduleChangeRequest {
  const status = ensureChangeStatus(row.status) ?? "pending";
  const changes = parseStoredChangePayload(row.payload);
  const originalEntry = parseScheduleEntrySnapshot(row.originalEntry, row.scheduleId);
  // envelope may contain flags
  const envelope: any = (() => {
    try {
      return JSON.parse(row.payload);
    } catch (e) {
      return { changes };
    }
  })();

  return {
    id: row.id,
    scheduleId: row.scheduleId,
    teacherId: row.teacherId,
    status,
    note: row.note,
    changes: envelope.changes ?? changes,
    subgroupName: row.subgroupName ?? undefined,
    stream: row.stream ?? undefined,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
    resolvedBy: row.resolvedBy,
    resolutionNote: row.resolutionNote,
    originalEntry,
    currentEntry: currentEntry ?? undefined,
    // interpret envelope flags
    removalRequested: Boolean(envelope.remove),
    allowClassroomOverlap: Boolean(envelope.allowClassroomOverlap)
  } as unknown as ScheduleChangeRequest & { removalRequested?: boolean; allowClassroomOverlap?: boolean };
}

type TeacherNameRow = {
  username: string;
  fullName: string | null;
};

async function decorateScheduleEntries(
  db: DbClient,
  entries: ScheduleEntry[]
): Promise<ScheduleEntry[]> {
  if (entries.length === 0) {
    return [];
  }

  const teacherIds = new Set<string>();
  entries.forEach((entry) => collectTeacherIdsFromEntry(entry, teacherIds));

  const teacherMap = await fetchTeacherNameMap(db, teacherIds);
  return entries.map((entry) => applyTeacherNames(entry, teacherMap));
}

async function decorateChangeRequests(
  db: DbClient,
  requests: ScheduleChangeRequest[]
): Promise<ScheduleChangeRequest[]> {
  if (requests.length === 0) {
    return [];
  }

  const teacherIds = new Set<string>();
  requests.forEach((request) => {
    if (request.teacherId) {
      teacherIds.add(request.teacherId);
    }
    collectTeacherIdsFromEntry(request.originalEntry, teacherIds);
    if (request.currentEntry) {
      collectTeacherIdsFromEntry(request.currentEntry, teacherIds);
    }
  });

  const teacherMap = await fetchTeacherNameMap(db, teacherIds);
  return requests.map((request) => {
    const currentEntry = request.currentEntry
      ? applyTeacherNames(request.currentEntry, teacherMap)
      : request.currentEntry === null
      ? null
      : undefined;
    return {
      ...request,
      teacherName: teacherMap.get(request.teacherId) ?? null,
      originalEntry: applyTeacherNames(request.originalEntry, teacherMap),
      currentEntry
    };
  });
}

function collectTeacherIdsFromEntry(entry: ScheduleEntry | ScheduleBody, target: Set<string>) {
  if (entry.teacherId) {
    target.add(entry.teacherId);
  }
  if (Array.isArray(entry.subgroups)) {
    entry.subgroups.forEach((subgroup) => {
      if (subgroup.teacherId) {
        target.add(subgroup.teacherId);
      }
    });
  }
}

function applyTeacherNames(
  entry: ScheduleEntry,
  teacherMap: Map<string, string | null>
): ScheduleEntry {
  const teacherName = teacherMap.get(entry.teacherId) ?? null;
  let subgroups: ScheduleSubgroup[] | null | undefined;

  if (Array.isArray(entry.subgroups)) {
    subgroups = entry.subgroups.map((subgroup) => ({
      ...subgroup,
      teacherName: teacherMap.get(subgroup.teacherId) ?? null
    }));
  } else if (entry.subgroups === null) {
    subgroups = null;
  } else {
    subgroups = undefined;
  }

  return {
    ...entry,
    teacherName,
    subgroups
  };
}

async function fetchTeacherNameMap(
  db: DbClient,
  teacherIds: Set<string>
): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  const unique = Array.from(teacherIds).filter((id) => id && id.trim().length > 0);
  if (unique.length === 0) {
    return map;
  }

  // limit number of ids used in IN(...) to prevent extremely long queries
  const safeIds = unique.slice(0, 200);
  const placeholders = safeIds.map(() => "?").join(", ");
  const rows = await db.all<TeacherNameRow[]>(
    `SELECT username, fullName FROM users WHERE username IN (${placeholders})`,
    ...safeIds
  );

  unique.forEach((username) => map.set(username, null));
  rows.forEach((row) => {
    map.set(row.username, row.fullName ?? null);
  });

  return map;
}

async function determineTeacherSuggestion(
  db: DbClient,
  groupId: string,
  subject: string
): Promise<TeacherSuggestion | null> {
  const normalizedSubject = subject.trim().toLowerCase();
  if (!normalizedSubject) {
    return null;
  }

  const rows = await db.all<ScheduleRow[]>(
    "SELECT * FROM schedule WHERE groupId = ?",
    groupId
  );

  if (rows.length === 0) {
    return null;
  }

  const entries = rows.map(mapScheduleRow);
  const counts = new Map<string, number>();

  const addOccurrence = (teacherId: string | undefined | null) => {
    if (!teacherId) {
      return;
    }
    counts.set(teacherId, (counts.get(teacherId) ?? 0) + 1);
  };

  entries.forEach((entry) => {
    const primarySubject = (entry.subject ?? "").trim().toLowerCase();
    if (primarySubject === normalizedSubject) {
      addOccurrence(entry.teacherId);
    }

    if (Array.isArray(entry.subgroups)) {
      entry.subgroups.forEach((subgroup) => {
        const subgroupSubject = (subgroup.subject ?? "").trim().toLowerCase();
        if (subgroupSubject === normalizedSubject) {
          addOccurrence(subgroup.teacherId);
        }
      });
    }
  });

  if (counts.size === 0) {
    return null;
  }

  const [teacherId, occurrences] = Array.from(counts.entries()).sort(
    (a, b) => b[1] - a[1]
  )[0];

  const teacherRow = await db.get<TeacherNameRow | undefined>(
    "SELECT username, fullName FROM users WHERE username = ?",
    teacherId
  );

  return {
    teacherId,
    teacherName: teacherRow?.fullName ?? null,
    occurrences
  } satisfies TeacherSuggestion;
}

async function determineEntrySuggestion(
  db: DbClient,
  params: EntrySuggestionParams
): Promise<ScheduleEntry | null> {
  const { groupId, dayOfWeek, timeSlot, weekType } = params;

  const decorate = async (row: ScheduleRow | undefined | null) => {
    if (!row) {
      return null;
    }
    const [entry] = await decorateScheduleEntries(db, [mapScheduleRow(row)]);
    return entry ?? null;
  };

  if (weekType) {
    const sameWeek = await db.get<ScheduleRow | undefined>(
      `SELECT * FROM schedule WHERE groupId = ? AND dayOfWeek = ? AND timeSlot = ? AND weekType = ? ORDER BY id DESC LIMIT 1`,
      groupId,
      dayOfWeek,
      timeSlot,
      weekType
    );
    if (sameWeek) {
      return decorate(sameWeek);
    }

    const altWeek = await db.get<ScheduleRow | undefined>(
      `SELECT * FROM schedule WHERE groupId = ? AND dayOfWeek = ? AND timeSlot = ? AND weekType <> ? ORDER BY id DESC LIMIT 1`,
      groupId,
      dayOfWeek,
      timeSlot,
      weekType
    );
    if (altWeek) {
      return decorate(altWeek);
    }
  }

  const anyWeek = await db.get<ScheduleRow | undefined>(
    `SELECT * FROM schedule WHERE groupId = ? AND dayOfWeek = ? AND timeSlot = ? ORDER BY id DESC LIMIT 1`,
    groupId,
    dayOfWeek,
    timeSlot
  );
  if (anyWeek) {
    return decorate(anyWeek);
  }

  const fallback = await db.get<ScheduleRow | undefined>(
    `SELECT * FROM schedule WHERE groupId = ? ORDER BY id DESC LIMIT 1`,
    groupId
  );
  return decorate(fallback ?? undefined);
}

type EntryLike = ScheduleEntry | ScheduleBody;

type ScheduleConflict = {
  type: "teacher" | "classroom";
  teacherId: string;
  teacherName: string | null;
  existingClassroom: string;
  candidateClassroom: string;
  dayOfWeek: number;
  timeSlot: TimeSlot;
  weekType: WeekVariant;
  entryId: number;
  entryGroupId: string;
  entrySubject: string;
  subgroupName?: string;
};

type Assignment = {
  teacherId: string;
  classroom: string;
  subgroupName?: string;
};

type TeacherSuggestion = {
  teacherId: string;
  teacherName: string | null;
  occurrences: number;
};

interface EntrySuggestionParams {
  groupId: string;
  dayOfWeek: number;
  timeSlot: TimeSlot;
  weekType?: WeekVariant;
}

function collectAssignments(entry: EntryLike): Assignment[] {
  const assignments: Assignment[] = [];

  assignments.push({
    teacherId: entry.teacherId,
    classroom: entry.classroom
  });

  if (Array.isArray(entry.subgroups)) {
    entry.subgroups.forEach((subgroup) => {
      assignments.push({
        teacherId: subgroup.teacherId,
        classroom: subgroup.classroom,
        subgroupName: subgroup.name
      });
    });
  }

  return assignments;
}

function dedupeConflicts(conflicts: ScheduleConflict[]): ScheduleConflict[] {
  const map = new Map<string, ScheduleConflict>();
  conflicts.forEach((conflict) => {
    const key = [
      conflict.type,
      conflict.teacherId,
      conflict.existingClassroom,
      conflict.candidateClassroom,
      conflict.entryId,
      conflict.subgroupName ?? ""
    ].join("|");
    if (!map.has(key)) {
      map.set(key, conflict);
    }
  });
  return Array.from(map.values());
}

async function findScheduleConflicts(
  db: DbClient,
  candidate: EntryLike,
  skipId?: number,
  candidateStream?: string | undefined,
  allowClassroomOverlap?: boolean
): Promise<ScheduleConflict[]> {
  const rows = await db.all<ScheduleRow[]>(
    `SELECT * FROM schedule WHERE dayOfWeek = ? AND timeSlot = ? AND weekType = ?${
      typeof skipId === "number" ? " AND id <> ?" : ""
    }`,
    candidate.dayOfWeek,
    candidate.timeSlot,
    candidate.weekType,
    ...(typeof skipId === "number" ? [skipId] : [])
  );

  if (rows.length === 0) {
    return [];
  }

  const existingEntries = rows.map(mapScheduleRow);
  const teacherIds = new Set<string>();
  collectTeacherIdsFromEntry(candidate, teacherIds);
  existingEntries.forEach((entry) => collectTeacherIdsFromEntry(entry, teacherIds));
  const teacherMap = await fetchTeacherNameMap(db, teacherIds);

  const candidateAssignments = collectAssignments(candidate).map((assignment) => ({
    ...assignment,
    teacherName: teacherMap.get(assignment.teacherId) ?? null
  }));

  const conflicts: ScheduleConflict[] = [];

  existingEntries.forEach((entry) => {
    // derive a stream identifier from groupId suffix (heuristic)
    const parts = entry.groupId ? entry.groupId.split(/[-_]/) : [];
    const existingStream = parts.length > 0 ? parts[parts.length - 1] : null;

    // if both candidate and existing have streams and they differ, skip this existing entry
    if (candidateStream && existingStream && candidateStream !== existingStream) {
      return;
    }
    const existingAssignments = collectAssignments(entry).map((assignment) => ({
      ...assignment,
      teacherName: teacherMap.get(assignment.teacherId) ?? null
    }));

    existingAssignments.forEach((existingAssignment) => {
      candidateAssignments.forEach((candidateAssignment) => {
        // classroom & teacher overlap logic
        const candidateIsStream = Boolean((candidate as any).isStreamLecture);
        const existingIsStream = Boolean((entry as any).isStreamLecture);
        const sameTeacher = existingAssignment.teacherId === candidateAssignment.teacherId;
        const sameSubject = (entry.subject === (candidate as any).subject) || false;

        const sameClassroom = existingAssignment.classroom === candidateAssignment.classroom;
        const allowOverlapForStream =
          candidateIsStream &&
          existingIsStream &&
          sameTeacher &&
          sameSubject &&
          sameClassroom;

        // teacher conflict: normally if same teacher -> conflict, but allow overlap for stream lectures with same teacher+subject
        if (sameTeacher && !allowOverlapForStream) {
          conflicts.push({
            type: "teacher",
            teacherId: candidateAssignment.teacherId,
            teacherName:
              candidateAssignment.teacherName ?? existingAssignment.teacherName ?? null,
            existingClassroom: existingAssignment.classroom,
            candidateClassroom: candidateAssignment.classroom,
            dayOfWeek: candidate.dayOfWeek,
            timeSlot: candidate.timeSlot,
            weekType: candidate.weekType,
            entryId: entry.id ?? 0,
            entryGroupId: entry.groupId,
            entrySubject: entry.subject,
            subgroupName: existingAssignment.subgroupName
          });
        }

        // classroom conflict: allow overlap in case of stream lectures when same teacher AND same subject
  if (!allowClassroomOverlap && !allowOverlapForStream && sameClassroom) {
          conflicts.push({
            type: "classroom",
            teacherId: existingAssignment.teacherId,
            teacherName: existingAssignment.teacherName ?? null,
            existingClassroom: existingAssignment.classroom,
            candidateClassroom: candidateAssignment.classroom,
            dayOfWeek: candidate.dayOfWeek,
            timeSlot: candidate.timeSlot,
            weekType: candidate.weekType,
            entryId: entry.id ?? 0,
            entryGroupId: entry.groupId,
            entrySubject: entry.subject,
            subgroupName: existingAssignment.subgroupName
          });
        }
      });
    });
  });

  return dedupeConflicts(conflicts);
}

export default router;
