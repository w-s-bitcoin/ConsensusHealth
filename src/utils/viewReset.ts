/**
 * View reset: ease the user camera back to the default fit. The gesture
 * (double-click / double-tap on empty background) was proposed in contributor
 * PR #3 (w-s-bitcoin); here both taps must be on background and the animation is
 * owned and cancellable (see App: resetViewToDefault / cancelViewReset).
 */

export type UserCamera = { scaleMul: number; panX: number; panY: number };

export const VIEW_RESET_MS = 360;
/** Max time between the two clicks/taps of a double gesture. */
export const DOUBLE_GESTURE_MS = 320;
/** Max distance between the two clicks/taps of a double gesture (px). */
export const DOUBLE_GESTURE_PX = 24;

export function easeOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - (1 - c) ** 3;
}

/** Camera at progress t (0..1, already eased or not) between `from` and `to`. */
export function interpolateCamera(from: UserCamera, to: UserCamera, t: number): UserCamera {
  const k = Math.min(1, Math.max(0, t));
  return {
    scaleMul: from.scaleMul + (to.scaleMul - from.scaleMul) * k,
    panX: from.panX + (to.panX - from.panX) * k,
    panY: from.panY + (to.panY - from.panY) * k,
  };
}

export function isAtCamera(cam: UserCamera, target: UserCamera): boolean {
  return (
    Math.abs(cam.scaleMul - target.scaleMul) < 0.001 &&
    Math.abs(cam.panX - target.panX) < 0.5 &&
    Math.abs(cam.panY - target.panY) < 0.5
  );
}

export type PointerTap = { t: number; x: number; y: number; background: boolean; dragged: boolean };

/**
 * True when two consecutive taps/clicks form a background double gesture: both
 * on empty background, neither part of a drag, close in time and space.
 */
export function isBackgroundDoubleGesture(prev: PointerTap | null | undefined, next: PointerTap | null | undefined): boolean {
  if (!prev || !next) return false;
  if (!prev.background || !next.background) return false;
  if (prev.dragged || next.dragged) return false;
  if (next.t - prev.t < 0 || next.t - prev.t > DOUBLE_GESTURE_MS) return false;
  return Math.hypot(next.x - prev.x, next.y - prev.y) <= DOUBLE_GESTURE_PX;
}
