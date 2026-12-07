import test from "node:test";
import assert from "node:assert/strict";
import { SelectionTransitions, type Offset } from "./selectionTransitions.js";
import { selectionDuration } from "./selectionMotion.js";
import { computeSelectionDisplacement, findRenderedOverlaps } from "./selectionDisplacement.js";

type N = { handle: string; x: number; y: number; side: number };
const TIMING = { growMs: 280, shrinkMs: 240, worldToScreen: 1 };
const SELECTED_SIDE = 70;
const FRAME = 16;

test("enlargement is another 10% shorter while shrink timing stays unchanged", () => {
  for (const side of [5, 25, 60]) {
    const node = { handle: "avatar", x: 0, y: 0, side };
    const tr = new SelectionTransitions<N>();
    tr.select(node, 0, TIMING, () => ({ targetScale: 70 / side, displaced: [] }));
    assert.equal(tr.incoming!.dur, selectionDuration(TIMING.growMs, 70 - side) * 0.9);
    tr.tick(1000);
    tr.deselect(1000, TIMING);
    assert.equal(tr.outgoing[0]!.dur, selectionDuration(TIMING.shrinkMs, 70 - side));
  }
});

function cloud(): N[] {
  // Owner-like sparse single cluster: small and large portraits close together.
  return [
    { handle: "small", x: 0, y: 0, side: 10 },
    { handle: "large", x: 52, y: 0, side: 44 },
    { handle: "n1", x: 22, y: 26, side: 18 },
    { handle: "n2", x: -26, y: 10, side: 22 },
    { handle: "n3", x: 10, y: -30, side: 16 },
    { handle: "n4", x: 95, y: 30, side: 26 },
    { handle: "far", x: 400, y: 400, side: 30 },
  ];
}

function builder(nodes: N[], node: N) {
  return () => ({
    targetScale: Math.max(1, SELECTED_SIDE / node.side),
    displaced: computeSelectionDisplacement(nodes, node, {
      selectedSide: SELECTED_SIDE,
      selectedGap: 8,
      neighborGap: 2,
      orbitMultiplier: 1.12,
    }) as Offset<N>[],
  });
}

const snap = (nodes: N[]) => nodes.map((n) => `${n.handle}:${n.x.toFixed(6)},${n.y.toFixed(6)}`);

/** Run frames until settled, recording each node's scale and position. */
function run(tr: SelectionTransitions<N>, nodes: N[], start: number, until: number) {
  const frames: Array<{ t: number; scale: Map<string, number>; pos: Map<string, [number, number]> }> = [];
  for (let t = start; t <= until; t += FRAME) {
    tr.tick(t);
    frames.push({
      t,
      scale: new Map(nodes.map((n) => [n.handle, tr.scaleOf(n)])),
      pos: new Map(nodes.map((n) => [n.handle, [n.x, n.y] as [number, number]])),
    });
  }
  return frames;
}

function maxStep(frames: ReturnType<typeof run>) {
  let scale = 0;
  let move = 0;
  for (let i = 1; i < frames.length; i++) {
    for (const [h, s] of frames[i]!.scale) scale = Math.max(scale, Math.abs(s - frames[i - 1]!.scale.get(h)!));
    for (const [h, [x, y]] of frames[i]!.pos) {
      const [px, py] = frames[i - 1]!.pos.get(h)!;
      move = Math.max(move, Math.hypot(x - px, y - py));
    }
  }
  return { scale, move };
}

test("switching small -> large: outgoing avatar does NOT snap, both transitions are smooth", () => {
  const nodes = cloud();
  const [small, large] = [nodes[0]!, nodes[1]!];
  const tr = new SelectionTransitions<N>();
  tr.select(small, 0, TIMING, builder(nodes, small));
  run(tr, nodes, 0, 700);
  const smallFull = tr.scaleOf(small);
  assert.ok(smallFull > 6.9, "small avatar fully enlarged before the switch");

  tr.select(large, 1000, TIMING, builder(nodes, large));
  tr.tick(1000 + FRAME);
  assert.ok(tr.scaleOf(small) > smallFull * 0.9, `outgoing still large one frame later (${tr.scaleOf(small).toFixed(2)})`);
  assert.ok(tr.scaleOf(large) < 1.1, "incoming starts near its base size");

  const frames = run(tr, nodes, 1000 + 2 * FRAME, 2000);
  // Monotonic: outgoing never grows, incoming never shrinks.
  for (let i = 1; i < frames.length; i++) {
    assert.ok(frames[i]!.scale.get("small")! <= frames[i - 1]!.scale.get("small")! + 1e-9);
    assert.ok(frames[i]!.scale.get("large")! >= frames[i - 1]!.scale.get("large")! - 1e-9);
  }
  const { scale, move } = maxStep(frames);
  assert.ok(scale < 0.6, `bounded per-frame size change (${scale.toFixed(3)})`);
  assert.ok(move < 6, `bounded per-frame neighbour motion (${move.toFixed(2)} world units)`);
  assert.equal(tr.scaleOf(small), 1, "outgoing ends at base size");
  assert.ok(Math.abs(tr.scaleOf(large) - SELECTED_SIDE / 44) < 1e-9, "incoming ends at target size");
  assert.equal(tr.outgoing.length, 0, "no stranded outgoing layer");
  assert.equal(tr.animating, false, "no animation work after settling");
  // Settled state equals the incoming layer alone (collision-clear, from base).
  const fresh = cloud();
  const offsets = builder(fresh, fresh[1]!)().displaced;
  for (const d of offsets) {
    const n = nodes.find((m) => m.handle === d.node.handle)!;
    assert.ok(Math.abs(n.x - (d.ox + d.dx)) < 1e-9 && Math.abs(n.y - (d.oy + d.dy)) < 1e-9, d.node.handle);
  }
  const overlaps = findRenderedOverlaps(nodes, large, SELECTED_SIDE, []);
  assert.deepEqual(overlaps.map(([a, b]) => [a.handle, b.handle]), [], "settled collisions clear");
});

test("switching large -> small is smooth too", () => {
  const nodes = cloud();
  const [small, large] = [nodes[0]!, nodes[1]!];
  const tr = new SelectionTransitions<N>();
  tr.select(large, 0, TIMING, builder(nodes, large));
  run(tr, nodes, 0, 700);
  const full = tr.scaleOf(large);
  tr.select(small, 1000, TIMING, builder(nodes, small));
  tr.tick(1000 + FRAME);
  assert.ok(tr.scaleOf(large) > 1 + (full - 1) * 0.9);
  const frames = run(tr, nodes, 1000 + 2 * FRAME, 2000);
  assert.ok(maxStep(frames).scale < 0.6);
  assert.equal(tr.scaleOf(large), 1);
  assert.equal(tr.animating, false);
});

test("switch during growth and back (A -> B -> A): no size jumps, A is promoted from its current size", () => {
  const nodes = cloud();
  const [a, b] = [nodes[0]!, nodes[1]!];
  const tr = new SelectionTransitions<N>();
  tr.select(a, 0, TIMING, builder(nodes, a));
  const f1 = run(tr, nodes, FRAME, 100);
  tr.select(b, 100, TIMING, builder(nodes, b));
  const f2 = run(tr, nodes, 100 + FRAME, 180);
  let built = 0;
  tr.select(a, 180, TIMING, () => {
    built += 1;
    return builder(nodes, a)();
  });
  assert.equal(built, 0, "A reuses its shrinking layer (promoted, not rebuilt)");
  const f3 = run(tr, nodes, 180 + FRAME, 1500);
  const all = [...f1, ...f2, ...f3];
  assert.ok(maxStep(all).scale < 0.6, `no jump across the whole sequence (${maxStep(all).scale.toFixed(3)})`);
  assert.ok(tr.scaleOf(a) > 6.9 && tr.scaleOf(b) === 1);
  assert.equal(tr.outgoing.length, 0);
});

test("deselect then reselect mid-shrink: continuous size, no drift", () => {
  const nodes = cloud();
  const base = snap(nodes);
  const a = nodes[0]!;
  const tr = new SelectionTransitions<N>();
  tr.select(a, 0, TIMING, builder(nodes, a));
  const f1 = run(tr, nodes, FRAME, 600);
  tr.deselect(600, TIMING);
  const f2 = run(tr, nodes, 600 + FRAME, 700);
  tr.select(a, 700, TIMING, builder(nodes, a));
  const f3 = run(tr, nodes, 700 + FRAME, 1400);
  assert.ok(maxStep([...f1, ...f2, ...f3]).scale < 0.6);
  tr.deselect(1400, TIMING);
  run(tr, nodes, 1400 + FRAME, 2200);
  assert.deepEqual(snap(nodes), base, "exact base positions after deselect");
  assert.equal(tr.active, false);
});

test("new layers are computed from BASE positions even while others are displaced", () => {
  const nodes = cloud();
  const tr = new SelectionTransitions<N>();
  tr.select(nodes[0]!, 0, TIMING, builder(nodes, nodes[0]!));
  run(tr, nodes, 0, 120); // mid-growth: neighbours partly displaced
  let seen: string[] = [];
  tr.select(nodes[1]!, 120, TIMING, () => {
    seen = snap(nodes);
    return builder(nodes, nodes[1]!)();
  });
  assert.deepEqual(seen, snap(cloud()), "build() saw the untouched base layout");
});

test("rapid random switches / deselects never drift, strand a large avatar, or keep animating", () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const nodes = cloud();
  const base = snap(nodes);
  const tr = new SelectionTransitions<N>();
  let now = 0;
  let prevScale = new Map(nodes.map((n) => [n.handle, 1]));
  for (let i = 0; i < 120; i++) {
    const roll = rnd();
    if (roll < 0.15) tr.deselect(now, TIMING);
    else {
      const n = nodes[Math.floor(rnd() * 6)]!;
      tr.select(n, now, TIMING, builder(nodes, n));
    }
    const steps = 1 + Math.floor(rnd() * 8);
    for (let s = 0; s < steps; s++) {
      now += FRAME;
      tr.tick(now);
      for (const n of nodes) {
        const sc = tr.scaleOf(n);
        assert.ok(Math.abs(sc - prevScale.get(n.handle)!) < 0.6, `no size jump for ${n.handle} at op ${i}`);
        prevScale.set(n.handle, sc);
      }
    }
  }
  tr.deselect(now, TIMING);
  for (let s = 0; s < 80; s++) tr.tick((now += FRAME));
  assert.deepEqual(snap(nodes), base, "exact base after the storm");
  for (const n of nodes) assert.equal(tr.scaleOf(n), 1, `${n.handle} not stranded large`);
  assert.equal(tr.active, false);
  assert.equal(tr.animating, false);
});

test("clear() restores everything immediately", () => {
  const nodes = cloud();
  const base = snap(nodes);
  const tr = new SelectionTransitions<N>();
  tr.select(nodes[0]!, 0, TIMING, builder(nodes, nodes[0]!));
  run(tr, nodes, 0, 100);
  tr.select(nodes[1]!, 100, TIMING, builder(nodes, nodes[1]!));
  run(tr, nodes, 100, 150);
  tr.clear();
  assert.deepEqual(snap(nodes), base);
  assert.equal(tr.active, false);
});

test("mid-switch blend never reverses a pair that both layers push the same way (normalised weights)", () => {
  // b sits 10 units below a. Each layer alone pulls b up by 9 (order kept: gap 1).
  // The outgoing layer has a large size change (slow shrink, capped 560 ms) and the
  // incoming one a tiny change (fast ~250 ms grow), so mid-switch u_out + u_in
  // reaches ~1.6. A plain weighted SUM would then move b up by ~14 -> reversed.
  const a: N = { handle: "a", x: 0, y: 0, side: 6 };
  const b: N = { handle: "b", x: 0, y: 10, side: 6 };
  const p: N = { handle: "p", x: 100, y: 0, side: 6 };
  const q: N = { handle: "q", x: -100, y: 0, side: 6 };
  const layer = (targetScale: number) => () => ({
    targetScale,
    displaced: [{ node: b, ox: 0, oy: 10, dx: 0, dy: -9 }] as Offset<N>[],
  });
  const tr = new SelectionTransitions<N>();
  tr.select(p, 0, TIMING, layer(60));
  for (let t = 0; t <= 600; t += FRAME) tr.tick(t);
  tr.select(q, 600, TIMING, layer(1.01));
  let minGap = Infinity;
  let maxWeight = 0;
  for (let t = 600; t <= 1600; t += FRAME) {
    tr.tick(t);
    minGap = Math.min(minGap, b.y - a.y);
    maxWeight = Math.max(maxWeight, tr.layers().reduce((sum, l) => sum + l.u, 0));
  }
  assert.ok(maxWeight > 1.3, `the switch genuinely overlaps layers (max Σu ${maxWeight.toFixed(2)})`);
  assert.ok(minGap > 0, `b stays below a through the whole switch (min gap ${minGap.toFixed(2)})`);
  assert.ok(Math.abs(b.y - 1) < 1e-9, "settles at the incoming layer's position");
});

test("dense cluster: switches and rapid A->B->A keep every local neighbour order on every frame", async () => {
  const { orderRelation } = await import("./selectionDisplacement.js");
  let rnd = 20261205;
  const rand = () => ((rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  // Dense heterogeneous cluster with force-layout-like slack.
  const nodes: N[] = [];
  const sides = Array.from({ length: 45 }, () => 6 + 64 * rand() ** 3).sort((x, y) => y - x);
  for (const side of sides) {
    for (let k = 0; k < 4000; k++) {
      const r = 6 * Math.sqrt(k) * (0.7 + 0.6 * rand());
      const ang = rand() * 2 * Math.PI;
      const n = { handle: `u${nodes.length}`, x: r * Math.cos(ang) * 0.55, y: r * Math.sin(ang), side };
      if (nodes.every((m) => Math.hypot(n.x - m.x, n.y - m.y) > (Math.SQRT2 * (n.side + m.side)) / 2 * 1.05 + 1)) {
        nodes.push(n);
        break;
      }
    }
  }
  const base = snap(nodes);
  const rels: Array<[N, N, { axis: "x" | "y"; sign: number }]> = [];
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const r = orderRelation(nodes[i]!, nodes[j]!);
      if (r && r.sign) rels.push([nodes[i]!, nodes[j]!, r]);
    }
  const build = (n: N) => () => ({
    targetScale: Math.max(1, SELECTED_SIDE / n.side),
    displaced: computeSelectionDisplacement(nodes, n, { selectedSide: SELECTED_SIDE, selectedGap: 8, neighborGap: 2 }) as Offset<N>[],
  });
  const flipsNow = () =>
    rels.filter(([a, b, r]) => Math.sign(r.axis === "y" ? b.y - a.y : b.x - a.x) !== r.sign).length;
  const small = nodes.filter((n) => n.side <= 30);
  const tr = new SelectionTransitions<N>();
  let now = 0;
  let frames = 0;
  const step = (count: number) => {
    for (let i = 0; i < count; i++) {
      tr.tick((now += FRAME));
      frames++;
      assert.equal(flipsNow(), 0, `order flip at frame ${frames}`);
    }
  };
  for (let k = 0; k + 1 < Math.min(small.length, 12); k += 2) {
    const A = small[k]!;
    const B = small[k + 1]!;
    tr.select(A, now, TIMING, build(A));
    step(30);
    tr.select(B, now, TIMING, build(B)); // full switch
    step(30);
    tr.select(A, now, TIMING, build(A)); // rapid A -> B -> A, interrupted
    step(4);
    tr.select(B, now, TIMING, build(B));
    step(3);
    tr.select(A, now, TIMING, build(A));
    step(30);
  }
  tr.deselect(now, TIMING);
  step(40);
  assert.ok(frames > 300);
  assert.deepEqual(snap(nodes), base, "exact base after all switches");
});

test("basePositionOf returns the undisplaced layout position while neighbours are pushed", () => {
  const nodes = cloud();
  const before = new Map(nodes.map((n) => [n, { x: n.x, y: n.y }]));
  const sel = nodes[0]!;
  const tr = new SelectionTransitions<N>();
  tr.select(sel, 0, TIMING, builder(nodes, sel));
  run(tr, nodes, 0, 700);
  const moved = nodes.filter((n) => n.x !== before.get(n)!.x || n.y !== before.get(n)!.y);
  assert.ok(moved.length > 0, "selection displaced some neighbours");
  // New-arrival flights land on these: never on a temporarily pushed spot.
  for (const n of nodes) assert.deepEqual(tr.basePositionOf(n), before.get(n));
});
