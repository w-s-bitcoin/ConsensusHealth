import test from "node:test";
import assert from "node:assert/strict";
import {
  BADGE_MIN_AVATAR_PX,
  BADGE_MIN_PX,
  BADGE_PX,
  badgeContains,
  badgeGeometry,
  paintExplanationBadge,
  placeExplanationBadges,
  type ScreenAvatar,
} from "./explanationBadge";

const av = (key: string, x: number, y: number, side: number, eligible = true, priority = 0): ScreenAvatar => ({
  key, x, y, side, eligible, priority,
});

test("badge is 16–18 px when space permits, never a speck, and overlaps the bottom-right edge", () => {
  const big = badgeGeometry(100, 100, 60)!;
  assert.equal(big.r * 2, BADGE_PX);
  assert.ok(BADGE_PX >= 16 && BADGE_PX <= 18);
  // Centre is inside the avatar but the circle protrudes past both edges.
  assert.ok(big.cx < 160 && big.cy < 160);
  assert.ok(big.cx + big.r > 160 && big.cy + big.r > 160);
  for (const side of [BADGE_MIN_AVATAR_PX, 20, 28, 34, 200, 900]) {
    const c = badgeGeometry(0, 0, side)!;
    assert.ok(c.r * 2 >= BADGE_MIN_PX && c.r * 2 <= BADGE_PX, `side ${side}`);
  }
  assert.equal(badgeGeometry(0, 0, BADGE_MIN_AVATAR_PX - 0.5), null);
  assert.equal(badgeGeometry(NaN, 0, 40), null);
});

test("screen size is independent of zoom: same screen avatar → same badge", () => {
  // At any zoom the caller passes the avatar's on-screen square.
  for (const zoom of [0.35, 1, 2.5, 6]) {
    const worldSide = 40;
    const c = badgeGeometry(10 * zoom, 10 * zoom, worldSide * zoom);
    if (worldSide * zoom < BADGE_MIN_AVATAR_PX) assert.equal(c, null);
    else assert.ok(c!.r * 2 >= BADGE_MIN_PX && c!.r * 2 <= BADGE_PX);
  }
});

test("isolated eligible avatars get badges; ineligible never do", () => {
  const placed = placeExplanationBadges([av("a", 0, 0, 40), av("b", 200, 0, 40, false)]);
  assert.deepEqual([...placed.keys()], ["a"]);
});

test("a badge touching a neighbour's body is hidden, not shrunk or moved", () => {
  // b sits just right of a's bottom-right corner, where a's badge would protrude.
  const placed = placeExplanationBadges([av("a", 0, 0, 40), av("b", 42, 20, 40, false)]);
  assert.equal(placed.has("a"), false);
  // Same neighbour further away → badge shown at full size.
  const far = placeExplanationBadges([av("a", 0, 0, 40), av("b", 60, 20, 40, false)]);
  assert.equal(far.get("a")!.r * 2, BADGE_PX);
});

test("an enlarged (selected) avatar's current extent blocks neighbours' badges", () => {
  const small = av("n", 100, 100, 30);
  assert.ok(placeExplanationBadges([small, av("s", 0, 0, 40, false)]).has("n"));
  // Same selected avatar enlarged ×4 now covers n's badge corner.
  assert.equal(placeExplanationBadges([small, av("s", 0, 0, 160, false, 10)]).has("n"), false);
});

test("badges never overlap each other; priority then key decides deterministically", () => {
  // Two avatars whose badge circles would collide (corners meet diagonally, bodies apart).
  const a = av("a", 0, 0, 40);
  const b = av("b", 50, 50, 40);
  const one = placeExplanationBadges([a, b]);
  const two = placeExplanationBadges([b, a]);
  assert.deepEqual([...one.keys()], [...two.keys()]);
  const ks = [...one.values()];
  for (let i = 0; i < ks.length; i++)
    for (let j = i + 1; j < ks.length; j++)
      assert.ok(Math.hypot(ks[i]!.cx - ks[j]!.cx, ks[i]!.cy - ks[j]!.cy) >= ks[i]!.r + ks[j]!.r);
  const pri = placeExplanationBadges([{ ...a, priority: 0 }, { ...b, priority: 5 }]);
  if (pri.size === 1) assert.ok(pri.has("b"));
});

test("dense roster: placed badges intersect no foreign avatar and run fast", () => {
  const avatars: ScreenAvatar[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let i = 0; i < 4000; i++) {
    const side = 8 + rnd() * 60;
    avatars.push(av(`u${i}`, rnd() * 1800, rnd() * 900, side, rnd() < 0.4, side));
  }
  const t0 = performance.now();
  const placed = placeExplanationBadges(avatars);
  const ms = performance.now() - t0;
  assert.ok(ms < 60, `placement took ${ms.toFixed(1)}ms`);
  assert.ok(placed.size > 0);
  const circles = [...placed.entries()];
  for (const [k, c] of circles) {
    for (const o of avatars) {
      if (o.key === k) continue;
      const nx = Math.max(o.x, Math.min(c.cx, o.x + o.side));
      const ny = Math.max(o.y, Math.min(c.cy, o.y + o.side));
      assert.ok(Math.hypot(c.cx - nx, c.cy - ny) >= c.r, `${k} badge hits ${o.key}`);
    }
  }
  // Deterministic across runs.
  assert.deepEqual([...placeExplanationBadges(avatars).keys()].sort(), [...placed.keys()].sort());
});

test("badge hit area and painter", () => {
  const c = badgeGeometry(0, 0, 40)!;
  assert.ok(badgeContains(c, c.cx, c.cy));
  assert.ok(badgeContains(c, c.cx + c.r - 0.1, c.cy));
  assert.equal(badgeContains(c, c.cx + c.r + 1, c.cy), false);
  const calls: string[] = [];
  const ctx = new Proxy({}, {
    get: (_t, p) => (typeof p === "string" && !["fillStyle", "strokeStyle", "lineWidth", "lineCap"].includes(p) ? () => calls.push(p) : undefined),
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  paintExplanationBadge(ctx, c);
  assert.equal(calls[0], "save");
  assert.equal(calls.at(-1), "restore");
  assert.equal(calls.filter((x) => x === "fill").length, 2); // dark circle + white bubble
  assert.ok(calls.filter((x) => x === "stroke").length >= 2); // ring + two lines
});
