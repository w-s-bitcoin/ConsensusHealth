import { looksLikeStanceExplanationUrl } from "./stanceExplanationUrl";

/** What the UI may show for an account's stance explanation on the current question. */
export type ExplanationDisplay = {
  /** Plain text (rendered as text, never HTML); empty when the explanation is link-only. */
  text: string;
  /** Safe https x.com/twitter.com status link, or null when text-only / unsafe. */
  url: string | null;
};

function normStance(value: unknown): string {
  const v = String(value ?? "").trim().toLowerCase();
  return v === "support" ? "approve" : v;
}

/**
 * Single eligibility rule shared by the badge, the "With explanations" filter,
 * accessible labels and the detail card.
 *
 * Eligible when the explanation has non-empty text OR a safe status link (either
 * suffices) and is not known to belong to a different stance or question.
 */
export function explanationForDisplay(
  explanation: unknown,
  currentStance: unknown,
  currentProposalId?: unknown
): ExplanationDisplay | null {
  if (!explanation || typeof explanation !== "object") return null;
  const exp = explanation as Record<string, unknown>;
  const verified = normStance(exp.stance_at_verification);
  const stance = normStance(currentStance);
  if (verified && (!stance || verified !== stance)) return null;
  const proposal = String(exp.proposal_id ?? "").trim();
  const current = String(currentProposalId ?? "").trim();
  if (proposal && current && proposal !== current) return null;
  const text = typeof exp.tweet_text === "string" ? exp.tweet_text.trim() : "";
  const rawUrl = String(exp.canonical_url ?? "").trim();
  const url = rawUrl && looksLikeStanceExplanationUrl(rawUrl) ? rawUrl : null;
  if (!text && !url) return null;
  return { text, url };
}

export const HAS_EXPLANATION_LABEL = "Has stance explanation";
