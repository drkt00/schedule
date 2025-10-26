import { Response, Router } from "express";
import { ParsedQs } from "qs";
import { getDb } from "../db.js";
import { authenticateToken, requireDeanOrAdmin, requireTeacherRole } from "../middleware/auth.js";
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

interface ScheduleImportGroupRequestBody {
  sourceGroupId?: unknown;
  targetGroupId?: unknown;
  clearExisting?: unknown;
  entries?: unknown;
}

interface ScheduleImportRequestBody {
  groups?: ScheduleImportGroupRequestBody[];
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

const router = Router();

router.use(authenticateToken);

class ScheduleImportError extends Error {
  status: number;
  details?: Record<string, unknown> | undefined;

  constructor(status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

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

      await db.run("DELETE FROM schedule WHERE id = ?", id);

      await recordAuditLog(db, req.user, "delete", "schedule", id, mapScheduleRow(existing));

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
          `INSERT INTO schedule (groupId, subject, teacherId, classroom, dayOfWeek, timeSlot, weekType, lessonType, subgroups, isStreamLecture)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          entry.groupId,
          entry.subject,
          entry.teacherId,
          entry.classroom,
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
  "/import",
  requireDeanOrAdmin,
  async (
    req: AuthenticatedRequest<ScheduleImportRequestBody>,
    res: Response
  ) => {
    const groupsPayload = Array.isArray(req.body?.groups) ? req.body.groups : null;
    if (!groupsPayload || groupsPayload.length === 0) {
      return res.status(400).json({ message: "Не вказано дані для імпорту" });
    }

    const db = await getDb();
    const insertedEntries: ScheduleEntry[] = [];
    const clearedGroups = new Set<string>();

    await db.run("BEGIN");
    try {
      for (const groupPayload of groupsPayload) {
        const targetGroupId = ensureString(groupPayload?.targetGroupId);
        if (!targetGroupId) {
          throw new ScheduleImportError(400, "Некоректна група призначення", {
            group: groupPayload?.targetGroupId ?? null
          });
        }

        const entriesPayload = Array.isArray(groupPayload?.entries) ? groupPayload.entries : [];
        if (entriesPayload.length === 0) {
          continue;
        }

        const clearExisting = Boolean(groupPayload?.clearExisting);
        if (clearExisting) {
          await db.run("DELETE FROM schedule WHERE groupId = ?", targetGroupId);
          clearedGroups.add(targetGroupId);
        }

        for (let index = 0; index < entriesPayload.length; index += 1) {
          const rawEntry = entriesPayload[index];
          if (!rawEntry || typeof rawEntry !== "object") {
            throw new ScheduleImportError(400, "Некоректні дані заняття", {
              group: targetGroupId,
              index
            });
          }

          const candidate = {
            ...(rawEntry as Record<string, unknown>),
            groupId: targetGroupId
          } satisfies Record<string, unknown>;
          delete (candidate as Record<string, unknown>).id;

          const normalized = await normalizeScheduleBody(db, candidate as Partial<ScheduleBody>);
          if (!normalized) {
            throw new ScheduleImportError(400, "Не вдалося опрацювати заняття для імпорту", {
              group: targetGroupId,
              index
            });
          }

          const conflicts = await findScheduleConflicts(db, normalized);
          if (conflicts.length > 0) {
            throw new ScheduleImportError(409, "Конфлікт розкладу під час імпорту", {
              group: targetGroupId,
              index,
              conflicts
            });
          }

          await ensureSubjectsForEntry(db, normalized);

          const result = await db.run(
            `INSERT INTO schedule (groupId, subject, teacherId, classroom, dayOfWeek, timeSlot, weekType, lessonType, subgroups, isStreamLecture)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            normalized.groupId,
            normalized.subject,
            normalized.teacherId,
            normalized.classroom,
            normalized.dayOfWeek,
            normalized.timeSlot,
            normalized.weekType,
            normalized.lessonType,
            serializeSubgroups(normalized.subgroups),
            normalized.isStreamLecture ? 1 : 0
          );

          const [decorated] = await decorateScheduleEntries(db, [
            { ...normalized, id: result.lastID }
          ]);
          if (decorated) {
            insertedEntries.push(decorated);
          }

          await recordAuditLog(db, req.user, "import", "schedule", result.lastID, {
            groupId: normalized.groupId,
            subject: normalized.subject,
            dayOfWeek: normalized.dayOfWeek,
            timeSlot: normalized.timeSlot,
            weekType: normalized.weekType,
            sourceGroupId: ensureString(groupPayload?.sourceGroupId) ?? null
          });
        }
      }

      await db.run("COMMIT");
      return res.status(201).json({
        inserted: insertedEntries.length,
        clearedGroups: Array.from(clearedGroups),
        entries: insertedEntries
      });
    } catch (error) {
      await db.run("ROLLBACK");
      if (error instanceof ScheduleImportError) {
        return res.status(error.status).json({
          message: error.message,
          details: error.details ?? null
        });
      }
      console.error("Schedule import error", error);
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
            `INSERT INTO schedule (groupId, subject, teacherId, classroom, dayOfWeek, timeSlot, weekType, lessonType, subgroups, isStreamLecture)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            candidate.groupId,
            candidate.subject,
            candidate.teacherId,
            candidate.classroom,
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
      const entry = await normalizeScheduleBody(db, req.body);

      if (!entry) {
        return res.status(400).json({ message: "Invalid schedule entry" });
      }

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
          `UPDATE schedule SET groupId = ?, subject = ?, teacherId = ?, classroom = ?, dayOfWeek = ?, timeSlot = ?, weekType = ?, lessonType = ?, subgroups = ?, isStreamLecture = ?
           WHERE id = ?`,
          entry.groupId,
          entry.subject,
          entry.teacherId,
          entry.classroom,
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

const ALLOWED_TIME_SLOTS = new Set<string>(TIME_SLOTS);
const ALLOWED_WEEK_VARIANTS = new Set<string>(WEEK_VARIANTS);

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
      `UPDATE schedule SET subject = ?, teacherId = ?, classroom = ?, lessonType = ?, subgroups = ? WHERE id = ?`,
      baseEntry.subject,
      baseEntry.teacherId,
      baseEntry.classroom,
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

  return {
    groupId,
    subject,
    teacherId,
    classroom,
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
