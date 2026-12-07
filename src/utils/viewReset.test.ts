import test from "node:test";
import assert from "node:assert/strict";
import {
  DOUBLE_GESTURE_MS,
  easeOutCubic,
  interpolateCamera,
  isAtCamera,
  isBackgroundDoubleGesture,
} from "./viewReset.js";

test("ease-out: endpoints exact, monotonic, never overshoots", () => {
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  let prev = -1;
  for (let i = 0; i <= 100; i++) {
    const v = easeOutCubic(i / 100);
    assert.ok(v >= prev && v <= 1, `step ${i}`);
    prev = v;
  }
  assert.equal(easeOutCubic(2), 1);
  assert.equal(easeOutCubic(-1), 0);
});

test("interpolation lands exactly on the target at t=1 and starts at the source", () => {
  const from = { scaleMul: 2.4, panX: -320, panY: 140 };
  const to = { scaleMul: 1, panX: 0, panY: 0 };
  assert.deepEqual(interpolateCamera(from, to, 0), from);
  assert.deepEqual(interpolateCamera(from, to, 1), to);
  const mid = interpolateCamera(from, to, 0.5);
  assert.equal(mid.scaleMul, 1.7);
  assert.equal(isAtCamera(interpolateCamera(from, to, 1), to), true);
  assert.equal(isAtCamera(mid, to), false);
});

test("double gesture: both on background, no drag, close in time and space", () => {
  const a = { t: 1000, x: 100, y: 100, background: true, dragged: false };
  assert.equal(isBackgroundDoubleGesture(a, { ...a, t: 1200, x: 110 }), true);
  assert.equal(isBackgroundDoubleGesture({ ...a, background: false }, { ...a, t: 1200 }), false, "first tap on an avatar");
  assert.equal(isBackgroundDoubleGesture(a, { ...a, t: 1200, background: false }), false, "second tap on an avatar");
  assert.equal(isBackgroundDoubleGesture(a, { ...a, t: 1200, dragged: true }), false, "drag");
  assert.equal(isBackgroundDoubleGesture(a, { ...a, t: 1000 + DOUBLE_GESTURE_MS + 1 }), false, "too slow");
  assert.equal(isBackgroundDoubleGesture(a, { ...a, t: 1200, x: 140 }), false, "too far");
  assert.equal(isBackgroundDoubleGesture(null, a), false);
});
