/**
 * Popup-blocked OAuth redirect fallback: attempt binding + completion marker.
 *
 * The client starts the fallback with `/auth/x/login?attempt=<uuid>`. The server
 * keeps that id in a short-lived HttpOnly cookie (same attributes as the
 * existing oauth mode cookie) and, ONLY after a fully successful non-popup
 * callback, sets a 60-second readable marker carrying the same id before its
 * fixed redirect to `/`. The client uses the marker solely to decide whether to
 * restore the page the login started from.
 *
 * The marker is presentation state, never an authentication or authorization
 * input, and the server never accepts or chooses a redirect destination.
 */

export const LOGIN_ATTEMPT_COOKIE = "consensushealth_oauth_attempt";
export const LOGIN_RETURN_MARKER_COOKIE = "consensushealth_login_return";
export const LOGIN_RETURN_MARKER_MAX_AGE_MS = 60 * 1000;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Lowercase UUID or null. Anything else (arrays, long strings, other shapes) is rejected. */
export function parseLoginAttemptId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  return UUID_PATTERN.test(v) ? v : null;
}

/**
 * Attempt id to remember at OAuth start: only for the redirect (non-popup) flow
 * and only when it is a well-formed UUID.
 */
export function loginAttemptToRemember(opts: { isPopup: boolean; rawAttempt: unknown }): string | null {
  if (opts.isPopup) return null;
  return parseLoginAttemptId(opts.rawAttempt);
}
