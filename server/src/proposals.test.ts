import test from "node:test";
import assert from "node:assert/strict";
import {
  BIP110_COMPAT_PROPOSAL_ID,
  DEFAULT_PROPOSAL_ID,
  getProposalSeedByBipNumber,
  listEnabledProposals,
  proposalKind,
  resolveProposalId,
  tryResolveProposalId,
  isValidThemeKey,
  getProposalSeedById,
} from "./proposalCatalog.js";
import { resolveProposalAccess } from "./proposals.js";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

test("resolveProposalId accepts bip ids and numbers; invalid falls back to bip110", () => {
  assert.equal(resolveProposalId("bip110"), "bip110");
  assert.equal(resolveProposalId("110"), "bip110");
  assert.equal(resolveProposalId("BIP-54"), "bip54");
  assert.equal(resolveProposalId("448"), "bip448");
  assert.equal(resolveProposalId("460"), "bip460");
  assert.equal(resolveProposalId("BIP-460"), "bip460");
  assert.equal(resolveProposalId("nope"), DEFAULT_PROPOSAL_ID);
  assert.equal(resolveProposalId(""), DEFAULT_PROPOSAL_ID);
});

test("tryResolveProposalId returns null for unknown ids", () => {
  assert.equal(tryResolveProposalId("nope"), null);
  assert.equal(tryResolveProposalId("bip54"), "bip54");
});

test("enabled proposals: landing topic first, then bip110/54/448/460 in display order", () => {
  const list = listEnabledProposals();
  assert.deepEqual(
    list.map((p) => p.id),
    ["quantum-freeze", "bip110", "bip54", "bip448", "bip460"]
  );
  assert.match(list.find((p) => p.id === "bip448")?.description || "", /covenant building blocks/i);
});

test("resolveProposalAccess allows public galaxies for everyone; draft would stay admin-only", () => {
  assert.equal(resolveProposalAccess({ rawProposal: "bip110", sessionHandle: "alice" }).allowed, true);
  assert.equal(resolveProposalAccess({ rawProposal: "bip54", sessionHandle: "alice" }).allowed, true);
  assert.equal(resolveProposalAccess({ rawProposal: "bip54", sessionHandle: "zndtoshi" }).allowed, true);
  assert.equal(resolveProposalAccess({ rawProposal: "448", sessionHandle: "@ZndToshi" }).allowed, true);
  assert.equal(resolveProposalAccess({ rawProposal: "bip448", sessionHandle: null }).allowed, true);
  assert.equal(resolveProposalAccess({ rawProposal: "bip460", sessionHandle: "alice" }).allowed, true);
  assert.equal(resolveProposalAccess({ rawProposal: "460", sessionHandle: "zndtoshi" }).allowed, true);
  assert.equal(resolveProposalAccess({ rawProposal: "BIP-460", sessionHandle: null }).allowed, true);
});

test("ensureProposalSchema uses advisory lock and migration version", () => {
  const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "proposals.ts"), "utf8");
  const catalog = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "proposalCatalog.ts"),
    "utf8"
  );
  assert.match(src, /pg_advisory_xact_lock/);
  assert.match(src, /schema_migrations/);
  assert.match(catalog, /2026-07-consensus-universe-v1/);
  assert.match(src, /legacy_stance_history_id/);
  assert.match(src, /ON CONFLICT \(legacy_stance_history_id\) DO NOTHING/);
  assert.match(src, /ROLLBACK/);
});

test("nebula-yellow is a validated server theme key used by BIP-460", () => {
  assert.equal(isValidThemeKey("nebula-yellow"), true);
  assert.equal(isValidThemeKey("nebula-red"), true);
  assert.equal(isValidThemeKey("not-a-theme"), false);
  assert.equal(getProposalSeedById("bip460")?.themeKey, "nebula-yellow");
  assert.equal(getProposalSeedById("bip460")?.status, "ongoing");
  assert.equal(getProposalSeedById("bip110")?.status, "final");
  assert.equal(getProposalSeedById("bip54")?.adminOnly, false);
});

test("DEFAULT_PROPOSAL_ID stays the BIP110 compatibility identity", () => {
  assert.equal(DEFAULT_PROPOSAL_ID, "bip110");
  assert.equal(BIP110_COMPAT_PROPOSAL_ID, "bip110");
  // Omitted proposal still means BIP110 for legacy API callers.
  assert.equal(resolveProposalId(""), "bip110");
  assert.equal(resolveProposalId(undefined), "bip110");
  assert.equal(resolveProposalAccess({ rawProposal: "", sessionHandle: null }).proposalId, "bip110");
  assert.equal(resolveProposalAccess({ rawProposal: undefined, sessionHandle: "alice" }).proposalId, "bip110");
});

test("quantum-freeze topic seed: no BIP number, ongoing, public, empty, blue theme", () => {
  const seed = getProposalSeedById("quantum-freeze");
  assert.ok(seed);
  assert.equal(seed!.bipNumber, null);
  assert.equal(proposalKind(seed), "topic");
  assert.equal(seed!.status, "ongoing");
  assert.equal(seed!.adminOnly, false);
  assert.equal(seed!.enabled, true);
  assert.equal(seed!.order, 0);
  assert.equal(seed!.themeKey, "nebula-blue");
  assert.equal(seed!.shortName, "Coin freeze");
  assert.equal(seed!.description, "Freeze coins to prevent quantum theft?");
  assert.equal(isValidThemeKey("nebula-blue"), true);
  for (const id of ["bip110", "bip54", "bip448", "bip460"]) {
    assert.equal(proposalKind(getProposalSeedById(id)), "bip");
  }
});

test("topic resolves only by exact id; numbers and bip-forms never resolve to it", () => {
  assert.equal(tryResolveProposalId("quantum-freeze"), "quantum-freeze");
  assert.equal(tryResolveProposalId(" QUANTUM-FREEZE "), "quantum-freeze");
  assert.equal(tryResolveProposalId("0"), null);
  assert.equal(tryResolveProposalId("bip0"), null);
  assert.equal(tryResolveProposalId("freeze"), null);
  assert.equal(tryResolveProposalId("quantum"), null);
  assert.equal(tryResolveProposalId("quantum-freeze/x"), null);
  assert.equal(tryResolveProposalId(""), null);
  assert.equal(getProposalSeedByBipNumber(0), null);
  // Legacy forms unchanged.
  assert.equal(tryResolveProposalId("bip110"), "bip110");
  assert.equal(tryResolveProposalId("110"), "bip110");
  assert.equal(tryResolveProposalId("BIP-54"), "bip54");
  assert.equal(resolveProposalAccess({ rawProposal: "quantum-freeze", sessionHandle: null }).allowed, true);
});

test("schema change for topics is non-destructive and does not bump the migration version", () => {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const src = fs.readFileSync(path.join(dir, "proposals.ts"), "utf8");
  const catalog = fs.readFileSync(path.join(dir, "proposalCatalog.ts"), "utf8");
  assert.match(src, /ALTER TABLE proposals ALTER COLUMN bip_number DROP NOT NULL/);
  assert.match(src, /bip_number INTEGER UNIQUE,/);
  assert.doesNotMatch(src, /bip_number INTEGER NOT NULL/);
  assert.match(src, /bip_number ASC NULLS LAST/);
  assert.match(catalog, /CONSENSUS_UNIVERSE_MIGRATION_VERSION = "2026-07-consensus-universe-v1"/);
  assert.doesNotMatch(src, /DROP TABLE/i);
});

test("server code never references the frontend landing concept", () => {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    assert.doesNotMatch(text, /LANDING_PROPOSAL_ID|resolveLandingProposalId/, f);
  }
  // BIP110 gates use the compat identity.
  const index = fs.readFileSync(path.join(dir, "index.ts"), "utf8");
  assert.match(index, /if \(proposalId === BIP110_COMPAT_PROPOSAL_ID\)/);
  const surfaces = fs.readFileSync(path.join(dir, "communityPublicSurfaces.ts"), "utf8");
  assert.match(surfaces, /if \(proposalId !== BIP110_COMPAT_PROPOSAL_ID\)/);
});
