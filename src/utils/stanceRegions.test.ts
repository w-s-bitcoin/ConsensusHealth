import test from "node:test";
import assert from "node:assert/strict";
import { blobRadius, computeColumnStanceRegions, shouldStackStances } from "./stanceRegions";

test("stacks below 720 px only", () => {
  assert.equal(shouldStackStances(320), true);
  assert.equal(shouldStackStances(719), true);
  assert.equal(shouldStackStances(720), false);
  assert.equal(shouldStackStances(1440), false);
  assert.equal(shouldStackStances(0), false);
});

test("three groups: against above neutral above approve, equal edge gaps, centred as a group", () => {
  const r = computeColumnStanceRegions({ against: 90000, neutral: 4000, approve: 9000 }, 390, 800)!;
  assert.equal(r.orientation, "column");
  for (const k of ["against", "neutral", "approve"] as const) assert.equal(r.stanceCenterX[k], 195);
  assert.ok(r.stanceCenterY.against < r.stanceCenterY.neutral && r.stanceCenterY.neutral < r.stanceCenterY.approve);
  const gap1 = r.stanceCenterY.neutral - r.radius.neutral - (r.stanceCenterY.against + r.radius.against);
  const gap2 = r.stanceCenterY.approve - r.radius.approve - (r.stanceCenterY.neutral + r.radius.neutral);
  assert.ok(Math.abs(gap1 - r.gapPx) < 1e-9 && Math.abs(gap2 - r.gapPx) < 1e-9);
  const top = r.stanceCenterY.against - r.radius.against;
  const bottom = r.stanceCenterY.approve + r.radius.approve;
  assert.ok(Math.abs((top + bottom) / 2 - 400) < 1e-9, "stack centred on the canvas middle");
  // Sizes stay proportional to each group's own area (no inflation of small groups).
  assert.equal(r.radius.against, blobRadius(90000));
  assert.equal(r.radius.neutral, blobRadius(4000));
});

test("empty groups collapse: no radius, no gap, remaining groups centred", () => {
  const two = computeColumnStanceRegions({ against: 20000, neutral: 0, approve: 20000 }, 390, 800)!;
  assert.equal(two.radius.neutral, 0);
  const gap = two.stanceCenterY.approve - two.radius.approve - (two.stanceCenterY.against + two.radius.against);
  assert.ok(Math.abs(gap - two.gapPx) < 1e-9, "exactly one gap between the two clouds");
  assert.ok(Math.abs((two.stanceCenterY.against + two.stanceCenterY.approve) / 2 - 400) < 1e-9);
  const one = computeColumnStanceRegions({ against: 0, neutral: 5000, approve: 0 }, 390, 800)!;
  assert.equal(one.stanceCenterY.neutral, 400);
  assert.equal(computeColumnStanceRegions({ against: 0, neutral: 0, approve: 0 }, 390, 800), null);
});

test("highly lopsided roster keeps the small groups small", () => {
  const r = computeColumnStanceRegions({ against: 294 * 400, neutral: 6 * 100, approve: 9 * 100 }, 390, 800)!;
  assert.ok(r.radius.against > 5 * r.radius.neutral);
  assert.ok(r.stanceCenterY.against < r.stanceCenterY.neutral);
});
