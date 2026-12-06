/** Pure helpers for the privileged "Set user position" picker. UI-only; the server stays authoritative. */

export type HandleInputResult =
  | { ok: true; handle: string }
  | { ok: false; reason: "blank" | "invalid" };

const X_HANDLE = /^[A-Za-z0-9_]{1,15}$/;

function norm(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/^@+/, "");
}

/** Accept "@Handle", "handle", surrounding spaces; X rules: 1–15 of [A-Za-z0-9_]. Lower-cased. */
export function parseXHandleInput(raw: unknown): HandleInputResult {
  const trimmed = String(raw ?? "").trim().replace(/^@+/, "");
  if (!trimmed) return { ok: false, reason: "blank" };
  if (!X_HANDLE.test(trimmed)) return { ok: false, reason: "invalid" };
  return { ok: true, handle: trimmed.toLowerCase() };
}

type RosterAccount = { handle?: unknown; name?: unknown; x_user_id?: unknown; followers_count?: unknown };

/** The current question's roster row for a handle (or x_user_id), if any. */
export function findRosterAccount<T extends RosterAccount>(
  roster: readonly T[],
  handle: unknown,
  xUserId?: unknown
): T | null {
  const h = norm(handle);
  const id = String(xUserId ?? "").trim();
  for (const a of roster) {
    if (id && String(a?.x_user_id ?? "").trim() === id) return a;
  }
  for (const a of roster) {
    if (h && norm(a?.handle) === h) return a;
  }
  return null;
}

/**
 * Search the current question's FULL roster (before display filters) by handle or
 * name. One row per handle, biggest accounts first, then handle; excludes the
 * signed-in editor (self uses "Choose your position" from the graph).
 */
export function searchGalaxyRoster<T extends RosterAccount>(
  roster: readonly T[],
  query: unknown,
  opts: { excludeHandle?: unknown; limit?: number } = {}
): T[] {
  const q = String(query ?? "").trim().toLowerCase().replace(/^@+/, "");
  const exclude = norm(opts.excludeHandle);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const a of roster) {
    const h = norm(a?.handle);
    if (!h || h === exclude || seen.has(h)) continue;
    seen.add(h);
    if (q && !h.includes(q) && !String(a?.name ?? "").toLowerCase().includes(q)) continue;
    out.push(a);
  }
  out.sort((a, b) => {
    const fa = Number(a?.followers_count) || 0;
    const fb = Number(b?.followers_count) || 0;
    if (fb !== fa) return fb - fa;
    const ha = norm(a?.handle);
    const hb = norm(b?.handle);
    return ha < hb ? -1 : ha > hb ? 1 : 0;
  });
  return out.slice(0, Math.max(0, opts.limit ?? 50));
}

/** Known follower count, or null — never fabricate 0 for unknown manual handles. */
export function knownFollowers(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Human error for admin stance API failures. */
export function adminStanceErrorMessage(status: number, code: unknown): string {
  const c = String(code ?? "");
  if (c === "proposal_stances_frozen") return "This question is a final locked snapshot; positions can no longer be changed.";
  if (c === "identity_privacy_deleted") return "This account was deleted for privacy and cannot be re-added.";
  if (c === "identity_removed") return "This account was removed from the website and cannot be re-added here.";
  if (c === "invalid_stance") return "Choose a position first.";
  if (c === "target_required" || c === "target_handle_required") return "Enter a valid X handle.";
  if (status === 401 || status === 403 || c === "forbidden" || c === "forbidden_proposal")
    return "You are not allowed to set positions here.";
  if (status === 429) return "Too many changes in a short time. Wait a moment and try again.";
  return `Could not save (${c || status}). Try again.`;
}
