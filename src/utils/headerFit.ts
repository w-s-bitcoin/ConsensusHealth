/**
 * Mobile header one-row fit (contract with the header CSS, `.appHeader--mobileInline`).
 *
 * The question title is centred on the viewport, so it needs equal room on both
 * sides: the row fits when 2·max(left, right) + title + 2·gap ≤ content width.
 * All inputs are intrinsic widths measured independently of the active layout
 * (so the class cannot feed back into its own decision). Hysteresis: enter only
 * with `enterSpare` px to spare, leave only once it no longer fits at all — no
 * oscillation at the boundary.
 */
export type HeaderFitInput = {
  /** Header content width (client width minus horizontal padding), px. */
  contentWidth: number;
  /** Brand icon + search group, px. */
  leftWidth: number;
  /** Options / login / own-stance / account controls, px. */
  rightWidth: number;
  /** Intrinsic title row (title + chevron/lock) plus trigger padding, px. */
  titleWidth: number;
  /** Minimum gap between the title and each side, px. */
  gap?: number;
};

export const HEADER_FIT_GAP_PX = 8;
export const HEADER_FIT_ENTER_SPARE_PX = 12;

export function headerSpare(i: HeaderFitInput): number {
  const gap = i.gap ?? HEADER_FIT_GAP_PX;
  return i.contentWidth - (2 * Math.max(i.leftWidth, i.rightWidth) + i.titleWidth + 2 * gap);
}

export function nextInline(prevInline: boolean, i: HeaderFitInput, enterSpare = HEADER_FIT_ENTER_SPARE_PX): boolean {
  const values = [i.contentWidth, i.leftWidth, i.rightWidth, i.titleWidth];
  if (!values.every((v) => Number.isFinite(v) && v >= 0) || i.contentWidth <= 0) return false;
  const spare = headerSpare(i);
  return prevInline ? spare >= 0 : spare >= enterSpare;
}
