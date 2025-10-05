import type { Database } from "sqlite";
import type sqlite3 from "sqlite3";
import type { AuthenticatedUser } from "../types.js";

export type AuditDetails = unknown;
type DbClient = Database<sqlite3.Database, sqlite3.Statement>;

export async function recordAuditLog(
  db: DbClient,
  user: AuthenticatedUser | undefined,
  action: string,
  entityType: string,
  entityId?: string | number | null,
  details?: AuditDetails
) {
  const serializedDetails = serializeDetails(details);
  await db.run(
    `INSERT INTO audit_logs (userId, username, action, entityType, entityId, details)
     VALUES (?, ?, ?, ?, ?, ?)`
,
    user?.id ?? null,
    user?.username ?? null,
    action,
    entityType,
    entityId !== undefined && entityId !== null ? String(entityId) : null,
    serializedDetails
  );
}

function serializeDetails(details: AuditDetails): string | null {
  if (details === null || details === undefined) {
    return null;
  }

  if (typeof details === "string") {
    return details;
  }

  try {
    return JSON.stringify(details);
  } catch (error) {
    return null;
  }
}
