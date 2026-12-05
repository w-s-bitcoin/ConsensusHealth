import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FALLBACK_PROPOSALS } from "./proposals.js";
import {
  UNSET_STANCE_COLOR,
  getProposalPresentation,
  stanceColor,
  stanceColors,
  stanceLabel,
  stanceLabels,
  stanceShortLabels,
  type StanceColorSurface,
} from "./proposalPresentation.js";
import { haloColorForStance } from "../utils/haloAvatarAdmin.js";
import { buildHistoryPanelView } from "../utils/avatarStanceHistoryPanel.js";
import { distantLayout, CANONICAL_DISTANT_SLOTS } from "../utils/distantGalaxyLayout.js";

const topic = FALLBACK_PROPOSALS.find((p) => p.id === "quantum-freeze")!;
const bips = FALLBACK_PROPOSALS.filter((p) => p.bipNumber != null);

/** Literal per-surface values the app used before topics existed. */
const PINNED_BIP: Record<StanceColorSurface, Record<"against" | "neutral" | "approve", string>> = {
  base: { against: "#ef4444", neutral: "#9ca3af", approve: "#22c55e" },
  ring: {
    against: "rgba(220, 38, 38, 0.9)",
    neutral: "rgba(156, 163, 175, 0.9)",
    approve: "rgba(34, 197, 94, 0.9)",
  },
  header: { against: "#ef4444", neutral: "#cbd5e1", approve: "#22c55e" },
  word: { against: "#ef4444", neutral: "#ffffff", approve: "#22c55e" },
  overviewStar: { against: "#ef4444", neutral: "rgba(226,232,240,0.72)", approve: "#22c55e" },
  overviewSwatch: { against: "#ef4444", neutral: "rgba(226,232,240,0.85)", approve: "#22c55e" },
  overviewValue: { against: "#ef4444", neutral: "rgba(226, 232, 240, 0.92)", approve: "#22c55e" },
};

test("every BIP keeps its exact pre-existing colour on every surface", () => {
  assert.equal(bips.length, 4);
  for (const bip of bips) {
    for (const surface of Object.keys(PINNED_BIP) as StanceColorSurface[]) {
      assert.deepEqual(stanceColors(bip, surface), PINNED_BIP[surface], `${bip.id}/${surface}`);
    }
  }
  // No proposal at all (legacy callers) behaves like a BIP.
  assert.deepEqual(stanceColors(null, "base"), PINNED_BIP.base);
});

test("topic middle answer is white on every surface; red and green unchanged", () => {
  for (const surface of Object.keys(PINNED_BIP) as StanceColorSurface[]) {
    const c = stanceColors(topic, surface);
    assert.match(c.neutral, /^(#ffffff|rgba\(255, ?255, ?255, ?[\d.]+\))$/, surface);
    assert.equal(c.against, PINNED_BIP[surface].against, surface);
    assert.equal(c.approve, PINNED_BIP[surface].approve, surface);
  }
  assert.equal(stanceColor(topic, "neutral", "base"), "#ffffff");
  assert.equal(stanceColor(topic, "neutral", "ring"), "rgba(255, 255, 255, 0.9)");
});

test("unset / unknown stance stays grey in both presentations", () => {
  for (const p of [topic, bips[0]]) {
    assert.equal(stanceColor(p, null), UNSET_STANCE_COLOR);
    assert.equal(stanceColor(p, ""), UNSET_STANCE_COLOR);
    assert.equal(stanceColor(p, "maybe"), UNSET_STANCE_COLOR);
  }
  assert.equal(UNSET_STANCE_COLOR, "#9ca3af");
  assert.notEqual(stanceColor(topic, "neutral"), UNSET_STANCE_COLOR);
});

test("labels: BIP wording unchanged; topic full and short forms", () => {
  for (const bip of bips) {
    assert.deepEqual(stanceLabels(bip), { against: "Against", neutral: "Neutral", approve: "Approve" });
    assert.deepEqual(stanceShortLabels(bip), { against: "Against", neutral: "Neutral", approve: "Approve" });
  }
  assert.deepEqual(stanceLabels(topic), {
    against: "Never freeze",
    neutral: "Undecided",
    approve: "Freeze vulnerable coins",
  });
  assert.deepEqual(stanceShortLabels(topic), { against: "Never freeze", neutral: "Undecided", approve: "Freeze coins" });
  assert.equal(stanceLabel(topic, "support"), "Freeze vulnerable coins");
  assert.equal(stanceLabel(topic, "nonsense"), "");
});

test("topic context content matches the approved copy and stays neutral", () => {
  const p = getProposalPresentation(topic);
  assert.equal(p.kind, "topic");
  assert.equal(p.question, "Freeze coins to prevent quantum theft?");
  assert.match(p.scope || "", /potentially including coins attributed to Satoshi\?$/);
  const text = (p.context || []).map((b) => `${b.heading} ${b.body}`).join(" ");
  assert.match(text, /not a binding Bitcoin vote/);
  assert.match(text, /Inactivity does not prove keys are lost/);
  assert.match(text, /Nobody knows when, or whether/);
  assert.doesNotMatch(text, /has already happened/i);
  const hrefs = (p.sources || []).map((s) => s.href);
  assert.deepEqual(hrefs, [
    "https://x.com/Pledditor/status/2128968991217504455",
    "https://x.com/Pledditor/status/2128974704702521593",
    "https://x.com/saylor/status/2128846447642812588",
    "https://github.com/bitcoin/bips/blob/master/bip-0360.mediawiki",
    "https://github.com/bitcoin/bips/blob/master/bip-0361.mediawiki",
  ]);
  // Never characterize Saylor as endorsing a freeze.
  assert.doesNotMatch(JSON.stringify(p), /Saylor[^"]*(endorse|supports? freez)/i);
});

test("halo export ring: BIP unchanged, topic middle answer white", () => {
  assert.equal(haloColorForStance("neutral"), "#9ca3af");
  assert.equal(haloColorForStance("neutral", bips[0]), "#9ca3af");
  assert.equal(haloColorForStance("neutral", topic), "#ffffff");
});

test("avatar history panel uses the proposal's labels", () => {
  const events = [
    { new_stance: "neutral", previous_stance: null, changed_at: "2026-12-01T00:00:00Z", changed_by: "user" },
    { new_stance: "against", previous_stance: "neutral", changed_at: "2026-12-02T00:00:00Z", changed_by: "user" },
  ] as never;
  const view = buildHistoryPanelView(events, "against", stanceLabels(topic));
  assert.equal(view.kind, "timeline");
  if (view.kind === "timeline") assert.deepEqual(view.rows.map((r) => r.label), ["Never freeze", "Undecided"]);
  const legacy = buildHistoryPanelView(events, "against");
  if (legacy.kind === "timeline") assert.deepEqual(legacy.rows.map((r) => r.label), ["Against", "Neutral"]);
});

test("distant layout: topic has its own slot; the four BIP slots did not move", () => {
  assert.deepEqual(CANONICAL_DISTANT_SLOTS.bip110, { x: 7, y: 17, scale: 0.72, rotate: -3.2 });
  assert.deepEqual(CANONICAL_DISTANT_SLOTS.bip54, { x: 93, y: 17, scale: 0.68, rotate: 2.4 });
  assert.deepEqual(CANONICAL_DISTANT_SLOTS.bip448, { x: 7, y: 36, scale: 0.7, rotate: 4.1 });
  assert.deepEqual(CANONICAL_DISTANT_SLOTS.bip460, { x: 93, y: 36, scale: 0.66, rotate: -2.8 });
  const t = distantLayout("quantum-freeze");
  for (const id of ["bip110", "bip54", "bip448", "bip460"]) {
    const b = distantLayout(id);
    assert.ok(!(b.x === t.x && b.y === t.y), id);
  }
});

test("white chip variant exists alongside the untouched grey chip", () => {
  const css = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "index.css"),
    "utf8"
  );
  assert.match(css, /\.stanceSeg--gray \{\s*color: #b8c0cc;/);
  assert.match(css, /\.stanceSeg--gray\.is-active \{[^}]*border-color: rgba\(156, 163, 175, 0\.9\)/);
  assert.match(css, /\.stanceSeg--white \{\s*color: #ffffff;/);
  assert.match(css, /\.stanceSeg--white\.is-active \{[^}]*border-color: rgb\(255, 255, 255\)/);
});
