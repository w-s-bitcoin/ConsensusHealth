import test from "node:test";
import assert from "node:assert/strict";
import {
  computeSelectionDisplacement,
  findRenderedOverlaps,
  orderRelation,
  selectionOrbitRadius,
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
  // Selected-neighbour clearance includes the selected gap.
  assert.deepEqual(findRenderedOverlaps([sel], sel, OPTS.selectedSide, out), []);
  for (const d of out) {
    assert.ok(
      !squaresOverlap(0, 0, 70, d.ox + d.dx, d.oy + d.dy, d.node.side, OPTS.selectedGap),
      `${d.node.handle} keeps the selected gap`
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
// Round breathing space ("orbit") around the selected avatar.

const finalPos = (n: N, out: ReturnType<typeof computeSelectionDisplacement<N>>) => {
  const d = out.find((o) => o.node === n);
  return [n.x + (d?.dx ?? 0), n.y + (d?.dy ?? 0)] as const;
};

test("orbit radius matches the original selection orbit geometry", () => {
  // (sqrt2 * selHalf + 0.6) * mul + sqrt2 * nodeHalf + 0.6 + gap
  assert.equal(
    selectionOrbitRadius(35, 10, 8, 1.12),
    (Math.SQRT2 * 35 + 0.6) * 1.12 + Math.SQRT2 * 10 + 0.6 + 8
  );
  assert.ok(selectionOrbitRadius(35, 10, 8, 1.12) > 35 + 10 + 8, "rounder and roomier than square clearance");
});

test("every neighbour clears the round orbit, for any selected avatar, with no overlaps", () => {
  for (const seed of [3, 11, 29, 47]) {
    const nodes = scene(seed, 70, 360);
    for (const sel of nodes.slice(0, 12)) {
      const out = computeSelectionDisplacement(nodes, sel, OPTS);
      const selHalf = Math.max(sel.side, OPTS.selectedSide) / 2;
      for (const n of nodes) {
        if (n === sel) continue;
        const [x, y] = finalPos(n, out);
        const r = selectionOrbitRadius(selHalf, n.side / 2, OPTS.selectedGap, OPTS.orbitMultiplier);
        assert.ok(Math.hypot(x - sel.x, y - sel.y) >= r - 1e-6, `seed ${seed} ${sel.handle}->${n.handle} inside orbit`);
      }
      assert.equal(findRenderedOverlaps(nodes, sel, OPTS.selectedSide, out).length, 0);
      // The selected avatar never moves.
      assert.equal(out.some((d) => d.node === sel), false);
    }
  }
});

test("round orbit: equal room in every direction; side-on neighbours gain the most vs square clearance", () => {
  const sel: N = { handle: "s", x: 0, y: 0, side: 20 };
  const orbit = selectionOrbitRadius(35, 10, 8, 1.12);
  const dirs: Array<[string, number, number]> = [
    ["above", 0, -36],
    ["side", 36, 0],
    ["diagonal", 36, 36],
  ];
  for (const [name, x, y] of dirs) {
    const n: N = { handle: name, x, y, side: 20 };
    const square = computeSelectionDisplacement([sel, n], sel, { selectedSide: 70, selectedGap: 8, neighborGap: 2 });
    const round = computeSelectionDisplacement([sel, n], sel, OPTS);
    const dSquare = Math.hypot(...finalPos(n, square));
    const dRound = Math.hypot(...finalPos(n, round));
    assert.ok(Math.abs(dRound - orbit) < 1e-6, `${name}: lands exactly on the orbit (${dRound.toFixed(2)})`);
    if (name !== "diagonal") assert.ok(dRound > dSquare + 20, `${name}: round ${dRound.toFixed(1)} vs square ${dSquare.toFixed(1)}`);
    else assert.ok(dRound >= dSquare, `${name}: never less room than square clearance`);
  }
});

test("orbit: dense clusters keep neighbour order, stay local and restore exactly", () => {
  for (const seed of [5, 17, 41]) {
    const nodes = denseCluster(seed);
    const base = snapshot(nodes);
    for (const sel of nodes) {
      const out = computeSelectionDisplacement(nodes, sel, OPTS);
      assert.equal(findRenderedOverlaps(nodes, sel, OPTS.selectedSide, out).length, 0);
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
      // Pure: base positions are never mutated, so deselect restores exactly.
      assert.deepEqual(snapshot(nodes), base);
    }
  }
});
