import test from "node:test";
import assert from "node:assert/strict";
import {
  adminStanceErrorMessage,
  findRosterAccount,
  knownFollowers,
  parseXHandleInput,
  searchGalaxyRoster,
} from "./adminGalaxyPicker";

test("handle input: normalizes @/case/space and rejects blank or invalid", () => {
  assert.deepEqual(parseXHandleInput("  @Satoshi_N "), { ok: true, handle: "satoshi_n" });
  assert.deepEqual(parseXHandleInput("@@abc"), { ok: true, handle: "abc" });
  assert.deepEqual(parseXHandleInput("a".repeat(15)), { ok: true, handle: "a".repeat(15) });
  for (const blank of ["", "   ", "@", " @ "]) assert.deepEqual(parseXHandleInput(blank), { ok: false, reason: "blank" });
  for (const bad of ["a".repeat(16), "has space", "dash-ed", "émile", "x.com/abc", "https://x.com/a", "a@b", "<b>"])
    assert.deepEqual(parseXHandleInput(bad), { ok: false, reason: "invalid" }, bad);
});

const roster = [
  { handle: "Alice", name: "Alice Wonder", followers_count: 50, x_user_id: "1" },
  { handle: "bob", name: "Builder Bob", followers_count: 900, x_user_id: "2" },
  { handle: "zndtoshi", name: "Admin", followers_count: 5000, x_user_id: "3" },
  { handle: "carol", name: "Carol", followers_count: 900, x_user_id: "4" },
  { handle: "ALICE", name: "dup", followers_count: 1, x_user_id: "5" },
];

test("roster search: handle or name, excludes self, one row per handle, stable order", () => {
  assert.deepEqual(
    searchGalaxyRoster(roster, "", { excludeHandle: "@ZndToshi" }).map((a) => a.handle),
    ["bob", "carol", "Alice"]
  );
  assert.deepEqual(searchGalaxyRoster(roster, "@ali").map((a) => a.x_user_id), ["1"]);
  assert.deepEqual(searchGalaxyRoster(roster, "builder").map((a) => a.handle), ["bob"]);
  assert.deepEqual(searchGalaxyRoster(roster, "nobody"), []);
  assert.equal(searchGalaxyRoster(roster, "", { limit: 1 }).length, 1);
  assert.deepEqual(searchGalaxyRoster([], "x"), []);
});

test("roster lookup prefers x_user_id then handle", () => {
  assert.equal(findRosterAccount(roster, "@BOB")?.x_user_id, "2");
  assert.equal(findRosterAccount(roster, "nobody", "4")?.handle, "carol");
  assert.equal(findRosterAccount(roster, "nobody"), null);
});

test("unknown follower counts are not fabricated", () => {
  for (const v of [null, undefined, "", 0, -3, "x", NaN]) assert.equal(knownFollowers(v), null);
  assert.equal(knownFollowers("1200"), 1200);
});

test("admin API errors are truthful", () => {
  assert.match(adminStanceErrorMessage(409, "proposal_stances_frozen"), /locked/);
  assert.match(adminStanceErrorMessage(409, "identity_privacy_deleted"), /deleted for privacy/);
  assert.match(adminStanceErrorMessage(409, "identity_removed"), /removed/);
  assert.match(adminStanceErrorMessage(403, "forbidden"), /not allowed/);
  assert.match(adminStanceErrorMessage(429, ""), /Too many/);
  assert.match(adminStanceErrorMessage(500, ""), /Try again/);
});
