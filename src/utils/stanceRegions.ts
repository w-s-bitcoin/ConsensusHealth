/**
 * Stacked ("column") stance regions for narrow screens: against, neutral and
 * approve clouds one above the other, each sized from its members' total avatar
 * area, separated by equal edge gaps and centred as a group. Empty groups
 * collapse (no radius, no gap), so nothing is fabricated and one- or two-group
 * questions stay centred. Wide screens keep the horizontal row (App).
 */

export const STACKED_STANCE_MAX_WIDTH = 720;

export type StanceKey = "against" | "neutral" | "approve";
const ORDER: StanceKey[] = ["against", "neutral", "approve"];

/** True when the canvas is narrow enough to stack the stance clouds vertically. */
export function shouldStackStances(canvasWidth: number): boolean {
  return Number.isFinite(canvasWidth) && canvasWidth > 0 && canvasWidth < STACKED_STANCE_MAX_WIDTH;
}

/** Radius of a loosely packed blob whose members total `area` px² (~0.62 packing). */
export function blobRadius(area: number): number {
  return area > 0 ? Math.sqrt(area / 0.62 / Math.PI) : 0;
}

export type ColumnStanceRegions = {
  orientation: "column";
  stanceCenterX: Record<StanceKey, number>;
  stanceCenterY: Record<StanceKey, number>;
  radius: Record<StanceKey, number>;
  /** Along y (same field names as the row variant's x bounds). */
  redEnd: number;
  greyStart: number;
  greyEnd: number;
  greenStart: number;
  gapPx: number;
  width: number;
  height: number;
};

export function computeColumnStanceRegions(
  areas: Record<StanceKey, number>,
  width: number,
  height: number
): ColumnStanceRegions | null {
  const radius = {
    against: blobRadius(areas.against || 0),
    neutral: blobRadius(areas.neutral || 0),
    approve: blobRadius(areas.approve || 0),
  };
  const active = ORDER.filter((k) => radius[k] > 0);
  if (!active.length) return null;
  const avg = active.reduce((s, k) => s + radius[k], 0) / active.length;
  const gap = Math.max(Math.max(12, height * 0.012), avg * 0.5);
  // Stack active groups top to bottom; centre the whole stack on height/2.
  const total = active.reduce((s, k) => s + 2 * radius[k], 0) + gap * (active.length - 1);
  let cursor = height / 2 - total / 2;
  const cy = { against: height / 2, neutral: height / 2, approve: height / 2 } as Record<StanceKey, number>;
  for (const k of active) {
    cy[k] = cursor + radius[k];
    cursor += 2 * radius[k] + gap;
  }
  // Collapsed (empty) groups sit at the boundary they would occupy.
  if (radius.against === 0) cy.against = (active.length ? cy[active[0]!] - radius[active[0]!] : height / 2);
  if (radius.approve === 0) {
    const last = active[active.length - 1]!;
    cy.approve = cy[last] + radius[last];
  }
  if (radius.neutral === 0) {
    cy.neutral = radius.against > 0 ? cy.against + radius.against + gap / 2 : cy.approve - radius.approve - gap / 2;
  }
  const cx = width / 2;
  return {
    orientation: "column",
    stanceCenterX: { against: cx, neutral: cx, approve: cx },
    stanceCenterY: cy,
    radius,
    redEnd: cy.against + radius.against,
    greyStart: cy.neutral - radius.neutral,
    greyEnd: cy.neutral + radius.neutral,
    greenStart: cy.approve - radius.approve,
    gapPx: gap,
    width,
    height,
  };
}
