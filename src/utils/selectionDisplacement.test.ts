import test from "node:test";
import assert from "node:assert/strict";
import {
  computeSelectionDisplacement,
  findRenderedOverlaps,
  orderRelation,
  avatarCornerRadius,
  selectionHaloParams,
  selectionOpeningGap,
  squareSeparationDeficit,
  squaresOverlap,
  type DisplaceableNode,
} from "./selectionDisplacement.js";

type N = DisplaceableNode & { handle: string };
const OPTS = { selectedSide: 70, selectedGap: 8, neighborGap: 2, orbitMultiplier: 1.12 };

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Non-overlapping base layout of squares with varied (proportional-style) sizes. */
function scene(seed: number, count: number, spread: number, minSide = 12, maxSide = 44): N[] {
  const rnd = mulberry32(seed);
  const nodes: N[] = [];
  let guard = 0;
  while (nodes.length < count && guard++ < 50_000) {
    const side = minSide + (maxSide - minSide) * rnd() ** 2;
    const n = { handle: `u${nodes.length}`, x: (rnd() - 0.5) * spread, y: (rnd() - 0.5) * spread, side };
    if (nodes.every((m) => !squaresOverlap(n.x, n.y, n.side, m.x, m.y, m.side, 1))) nodes.push(n);
  }
  return nodes;
}

function snapshot(nodes: N[]) {
  return nodes.map((n) => [n.handle, n.x, n.y, n.side]);
}

test("squareSeparationDeficit and squaresOverlap use real square extents", () => {
  assert.equal(squareSeparationDeficit(30, 0, 10, 10, 0), 0); // touching along x clears
  assert.ok(Math.abs(squareSeparationDeficit(15, 0, 10, 10, 0) - 5) < 1e-9);
  // Diagonal: squares clear as soon as the larger axis clears (not the circle).
  assert.equal(squareSeparationDeficit(21, 21, 10, 10, 0), 0);
  assert.ok(squareSeparationDeficit(0, 0, 10, 10, 2) === 22);
  assert.equal(squaresOverlap(0, 0, 20, 19.9, 0, 20), true);
  assert.equal(squaresOverlap(0, 0, 20, 20, 0, 20), false);
});

test("collinear neighbours no longer land on the same spot (owner screenshot case)", () => {
  const sel: N = { handle: "sel", x: 0, y: 0, side: 20 };
  const nodes: N[] = [sel, { handle: "a", x: 24, y: 0, side: 20 }, { handle: "b", x: 46, y: 0, side: 20 }];
  const out = computeSelectionDisplacement(nodes, sel, OPTS);
  assert.deepEqual(findRenderedOverlaps(nodes, sel, OPTS.selectedSide, out), []);
  const pos = (h: string) => {
    const d = out.find((o) => o.node.handle === h)!;
    return d.ox + d.dx;
  };
  assert.ok(pos("b") - pos("a") >= 20 - 1e-9, "a and b separated along the ray");
  assert.ok(pos("a") >= 35 + 10 + 8 - 1e-9, "a clears the grown selected square + gap");
});

test("clustered ring + pushed-onto outer node: no overlaps of any kind", () => {
  const sel: N = { handle: "sel", x: 0, y: 0, side: 22 };
  const nodes: N[] = [sel];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI;
    nodes.push({ handle: `n${k}`, x: 26 * Math.cos(a), y: 26 * Math.sin(a), side: 22 });
  }
  nodes.push({ handle: "outer", x: 66, y: 0, side: 30 });
  const out = computeSelectionDisplacement(nodes, sel, OPTS);
  assert.deepEqual(findRenderedOverlaps(nodes, sel, OPTS.selectedSide, out).map(([a, b]) => [a.handle, b.handle]), []);
  assert.deepEqual(findRenderedOverlaps([sel], sel, OPTS.selectedSide, out), []);
  // Selected-neighbour clearance (CH-SELECTION-HALO-PRIORITY Rev 2): every
  // neighbour EDGE clears the round opening — a circle through the drawn
  // avatar's rounded corners plus its gap — so the visible gap to the drawn
  // avatar is at least that gap in every direction. (Supersedes the square
  // `selectedGap` rule, which at the diagonals made the opening square again.)
  for (const d of out) {
    assert.ok(
      selectionOpeningGap(0, 0, 70, d.ox + d.dx, d.oy + d.dy, d.node.side / 2) >= -1e-6,
      `${d.node.handle} clears the round opening`
    );
  }
});

test("varied sizes, many seeds, every node selected in turn: zero rendered overlaps, deterministic", () => {
  for (const seed of [1, 7, 42, 2026, 31337]) {
    const nodes = scene(seed, 40, 320);
    const before = snapshot(nodes);
    for (const sel of nodes) {
      const a = computeSelectionDisplacement(nodes, sel, OPTS);
      const b = computeSelectionDisplacement(nodes, sel, OPTS);
      assert.deepEqual(
        a.map((d) => [d.node.handle, d.dx, d.dy]),
        b.map((d) => [d.node.handle, d.dx, d.dy]),
        "deterministic"
      );
      const overlaps = findRenderedOverlaps(nodes, sel, OPTS.selectedSide, a);
      assert.deepEqual(
        overlaps.map(([x, y]) => [x.handle, y.handle]),
        [],
        `seed ${seed} selected ${sel.handle}`
      );
      assert.ok(!a.some((d) => d.node === sel), "selected node never moves");
    }
    assert.deepEqual(snapshot(nodes), before, "input nodes are never mutated");
  }
});

test("displacement stays local: nodes outside the reach keep their exact positions", () => {
  const nodes = scene(99, 60, 900);
  const sel = nodes[0]!;
  const out = computeSelectionDisplacement(nodes, sel, OPTS);
  const moved = new Set(out.map((d) => d.node));
  const reach = 70 / 2 + 44 / 2 + 8 + 160; // orbit plus a generous cascade margin
  for (const n of nodes) {
    if (n === sel) continue;
    if (Math.hypot(n.x - sel.x, n.y - sel.y) > reach) assert.ok(!moved.has(n), `${n.handle} is distant and untouched`);
  }
  assert.ok(out.length < nodes.length / 2, "not a global re-layout");
});

test("select / switch / deselect repeatedly: positions return exactly to base (no drift)", () => {
  const nodes = scene(5, 30, 260);
  const base = snapshot(nodes);
  const apply = (out: ReturnType<typeof computeSelectionDisplacement<N>>, u: number) => {
    for (const d of out) {
      d.node.x = d.ox + d.dx * u;
      d.node.y = d.oy + d.dy * u;
    }
  };
  const restore = (out: ReturnType<typeof computeSelectionDisplacement<N>>) => {
    for (const d of out) {
      d.node.x = d.ox;
      d.node.y = d.oy;
    }
  };
  const first = computeSelectionDisplacement(nodes, nodes[3]!, OPTS).map((d) => [d.node.handle, d.dx, d.dy]);
  for (let round = 0; round < 25; round++) {
    const sel = nodes[(round * 7) % nodes.length]!;
    const out = computeSelectionDisplacement(nodes, sel, OPTS);
    apply(out, 0.37);
    apply(out, 1);
    restore(out); // switch or deselect always restores first (as App does)
  }
  assert.deepEqual(snapshot(nodes), base);
  assert.deepEqual(
    computeSelectionDisplacement(nodes, nodes[3]!, OPTS).map((d) => [d.node.handle, d.dx, d.dy]),
    first,
    "recomputing after many rounds yields the same result"
  );
});

test("coincident neighbour uses a deterministic direction (no Math.random)", () => {
  const sel: N = { handle: "sel", x: 10, y: 10, side: 20 };
  const twin: N = { handle: "twin", x: 10, y: 10, side: 20 };
  const nodes = [sel, twin];
  const orig = Math.random;
  Math.random = () => {
    throw new Error("Math.random must not be used");
  };
  try {
    const a = computeSelectionDisplacement(nodes, sel, OPTS);
    const b = computeSelectionDisplacement(nodes, sel, OPTS);
    assert.deepEqual(a.map((d) => [d.dx, d.dy]), b.map((d) => [d.dx, d.dy]));
    assert.deepEqual(findRenderedOverlaps(nodes, sel, OPTS.selectedSide, a), []);
  } finally {
    Math.random = orig;
  }
});

test("dense scene stays bounded (local work, no simulation)", () => {
  const nodes = scene(11, 900, 2600, 8, 40);
  assert.ok(nodes.length > 700);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) computeSelectionDisplacement(nodes, nodes[i * 13]!, OPTS);
  const per = (performance.now() - t0) / 20;
  assert.ok(per < 60, `per-click compute ${per.toFixed(1)}ms`);
});

/** Tight lattice of small squares around the selected avatar: the whole orbit is crowded. */
function crowdedOrbit(spacing = 10, side = 8, radius = 260): N[] {
  const nodes: N[] = [{ handle: "sel", x: 0, y: 0, side }];
  for (let gx = -radius; gx <= radius; gx += spacing) {
    for (let gy = -radius; gy <= radius; gy += spacing) {
      if (gx === 0 && gy === 0) continue;
      nodes.push({ handle: `g${gx}_${gy}`, x: gx, y: gy, side });
    }
  }
  return nodes;
}

test("crowded lattice (zero slack): no overlaps, no order flips, bounded time", () => {
  // Synthetic worst case: 2px gaps everywhere, so room can only be made by an
  // outward wave. Real clouds have force-layout slack and the wave stays local.
  const nodes = crowdedOrbit();
  const sel = nodes[0]!;
  const t0 = performance.now();
  const out = computeSelectionDisplacement(nodes, sel, OPTS);
  const ms = performance.now() - t0;
  assert.equal(findRenderedOverlaps(nodes, sel, OPTS.selectedSide, out).length, 0);
  assert.equal(orderFlips(nodes, sel, out).length, 0);
  assert.ok(ms < 400, `lattice compute ${ms.toFixed(1)}ms`);
});

test("deprecated tuning options (iterations / caps) do not change the result", () => {
  const nodes = scene(77, 60, 300);
  const sel = nodes[0]!;
  const ref = computeSelectionDisplacement(nodes, sel, OPTS);
  for (const extra of [{ maxIterations: 0 }, { maxIterations: 1 }, { maxDisplaced: 3 }]) {
    const out = computeSelectionDisplacement(nodes, sel, { ...OPTS, ...extra });
    assert.deepEqual(out.map((d) => [d.node.handle, d.dx, d.dy]), ref.map((d) => [d.node.handle, d.dx, d.dy]));
    assert.equal(findRenderedOverlaps(nodes, sel, OPTS.selectedSide, out).length, 0);
  }
});

// ---------------------------------------------------------------------------
// Local order preservation (owner report: a neighbour leapt above the portrait
// that was above it when a nearby small avatar grew).

/** Dense heterogeneous single cluster: heavy-tailed sizes packed with force-layout-like slack. */
function denseCluster(seed: number, count = 45): N[] {
  const rnd = mulberry32(seed);
  const nodes: N[] = [];
  const sides = Array.from({ length: count }, () => 6 + 64 * rnd() ** 3).sort((a, b) => b - a);
  for (const side of sides) {
    for (let k = 0; k < 4000; k++) {
      const r = 6 * Math.sqrt(k) * (0.7 + 0.6 * rnd());
      const ang = rnd() * 2 * Math.PI;
      const n = { handle: `u${nodes.length}`, x: r * Math.cos(ang) * 0.55, y: r * Math.sin(ang), side };
      if (nodes.every((m) => Math.hypot(n.x - m.x, n.y - m.y) > (Math.SQRT2 * (n.side + m.side)) / 2 * 1.05 + 1)) {
        nodes.push(n);
        break;
      }
    }
  }
  return nodes;
}

/** Locally ordered pairs (stacked or side-by-side, nearby) whose order the selection reversed. */
function orderFlips(nodes: N[], sel: N, out: ReturnType<typeof computeSelectionDisplacement<N>>) {
  const off = new Map(out.map((d) => [d.node, d]));
  const at = (n: N) => ({ x: n.x + (off.get(n)?.dx ?? 0), y: n.y + (off.get(n)?.dy ?? 0) });
  const flips: Array<[string, string]> = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]!;
      const b = nodes[j]!;
      if (a === sel || b === sel) continue;
      const rel = orderRelation(a, b);
      if (!rel || rel.sign === 0) continue;
      const pa = at(a);
      const pb = at(b);
      if (Math.sign(rel.axis === "y" ? pb.y - pa.y : pb.x - pa.x) !== rel.sign) flips.push([a.handle, b.handle]);
    }
  }
  return flips;
}

test("dense heterogeneous clusters: no neighbour leapfrogs another for ANY selected avatar", () => {
  let selections = 0;
  let worstMove = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const nodes = denseCluster(seed);
    for (const sel of nodes) {
      selections++;
      const out = computeSelectionDisplacement(nodes, sel, OPTS);
      assert.deepEqual(orderFlips(nodes, sel, out), [], `seed ${seed} selected ${sel.handle}`);
      assert.equal(findRenderedOverlaps(nodes, sel, OPTS.selectedSide, out).length, 0, `overlap seed ${seed} ${sel.handle}`);
      for (const d of out) worstMove = Math.max(worstMove, Math.hypot(d.dx, d.dy));
    }
  }
  assert.ok(selections > 400);
  assert.ok(worstMove < 70, `no remote relocation (worst move ${worstMove.toFixed(1)})`);
});

test("larger nearer neighbour does not pass beside the smaller portrait above it", () => {
  // Geometry from an observed crossover: A (larger) is nearer the selected avatar
  // and moves up-right; B (smaller) sits just above A, slightly further out.
  const sel: N = { handle: "sel", x: 0, y: 0, side: 8 };
  const A: N = { handle: "A", x: 26.1, y: -29.0, side: 15 };
  const B: N = { handle: "B", x: 24.9, y: -46.8, side: 7 };
  const nodes = [sel, A, B];
  assert.deepEqual(orderRelation(A, B), { axis: "y", sign: -1 }, "B is stacked above A at base");
  const out = computeSelectionDisplacement(nodes, sel, OPTS);
  assert.deepEqual(orderFlips(nodes, sel, out), []);
  assert.deepEqual(findRenderedOverlaps(nodes, sel, OPTS.selectedSide, out), []);
});

test("pairs already tighter than neighborGap at base are left exactly where they were", () => {
  const sel: N = { handle: "sel", x: 0, y: 0, side: 10 };
  const far1: N = { handle: "far1", x: 500, y: 500, side: 30 };
  const far2: N = { handle: "far2", x: 531, y: 500, side: 30 }; // 1 unit apart (< neighborGap 2)
  const out = computeSelectionDisplacement([sel, far1, far2], sel, OPTS);
  assert.deepEqual(out, []);
});


// ---------------------------------------------------------------------------
// Rounded opening ("halo") around the selected avatar: uniform visible gap from a
// rounded-square outline to every neighbour's nearest edge (rule C).

const finalPos = (n: N, out: ReturnType<typeof computeSelectionDisplacement<N>>) => {
  const d = out.find((o) => o.node === n);
  return [n.x + (d?.dx ?? 0), n.y + (d?.dy ?? 0)] as const;
};

/** Dense heavy-tailed cloud like production: many tiny portraits, a few large ones. */
function heavyCloud(seed: number, count = 320, density = 0.66): N[] {
  const rnd = mulberry32(seed);
  const nodes: N[] = [];
  let area = 0;
  const sides = Array.from({ length: count }, () => 5 + 60 * rnd() ** 4).sort((a, b) => b - a);
  for (const side of sides) {
    for (let k = 0; k < 6000; k++) {
      const R = Math.sqrt(area / density / Math.PI) * (0.25 + rnd() * 0.85) + side * 0.6 + k * 0.02;
      const a = rnd() * Math.PI * 2;
      const n = { handle: `h${nodes.length}`, x: Math.cos(a) * R, y: Math.sin(a) * R, side };
      if (nodes.every((m) => Math.max(Math.abs(n.x - m.x), Math.abs(n.y - m.y)) >= (n.side + m.side) / 2 + 1.5)) {
        nodes.push(n);
        area += side * side;
        break;
      }
    }
  }
  return nodes;
}

/** Edge distance from the round opening (superseded the rounded-square outline). */
function visibleGap(sel: N, side: number, x: number, y: number, h: number) {
  return selectionOpeningGap(sel.x, sel.y, side, x, y, h);
}

/** Share of occupied 15° sectors whose nearest visible gap is within 8 px of the tightest. */
function evenness(nodes: N[], sel: N, side: number, out: ReturnType<typeof computeSelectionDisplacement<N>>) {
  const S = 24;
  const gaps = (pos: (n: N) => readonly [number, number]) => {
    const g = new Array(S).fill(Infinity);
    for (const n of nodes) {
      if (n === sel) continue;
      const [x, y] = pos(n);
      const v = visibleGap(sel, side, x, y, n.side / 2);
      const a0 = Math.atan2(y - sel.y, x - sel.x);
      const half = Math.atan2(n.side / 2, Math.max(1, Math.hypot(x - sel.x, y - sel.y)));
      for (let k = 0; k < S; k++) {
        const a = -Math.PI + (k + 0.5) * ((2 * Math.PI) / S);
        let da = Math.abs(a - a0);
        if (da > Math.PI) da = 2 * Math.PI - da;
        if (da <= half + Math.PI / S) g[k] = Math.min(g[k], v);
      }
    }
    return g;
  };
  const base = gaps((n) => [n.x, n.y] as const);
  const after = gaps((n) => finalPos(n, out));
  const served = after.filter((_, k) => base[k]! < 30);
  if (served.length < 6) return null;
  const min = Math.min(...served);
  return served.filter((v) => v <= min + 8).length / served.length;
}

test("halo params follow the avatar's own rounded outline (rule C)", () => {
  const p70 = selectionHaloParams(70);
  assert.equal(p70.half, 35);
  assert.ok(Math.abs(p70.cornerRadius - 30.8) < 1e-9);
  assert.ok(Math.abs(p70.gap - 22) < 1e-9);
  assert.ok(Math.abs(selectionHaloParams(110).cornerRadius - 30.8) < 1e-9);
  assert.ok(Math.abs(selectionHaloParams(110).gap - 34) < 1e-9);
  // Small selections: corner radius scales with the avatar and never exceeds its half.
  const small = selectionHaloParams(20);
  assert.ok(small.cornerRadius <= small.half);
  assert.equal(small.cornerRadius, 2.2 * avatarCornerRadius(20));
});

test("every neighbour clears the halo by its gap, any size, any selection; no overlaps; selected fixed", () => {
  for (const seed of [3, 11, 29, 47]) {
    const nodes = scene(seed, 70, 360);
    for (const sel of nodes.slice(0, 12)) {
      const out = computeSelectionDisplacement(nodes, sel, OPTS);
      const side = Math.max(sel.side, OPTS.selectedSide);
      // Rev 2: measured from the round opening (supersedes the rounded-square halo).
      for (const n of nodes) {
        if (n === sel) continue;
        const [x, y] = finalPos(n, out);
        assert.ok(selectionOpeningGap(sel.x, sel.y, side, x, y, n.side / 2) >= -1e-6, `seed ${seed} ${sel.handle}->${n.handle}`);
      }
      assert.equal(findRenderedOverlaps(nodes, sel, OPTS.selectedSide, out).length, 0);
      assert.equal(out.some((d) => d.node === sel), false);
    }
  }
});

// CH-SELECTION-HALO-PRIORITY supersedes the rounded-square rim (gap measured
// from a rounded square) with a ROUND opening: a circle through the selected
// avatar's corners plus 0.30·side + 1. Neighbours inside move out to its rim and
// neighbours just outside close in to it, so every direction lands on the SAME
// circle — the old "sides exact, diagonals at least" rule no longer applies.
test("size-fair round rim: tiny and large neighbours stop on the same circle in every direction", () => {
  const sel: N = { handle: "s", x: 0, y: 0, side: 10 };
  for (const [name, x, y, side] of [
    ["tiny-side", 30, 0, 8],
    ["large-side", 50, 0, 50],
    ["tiny-above", 0, -30, 8],
    ["large-above", 0, -50, 50],
    ["tiny-diagonal", 30, 30, 8],
    ["large-diagonal", 45, 45, 50],
    ["tiny-far-side", 90, 0, 8],
    ["large-far-diagonal", 80, 80, 50],
  ] as const) {
    const n: N = { handle: name, x, y, side };
    const out = computeSelectionDisplacement([sel, n], sel, OPTS);
    const [fx, fy] = finalPos(n, out);
    const g = selectionOpeningGap(0, 0, 70, fx, fy, side / 2);
    assert.ok(Math.abs(g) < 1e-4, `${name}: edge ${g} from the round rim`);
  }
});

test("dense heavy-tailed clouds: an even ROUND opening at every selection size", () => {
  const cases: Array<[string, (n: N) => boolean, number]> = [
    ["tiny grown to 70", (n) => n.side < 12, 70],
    ["large grown to 88", (n) => n.side > 34 && n.side < 88 / 1.25 + 1, 88],
    ["large grown to 110", (n) => n.side > 34 && n.side < 110 / 1.25 + 1, 110],
  ];
  for (const [label, pick, selectedSide] of cases) {
    const shares: number[] = [];
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const nodes = heavyCloud(seed);
      const sels = nodes.filter(pick).sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y)).slice(0, 3);
      for (const sel of sels) {
        const opts = { ...OPTS, selectedSide };
        const out = computeSelectionDisplacement(nodes, sel, opts);
        assert.equal(findRenderedOverlaps(nodes, sel, selectedSide, out).length, 0, `${label} seed ${seed}`);
        const e = evenness(nodes, sel, selectedSide, out);
        if (e !== null) shares.push(e);
      }
    }
    const mean = shares.reduce((a, b) => a + b, 0) / shares.length;
    assert.ok(shares.length >= 12, `${label}: enough measured selections`);
    assert.ok(mean >= 0.7, `${label}: ${(mean * 100).toFixed(0)}% of occupied sectors within 8px of the tightest gap`);
  }
});

test("halo: dense clusters keep neighbour order, stay overlap-free and restore exactly (tiny and large)", () => {
  for (const seed of [5, 17, 41]) {
    const nodes = denseCluster(seed);
    const base = snapshot(nodes);
    for (const sel of nodes) {
      for (const selectedSide of [70, Math.max(70, sel.side * 1.25)]) {
        const out = computeSelectionDisplacement(nodes, sel, { ...OPTS, selectedSide });
        assert.equal(findRenderedOverlaps(nodes, sel, selectedSide, out).length, 0);
        const pos = new Map(nodes.map((n) => [n, finalPos(n, out)]));
        for (const a of nodes) {
          for (const b of nodes) {
            if (a === b || a === sel || b === sel) continue;
            const rel = orderRelation(a, b);
            if (!rel || rel.sign === 0) continue;
            const [ax, ay] = pos.get(a)!;
            const [bx, by] = pos.get(b)!;
            const cur = rel.axis === "y" ? by - ay : bx - ax;
            assert.ok(Math.sign(cur) === rel.sign || Math.abs(cur) < 1e-6, `seed ${seed}: ${a.handle}/${b.handle} order flipped`);
          }
        }
        assert.deepEqual(snapshot(nodes), base);
      }
    }
  }
});

test("near-centre and coincident small neighbours of a large selection still clear the halo", () => {
  for (const selectedSide of [70, 110, 160]) {
    for (const [x, y] of [[0, 0], [0.5, 0.5], [1, -1], [-2, 2], [3, 0], [0, -3]] as const) {
      const sel: N = { handle: "s", x: 0, y: 0, side: 60 };
      const n: N = { handle: `n${x},${y}`, x, y, side: 10 };
      const out = computeSelectionDisplacement([sel, n], sel, { ...OPTS, selectedSide });
      const [fx, fy] = finalPos(n, out);
      // Rev 2: measured from the round opening (supersedes the rounded-square halo).
      assert.ok(selectionOpeningGap(0, 0, selectedSide, fx, fy, 5) >= -1e-6, `side ${selectedSide} at ${x},${y}`);
    }
  }
});

test("orbitMultiplier off keeps square-only clearance", () => {
  const sel: N = { handle: "s", x: 0, y: 0, side: 10 };
  const n: N = { handle: "n", x: 0, y: -30, side: 10 };
  const out = computeSelectionDisplacement([sel, n], sel, { selectedSide: 70, selectedGap: 8, neighborGap: 2 });
  const [, fy] = finalPos(n, out);
  assert.ok(Math.abs(-fy - (35 + 5 + 8)) < 1e-6);
});
