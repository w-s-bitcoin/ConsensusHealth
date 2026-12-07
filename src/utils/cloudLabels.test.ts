import test from "node:test";
import assert from "node:assert/strict";
import { CLOUD_LABEL_HEIGHT, placeCloudLabels } from "./cloudLabels";

const words = { against: "Never freeze", neutral: "Undecided", approve: "Freeze coins" };
const measure = (s: string) => s.length * 7;

test("one caption above each nonempty cloud, no counts and no avatar mutation", () => {
  const avatars = [
    { x: 30, y: 90, side: 20, stance: "against" as const },
    { x: 70, y: 120, side: 40, stance: "against" as const },
    { x: 180, y: 150, side: 8, stance: "neutral" as const },
    { x: 280, y: 150, side: 8, stance: "approve" as const },
  ];
  const before = structuredClone(avatars);
  const labels = placeCloudLabels(avatars, 390, 700, words, measure);
  assert.deepEqual(labels.map((l) => l.text), Object.values(words));
  assert.deepEqual(avatars, before);
  for (const l of labels) {
    assert.equal(l.height, CLOUD_LABEL_HEIGHT);
    assert.ok(l.x >= 8 && l.x + l.width <= 382);
    assert.ok(l.y + l.height < Math.min(...avatars.filter((a) => a.stance === l.stance).map((a) => a.y)));
  }
  assert.equal(placeCloudLabels([], 390, 700, words, measure).length, 0);
  assert.equal(placeCloudLabels(avatars.slice(0, 2), 390, 700, words, measure).length, 1);
});

test("tiny neighboring clouds have readable, nonoverlapping captions clear of all avatars", () => {
  const avatars = [
    { x: 20, y: 50, side: 60, stance: "against" as const },
    { x: 130, y: 120, side: 4, stance: "neutral" as const },
    { x: 150, y: 120, side: 4, stance: "approve" as const },
  ];
  const labels = placeCloudLabels(avatars, 320, 600, words, measure);
  assert.equal(labels.length, 3);
  for (const l of labels) {
    for (const a of avatars) {
      assert.ok(l.x + l.width <= a.x || l.x >= a.x + a.side || l.y + l.height <= a.y || l.y >= a.y + a.side);
    }
    for (const other of labels.filter((a) => a !== l)) {
      assert.ok(l.x + l.width <= other.x || l.x >= other.x + other.width || l.y + l.height <= other.y || l.y >= other.y + other.height);
    }
  }
});

test("caption size stays fixed across zoom and offscreen clouds do not leave pinned labels", () => {
  const a = { x: 100, y: 150, side: 10, stance: "against" as const };
  const first = placeCloudLabels([a], 390, 700, words, measure)[0];
  const zoomed = placeCloudLabels([{ ...a, side: 40 }], 390, 700, words, measure)[0];
  assert.equal(first.width, zoomed.width);
  assert.equal(first.height, zoomed.height);
  for (const patch of [{ x: -100 }, { x: 450 }, { y: 10 }, { y: 800 }, { x: NaN }]) {
    assert.deepEqual(placeCloudLabels([{ ...a, ...patch }], 390, 700, words, measure), []);
  }
});

test("tiny outliers do not pull captions away from the cloud's visible area", () => {
  const avatars = [
    { x: 200, y: 100, side: 50, stance: "against" as const },
    { x: 20, y: 150, side: 2, stance: "against" as const },
  ];
  const before = structuredClone(avatars);
  const caption = placeCloudLabels(avatars, 600, 500, words, measure)[0];
  const centre = caption.x + caption.width / 2;
  assert.ok(Math.abs(centre - 225) < 1, "caption remains over the large portrait, not the bounds midpoint at 135");
  assert.deepEqual(avatars, before);
  const mirrored = avatars.map(a => ({ ...a, x: 600 - a.x - a.side }));
  const other = placeCloudLabels(mirrored, 600, 500, words, measure)[0];
  assert.ok(Math.abs(other.x + other.width / 2 - (600 - centre)) < 1e-9);
});

test("visual centre follows pan and zoom while caption size stays fixed", () => {
  const avatars = [
    { x: 200, y: 100, side: 30, stance: "against" as const },
    { x: 270, y: 150, side: 50, stance: "against" as const },
    { x: 120, y: 180, side: 3, stance: "against" as const },
  ];
  const initial = placeCloudLabels(avatars, 1000, 700, words, measure)[0];
  const zoom = 1.5;
  const pan = 40;
  const transformed = avatars.map(a => ({ ...a, x: a.x * zoom + pan, y: a.y * zoom, side: a.side * zoom }));
  const moved = placeCloudLabels(transformed, 1000, 700, words, measure)[0];
  assert.ok(Math.abs(moved.x + moved.width / 2 - ((initial.x + initial.width / 2) * zoom + pan)) < 1e-9);
  assert.equal(moved.width, initial.width);
  assert.equal(moved.height, initial.height);
});
