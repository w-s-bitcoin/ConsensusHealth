import test from "node:test";
import assert from "node:assert/strict";
import { FALLBACK_PROPOSALS } from "../config/proposals.js";
import {
  LEGACY_LOGIN_RETURN_KEY,
  LOGIN_RETURN_KEY_V2,
  LOGIN_RETURN_MARKER_COOKIE,
  LOGIN_RETURN_MAX_AGE_MS,
  __resetBootLoginReturnForTests,
  buildLoginReturnSnapshot,
  consumeLoginReturnSnapshot,
  decideLoginReturn,
  isSafeReturnPath,
  newLoginAttemptId,
  readLoginReturnMarker,
  recognizeReturnRoute,
  resolveBootLoginReturn,
  reusableLoginReturnAccounts,
  validateLoginReturnSnapshot,
  writeLoginReturnSnapshot,
} from "./loginReturn.js";

const NOW = 1_800_000_000_000;
const ID = "3f2b8c1e-9a4d-4e2b-8f1a-0c9d8e7f6a5b";
const OTHER = "11111111-2222-4333-8444-555555555555";
const catalog = FALLBACK_PROPOSALS;
const ACCOUNTS = [{ handle: "alice", stance: "against" }];

class MemStorage {
  map = new Map<string, string>();
  throwOnSet = 0;
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    if (this.throwOnSet > 0) {
      this.throwOnSet -= 1;
      throw new Error("QuotaExceededError");
    }
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

function snap(over: Record<string, unknown> = {}) {
  const base = buildLoginReturnSnapshot({
    now: NOW,
    attemptId: ID,
    pathname: "/bip/54",
    catalog,
    accounts: ACCOUNTS,
    selectedHandle: "alice",
  })!;
  return { ...base, ...over };
}

function storageWith(value: unknown) {
  const s = new MemStorage();
  s.setItem(LOGIN_RETURN_KEY_V2, typeof value === "string" ? value : JSON.stringify(value));
  return s;
}

test("recognizeReturnRoute: matching routes", () => {
  assert.deepEqual(recognizeReturnRoute("/", catalog), { routeKind: "landing", proposalId: "quantum-freeze", path: "/" });
  assert.deepEqual(recognizeReturnRoute("/bip/54", catalog), { routeKind: "proposal", proposalId: "bip54", path: "/bip/54" });
  assert.deepEqual(recognizeReturnRoute("/bip/54/", catalog), { routeKind: "proposal", proposalId: "bip54", path: "/bip/54" });
  assert.deepEqual(recognizeReturnRoute("/topic/quantum-freeze", catalog), {
    routeKind: "proposal",
    proposalId: "quantum-freeze",
    path: "/topic/quantum-freeze",
  });
  assert.deepEqual(recognizeReturnRoute("/overview", catalog), { routeKind: "overview", proposalId: null, path: "/overview" });
  // The retired fork-name page is never a restorable return route.
  assert.equal(recognizeReturnRoute("/name-the-fork", catalog), null);
  assert.equal(recognizeReturnRoute("/name-the-fork/", catalog), null);
});

test("recognizeReturnRoute: strict — rejects external, malformed and unknown paths the general parser would map to landing", () => {
  for (const bad of [
    "https://evil.example/",
    "//evil.example",
    "//evil.example/bip/54",
    "/\\evil",
    "/\\\\evil.example",
    "javascript:alert(1)",
    "/bip/54?x=1",
    "/bip/54#x",
    "/bip/999",
    "/bip/0",
    "/bip/54x",
    "/topic/nope",
    "/topic/",
    "/topic/bip54",
    "/privacy",
    "/terms",
    "/foo",
    "/overview/x",
    "/ bip/54",
    "/bip/54\n",
    "bip/54",
    "",
    `/${"a".repeat(250)}`,
    null,
    42,
  ]) {
    assert.equal(recognizeReturnRoute(bad as never, catalog), null, JSON.stringify(bad));
  }
  assert.equal(isSafeReturnPath("//x"), false);
  assert.equal(isSafeReturnPath("/"), true);
});

test("validate: matching snapshot is accepted", () => {
  const v = validateLoginReturnSnapshot(snap(), { now: NOW + 1000, catalog });
  assert.ok(v);
  assert.equal(v!.route.path, "/bip/54");
  assert.equal(v!.proposalId, "bip54");
  assert.deepEqual(v!.accounts, ACCOUNTS);
});

test("validate: mismatched route kind or proposal vs. path is rejected", () => {
  assert.equal(validateLoginReturnSnapshot(snap({ proposalId: "bip110" }), { now: NOW, catalog }), null);
  assert.equal(validateLoginReturnSnapshot(snap({ routeKind: "overview" }), { now: NOW, catalog }), null);
  assert.equal(validateLoginReturnSnapshot(snap({ returnPath: "/bip/110" }), { now: NOW, catalog }), null);
  assert.equal(
    validateLoginReturnSnapshot(snap({ returnPath: "/overview", routeKind: "overview", proposalId: "bip54" }), {
      now: NOW,
      catalog,
    }),
    null
  );
});

test("validate: an old login return to the retired fork-name page is rejected", () => {
  const old = { ...snap(), returnPath: "/name-the-fork", routeKind: "nameTheFork", proposalId: null };
  assert.equal(validateLoginReturnSnapshot(old, { now: NOW, catalog }), null);
  const s = storageWith(old);
  assert.equal(consumeLoginReturnSnapshot(s, { now: NOW, catalog }), null);
  assert.equal(s.getItem(LOGIN_RETURN_KEY_V2), null, "consumed (removed) even though rejected");
});

test("validate: stale, future, NaN, string and missing timestamps are rejected", () => {
  assert.ok(validateLoginReturnSnapshot(snap(), { now: NOW + LOGIN_RETURN_MAX_AGE_MS, catalog }));
  assert.equal(validateLoginReturnSnapshot(snap(), { now: NOW + LOGIN_RETURN_MAX_AGE_MS + 1, catalog }), null);
  assert.equal(validateLoginReturnSnapshot(snap(), { now: NOW - 1, catalog }), null);
  for (const ts of [Number.NaN, Infinity, "1800000000000", undefined, null]) {
    assert.equal(validateLoginReturnSnapshot(snap({ ts }), { now: NOW, catalog }), null, String(ts));
  }
});

test("validate: legacy v1 shape, malformed objects and bad attempt ids are rejected", () => {
  const v1 = { ts: NOW, accounts: ACCOUNTS, selectedHandle: "alice" };
  assert.equal(validateLoginReturnSnapshot(v1, { now: NOW, catalog }), null);
  for (const bad of [null, [], "x", 1, { ...snap(), v: 1 }, { ...snap(), v: "2" }, snap({ attemptId: "nope" }), snap({ attemptId: undefined })]) {
    assert.equal(validateLoginReturnSnapshot(bad, { now: NOW, catalog }), null, JSON.stringify(bad));
  }
});

test("validate: empty / non-array accounts accepted as empty; dataset then not reused", () => {
  const empty = validateLoginReturnSnapshot(snap({ accounts: [] }), { now: NOW, catalog });
  assert.ok(empty);
  assert.equal(reusableLoginReturnAccounts(empty, "bip54"), null);
  const weird = validateLoginReturnSnapshot(snap({ accounts: "lots" }), { now: NOW, catalog });
  assert.ok(weird);
  assert.deepEqual(weird!.accounts, []);
});

test("consume is one-shot in every branch and deletes the legacy key unread", () => {
  for (const value of [snap(), "{not json", { v: 1 }, snap({ ts: NOW - 999_999_999 })]) {
    const s = storageWith(value);
    s.setItem(LEGACY_LOGIN_RETURN_KEY, JSON.stringify({ ts: NOW, accounts: ACCOUNTS }));
    consumeLoginReturnSnapshot(s, { now: NOW, catalog });
    assert.equal(s.getItem(LOGIN_RETURN_KEY_V2), null);
    assert.equal(s.getItem(LEGACY_LOGIN_RETURN_KEY), null);
    assert.equal(consumeLoginReturnSnapshot(s, { now: NOW, catalog }), null);
  }
  // Legacy key alone is never honoured.
  const legacyOnly = new MemStorage();
  legacyOnly.setItem(LEGACY_LOGIN_RETURN_KEY, JSON.stringify({ ts: NOW, accounts: ACCOUNTS }));
  assert.equal(consumeLoginReturnSnapshot(legacyOnly, { now: NOW, catalog }), null);
  assert.equal(legacyOnly.getItem(LEGACY_LOGIN_RETURN_KEY), null);
});

test("marker cookie parsing", () => {
  assert.equal(readLoginReturnMarker(`a=1; ${LOGIN_RETURN_MARKER_COOKIE}=${ID}; b=2`), ID);
  assert.equal(readLoginReturnMarker(`${LOGIN_RETURN_MARKER_COOKIE}=not-an-id`), null);
  assert.equal(readLoginReturnMarker(`${LOGIN_RETURN_MARKER_COOKIE}=%ZZ`), null);
  assert.equal(readLoginReturnMarker("other=1"), null);
  assert.equal(readLoginReturnMarker(""), null);
  assert.equal(readLoginReturnMarker(undefined), null);
});

test("decide: applied only at exactly / with an equal marker", () => {
  const valid = validateLoginReturnSnapshot(snap(), { now: NOW, catalog });
  const yes = decideLoginReturn({ pathname: "/", snapshot: valid, marker: ID });
  assert.equal(yes.route?.path, "/bip/54");
  assert.equal(yes.expireMarker, true);
  // Abandoned attempt / ordinary visit (signed in or not — session is not an input): no marker.
  assert.deepEqual(decideLoginReturn({ pathname: "/", snapshot: valid, marker: null }), {
    route: null,
    applied: null,
    expireMarker: false,
  });
  // Another tab's marker: ignored and NOT expired.
  const other = decideLoginReturn({ pathname: "/", snapshot: valid, marker: OTHER });
  assert.equal(other.route, null);
  assert.equal(other.expireMarker, false);
  // Not at the callback destination.
  assert.equal(decideLoginReturn({ pathname: "/bip/54", snapshot: valid, marker: ID }).route, null);
  assert.equal(decideLoginReturn({ pathname: "/overview", snapshot: valid, marker: ID }).route, null);
  // Marker without snapshot.
  assert.equal(decideLoginReturn({ pathname: "/", snapshot: null, marker: ID }).expireMarker, false);
  // Decision inputs are only pathname, snapshot and marker.
  assert.equal(decideLoginReturn.length, 1);
  assert.doesNotMatch(decideLoginReturn.toString(), /authenticated|performance|navigation|\/api\/me/);
});

test("dataset reuse: first load only, matching proposal only, non-empty only", () => {
  const valid = validateLoginReturnSnapshot(snap(), { now: NOW, catalog })!;
  assert.deepEqual(reusableLoginReturnAccounts(valid, "bip54"), { accounts: ACCOUNTS, selectedHandle: "alice" });
  assert.equal(reusableLoginReturnAccounts(valid, "bip110"), null);
  assert.equal(reusableLoginReturnAccounts(valid, "quantum-freeze"), null);
  assert.equal(reusableLoginReturnAccounts(null, "bip54"), null);
  const overview = validateLoginReturnSnapshot(
    { ...snap(), returnPath: "/overview", routeKind: "overview", proposalId: null },
    { now: NOW, catalog }
  );
  assert.ok(overview);
  assert.equal(reusableLoginReturnAccounts(overview, "bip54"), null);
});

test("write: quota failure retries without the dataset; total failure reports false", () => {
  const s = new MemStorage();
  s.throwOnSet = 1;
  assert.equal(writeLoginReturnSnapshot(s, snap()), true);
  const stored = JSON.parse(s.getItem(LOGIN_RETURN_KEY_V2)!);
  assert.deepEqual(stored.accounts, []);
  assert.equal(stored.returnPath, "/bip/54");
  const s2 = new MemStorage();
  s2.throwOnSet = 2;
  assert.equal(writeLoginReturnSnapshot(s2, snap()), false);
  assert.equal(writeLoginReturnSnapshot(null, snap()), false);
});

test("build: empty galaxy and non-galaxy views are restorable; unknown paths are not", () => {
  const empty = buildLoginReturnSnapshot({ now: NOW, attemptId: ID, pathname: "/topic/quantum-freeze", catalog, accounts: [] });
  assert.equal(empty?.routeKind, "proposal");
  assert.deepEqual(empty?.accounts, []);
  assert.equal(buildLoginReturnSnapshot({ now: NOW, attemptId: ID, pathname: "/overview", catalog })?.routeKind, "overview");
  assert.equal(buildLoginReturnSnapshot({ now: NOW, attemptId: ID, pathname: "/privacy", catalog }), null);
  assert.equal(buildLoginReturnSnapshot({ now: NOW, attemptId: "bad", pathname: "/", catalog }), null);
});

test("newLoginAttemptId requires a real UUID source", () => {
  assert.equal(newLoginAttemptId({ randomUUID: () => ID }), ID);
  assert.equal(newLoginAttemptId({ randomUUID: () => "nope" }), null);
  assert.equal(newLoginAttemptId({}), null);
  assert.equal(newLoginAttemptId(null as never), null);
  assert.equal(newLoginAttemptId({ randomUUID: () => { throw new Error("x"); } }), null);
});

test("boot: genuine return applies once, expires marker, and is module-cached", () => {
  __resetBootLoginReturnForTests();
  const s = storageWith(snap());
  const doc = { cookie: `${LOGIN_RETURN_MARKER_COOKIE}=${ID}` };
  const first = resolveBootLoginReturn({ storage: s, doc, pathname: "/", now: NOW + 5, catalog, secure: true });
  assert.equal(first.route?.path, "/bip/54");
  assert.match(doc.cookie, /^consensushealth_login_return=; Max-Age=0; Path=\/; SameSite=Lax; Secure$/);
  assert.equal(s.getItem(LOGIN_RETURN_KEY_V2), null);
  // StrictMode double-invocation: same decision, storage not read again.
  s.setItem(LOGIN_RETURN_KEY_V2, JSON.stringify(snap()));
  const again = resolveBootLoginReturn({ storage: s, doc, pathname: "/", now: NOW + 5, catalog, secure: true });
  assert.equal(again, first);
  __resetBootLoginReturnForTests();
});

test("boot: abandoned snapshot (no marker) is destroyed and ignored on an ordinary visit", () => {
  __resetBootLoginReturnForTests();
  const s = storageWith(snap());
  const doc = { cookie: "" };
  const d = resolveBootLoginReturn({ storage: s, doc, pathname: "/", now: NOW + 5, catalog, secure: false });
  assert.equal(d.route, null);
  assert.equal(s.getItem(LOGIN_RETURN_KEY_V2), null);
  assert.equal(doc.cookie, "");
  __resetBootLoginReturnForTests();
});

test("boot: cross-tab marker for a different attempt is left in place", () => {
  __resetBootLoginReturnForTests();
  const s = storageWith(snap());
  const doc = { cookie: `${LOGIN_RETURN_MARKER_COOKIE}=${OTHER}` };
  const d = resolveBootLoginReturn({ storage: s, doc, pathname: "/", now: NOW + 5, catalog, secure: false });
  assert.equal(d.route, null);
  assert.equal(doc.cookie, `${LOGIN_RETURN_MARKER_COOKIE}=${OTHER}`);
  __resetBootLoginReturnForTests();
});
