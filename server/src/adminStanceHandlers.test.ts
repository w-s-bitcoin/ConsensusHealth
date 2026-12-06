import assert from "node:assert/strict";
import { test } from "node:test";
import { createAdminStanceHandler, type AdminStanceHandlerDeps } from "./adminStanceHandlers.js";
import { findBlockedAdminTarget } from "./adminTargetGuard.js";

type Rows = Record<string, unknown>[];

function harness(opts: {
  sessionHandle?: string | null;
  existingById?: Rows;
  existingByHandle?: Rows;
  blocked?: "privacy_deleted" | "removed" | null;
  finalStatus?: boolean;
}) {
  const queries: string[] = [];
  const guardCalls: Array<{ handles: unknown[]; xUserIds: unknown[] }> = [];
  const upserts: unknown[] = [];
  const client = {
    query: async (sql: string) => {
      queries.push(sql.trim().split(/\s+/).slice(0, 4).join(" "));
      if (/WHERE x_user_id = \$1/.test(sql)) return { rows: opts.existingById ?? [] };
      if (/lower\(coalesce\(handle/.test(sql)) return { rows: opts.existingByHandle ?? [] };
      return { rows: [] };
    },
    release: () => undefined,
  };
  const deps: AdminStanceHandlerDeps = {
    getSessionUser: () => (opts.sessionHandle === null ? null : { x_user_id: "1", handle: opts.sessionHandle ?? "zndtoshi" }),
    isPrivilegedManualEditorHandle: (h) => String(h) === "zndtoshi",
    normalizeHandle: (v) => String(v ?? "").trim().toLowerCase().replace(/^@+/, ""),
    normalizeStanceValue: (v) => (["against", "neutral", "approve"].includes(String(v)) ? (String(v) as "against") : null),
    resolveProposalAccess: async ({ rawProposal }) => ({ proposalId: String(rawProposal), allowed: true, known: true }),
    getProposalById: () => ({ status: opts.finalStatus ? "final" : "open" }),
    isFinalProposalStatus: (s) => s === "final",
    pool: { connect: async () => client } as unknown as AdminStanceHandlerDeps["pool"],
    findBlockedAdminTarget: async (_c, target) => {
      guardCalls.push(target);
      return opts.blocked ?? null;
    },
    upsertStanceWithHistory: async (_c, args) => {
      upserts.push(args);
      return { row: { handle: args.handle, x_user_id: args.xUserId }, changed: true };
    },
  };
  const handler = createAdminStanceHandler(deps);
  const run = async (body: Record<string, unknown>) => {
    let status = 200;
    let json: unknown = null;
    let nextErr: unknown = null;
    const res = {
      status(code: number) {
        status = code;
        return this;
      },
      json(v: unknown) {
        json = v;
        return this;
      },
    };
    await handler({ body } as never, res as never, ((e: unknown) => (nextErr = e)) as never);
    return { status, json: json as Record<string, unknown> | null, nextErr };
  };
  return { run, queries, guardCalls, upserts };
}

test("privacy-deleted target: 409, rollback, no identity/stance/history write", async () => {
  const h = harness({ blocked: "privacy_deleted" });
  const r = await h.run({ handle: "@Gone", stance: "approve", proposal: "bip54" });
  assert.equal(r.status, 409);
  assert.equal(r.json?.error, "identity_privacy_deleted");
  assert.equal(h.upserts.length, 0);
  assert.ok(h.queries.includes("ROLLBACK"));
  assert.ok(!h.queries.includes("COMMIT"));
  // Supplied AND resolved identifiers are checked (manual:<handle> included).
  assert.deepEqual(h.guardCalls[0]!.handles.filter(Boolean), ["gone", "gone"]);
  assert.ok(h.guardCalls[0]!.xUserIds.includes("manual:gone"));
});

test("moderation-removed target: 409 identity_removed, no write", async () => {
  const h = harness({ blocked: "removed" });
  const r = await h.run({ handle: "x", x_user_id: "42", stance: "neutral", proposal: "bip54" });
  assert.equal(r.status, 409);
  assert.equal(r.json?.error, "identity_removed");
  assert.equal(h.upserts.length, 0);
  assert.ok(h.guardCalls[0]!.xUserIds.includes("42"));
});

test("existing identity resolved by handle: guard sees its real id and handle; then writes once", async () => {
  const h = harness({ existingByHandle: [{ x_user_id: "777", handle: "Real", name: "R", followers_count: 9 }] });
  const r = await h.run({ handle: "real", stance: "against", proposal: "bip460" });
  assert.equal(r.status, 200);
  assert.ok(h.guardCalls[0]!.xUserIds.includes("777"));
  assert.ok(h.guardCalls[0]!.handles.includes("real"));
  assert.equal(h.upserts.length, 1);
  assert.equal((h.upserts[0] as { xUserId: string }).xUserId, "777");
  assert.equal((h.upserts[0] as { proposalId: string }).proposalId, "bip460");
  assert.ok(h.queries.includes("COMMIT"));
});

test("unauthorized and final-locked requests are rejected before the guard or any write", async () => {
  for (const sessionHandle of [null, "someone"]) {
    const h = harness({ sessionHandle });
    const r = await h.run({ handle: "a", stance: "against", proposal: "bip54" });
    assert.equal(r.status, 403);
    assert.equal(h.guardCalls.length + h.upserts.length, 0);
  }
  const f = harness({ finalStatus: true });
  const r = await f.run({ handle: "a", stance: "against", proposal: "bip54" });
  assert.equal(r.status, 409);
  assert.equal(r.json?.error, "proposal_stances_frozen");
  assert.equal(f.guardCalls.length + f.upserts.length, 0);
});

test("guard query matches any handle or id against tombstones, then removals", async () => {
  const seen: Array<{ sql: string; params: unknown[] }> = [];
  const db = (hits: { ps?: boolean; rm?: boolean }) => ({
    query: async (sql: string, params: unknown[]) => {
      seen.push({ sql, params });
      const isPs = /privacy_suppressions/.test(sql);
      return { rows: (isPs ? hits.ps : hits.rm) ? [{ "?column?": 1 }] : [], rowCount: (isPs ? hits.ps : hits.rm) ? 1 : 0 };
    },
  });
  assert.equal(await findBlockedAdminTarget(db({ ps: true }) as never, { handles: ["@A", "a"], xUserIds: ["1", "", null] }), "privacy_deleted");
  assert.deepEqual(seen[0]!.params, [["1"], ["a"]]);
  assert.equal(await findBlockedAdminTarget(db({ rm: true }) as never, { handles: ["b"], xUserIds: [] }), "removed");
  assert.equal(await findBlockedAdminTarget(db({}) as never, { handles: ["c"], xUserIds: ["2"] }), null);
  const before = seen.length;
  assert.equal(await findBlockedAdminTarget(db({ ps: true }) as never, { handles: ["", null], xUserIds: [undefined] }), null);
  assert.equal(seen.length, before, "no query without identifiers");
});
