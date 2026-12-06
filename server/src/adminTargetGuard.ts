/**
 * Admin stance-write guard: an identity deleted for privacy (privacy_suppressions
 * tombstone) or removed by moderation (removed_community_users) must not be
 * re-created or silently written by the admin "Set user position" tool.
 *
 * Read-only; matches ANY supplied or resolved handle / X user id so alternate
 * inputs (handle vs id, manual:<handle>) cannot bypass it. Tombstones and removal
 * rows are never modified here.
 */
import type { Pool, PoolClient } from "pg";

export type AdminTargetBlock = "privacy_deleted" | "removed";

type Queryable = Pick<Pool, "query"> | Pick<PoolClient, "query">;

function normHandle(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/^@+/, "");
}

export async function findBlockedAdminTarget(
  db: Queryable,
  target: { handles: unknown[]; xUserIds: unknown[] }
): Promise<AdminTargetBlock | null> {
  const handles = [...new Set(target.handles.map(normHandle).filter(Boolean))];
  const ids = [...new Set(target.xUserIds.map((v) => String(v ?? "").trim()).filter(Boolean))];
  if (!handles.length && !ids.length) return null;
  const suppressed = await db.query(
    `SELECT 1 FROM privacy_suppressions
     WHERE x_user_id = ANY($1::text[]) OR handle_normalized = ANY($2::text[])
     LIMIT 1`,
    [ids, handles]
  );
  if ((suppressed.rowCount ?? suppressed.rows.length) > 0) return "privacy_deleted";
  const removed = await db.query(
    `SELECT 1 FROM removed_community_users
     WHERE x_user_id = ANY($1::text[]) OR lower(coalesce(handle, '')) = ANY($2::text[])
     LIMIT 1`,
    [ids, handles]
  );
  if ((removed.rowCount ?? removed.rows.length) > 0) return "removed";
  return null;
}
