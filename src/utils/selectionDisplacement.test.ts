import test from "node:test";
import assert from "node:assert/strict";
import {
  computeSelectionDisplacement,
  findRenderedOverlaps,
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

test("crowded orbit: enrolment is bounded by orbit set + cap, result has zero overlaps, time bounded", () => {
  const nodes = crowdedOrbit();
  const sel = nodes[0]!;
  const orbitReach = (Math.SQRT2 * 35 + 0.6) * OPTS.orbitMultiplier + Math.SQRT2 * 4 + 0.6 + OPTS.selectedGap;
  const orbitCount = nodes.filter((n) => n !== sel && Math.hypot(n.x, n.y) < orbitReach).length;
  assert.ok(orbitCount > 60, `orbit is genuinely crowded (${orbitCount})`);
  const cap = 40;
  const t0 = performance.now();
  const out = computeSelectionDisplacement(nodes, sel, { ...OPTS, maxDisplaced: cap });
  const ms = performance.now() - t0;
  assert.ok(out.length <= orbitCount + cap, `enrolled ${out.length} <= ${orbitCount} + ${cap}`);
  assert.deepEqual(findRenderedOverlaps(nodes, sel, OPTS.selectedSide, out).length, 0);
  assert.ok(ms < 400, `crowded orbit compute ${ms.toFixed(1)}ms`);
  // Far lattice nodes untouched.
  const moved = new Set(out.map((d) => d.node));
  assert.ok(nodes.filter((n) => Math.hypot(n.x, n.y) > 200 && moved.has(n)).length === 0, "edge of lattice untouched");
});

test("iteration cap cannot leave residual overlaps (final settle guarantees separation)", () => {
  for (const maxIterations of [0, 1, 2]) {
    for (const [name, nodes] of [
      ["crowded", crowdedOrbit(10, 8, 120)],
      ["scene", scene(77, 60, 300)],
    ] as const) {
      const sel = nodes[0]!;
      const out = computeSelectionDisplacement(nodes, sel, { ...OPTS, maxIterations });
      const overlaps = findRenderedOverlaps(nodes, sel, OPTS.selectedSide, out);
      assert.equal(overlaps.length, 0, `${name} maxIterations=${maxIterations}`);
      // Selected clearance (gap) also holds.
      for (const d of out) {
        assert.ok(
          !squaresOverlap(sel.x, sel.y, OPTS.selectedSide, d.ox + d.dx, d.oy + d.dy, d.node.side, OPTS.selectedGap),
          `${name} ${d.node.handle} keeps selected gap`
        );
      }
      const again = computeSelectionDisplacement(nodes, sel, { ...OPTS, maxIterations });
      assert.deepEqual(again.map((d) => [d.dx, d.dy]), out.map((d) => [d.dx, d.dy]), "deterministic under cap");
    }
  }
});
