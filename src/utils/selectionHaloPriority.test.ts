import test from "node:test";
import assert from "node:assert/strict";
import {
  avatarCornerRadius,
  computeSelectionDisplacement,
  orderRelation,
  selectionOpening,
  selectionOpeningGap,
  squaresOverlap,
  type DisplaceableNode,
} from "./selectionDisplacement.js";
import { SelectionTransitions, type Offset } from "./selectionTransitions.js";

/**
 * CH-SELECTION-HALO-PRIORITY: round, larger opening + selection spacing priority
 * (neighbours just outside the opening close in, using the empty space the base
 * layout reserved around large accounts), checked at settled AND intermediate
 * frames of select / switch / reverse / deselect.
 */

type N = DisplaceableNode & { handle: string; side: number };
const OPTS = { selectedSide: 70, selectedGap: 8, neighborGap: 2, orbitMultiplier: 1.12 };
const TIMING = { growMs: 280, shrinkMs: 240, worldToScreen: 1 };
const FRAME = 16;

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

test("opening is larger and round: axis and diagonal rims sit at the same radius", () => {
  const o70 = selectionOpening(70);
  // Corner distance of a 70px avatar with 14px corners: 21·√2 + 14; gap 22.
  assert.ok(Math.abs(o70.cornerDistance - (21 * Math.SQRT2 + 14)) < 1e-9);
  assert.ok(Math.abs(o70.radius - (o70.cornerDistance + 22)) < 1e-9);
  // Larger along the axes than the previous rounded-square rim (35 + 22).
  assert.ok(o70.radius > 35 + 22 + 8);
});

test("selection priority: small neighbours move into a large account's reserved space", () => {
  // Tiny selected avatar; a large account to its right keeps follower clearance
  // (12 px) to the small portraits around it; small ones elsewhere sit farther out.
  const sel: N = { handle: "sel", x: 0, y: 0, side: 8 };
  const big: N = { handle: "big", x: 95, y: 0, side: 56 };
  const smalls: N[] = [
    { handle: "s-up", x: 95, y: -28 - 12 - 6, side: 12 }, // above the large one, held off by its spacing
    { handle: "s-ul", x: 50, y: -60, side: 12 },
    { handle: "s-left", x: -100, y: 0, side: 12 },
    { handle: "s-down", x: 0, y: 100, side: 12 },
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

test("no compaction: inward moves happen only next to the opening; the rest stays put", () => {
  // (Outward pushes keep the existing sweep's reach, unchanged by this task.)
  for (const seed of [4, 5]) {
    const nodes = followerCloud(seed);
    for (const sel of nodes.filter((n) => n.side < 12).slice(0, 5)) {
      const out = computeSelectionDisplacement(nodes, sel, OPTS);
      for (const d of out) {
        const inward = Math.hypot(d.ox + d.dx - sel.x, d.oy + d.dy - sel.y) < Math.hypot(d.ox - sel.x, d.oy - sel.y) - 1e-6;
        if (!inward) continue;
        const g = selectionOpeningGap(sel.x, sel.y, 70, d.ox, d.oy, (d.node.side || 0) / 2);
        assert.ok(g <= 0.5 * 70 + 1e-6, `seed ${seed}: ${d.node.handle} pulled from ${g.toFixed(1)} outside the rim`);
      }
      assert.ok(out.length < nodes.length * 0.6, `seed ${seed}: local (${out.length}/${nodes.length})`);
    }
  }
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
