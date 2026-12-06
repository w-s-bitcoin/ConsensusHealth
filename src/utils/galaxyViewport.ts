/**
 * Galaxy viewport measurement + camera fit helpers.
 * Keep container measurements authoritative so window fallbacks cannot
 * oversize the canvas and push sparse fits into the clipped bottom-right.
 */

export type Size = { w: number; h: number };

/** Larger, higher desktop cloud; retain the taller card clearance on narrow screens. */
export function cloudFitViewport(height: number, width = Infinity): { top: number; height: number } {
  const h = Math.max(1, Number(height) || 1);
  // Short landscape canvases (phones on their side): the fixed card clearance
  // would eat a third of the height and leave a postage-stamp graph.
  if (Number.isFinite(width) && width > h * 1.3 && h < 480) {
    const top = Math.min(h * 0.1, 28);
    const bottom = Math.min(h * 0.06, 20);
    return { top, height: Math.max(1, h - top - bottom) };
  }
  const top = Math.min(h * 0.36, width < 720 ? 176 : 64);
  const bottom = Math.min(h * 0.08, 40);
  return { top, height: Math.max(1, h - top - bottom) };
}

/** A phone held upright: same thresholds as App's PHONE_PORTRAIT_MQ media query. */
export function isPhonePortraitViewport(viewportWidth: number, viewportHeight: number): boolean {
  const vw = Number(viewportWidth) || 0;
  const vh = Number(viewportHeight) || 0;
  return vw > 0 && vh > 0 && vw <= 600 && vw / vh <= 3 / 4;
}

/**
 * Top clearance of the fit area on an upright phone: room for the selected
 * user card that drops just below the header (the stance legend sits inside
 * this band too). Much smaller than the 176 px narrow-screen clearance, which
 * left dead space above the stacked clusters.
 */
export const PHONE_PORTRAIT_FIT_TOP = 72;

/** Fit area on an upright phone: card/legend clearance on top, bottom bar below. */
export function phonePortraitFitViewport(height: number): { top: number; height: number } {
  const h = Math.max(1, Number(height) || 1);
  const bottom = Math.min(80, h * 0.14);
  return { top: PHONE_PORTRAIT_FIT_TOP, height: Math.max(1, h - PHONE_PORTRAIT_FIT_TOP - bottom) };
}

/** The fit area the graph uses for a canvas of this size in this viewport. */
export function graphFitViewport(
  canvasHeight: number,
  canvasWidth: number,
  viewport: { width: number; height: number }
): { top: number; height: number } {
  return isPhonePortraitViewport(viewport.width, viewport.height)
    ? phonePortraitFitViewport(canvasHeight)
    : cloudFitViewport(canvasHeight, canvasWidth);
}

/** Prefer a real container rect; reject zero/invalid measurements. */
export function sizeFromContainerRect(rect: { width: number; height: number } | null | undefined): Size | null {
  if (!rect) return null;
  const rawW = Number(rect.width);
  const rawH = Number(rect.height);
  if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW < 1 || rawH < 1) return null;
  return { w: Math.round(rawW), h: Math.round(rawH) };
}

/**
 * Translate so the world-space bbox center lands at the viewport center
 * after applying fitScale (user pan/zoom applied separately).
 */
export function fitTranslationForBounds(input: {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cw: number;
  ch: number;
  fitScale: number;
}): { fitTx: number; fitTy: number; blobCx: number; blobCy: number } {
  const blobCx = (input.minX + input.maxX) / 2;
  const blobCy = (input.minY + input.maxY) / 2;
  return {
    blobCx,
    blobCy,
    fitTx: input.cw / 2 - blobCx * input.fitScale,
    fitTy: input.ch / 2 - blobCy * input.fitScale,
  };
}

/** Screen-space center of a fitted bbox (with optional user pan). */
export function fittedBoundsScreenCenter(input: {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  fitScale: number;
  fitTx: number;
  fitTy: number;
  panX?: number;
  panY?: number;
}): { x: number; y: number } {
  const blobCx = (input.minX + input.maxX) / 2;
  const blobCy = (input.minY + input.maxY) / 2;
  const panX = Number(input.panX) || 0;
  const panY = Number(input.panY) || 0;
  return {
    x: blobCx * input.fitScale + input.fitTx + panX,
    y: blobCy * input.fitScale + input.fitTy + panY,
  };
}

export function defaultUserCamera() {
  return { scaleMul: 1, panX: 0, panY: 0 };
}

/**
 * Observe a mounted container element. Callers must pass the live DOM node
 * (not only a ref object) so observation rebinds when loading → graph mounts.
 */
export function observeContainerSize(
  el: Element,
  onSize: (size: Size) => void
): () => void {
  let cancelled = false;
  const measure = () => {
    if (cancelled) return;
    const next = sizeFromContainerRect(el.getBoundingClientRect());
    if (!next) return;
    onSize(next);
  };
  measure();
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
  ro?.observe(el);
  if (typeof window !== "undefined") {
    window.addEventListener("resize", measure);
  }
  return () => {
    cancelled = true;
    ro?.disconnect();
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", measure);
    }
  };
}
