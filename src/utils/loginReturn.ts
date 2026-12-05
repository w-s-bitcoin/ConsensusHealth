/**
 * Popup-blocked OAuth fallback: one-shot, strictly validated return routing.
 *
 * Before navigating to `/auth/x/login?attempt=<id>`, the page saves a snapshot
 * (route + optional dataset) bound to a fresh random attempt id. After a fully
 * successful non-popup callback, the server sets a 60-second readable marker
 * cookie carrying that id and redirects to its fixed destination `/`.
 *
 * On boot the snapshot is removed from storage before it is validated, so it is
 * consumed exactly once per page load whatever happens next. It is applied only
 * when the page is at exactly `/` AND the marker equals the snapshot's attempt
 * id. Session state and navigation type are deliberately NOT inputs: they are
 * equally true for an abandoned attempt followed by an ordinary visit. The
 * marker is presentation state only — never used for authentication.
 */

import {
  getProposalByBipNumber,
  getTopicBySlug,
  listEnabledProposals,
  resolveLandingProposalId,
  TOPIC_PATH_PREFIX,
  type ProposalConfig,
  type ProposalId,
} from "../config/proposals";
import { LOGIN_RETURN_KEY as LEGACY_LOGIN_RETURN_KEY, LOGIN_RETURN_MAX_AGE_MS } from "./authPopup";

export const LOGIN_RETURN_KEY_V2 = "consensushealth:loginReturn:v2";
export const LOGIN_RETURN_MARKER_COOKIE = "consensushealth_login_return";
export { LOGIN_RETURN_MAX_AGE_MS, LEGACY_LOGIN_RETURN_KEY };

const OVERVIEW_PATH = "/overview";
const NAME_THE_FORK_PATH = "/name-the-fork";
const MAX_RETURN_PATH_LENGTH = 200;
const ATTEMPT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type ReturnRouteKind = "landing" | "proposal" | "overview" | "nameTheFork";

export type RecognizedReturnRoute = {
  routeKind: ReturnRouteKind;
  proposalId: ProposalId | null;
  /** Canonical path to restore (trailing slash removed). */
  path: string;
};

export type LoginReturnSnapshot = {
  v: 2;
  ts: number;
  attemptId: string;
  returnPath: string;
  routeKind: ReturnRouteKind;
  proposalId: ProposalId | null;
  accounts: unknown[];
  selectedHandle: string | null;
};

export type ValidLoginReturn = LoginReturnSnapshot & { route: RecognizedReturnRoute };

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function isValidAttemptId(value: unknown): value is string {
  return typeof value === "string" && ATTEMPT_ID_PATTERN.test(value);
}

/** Fresh attempt id, or null when no secure random UUID source exists. */
export function newLoginAttemptId(cryptoLike: { randomUUID?: () => string } | undefined = globalThis.crypto): string | null {
  try {
    const id = cryptoLike?.randomUUID?.();
    return isValidAttemptId(id) ? id : null;
  } catch {
    return null;
  }
}

/**
 * Path shape check before any parsing: exactly one leading `/`, no `//`,
 * backslash, scheme colon, query, hash, whitespace or control characters.
 */
export function isSafeReturnPath(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!value || value.length > MAX_RETURN_PATH_LENGTH) return false;
  if (!value.startsWith("/")) return false;
  if (value.includes("//")) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\\:?#\s\u0000-\u001f\u007f]/.test(value)) return false;
  return true;
}

/**
 * Strict route recognition for return paths. Returns null for anything not
 * explicitly known — this deliberately does NOT share the general parser's
 * unknown-path-to-landing fallback. Info pages are not restorable.
 */
export function recognizeReturnRoute(pathname: unknown, catalog: ProposalConfig[]): RecognizedReturnRoute | null {
  if (!isSafeReturnPath(pathname)) return null;
  const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  if (path.includes("//") || !path) return null;
  const list = listEnabledProposals(catalog);
  if (path === "/") {
    return { routeKind: "landing", proposalId: resolveLandingProposalId(list), path: "/" };
  }
  if (path === OVERVIEW_PATH) return { routeKind: "overview", proposalId: null, path };
  if (path === NAME_THE_FORK_PATH) return { routeKind: "nameTheFork", proposalId: null, path };
  const bip = path.match(/^\/bip\/(\d{1,6})$/);
  if (bip) {
    const hit = getProposalByBipNumber(bip[1], list);
    return hit ? { routeKind: "proposal", proposalId: hit.id, path: `/bip/${hit.bipNumber}` } : null;
  }
  if (path.startsWith(TOPIC_PATH_PREFIX)) {
    const hit = getTopicBySlug(path.slice(TOPIC_PATH_PREFIX.length), list);
    return hit ? { routeKind: "proposal", proposalId: hit.id, path: `${TOPIC_PATH_PREFIX}${hit.id}` } : null;
  }
  return null;
}

/** Build the snapshot for the current view. Returns null when the view is not restorable. */
export function buildLoginReturnSnapshot(input: {
  now: number;
  attemptId: string;
  pathname: string;
  catalog: ProposalConfig[];
  accounts?: unknown[] | null;
  selectedHandle?: string | null;
}): LoginReturnSnapshot | null {
  if (!isValidAttemptId(input.attemptId)) return null;
  const route = recognizeReturnRoute(input.pathname, input.catalog);
  if (!route) return null;
  return {
    v: 2,
    ts: input.now,
    attemptId: input.attemptId,
    returnPath: route.path,
    routeKind: route.routeKind,
    proposalId: route.proposalId,
    accounts: Array.isArray(input.accounts) ? input.accounts : [],
    selectedHandle: typeof input.selectedHandle === "string" ? input.selectedHandle : null,
  };
}

/**
 * Persist a snapshot. On a storage failure (quota) retry once without the
 * dataset so routing still works. Returns whether something was stored.
 */
export function writeLoginReturnSnapshot(storage: StorageLike | null | undefined, snap: LoginReturnSnapshot): boolean {
  if (!storage) return false;
  try {
    storage.setItem(LOGIN_RETURN_KEY_V2, JSON.stringify(snap));
    return true;
  } catch {
    try {
      storage.setItem(LOGIN_RETURN_KEY_V2, JSON.stringify({ ...snap, accounts: [] }));
      return true;
    } catch {
      return false;
    }
  }
}

export function clearLoginReturnSnapshot(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(LOGIN_RETURN_KEY_V2);
  } catch {
    /* ignore */
  }
  try {
    storage.removeItem(LEGACY_LOGIN_RETURN_KEY);
  } catch {
    /* ignore */
  }
}

/** Validate a parsed snapshot. Any failure rejects the whole snapshot. */
export function validateLoginReturnSnapshot(
  raw: unknown,
  opts: { now: number; catalog: ProposalConfig[] }
): ValidLoginReturn | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const s = raw as Record<string, unknown>;
  if (s.v !== 2) return null;
  if (!isValidAttemptId(s.attemptId)) return null;
  const ts = s.ts;
  if (typeof ts !== "number" || !Number.isFinite(ts)) return null;
  const age = opts.now - ts;
  if (!(age >= 0 && age <= LOGIN_RETURN_MAX_AGE_MS)) return null;
  const route = recognizeReturnRoute(s.returnPath, opts.catalog);
  if (!route) return null;
  if (s.routeKind !== route.routeKind) return null;
  if (route.routeKind === "landing" || route.routeKind === "proposal") {
    if (s.proposalId !== route.proposalId) return null;
  } else if (s.proposalId != null) {
    return null;
  }
  return {
    v: 2,
    ts,
    attemptId: s.attemptId,
    returnPath: route.path,
    routeKind: route.routeKind,
    proposalId: route.proposalId,
    accounts: Array.isArray(s.accounts) ? s.accounts : [],
    selectedHandle: typeof s.selectedHandle === "string" ? s.selectedHandle : null,
    route,
  };
}

/**
 * Read and REMOVE the snapshot (and the legacy v1 key, unread) from storage,
 * then validate. Removal happens before validation in every branch.
 */
export function consumeLoginReturnSnapshot(
  storage: StorageLike | null | undefined,
  opts: { now: number; catalog: ProposalConfig[] }
): ValidLoginReturn | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(LOGIN_RETURN_KEY_V2);
  } catch {
    raw = null;
  }
  clearLoginReturnSnapshot(storage);
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return validateLoginReturnSnapshot(parsed, opts);
}

/** Marker value from a `document.cookie` string, or null. */
export function readLoginReturnMarker(cookieString: unknown): string | null {
  if (typeof cookieString !== "string" || !cookieString) return null;
  for (const part of cookieString.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const name = part.slice(0, idx).trim();
    if (name !== LOGIN_RETURN_MARKER_COOKIE) continue;
    let value = part.slice(idx + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      return null;
    }
    return isValidAttemptId(value) ? value : null;
  }
  return null;
}

export type LoginReturnDecision = {
  /** Route to restore, or null to render the current location normally. */
  route: RecognizedReturnRoute | null;
  /** Validated snapshot that was applied (for one-time dataset reuse), else null. */
  applied: ValidLoginReturn | null;
  /** True only when the marker matched and must be expired now. */
  expireMarker: boolean;
};

/**
 * Pure decision. Inputs are only the current pathname, the consumed snapshot
 * and the marker — never the session or the navigation type.
 */
export function decideLoginReturn(input: {
  pathname: string;
  snapshot: ValidLoginReturn | null;
  marker: string | null;
}): LoginReturnDecision {
  const none: LoginReturnDecision = { route: null, applied: null, expireMarker: false };
  if (!input.snapshot || !input.marker) return none;
  if (input.pathname !== "/") return none;
  if (input.marker !== input.snapshot.attemptId) return none; // another tab's marker: leave it
  return { route: input.snapshot.route, applied: input.snapshot, expireMarker: true };
}

/**
 * Dataset reuse for the FIRST accounts load only: the snapshot must have been
 * applied, be for exactly this proposal, and carry a non-empty dataset.
 */
export function reusableLoginReturnAccounts(
  applied: ValidLoginReturn | null,
  proposalId: ProposalId
): { accounts: unknown[]; selectedHandle: string | null } | null {
  if (!applied) return null;
  if (applied.routeKind !== "landing" && applied.routeKind !== "proposal") return null;
  if (!applied.proposalId || applied.proposalId !== proposalId) return null;
  if (!Array.isArray(applied.accounts) || applied.accounts.length === 0) return null;
  return { accounts: applied.accounts, selectedHandle: applied.selectedHandle };
}

export function expireLoginReturnMarkerCookie(doc: { cookie: string } | null | undefined, secure: boolean): void {
  if (!doc) return;
  try {
    doc.cookie = `${LOGIN_RETURN_MARKER_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;
  } catch {
    /* ignore */
  }
}

let bootDecision: LoginReturnDecision | null = null;

/**
 * Consume + decide exactly once per page load (module-cached so React
 * StrictMode's double-invoked initializers cannot read storage twice).
 */
export function resolveBootLoginReturn(env: {
  storage: StorageLike | null | undefined;
  doc: { cookie: string } | null | undefined;
  pathname: string;
  now: number;
  catalog: ProposalConfig[];
  secure: boolean;
}): LoginReturnDecision {
  if (bootDecision) return bootDecision;
  const snapshot = consumeLoginReturnSnapshot(env.storage, { now: env.now, catalog: env.catalog });
  const marker = readLoginReturnMarker(env.doc?.cookie);
  const decision = decideLoginReturn({ pathname: env.pathname, snapshot, marker });
  if (decision.expireMarker) expireLoginReturnMarkerCookie(env.doc, env.secure);
  bootDecision = decision;
  return decision;
}

/** Test-only reset of the module cache. */
export function __resetBootLoginReturnForTests(): void {
  bootDecision = null;
}
