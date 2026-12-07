import test from "node:test";
import assert from "node:assert/strict";
import {
  avatarCornerRadius,
  computeSelectionDisplacement,
  findRenderedOverlaps,
  orderRelation,
  selectionOpening,
  selectionOpeningGap,
  squaresOverlap,
  type DisplaceableNode,
} from "./selectionDisplacement.js";
import { SelectionTransitions, type Offset } from "./selectionTransitions.js";

/**
 * CH-SELECTION-HALO-PRIORITY: modest round opening + selection spacing priority
 * (neighbours just outside the opening close in, using the empty space the base
 * layout reserved around large accounts) + Rev 2 owner drift regression
 * (neighbours stay close, change stays local), checked at settled AND
 * intermediate frames of select / switch / reverse / deselect.
 */

type N = DisplaceableNode & { handle: string; side: number };
const OPTS = { selectedSide: 70, selectedGap: 8, neighborGap: 2, orbitMultiplier: 1.12 };
const TIMING = { growMs: 280, shrinkMs: 240, worldToScreen: 1 };
const FRAME = 16;
/**
 * Owner drift regression bounds (world units at a 70 px selection), measured:
 * Rev 2 nearest-24 mean 21.4–28.1 (avg ≈ 24.5), worst single 74.5; Rev 1 mean
 * ≈ 33–38 with moved nodes up to ≈ 660 away (fails the mean and locality bounds).
 */
const DRIFT_NEAREST_MEAN = 30;
const DRIFT_NEAREST_MAX = 80;
const findOverlaps = (nodes: N[], sel: N, out: ReturnType<typeof computeSelectionDisplacement<N>>) =>
  findRenderedOverlaps(nodes, sel, OPTS.selectedSide, out).length;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Dense heavy-tailed cloud whose large accounts keep extra follower-driven
 * clearance (like the base forceCollide multiplier up to 1.12): small portraits
 * stay further from a large one than from each other.
 */
function followerCloud(seed: number, count = 260): N[] {
  const rnd = mulberry32(seed);
  const nodes: N[] = [];
  let area = 0;
  const sides = Array.from({ length: count }, () => 5 + 60 * rnd() ** 4).sort((a, b) => b - a);
  for (const side of sides) {
    for (let k = 0; k < 6000; k++) {
      const R = Math.sqrt(area / 0.62 / Math.PI) * (0.25 + rnd() * 0.85) + side * 0.6 + k * 0.02;
      const a = rnd() * Math.PI * 2;
      const n: N = { handle: `f${nodes.length}`, x: Math.cos(a) * R, y: Math.sin(a) * R, side };
      const clear = (m: N) => {
        const big = Math.max(n.side, m.side);
        return Math.max(Math.abs(n.x - m.x), Math.abs(n.y - m.y)) >= (n.side + m.side) / 2 + 1.5 + (big > 30 ? 0.12 * big : 0);
      };
      if (nodes.every(clear)) {
        nodes.push(n);
        area += side * side;
        break;
      }
    }
  }
  return nodes;
}

const snap = (nodes: N[]) => nodes.map((n) => `${n.handle}:${n.x},${n.y},${n.side}`);

function builder(nodes: N[], sel: N) {
  return () => ({
    targetScale: OPTS.selectedSide / sel.side,
    displaced: computeSelectionDisplacement(nodes, sel, OPTS) as Offset<N>[],
  });
}

/**
 * Drawn-shape overlaps (rounded squares, the canvas corner radius) with every
 * node at its CURRENT animated scale and position. Settled layouts are checked
 * with the stricter square bounds elsewhere; in-flight frames are checked on what
 * is actually drawn.
 */
function frameOverlaps(nodes: N[], tr: SelectionTransitions<N>) {
  const side = (n: N) => n.side * tr.scaleOf(n);
  const bad: string[] = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]!;
      const b = nodes[j]!;
      const sa = side(a);
      const sb = side(b);
      if (!squaresOverlap(a.x, a.y, sa, b.x, b.y, sb, 0)) continue;
      const ra = avatarCornerRadius(sa);
      const rb = avatarCornerRadius(sb);
      const core = sa / 2 - ra + sb / 2 - rb;
      const d = Math.hypot(Math.max(Math.abs(a.x - b.x) - core, 0), Math.max(Math.abs(a.y - b.y) - core, 0));
      if (d < ra + rb - 1e-6) bad.push(`${a.handle}/${b.handle}`);
    }
  }
  return bad;
}

function runFrames(tr: SelectionTransitions<N>, nodes: N[], from: number, to: number, label: string) {
  for (let t = from; t <= to; t += FRAME) {
    tr.tick(t);
    const bad = frameOverlaps(nodes, tr);
    assert.deepEqual(bad, [], `${label} @${t}ms overlaps`);
  }
}

test("round rim: every neighbour EDGE clears the round opening; selected never moves", () => {
  for (const seed of [1, 2, 3]) {
    const nodes = followerCloud(seed);
    for (const sel of nodes.filter((n) => n.side < 12).slice(0, 4).concat(nodes.filter((n) => n.side > 34).slice(0, 2))) {
      const selectedSide = Math.max(70, sel.side * 1.25);
      const out = computeSelectionDisplacement(nodes, sel, { ...OPTS, selectedSide });
      const off = new Map(out.map((d) => [d.node, d]));
      assert.equal(off.has(sel), false);
      for (const n of nodes) {
        if (n === sel) continue;
        const d = off.get(n);
        const g = selectionOpeningGap(sel.x, sel.y, selectedSide, n.x + (d?.dx ?? 0), n.y + (d?.dy ?? 0), n.side / 2);
        assert.ok(g >= -1e-6, `seed ${seed} ${sel.handle}->${n.handle} edge ${g.toFixed(3)} inside`);
      }
    }
  }
});

test("opening is round and MODEST: a circle through the avatar's corners plus a small gap", () => {
  const o70 = selectionOpening(70);
  // Corner distance of a 70px avatar with 14px corners: 21·√2 + 14; gap 0.12·70 + 2.
  assert.ok(Math.abs(o70.cornerDistance - (21 * Math.SQRT2 + 14)) < 1e-9);
  assert.ok(Math.abs(o70.gap - 10.4) < 1e-9);
  assert.ok(Math.abs(o70.radius - (o70.cornerDistance + 10.4)) < 1e-9);
  // Rev 2 (owner: neighbours drifted far away): smaller than Rev 1's opening
  // (corner distance + 0.30·70 + 1 = 65.7), so less area is evacuated.
  assert.ok(o70.radius < o70.cornerDistance + 22 - 10);
});

test("selection priority: small neighbours move into a large account's reserved space", () => {
  // Tiny selected avatar; a large account to its right keeps follower clearance
  // (12 px) to the small portraits around it; small ones elsewhere sit farther out.
  const sel: N = { handle: "sel", x: 0, y: 0, side: 8 };
  // (Rev 2: the pair sits 10 units closer than in Rev 1 so the small portrait is
  // inside the pull band of the smaller opening; same 12 px follower spacing.)
  const big: N = { handle: "big", x: 85, y: 0, side: 56 };
  const smalls: N[] = [
    { handle: "s-up", x: 85, y: -28 - 12 - 6, side: 12 }, // above the large one, held off by its spacing
    { handle: "s-ul", x: 50, y: -60, side: 12 },
    // Within the pull band (0.5·side outside the Rev 2 modest opening, radius 54.1).
    { handle: "s-left", x: -90, y: 0, side: 12 },
    { handle: "s-down", x: 0, y: 90, side: 12 },
  ];
  const nodes = [sel, big, ...smalls];
  const base = snap(nodes);
  const out = computeSelectionDisplacement(nodes, sel, OPTS);
  const off = new Map(out.map((d) => [d.node.handle, d]));
  const r = (h: string) => {
    const n = nodes.find((m) => m.handle === h)!;
    const d = off.get(h);
    return { n, x: n.x + (d?.dx ?? 0), y: n.y + (d?.dy ?? 0) };
  };
  // Neighbours just outside the opening close up to its rim (inward moves).
  for (const h of ["big", "s-ul", "s-left", "s-down"]) {
    const { n, x, y } = r(h);
    assert.ok(Math.hypot(x, y) < Math.hypot(n.x, n.y) - 1, `${h} moved inward`);
    const g = selectionOpeningGap(0, 0, 70, x, y, n.side / 2);
    assert.ok(g >= -1e-6 && g < 1, `${h} on the round rim (${g.toFixed(2)})`);
  }
  // The small portrait above the large account is no longer held 12 px off it:
  // ordinary clearance only, and it never crosses the large one.
  const up = r("s-up");
  const bg = r("big");
  const gapToBig = Math.abs(up.y - bg.y) - (6 + 28);
  assert.ok(gapToBig < 12 - 1, `follower spacing relinquished (gap ${gapToBig.toFixed(2)})`);
  assert.ok(gapToBig >= 2 - 1e-6, "ordinary clearance kept");
  assert.ok(up.y < bg.y, "order above the large account kept");
  assert.deepEqual(snap(nodes), base, "base untouched");
});

/** Densest tiny portraits of a cloud (most neighbours within 90 world units). */
function densestTiny(nodes: N[], k: number): N[] {
  const dens = (n: N) => nodes.filter((m) => Math.hypot(m.x - n.x, m.y - n.y) < 90).length;
  return nodes
    .filter((n) => n.side < 9)
    .map((n) => [n, dens(n)] as const)
    .sort((a, b) => b[1] - a[1] || a[0].handle.localeCompare(b[0].handle))
    .slice(0, k)
    .map((p) => p[0]);
}

/** Visible gap from the drawn (rounded) selected avatar of side S to a neighbour's edge. */
function outlineGap(sel: N, S: number, x: number, y: number, h: number) {
  const r = avatarCornerRadius(S);
  const core = S / 2 - r;
  return Math.hypot(Math.max(Math.abs(x - sel.x) - core - h, 0), Math.max(Math.abs(y - sel.y) - core - h, 0)) - r;
}

// Owner (Rev 2): "the neighbours drifted afar instead of forming a round halo".
// Regression for that complaint, not for the opening's size: in dense mixed-size
// clouds (large accounts with follower spacing, many tiny portraits) a tiny
// selection must keep its NEAREST neighbours close around the enlarged avatar,
// and only a bounded neighbourhood may move. Rev 1 (c326ddd) fails all three:
// nearest-24 mean gap ≈ 35, max ≈ 67–86, moved nodes up to ≈ 600–740 away.
test("owner drift regression: dense tiny selections keep nearest neighbours close and the change local", () => {
  const means: number[] = [];
  for (const seed of [1, 2, 3]) {
    const nodes = followerCloud(seed, 420);
    let maxSide = 1;
    for (const n of nodes) maxSide = Math.max(maxSide, n.side);
    for (const sel of densestTiny(nodes, 3)) {
      const out = computeSelectionDisplacement(nodes, sel, OPTS);
      const off = new Map(out.map((d) => [d.node, d]));
      const fin = (n: N) => [n.x + (off.get(n)?.dx ?? 0), n.y + (off.get(n)?.dy ?? 0)] as const;
      const nearest = nodes
        .filter((n) => n !== sel)
        .map((n) => [n, Math.hypot(Math.max(Math.abs(n.x - sel.x) - n.side / 2, 0), Math.max(Math.abs(n.y - sel.y) - n.side / 2, 0))] as const)
        .sort((a, b) => a[1] - b[1])
        .slice(0, 24)
        .map((p) => p[0]);
      const gaps = nearest.map((n) => {
        const [x, y] = fin(n);
        return outlineGap(sel, 70, x, y, n.side / 2);
      });
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      means.push(mean);
      assert.ok(Math.max(...gaps) <= DRIFT_NEAREST_MAX, `seed ${seed} ${sel.handle}: a nearest neighbour ended ${Math.max(...gaps).toFixed(1)} away`);
      // Locality: nothing beyond the bounded neighbourhood moves (no push chains).
      const { radius } = selectionOpening(70);
      const reach = radius + 3 * 70 + 2 * maxSide;
      for (const d of out) {
        const e = Math.hypot(d.ox - sel.x, d.oy - sel.y);
        assert.ok(e <= reach, `seed ${seed} ${sel.handle}: ${d.node.handle} moved at base distance ${e.toFixed(0)} (bound ${reach.toFixed(0)})`);
      }
      assert.equal(findOverlaps(nodes, sel, out), 0, `seed ${seed} ${sel.handle}: overlaps`);
    }
  }
  const avg = means.reduce((a, b) => a + b, 0) / means.length;
  assert.ok(avg <= DRIFT_NEAREST_MEAN, `nearest-24 mean gap ${avg.toFixed(1)} (bound ${DRIFT_NEAREST_MEAN})`);
});


test("order kept for every locally related pair (no teleport across avatars), follower clouds", () => {
  for (const seed of [6, 7]) {
    const nodes = followerCloud(seed, 200);
    for (const sel of nodes.filter((_, i) => i % 9 === 0)) {
      const selectedSide = Math.max(70, sel.side * 1.25);
      const out = computeSelectionDisplacement(nodes, sel, { ...OPTS, selectedSide });
      const off = new Map(out.map((d) => [d.node, d]));
      const pos = (n: N) => [n.x + (off.get(n)?.dx ?? 0), n.y + (off.get(n)?.dy ?? 0)] as const;
      for (const a of nodes) {
        for (const b of nodes) {
          if (a === b || a === sel || b === sel) continue;
          const rel = orderRelation(a, b);
          if (!rel || rel.sign === 0) continue;
          const [ax, ay] = pos(a);
          const [bx, by] = pos(b);
          const cur = rel.axis === "y" ? by - ay : bx - ax;
          assert.ok(Math.sign(cur) === rel.sign || Math.abs(cur) < 1e-6, `seed ${seed} sel ${sel.handle}: ${a.handle}/${b.handle} flipped`);
        }
      }
    }
  }
});

test("intermediate frames: select, switch mid-grow, reverse, settle-switch, deselect — overlap-free every frame, exact return", () => {
  for (const seed of [1, 3]) {
    const nodes = followerCloud(seed, 180);
    const base = snap(nodes);
    const byDist = [...nodes].sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
    const tiny = byDist.find((n) => n.side < 12)!;
    const large = byDist.find((n) => n.side > 30)!;
    const tiny2 = byDist.filter((n) => n.side < 12)[2]!;
    const tr = new SelectionTransitions<N>();
    tr.population = nodes;
    let t = 0;
    tr.select(tiny, t, TIMING, builder(nodes, tiny));
    runFrames(tr, nodes, t, (t += 120), `seed ${seed} grow tiny`);
    tr.select(large, t, TIMING, builder(nodes, large)); // mid-grow switch
    runFrames(tr, nodes, t, (t += 80), `seed ${seed} tiny->large`);
    tr.select(tiny, t, TIMING, builder(nodes, tiny)); // reverse
    runFrames(tr, nodes, t, (t += 600), `seed ${seed} large->tiny reversed`);
    tr.select(tiny2, t, TIMING, builder(nodes, tiny2)); // settled switch
    runFrames(tr, nodes, t, (t += 600), `seed ${seed} tiny->tiny2`);
    tr.deselect(t, TIMING);
    runFrames(tr, nodes, t, (t += 600), `seed ${seed} deselect`);
    assert.equal(tr.animating, false);
    assert.deepEqual(snap(nodes), base, `seed ${seed}: exact base positions after deselect`);
  }
});
