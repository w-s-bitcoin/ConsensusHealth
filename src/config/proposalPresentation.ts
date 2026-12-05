/**
 * Proposal-aware presentation: stance wording, stance colours and question
 * context. Internal stance values (against / neutral / approve) never change;
 * only what each proposal shows for them does.
 *
 * BIP proposals resolve to exactly the wording and per-surface colours the app
 * used before topics existed. A non-BIP topic gets its own wording and renders
 * its middle answer white on every surface (plan §7.4).
 */

import { STANCE_COLORS } from "../utils/stanceColors";

export type StanceKey = "against" | "neutral" | "approve";

/** Every UI surface that colours a stance. Values differ per surface by design. */
export type StanceColorSurface =
  /** Stance chooser buttons, statistics bars/dots, halo export ring, flight borders. */
  | "base"
  /** Avatar rings / nodes on the galaxy canvas. */
  | "ring"
  /** Stance-list column titles and headers. */
  | "header"
  /** Stance words in statistics rows and legends. */
  | "word"
  /** Overview mini-galaxy stars. */
  | "overviewStar"
  /** Overview breakdown swatches. */
  | "overviewSwatch"
  /** Overview "Your stance" value. */
  | "overviewValue";

export type StanceLabel = { full: string; short: string };

export type ProposalContextBlock = { heading: string; body: string };
export type ProposalSourceLink = { label: string; href: string };

export type ProposalPresentation = {
  kind: "bip" | "topic";
  /** "proposal" or "question" — used in generic copy. */
  noun: string;
  labels: Record<StanceKey, StanceLabel>;
  /** CSS modifier for the neutral toolbar chip (`stanceSeg--gray` / `stanceSeg--white`). */
  neutralChipClass: string;
  question?: string;
  scope?: string;
  context?: ProposalContextBlock[];
  sources?: ProposalSourceLink[];
};

/** Unset / no recorded response stays grey in every presentation. */
export const UNSET_STANCE_COLOR = "#9ca3af";

const WHITE = "#ffffff";

/** BIP colours, pinned to the exact values each surface used before this change. */
const BIP_COLORS: Record<StanceColorSurface, Record<StanceKey, string>> = {
  base: { ...STANCE_COLORS },
  ring: {
    against: "rgba(220, 38, 38, 0.9)",
    neutral: "rgba(156, 163, 175, 0.9)",
    approve: "rgba(34, 197, 94, 0.9)",
  },
  header: { against: "#ef4444", neutral: "#cbd5e1", approve: "#22c55e" },
  word: { against: STANCE_COLORS.against, neutral: WHITE, approve: STANCE_COLORS.approve },
  overviewStar: {
    against: STANCE_COLORS.against,
    neutral: "rgba(226,232,240,0.72)",
    approve: STANCE_COLORS.approve,
  },
  overviewSwatch: {
    against: STANCE_COLORS.against,
    neutral: "rgba(226,232,240,0.85)",
    approve: STANCE_COLORS.approve,
  },
  overviewValue: {
    against: STANCE_COLORS.against,
    neutral: "rgba(226, 232, 240, 0.92)",
    approve: STANCE_COLORS.approve,
  },
};

/** Topic colours: red/green unchanged, the middle answer is white everywhere. */
const TOPIC_COLORS: Record<StanceColorSurface, Record<StanceKey, string>> = {
  base: { ...BIP_COLORS.base, neutral: WHITE },
  ring: { ...BIP_COLORS.ring, neutral: "rgba(255, 255, 255, 0.9)" },
  header: { ...BIP_COLORS.header, neutral: WHITE },
  word: { ...BIP_COLORS.word, neutral: WHITE },
  overviewStar: { ...BIP_COLORS.overviewStar, neutral: "rgba(255,255,255,0.72)" },
  overviewSwatch: { ...BIP_COLORS.overviewSwatch, neutral: WHITE },
  overviewValue: { ...BIP_COLORS.overviewValue, neutral: WHITE },
};

const BIP_PRESENTATION: ProposalPresentation = {
  kind: "bip",
  noun: "proposal",
  labels: {
    against: { full: "Against", short: "Against" },
    neutral: { full: "Neutral", short: "Neutral" },
    approve: { full: "Approve", short: "Approve" },
  },
  neutralChipClass: "stanceSeg--gray",
};

const QUANTUM_FREEZE_PRESENTATION: ProposalPresentation = {
  kind: "topic",
  noun: "question",
  labels: {
    against: { full: "Never freeze", short: "Never freeze" },
    neutral: { full: "Undecided", short: "Undecided" },
    approve: { full: "Freeze vulnerable coins", short: "Freeze coins" },
  },
  neutralChipClass: "stanceSeg--white",
  question: "Freeze coins to prevent quantum theft?",
  scope:
    "Should Bitcoin change its rules to freeze quantum-vulnerable coins that have not moved to quantum-resistant protection, potentially including coins attributed to Satoshi?",
  context: [
    {
      heading: "What “freeze” means",
      body:
        "Affected coins could no longer be spent under their existing signature rules. Which coins qualify, when, and whether owners could later recover them are all disputed. Your answer records a position on the principle, not on a specific proposal.",
    },
    {
      heading: "The concern",
      body:
        "A sufficiently capable future quantum computer could derive private keys from exposed public keys and spend vulnerable coins. Nobody knows when, or whether, that will be practical.",
    },
    {
      heading: "Why some say yes",
      body:
        "Freezing would stop an attacker from taking vulnerable coins and keep genuinely lost coins from re-entering circulation through theft. Proposed migration and recovery mechanisms differ.",
    },
    {
      heading: "Why some say no",
      body:
        "It would override existing spending rights and could lock out legitimate owners who have not migrated.",
    },
    {
      heading: "Keep in mind",
      body:
        "Inactivity does not prove keys are lost. Not every early coin is proven to belong to Satoshi, and vulnerable coins are not necessarily old.",
    },
    {
      heading: "What this is",
      body:
        "A self-selected map of public opinion — not a binding Bitcoin vote, not a representative measure of consensus, and not proof of coin ownership.",
    },
  ],
  sources: [
    {
      label: "Question that prompted this topic (X)",
      href: "https://x.com/Pledditor/status/2128968991217504455",
    },
    { label: "Follow-up post (X)", href: "https://x.com/Pledditor/status/2128974704702521593" },
    {
      label: "Michael Saylor's post on quantum-vulnerable signatures (X)",
      href: "https://x.com/saylor/status/2128846447642812588",
    },
    {
      label: "BIP-360 — draft, background on public-key exposure",
      href: "https://github.com/bitcoin/bips/blob/master/bip-0360.mediawiki",
    },
    {
      label: "BIP-361 — draft, migration/sunset discussion",
      href: "https://github.com/bitcoin/bips/blob/master/bip-0361.mediawiki",
    },
  ],
};

const TOPIC_PRESENTATIONS: Record<string, ProposalPresentation> = {
  "quantum-freeze": QUANTUM_FREEZE_PRESENTATION,
};

/** Generic fallback for a topic without bespoke copy: neutral wording, white middle. */
const GENERIC_TOPIC_PRESENTATION: ProposalPresentation = {
  kind: "topic",
  noun: "question",
  labels: {
    against: { full: "No", short: "No" },
    neutral: { full: "Don't know", short: "Don't know" },
    approve: { full: "Yes", short: "Yes" },
  },
  neutralChipClass: "stanceSeg--white",
};

type ProposalLike = { id?: unknown; bipNumber?: number | null } | null | undefined;

function presentationKind(proposal: ProposalLike): "bip" | "topic" {
  if (!proposal) return "bip";
  return typeof proposal.bipNumber === "number" ? "bip" : "topic";
}

export function getProposalPresentation(proposal: ProposalLike): ProposalPresentation {
  if (presentationKind(proposal) === "bip") return BIP_PRESENTATION;
  const id = String(proposal?.id ?? "").trim().toLowerCase();
  return TOPIC_PRESENTATIONS[id] ?? GENERIC_TOPIC_PRESENTATION;
}

export function normalizeStanceKey(value: unknown): StanceKey | null {
  const v = String(value ?? "").trim().toLowerCase();
  if (v === "against") return "against";
  if (v === "neutral") return "neutral";
  if (v === "approve" || v === "support") return "approve";
  return null;
}

/** Full stance label ("Never freeze" / "Against"). Empty string for unknown values. */
export function stanceLabel(proposal: ProposalLike, stance: unknown): string {
  const key = normalizeStanceKey(stance);
  return key ? getProposalPresentation(proposal).labels[key].full : "";
}

/** Short stance label for tight UI ("Freeze coins" / "Approve"). Empty string for unknown values. */
export function stanceShortLabel(proposal: ProposalLike, stance: unknown): string {
  const key = normalizeStanceKey(stance);
  return key ? getProposalPresentation(proposal).labels[key].short : "";
}

/** Full label map, convenient for components that iterate over stances. */
export function stanceLabels(proposal: ProposalLike): Record<StanceKey, string> {
  const l = getProposalPresentation(proposal).labels;
  return { against: l.against.full, neutral: l.neutral.full, approve: l.approve.full };
}

export function stanceShortLabels(proposal: ProposalLike): Record<StanceKey, string> {
  const l = getProposalPresentation(proposal).labels;
  return { against: l.against.short, neutral: l.neutral.short, approve: l.approve.short };
}

/** Colour for a stance on a surface; unknown / unset stances are grey. */
export function stanceColor(proposal: ProposalLike, stance: unknown, surface: StanceColorSurface = "base"): string {
  const key = normalizeStanceKey(stance);
  if (!key) return UNSET_STANCE_COLOR;
  const table = presentationKind(proposal) === "bip" ? BIP_COLORS : TOPIC_COLORS;
  return table[surface][key];
}

export function stanceColors(proposal: ProposalLike, surface: StanceColorSurface = "base"): Record<StanceKey, string> {
  const table = presentationKind(proposal) === "bip" ? BIP_COLORS : TOPIC_COLORS;
  return { ...table[surface] };
}

/** Noun used in generic copy: "proposal" for BIPs, "question" for topics. */
export function proposalNoun(proposal: ProposalLike): string {
  return getProposalPresentation(proposal).noun;
}
