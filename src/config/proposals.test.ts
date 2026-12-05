import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_PROPOSAL_ID,
  DISTANT_GALAXIES_VISIBLE_LIMIT,
  FALLBACK_PROPOSALS,
  LANDING_PROPOSAL_ID,
  getProposalByBipNumber,
  mapApiProposal,
  parseProposalFromPathname,
  proposalPath,
  recognizeProposalPath,
  resolveLandingProposalId,
  proposalGithubUrl,
  resolveProposalId,
  adjacentProposals,
  selectDistantProposals,
  statisticsActionLabel,
  statisticsModalCopy,
} from "./proposals.js";
import { normalizeIncomingProposalId } from "../utils/proposalNavigation.js";
import { resolveThemeKey, getTheme } from "./proposalThemes.js";

test("frontend resolveProposalId matches bip numbers", () => {
  assert.equal(resolveProposalId("54"), "bip54");
  assert.equal(resolveProposalId("bip448"), "bip448");
  assert.equal(resolveProposalId("460"), "bip460");
  assert.equal(resolveProposalId("BIP-460"), "bip460");
  assert.equal(resolveProposalId("xyz"), DEFAULT_PROPOSAL_ID);
});

test("parseProposalFromPathname reads /bip/:n, /topic/:slug and maps / to the landing topic", () => {
  assert.equal(parseProposalFromPathname("/bip/110"), "bip110");
  assert.equal(parseProposalFromPathname("/bip/54"), "bip54");
  assert.equal(parseProposalFromPathname("/bip/448"), "bip448");
  assert.equal(parseProposalFromPathname("/bip/460"), "bip460");
  assert.equal(parseProposalFromPathname("/bip/54/"), "bip54");
  assert.equal(parseProposalFromPathname("/bip/54?x=1#y"), "bip54");
  assert.equal(parseProposalFromPathname("/topic/quantum-freeze"), "quantum-freeze");
  assert.equal(parseProposalFromPathname("/topic/quantum-freeze/"), "quantum-freeze");
  assert.equal(parseProposalFromPathname("/"), LANDING_PROPOSAL_ID);
  assert.equal(parseProposalFromPathname(""), LANDING_PROPOSAL_ID);
  assert.equal(LANDING_PROPOSAL_ID, "quantum-freeze");
});

test("unknown paths fall back to the landing galaxy; strict recognizer returns null", () => {
  for (const path of ["/foo", "/bip/999", "/bip/0", "/topic/nope", "/topic/", "/topic/bip54", "/overviewx"]) {
    assert.equal(parseProposalFromPathname(path, FALLBACK_PROPOSALS), LANDING_PROPOSAL_ID, path);
    assert.equal(recognizeProposalPath(path, FALLBACK_PROPOSALS), null, path);
  }
  assert.equal(recognizeProposalPath("/topic/quantum-freeze", FALLBACK_PROPOSALS), "quantum-freeze");
  assert.equal(recognizeProposalPath("/bip/110", FALLBACK_PROPOSALS), "bip110");
});

test("proposalPath: /bip/:n for BIPs, /topic/:slug for topics, never /bip/0", () => {
  assert.equal(proposalPath("bip54"), "/bip/54");
  assert.equal(proposalPath("bip110"), "/bip/110");
  assert.equal(proposalPath("quantum-freeze"), "/topic/quantum-freeze");
  assert.equal(proposalPath("nope"), "/");
  assert.equal(getProposalByBipNumber(0), null);
});

test("DEFAULT_PROPOSAL_ID stays BIP110 and differs from the landing galaxy", () => {
  assert.equal(DEFAULT_PROPOSAL_ID, "bip110");
  assert.notEqual(LANDING_PROPOSAL_ID, DEFAULT_PROPOSAL_ID);
  // Omitted id still falls back to BIP110 for the compatibility resolver.
  assert.equal(resolveProposalId(""), DEFAULT_PROPOSAL_ID);
});

test("resolveLandingProposalId: landing topic, else first accessible, else BIP110", () => {
  assert.equal(resolveLandingProposalId(FALLBACK_PROPOSALS), "quantum-freeze");
  const withoutTopic = FALLBACK_PROPOSALS.filter((p) => p.id !== "quantum-freeze");
  assert.equal(resolveLandingProposalId(withoutTopic), "bip110");
  const reordered = [...withoutTopic].reverse().map((p, i) => ({ ...p, order: i }));
  assert.equal(resolveLandingProposalId(reordered), "bip460");
  assert.equal(resolveLandingProposalId([]), "bip110");
});

test("mapApiProposal keeps a null/zero BIP number as a topic", () => {
  const base = {
    id: "quantum-freeze",
    short_name: "Coin freeze",
    title: "Coin freeze",
    description: "x",
    order: 0,
    admin_only: false,
    theme_key: "nebula-blue",
    empty_message: "e",
  };
  for (const bip_number of [null, 0, undefined, Number.NaN]) {
    const mapped = mapApiProposal({ ...base, bip_number } as never);
    assert.equal(mapped.bipNumber, null, String(bip_number));
    assert.equal(mapped.kind, "topic");
    assert.equal(mapped.themeKey, "nebula-blue");
  }
  const bip = mapApiProposal({ ...base, id: "bip54", bip_number: 54 });
  assert.equal(bip.bipNumber, 54);
  assert.equal(bip.kind, "bip");
});

test("fallback catalog mirrors the server seed catalog", () => {
  const serverSrc = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "server", "src", "proposalCatalog.ts"),
    "utf8"
  );
  for (const p of FALLBACK_PROPOSALS) {
    const re = new RegExp(
      `id: "${p.id}",\\s*bipNumber: ${p.bipNumber === null ? "null" : p.bipNumber},[\\s\\S]*?order: ${p.order},[\\s\\S]*?status: "${p.status}",\\s*themeKey: "${p.themeKey}"`
    );
    assert.match(serverSrc, re, p.id);
  }
});

test("non-admin can open public ongoing proposals from the accessible catalog", () => {
  assert.equal(normalizeIncomingProposalId("bip54", false, FALLBACK_PROPOSALS), "bip54");
  assert.equal(normalizeIncomingProposalId("bip54", true, FALLBACK_PROPOSALS), "bip54");
  assert.equal(normalizeIncomingProposalId("bip460", false, FALLBACK_PROPOSALS), "bip460");
  assert.equal(normalizeIncomingProposalId("bip460", true, FALLBACK_PROPOSALS), "bip460");
});

test("catalog order drives adjacency wrap", () => {
  const { prev, next, current } = adjacentProposals("bip110", FALLBACK_PROPOSALS);
  assert.equal(current.id, "bip110");
  assert.equal(prev.id, "quantum-freeze");
  assert.equal(next.id, "bip54");
  const fromTopic = adjacentProposals("quantum-freeze", FALLBACK_PROPOSALS);
  assert.equal(fromTopic.prev.id, "bip460");
  assert.equal(fromTopic.next.id, "bip110");
});

test("mapApiProposal uses validated theme_key only", () => {
  const mapped = mapApiProposal({
    id: "bip54",
    bip_number: 54,
    short_name: "BIP54",
    title: "BIP-54",
    description: "x",
    order: 1,
    admin_only: true,
    theme_key: "not-a-real-theme",
    empty_message: "empty",
  });
  assert.equal(resolveThemeKey("not-a-real-theme"), "nebula-red");
  assert.equal(mapped.themeKey, "nebula-red");
  assert.equal(mapped.visualTheme.accent, getTheme("nebula-red").accent);
});

test("unknown theme_key falls back safely", () => {
  assert.equal(resolveThemeKey("javascript:alert(1)"), "nebula-red");
});

test("invalid URL proposal falls back to the landing galaxy", () => {
  assert.equal(parseProposalFromPathname("/bip/999", FALLBACK_PROPOSALS), LANDING_PROPOSAL_ID);
  assert.equal(normalizeIncomingProposalId("bip999", true, FALLBACK_PROPOSALS), LANDING_PROPOSAL_ID);
  assert.equal(normalizeIncomingProposalId("quantum-freeze", false, FALLBACK_PROPOSALS), "quantum-freeze");
  assert.equal(normalizeIncomingProposalId("bip54", false, FALLBACK_PROPOSALS), "bip54");
});

test("distant galaxies are every accessible non-active proposal", () => {
  const active = "bip54";
  const distant = FALLBACK_PROPOSALS.filter((p) => p.enabled && p.id !== active).map((p) => p.id);
  assert.deepEqual(distant, ["quantum-freeze", "bip110", "bip448", "bip460"]);
});

test("proposal subtitles explain what each galaxy covers", () => {
  assert.equal(FALLBACK_PROPOSALS.find((p) => p.id === "bip110")?.description, "Reduced Data Temporary Softfork");
  assert.match(FALLBACK_PROPOSALS.find((p) => p.id === "bip54")?.description || "", /Consensus Cleanup/);
  assert.match(FALLBACK_PROPOSALS.find((p) => p.id === "bip448")?.description || "", /covenant building blocks/i);
  assert.match(
    FALLBACK_PROPOSALS.find((p) => p.id === "bip460")?.description || "",
    /Cross-Input Signature Aggregation/i
  );
});

test("proposalGithubUrl maps known BIPs and rejects unknowns", () => {
  assert.match(proposalGithubUrl("bip110") || "", /bip-0110\.mediawiki/);
  assert.match(proposalGithubUrl("BIP54") || "", /bip-0054\.md/);
  assert.match(proposalGithubUrl("bip448") || "", /bip-0448\.md/);
  assert.equal(
    proposalGithubUrl("bip460"),
    "https://github.com/fjahr/bips/blob/cf0d4f2142cd0504b16e86739167b1f7ab9a3a06/bip-XXXX.mediawiki"
  );
  assert.equal(proposalGithubUrl("bip999"), null);
});

test("BIP-460 is present after BIP-448 in the fallback catalog", () => {
  const ids = FALLBACK_PROPOSALS.filter((p) => p.enabled).map((p) => p.id);
  assert.deepEqual(ids, ["quantum-freeze", "bip110", "bip54", "bip448", "bip460"]);
  const bip460 = FALLBACK_PROPOSALS.find((p) => p.id === "bip460");
  assert.equal(bip460?.bipNumber, 460);
  assert.equal(bip460?.shortName, "BIP460");
  assert.equal(bip460?.title, "BIP-460");
  assert.equal(bip460?.adminOnly, false);
  assert.equal(bip460?.order, 4);
  assert.equal(bip460?.themeKey, "nebula-yellow");
  assert.equal(bip460?.status, "ongoing");
  assert.equal(FALLBACK_PROPOSALS.find((p) => p.id === "bip110")?.status, "final");
});

test("selectDistantProposals returns inactive galaxies in stable catalog order", () => {
  // From the landing topic every existing BIP stays reachable.
  const fromTopic = selectDistantProposals("quantum-freeze", FALLBACK_PROPOSALS).map((p) => p.id);
  assert.deepEqual(fromTopic, ["bip110", "bip54", "bip448", "bip460"]);
  const from110 = selectDistantProposals("bip110", FALLBACK_PROPOSALS).map((p) => p.id);
  assert.deepEqual(from110, ["quantum-freeze", "bip54", "bip448", "bip460"]);
  const from54 = selectDistantProposals("bip54", FALLBACK_PROPOSALS).map((p) => p.id);
  assert.deepEqual(from54, ["quantum-freeze", "bip110", "bip448", "bip460"]);
  const from460 = selectDistantProposals("bip460", FALLBACK_PROPOSALS).map((p) => p.id);
  assert.deepEqual(from460, ["quantum-freeze", "bip110", "bip54", "bip448"]);
  assert.ok(!from54.includes("bip54"));
  assert.equal(selectDistantProposals("bip110", FALLBACK_PROPOSALS, 2).length, 2);
});

test("selectDistantProposals caps visible distant galaxies at 4 while catalog stays full", () => {
  assert.ok(FALLBACK_PROPOSALS.length >= 4);
  for (const active of FALLBACK_PROPOSALS) {
    const distant = selectDistantProposals(active.id, FALLBACK_PROPOSALS);
    assert.ok(distant.length <= 4, `${active.id} showed ${distant.length}`);
    assert.ok(!distant.some((p) => p.id === active.id));
  }
  // Explicit high limit must not create a 10+ background stack.
  const padded = [
    ...FALLBACK_PROPOSALS,
    ...Array.from({ length: 12 }, (_, i) => ({
      ...FALLBACK_PROPOSALS[0],
      id: `bip9${i}`,
      bipNumber: 900 + i,
      title: `BIP-${900 + i}`,
      order: 100 + i,
    })),
  ];
  const distant = selectDistantProposals("bip110", padded, 64);
  assert.equal(DISTANT_GALAXIES_VISIBLE_LIMIT, 4);
  assert.equal(distant.length, DISTANT_GALAXIES_VISIBLE_LIMIT);
  assert.ok(padded.length > 10);
});

test("statistics labels and modal copy follow proposal status", () => {
  assert.equal(statisticsActionLabel(FALLBACK_PROPOSALS.find((p) => p.id === "bip110")), "Final Results");
  assert.equal(statisticsActionLabel(FALLBACK_PROPOSALS.find((p) => p.id === "bip54")), "Statistics");
  assert.equal(statisticsModalCopy(FALLBACK_PROPOSALS.find((p) => p.id === "bip110")).heading, "BIP-110 Final Results");
  assert.equal(statisticsModalCopy(FALLBACK_PROPOSALS.find((p) => p.id === "bip54")).heading, "BIP-54 Statistics");
  assert.match(statisticsModalCopy(FALLBACK_PROPOSALS.find((p) => p.id === "bip460")).subtitle, /ongoing/i);
  const topic = FALLBACK_PROPOSALS.find((p) => p.id === "quantum-freeze");
  assert.equal(statisticsActionLabel(topic), "Statistics");
  assert.equal(statisticsModalCopy(topic).heading, "Coin freeze Statistics");
  assert.match(statisticsModalCopy(topic).subtitle, /open question/i);
});

test("nebula-yellow is a validated theme and BIP-460 uses its accents", () => {
  assert.equal(resolveThemeKey("nebula-yellow"), "nebula-yellow");
  const yellow = getTheme("nebula-yellow");
  assert.match(yellow.accent, /#e8d48b/i);
  assert.match(yellow.accentSoft, /232,\s*212,\s*139/);
  assert.match(yellow.distantGlow, /202,\s*168,\s*68/);
  assert.match(yellow.nebulaFrom, /133,\s*98,\s*18/);
  const bip460 = FALLBACK_PROPOSALS.find((p) => p.id === "bip460");
  assert.equal(bip460?.themeKey, "nebula-yellow");
  assert.equal(bip460?.visualTheme.accent, yellow.accent);
  assert.equal(bip460?.visualTheme.distantGlow, yellow.distantGlow);
  assert.equal(bip460?.visualTheme.nebulaFrom, yellow.nebulaFrom);
});

test("reduced-motion hook subscribes to matchMedia change events", () => {
  const src = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "hooks", "usePrefersReducedMotion.js"),
    "utf8"
  );
  assert.match(src, /prefers-reduced-motion:\s*reduce/);
  assert.match(src, /addEventListener\("change"/);
  assert.match(src, /removeEventListener\("change"/);
});
