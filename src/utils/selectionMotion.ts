/** Start and finish gently; unlike ease-out, growth does not begin at peak speed. */
export function selectionEase(progress: number): number {
  const t = Math.max(0, Math.min(1, Number(progress) || 0));
  return t * t * (3 - 2 * t);
}

/** Keep size-aware timing; another 10% quicker for both growth and shrink. */
export function selectionDuration(baseMs: number, sizeChangePx: number): number {
  return Math.min(560, baseMs + Math.max(0, sizeChangePx) * 1.6) * 0.8 * 0.9;
}
