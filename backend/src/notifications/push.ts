import webPush, { type PushSubscription } from "web-push";
import { getDb } from "../db.js";
import type { ScheduleEntry, WeekVariant } from "../types.js";

const PUBLIC_KEY = process.env.WEB_PUSH_PUBLIC_KEY ?? "";
const PRIVATE_KEY = process.env.WEB_PUSH_PRIVATE_KEY ?? "";
const SUBJECT = process.env.WEB_PUSH_SUBJECT ?? "mailto:admin@example.com";

const PUSH_ENABLED = Boolean(PUBLIC_KEY && PRIVATE_KEY);

if (PUSH_ENABLED) {
  try {
    webPush.setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);
  } catch (error) {
    console.error("Failed to initialise web-push", error);
  }
}

const DAY_LABELS = [
  "Понеділок",
  "Вівторок",
  "Середа",
  "Четвер",
  "П'ятниця",
  "Субота",
  "Неділя"
];

const WEEK_VARIANT_LABEL: Record<WeekVariant, string> = {
  variant1: "1-й варіант",
  variant2: "2-й варіант"
};

export const isPushConfigured = () => PUSH_ENABLED;

export const getVapidPublicKey = () => (PUSH_ENABLED ? PUBLIC_KEY : null);

type ScopeRole = "student" | "teacher";

interface SubscriptionUpsert {
  userId: number;
  endpoint: string;
  subscription: PushSubscription;
  scopeRole: ScopeRole;
  groupId?: string | null;
  teacherId?: string | null;
}

export async function savePushSubscription(params: SubscriptionUpsert) {
  if (!PUSH_ENABLED) {
    throw new Error("Push notifications are not configured");
  }

  const { userId, endpoint, subscription, scopeRole } = params;
  const groupId = params.groupId?.trim() || null;
  const teacherId = params.teacherId?.trim() || null;

  const db = await getDb();
  await db.run(
    `INSERT INTO push_subscriptions (userId, endpoint, subscription, scopeRole, groupId, teacherId)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       userId = excluded.userId,
       subscription = excluded.subscription,
       scopeRole = excluded.scopeRole,
       groupId = excluded.groupId,
       teacherId = excluded.teacherId,
       updatedAt = CURRENT_TIMESTAMP` as const,
    userId,
    endpoint,
    JSON.stringify(subscription),
    scopeRole,
    groupId,
    teacherId
  );
}

export async function removePushSubscription(endpoint: string, userId?: number) {
  const db = await getDb();
  if (userId) {
    await db.run(`DELETE FROM push_subscriptions WHERE endpoint = ? AND userId = ?`, endpoint, userId);
  } else {
    await db.run(`DELETE FROM push_subscriptions WHERE endpoint = ?`, endpoint);
  }
}

interface SubscriptionRow {
  id: number;
  endpoint: string;
  subscription: string;
  scopeRole: ScopeRole;
  groupId: string | null;
  teacherId: string | null;
}

interface ScheduleChangePayload {
  type: "created" | "updated" | "deleted";
  entry: ScheduleEntry;
  previousEntry?: ScheduleEntry | null;
  actor?: string | null;
}

interface BulkGroupUpdatePayload {
  groupId: string;
  reason?: string;
  actor?: string | null;
}

export async function notifyScheduleChange(payload: ScheduleChangePayload) {
  if (!PUSH_ENABLED) {
    return;
  }

  const targets = resolveTargets(payload.entry, payload.previousEntry);
  if (targets.groupIds.length === 0 && targets.teacherIds.length === 0) {
    return;
  }

  const db = await getDb();
  const rows = await fetchTargetSubscriptions(db, targets.groupIds, targets.teacherIds);
  await deliverNotifications(rows, (row) => buildScheduleChangeMessage(row.scopeRole, payload));
}

export async function notifyGroupScheduleRefresh(payload: BulkGroupUpdatePayload) {
  if (!PUSH_ENABLED) {
    return;
  }

  const db = await getDb();
  const rows = await fetchTargetSubscriptions(db, [payload.groupId], []);
  if (rows.length === 0) {
    return;
  }

  const reason = payload.reason ?? "Розклад оновлено";
  await deliverNotifications(rows.filter((row) => row.scopeRole === "student"), () => ({
    title: `Оновлення розкладу групи ${payload.groupId}`,
    body: reason,
    data: {
      url: "/student",
      groupId: payload.groupId,
      type: "bulk"
    }
  }));
}

function resolveTargets(entry: ScheduleEntry, previous?: ScheduleEntry | null) {
  const groupIds = new Set<string>();
  const teacherIds = new Set<string>();

  if (entry.groupId) {
    groupIds.add(entry.groupId);
  }
  if (previous?.groupId) {
    groupIds.add(previous.groupId);
  }

  if (entry.teacherId) {
    teacherIds.add(entry.teacherId);
  }
  if (previous?.teacherId) {
    teacherIds.add(previous.teacherId);
  }

  return {
    groupIds: Array.from(groupIds).filter(Boolean),
    teacherIds: Array.from(teacherIds).filter(Boolean)
  } satisfies { groupIds: string[]; teacherIds: string[] };
}

async function fetchTargetSubscriptions(
  db: Awaited<ReturnType<typeof getDb>>,
  groupIds: string[],
  teacherIds: string[]
) {
  const conditions: string[] = [];
  const params: string[] = [];

  if (groupIds.length > 0) {
    const placeholders = groupIds.map(() => "?").join(", ");
    conditions.push(`(groupId IS NOT NULL AND groupId IN (${placeholders}))`);
    params.push(...groupIds);
  }

  if (teacherIds.length > 0) {
    const placeholders = teacherIds.map(() => "?").join(", ");
    conditions.push(`(teacherId IS NOT NULL AND teacherId IN (${placeholders}))`);
    params.push(...teacherIds);
  }

  if (conditions.length === 0) {
    return [] as SubscriptionRow[];
  }

  const query = `SELECT id, endpoint, subscription, scopeRole, groupId, teacherId
    FROM push_subscriptions
    WHERE ${conditions.join(" OR ")}`;

  return db.all<SubscriptionRow[]>(query, ...params);
}

interface NotificationMessage {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  tag?: string;
}

async function deliverNotifications(
  rows: SubscriptionRow[],
  messageBuilder: (row: SubscriptionRow) => NotificationMessage
) {
  if (rows.length === 0) {
    return;
  }

  await Promise.allSettled(
    rows.map(async (row) => {
      try {
        const subscription = JSON.parse(row.subscription) as PushSubscription;
        const payload = messageBuilder(row);
        await webPush.sendNotification(subscription, JSON.stringify(payload));
      } catch (error) {
        const statusCode = (error as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await removePushSubscription(row.endpoint);
          return;
        }
        console.error("Failed to send push notification", error);
      }
    })
  );
}

function buildScheduleChangeMessage(scopeRole: ScopeRole, payload: ScheduleChangePayload): NotificationMessage {
  const { entry, type } = payload;
  const weekLabel = entry.weekType ? WEEK_VARIANT_LABEL[entry.weekType] ?? entry.weekType : "";
  const dayLabel = resolveDayLabel(entry.dayOfWeek);
  const actionLabel = resolveActionLabel(type);
  const location = [dayLabel, entry.timeSlot, weekLabel].filter(Boolean).join(" • ");

  if (scopeRole === "teacher") {
    return {
      title: "Ваш розклад оновлено",
      body: `${actionLabel}: ${entry.subject} (${location})`,
      data: {
        url: "/teacher",
        changeType: type,
        scheduleId: entry.id ?? null
      }
    };
  }

  return {
    title: `Оновлення розкладу групи ${entry.groupId ?? ""}`.trim(),
    body: `${actionLabel}: ${entry.subject} (${location})`,
    data: {
      url: "/student",
      changeType: type,
      groupId: entry.groupId ?? null
    }
  };
}

function resolveActionLabel(type: "created" | "updated" | "deleted") {
  switch (type) {
    case "created":
      return "Додане заняття";
    case "updated":
      return "Оновлене заняття";
    case "deleted":
      return "Скасоване заняття";
    default:
      return "Зміни у розкладі";
  }
}

function resolveDayLabel(dayOfWeek: number | undefined) {
  if (typeof dayOfWeek !== "number" || Number.isNaN(dayOfWeek)) {
    return "";
  }
  return DAY_LABELS[dayOfWeek] ?? "";
}
