import test from "node:test";
import assert from "node:assert/strict";
import { selectionDuration, selectionEase } from "./selectionMotion";

test("selection easing is bounded, monotonic, and gentle at both ends", () => {
  assert.equal(selectionEase(-1), 0);
  assert.equal(selectionEase(0), 0);
  assert.equal(selectionEase(0.5), 0.5);
  assert.equal(selectionEase(1), 1);
  assert.equal(selectionEase(2), 1);
  let previous = 0;
  for (let i = 0; i <= 100; i++) {
    const value = selectionEase(i / 100);
    assert.ok(value >= previous && value <= 1);
    previous = value;
  }
  assert.ok(selectionEase(0.01) < 0.001);
  assert.ok(1 - selectionEase(0.99) < 0.001);
});

test("larger size changes get longer animations, with a short upper bound", () => {
  assert.equal(selectionDuration(280, 0), 224 * 0.9);
  assert.ok(selectionDuration(280, 100) > selectionDuration(280, 20));
  assert.equal(selectionDuration(280, 1000), 448 * 0.9);
  assert.ok(selectionDuration(240, 100) < selectionDuration(280, 100));
});

test("growth and shrink are another 10% shorter, including large and interrupted changes", () => {
  for (const baseMs of [280, 240]) {
    for (const sizeChange of [0, 10, 60, 180, 1000]) {
      const previousDuration = Math.min(560, baseMs + sizeChange * 1.6) * 0.8;
      assert.equal(selectionDuration(baseMs, sizeChange), previousDuration * 0.9);
    }
  }
});

test("a tiny avatar growing by 180px does not jump on its first frame", () => {
  const duration = selectionDuration(280, 180);
  const firstFrameGrowth = selectionEase((1000 / 60) / duration) * 180;
  assert.ok(firstFrameGrowth < 1, `${firstFrameGrowth}px on first frame`);
  assert.ok(selectionEase(80 / duration) < 0.15);
});

test("interrupted growth or shrink resumes from its current position without overshoot", () => {
  for (const [from, to] of [[0.3, 1], [0.7, 0]]) {
    const at = (t: number) => from + (to - from) * selectionEase(t);
    assert.equal(at(0), from);
    assert.equal(at(1), to);
    for (let i = 0; i <= 100; i++) {
      assert.ok(at(i / 100) >= Math.min(from, to));
      assert.ok(at(i / 100) <= Math.max(from, to));
    }
  }
});
