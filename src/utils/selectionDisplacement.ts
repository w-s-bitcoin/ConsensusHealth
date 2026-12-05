/**
 * Local neighbour displacement for a selected (enlarged) avatar.
 *
 * Step 1 keeps the original selection style: neighbours inside the selected
 * avatar's "orbit" are pushed radially outward (same circle-based reach as the
 * force layout). Step 2 is new: a bounded, deterministic relaxation that removes
 * every overlap between ACTUAL rendered squares — selected vs neighbours,
 * neighbours vs each other, and displaced vs untouched nodes (pulling an
 * untouched node in only when something is pushed onto it). The selected node
 * never moves; nodes nobody touches stay exactly where they were.
 *
 * Pure: never mutates the input nodes. Returns offsets from base positions, so
 * restoring `ox/oy` always returns to the original layout (no drift).
 */

export type DisplaceableNode = {
  x: number;
  y: number;
  /** Rendered square side in world units (unselected). */
  side: number;
  handle?: string | null;
};

export type SelectionDisplacement<N extends DisplaceableNode = DisplaceableNode> = {
  node: N;
  ox: number;
  oy: number;
  dx: number;
  dy: number;
};

export type SelectionDisplacementOptions = {
  /** Rendered side of the selected avatar at full growth (world units). */
  selectedSide: number;
  /** Extra clearance between the selected square and its neighbours. */
  selectedGap?: number;
  /** Clearance between any two other squares touched by the displacement. */
  neighborGap?: number;
  /** Multiplier on the selected orbit radius (mirrors the force layout's collision multiplier). */
  orbitMultiplier?: number;
  maxIterations?: number;
  /** Cap on how many nodes may move (keeps the change local and bounded). */
  maxDisplaced?: number;
};

const EPS = 1e-6;

function hashUnit(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

/** Deterministic unit vector for coincident points (no Math.random). */
function tieDirection(a: DisplaceableNode, b: DisplaceableNode | null, index: number): [number, number] {
  const key = `${a.handle ?? ""}|${b?.handle ?? ""}|${index}`;
  const ang = hashUnit(key) * Math.PI * 2;
  return [Math.cos(ang), Math.sin(ang)];
}

/**
 * Required extra distance along the centre line for two axis-aligned squares
 * (half-extents ha, hb) separated by (dx, dy) to clear each other by `gap`.
 * Returns 0 when they already clear.
 */
export function squareSeparationDeficit(dx: number, dy: number, ha: number, hb: number, gap: number): number {
  const need = ha + hb + gap;
  const m = Math.max(Math.abs(dx), Math.abs(dy));
  if (m >= need - EPS) return 0;
  const dist = Math.hypot(dx, dy);
  if (m < EPS) return need; // coincident: move `need` along a tie direction
  // Scale the offset vector until its larger axis reaches `need`.
  return dist * (need / m - 1);
}

/** True when two rendered squares overlap (or are closer than `gap`). */
export function squaresOverlap(
  ax: number,
  ay: number,
  aSide: number,
  bx: number,
  by: number,
  bSide: number,
  gap = 0
): boolean {
  const need = aSide / 2 + bSide / 2 + gap - EPS;
  return Math.abs(ax - bx) < need && Math.abs(ay - by) < need;
}

/** Uniform grid over current positions for local candidate lookup. */
class Grid<N> {
  private cells = new Map<number, N[]>();
  constructor(private readonly cell: number) {}
  private key(cx: number, cy: number) {
    // Integer key; cell coordinates stay well inside +/-2^20 for any viewport layout.
    return (cx + 1048576) * 2097152 + (cy + 1048576);
  }
  insert(n: N, x: number, y: number) {
    const k = this.key(Math.floor(x / this.cell), Math.floor(y / this.cell));
    const list = this.cells.get(k);
    if (list) list.push(n);
    else this.cells.set(k, [n]);
  }
  /** Nodes whose centre lies within `r` (Chebyshev) of (x, y), in insertion order. */
  near(x: number, y: number, r: number, out: N[]) {
    out.length = 0;
    const x0 = Math.floor((x - r) / this.cell);
    const x1 = Math.floor((x + r) / this.cell);
    const y0 = Math.floor((y - r) / this.cell);
    const y1 = Math.floor((y + r) / this.cell);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const list = this.cells.get(this.key(cx, cy));
        if (list) for (const n of list) out.push(n);
      }
    }
    return out;
  }
}

export function computeSelectionDisplacement<N extends DisplaceableNode>(
  nodes: readonly N[],
  selected: N,
  options: SelectionDisplacementOptions
): SelectionDisplacement<N>[] {
  const selectedSide = Math.max(selected.side || 0, options.selectedSide || 0, 1);
  const selectedGap = options.selectedGap ?? 8;
  const neighborGap = options.neighborGap ?? 2;
  const orbitMul = options.orbitMultiplier ?? 1;
  const maxIterations = Math.max(0, options.maxIterations ?? 24);
  const cascadeCap = Math.max(0, options.maxDisplaced ?? 96);

  const sx = selected.x;
  const sy = selected.y;
  const selHalf = selectedSide / 2;

  // Stable processing order: nearest first, ties by handle, then input index.
  const others = nodes
    .filter((m) => m !== selected)
    .map((m, i) => ({ m, i, d: Math.hypot(m.x - sx, m.y - sy) }))
    .sort((p, q) => p.d - q.d || String(p.m.handle ?? "").localeCompare(String(q.m.handle ?? "")) || p.i - q.i);
  const rank = new Map<N, number>();
  others.forEach(({ m }, idx) => rank.set(m, idx));
  // Largest half-side among the OTHER nodes (the selected square is checked
  // separately), used to size grid cells and lookup radii.
  let maxHalf = 0.5;
  for (const { m } of others) maxHalf = Math.max(maxHalf, (m.side || 0) / 2);

  // Working positions; untouched nodes never enter the map.
  const pos = new Map<N, { x: number; y: number }>();
  const order: N[] = [];
  const at = (n: N) => pos.get(n) ?? { x: n.x, y: n.y };
  const move = (n: N, x: number, y: number) => {
    if (!pos.has(n)) order.push(n);
    pos.set(n, { x, y });
  };

  // Step 1 — original radial orbit push (circle reach, as before). These nodes
  // MUST move to clear the enlarged avatar, so they are the minimum enrolment.
  const selectedCollideR = (Math.SQRT2 * selHalf + 0.6) * orbitMul;
  others.forEach(({ m, d }, idx) => {
    const desired = selectedCollideR + Math.SQRT2 * (m.side / 2) + 0.6 + selectedGap;
    if (d >= desired) return;
    let ux: number;
    let uy: number;
    if (d < EPS) [ux, uy] = tieDirection(m, selected, idx);
    else {
      ux = (m.x - sx) / d;
      uy = (m.y - sy) / d;
    }
    const push = desired - d;
    move(m, m.x + ux * push, m.y + uy * push);
  });
  // Total enrolment cap: the orbit set plus at most `cascadeCap` extra nodes.
  const enrolCap = order.length + cascadeCap;

  const pairDirection = (a: N, b: N, px: number, py: number, index: number): [number, number] => {
    const rx = px - sx;
    const ry = py - sy;
    const rl = Math.hypot(rx, ry);
    if (rl > EPS) return [rx / rl, ry / rl];
    return tieDirection(a, b, index);
  };

  const cell = Math.max(4, 2 * maxHalf + Math.max(selectedGap, neighborGap));
  const buildGrid = () => {
    const g = new Grid<N>(cell);
    for (const { m } of others) {
      const p = at(m);
      g.insert(m, p.x, p.y);
    }
    return g;
  };
  const scratch: N[] = [];

  // Step 2 — bounded local relaxation on rendered squares.
  for (let iter = 0; iter < maxIterations; iter++) {
    let changed = false;
    const grid = buildGrid();
    const active = [...order];
    for (let ai = 0; ai < active.length; ai++) {
      const a = active[ai]!;
      // a vs selected (selected is fixed; a moves the full deficit outward).
      {
        const pa = at(a);
        const dx = pa.x - sx;
        const dy = pa.y - sy;
        const deficit = squareSeparationDeficit(dx, dy, a.side / 2, selHalf, selectedGap);
        if (deficit > 0) {
          const dist = Math.hypot(dx, dy);
          const [ux, uy] = dist < EPS ? tieDirection(a, selected, ai) : [dx / dist, dy / dist];
          move(a, pa.x + ux * deficit, pa.y + uy * deficit);
          changed = true;
        }
      }
      const pa0 = at(a);
      const candidates = grid.near(pa0.x, pa0.y, a.side / 2 + maxHalf + neighborGap, scratch);
      candidates.sort((p, q) => rank.get(p)! - rank.get(q)!);
      for (const b of candidates) {
        if (b === a) continue;
        const pa = at(a);
        const pb = at(b);
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const deficit = squareSeparationDeficit(dx, dy, a.side / 2, b.side / 2, neighborGap);
        if (deficit <= 0) continue;
        const dist = Math.hypot(dx, dy);
        const [ux, uy] = dist < EPS ? pairDirection(a, b, pa.x, pa.y, ai) : [dx / dist, dy / dist];
        const bMoved = pos.has(b);
        if (!bMoved && order.length >= enrolCap) {
          // Cap reached: keep the untouched node fixed; move `a` away instead.
          move(a, pa.x - ux * deficit, pa.y - uy * deficit);
          changed = true;
          continue;
        }
        // The node farther from the selected avatar moves more (keeps motion outward).
        const da = Math.hypot(pa.x - sx, pa.y - sy);
        const db = Math.hypot(pb.x - sx, pb.y - sy);
        const wb = !bMoved ? 0.5 : db >= da ? 0.7 : 0.3;
        const wa = 1 - wb;
        move(a, pa.x - ux * deficit * wa, pa.y - uy * deficit * wa);
        move(b, pb.x + ux * deficit * wb, pb.y + uy * deficit * wb);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Step 3 — guarantee. If the iteration cap left any rendered overlap involving
  // a moved node, settle moved nodes one by one, nearest first, sliding each
  // outward along its ray from the selected avatar until it clears the selected
  // square and every already-settled or untouched node. Terminates: each step
  // jumps strictly past the blocking square, and there are finitely many.
  // Largest separation deficit for `n` at (x, y) against the selected square,
  // untouched nodes (static grid) and already-settled moved nodes (0 = clear).
  const collidesAt = (n: N, x: number, y: number, fixedGrid: Grid<N>, settledGrid: Grid<N>): number => {
    let worst = squareSeparationDeficit(x - sx, y - sy, n.side / 2, selHalf, selectedGap);
    const r = n.side / 2 + maxHalf + neighborGap;
    for (const g of [fixedGrid, settledGrid]) {
      for (const b of g.near(x, y, r, scratch)) {
        if (b === n) continue;
        const pb = at(b);
        const def = squareSeparationDeficit(pb.x - x, pb.y - y, n.side / 2, b.side / 2, neighborGap);
        if (def > worst) worst = def;
      }
    }
    return worst;
  };
  const anyResidual = () => {
    const grid = buildGrid();
    for (const a of order) {
      const pa = at(a);
      if (squareSeparationDeficit(pa.x - sx, pa.y - sy, a.side / 2, selHalf, selectedGap) > 0) return true;
      for (const b of grid.near(pa.x, pa.y, a.side / 2 + maxHalf + neighborGap, scratch)) {
        if (b === a) continue;
        const pb = at(b);
        if (squareSeparationDeficit(pb.x - pa.x, pb.y - pa.y, a.side / 2, b.side / 2, neighborGap) > 0) return true;
      }
    }
    return false;
  };
  if (anyResidual()) {
    const fixedGrid = new Grid<N>(cell);
    for (const { m } of others) if (!pos.has(m)) fixedGrid.insert(m, m.x, m.y);
    const settledGrid = new Grid<N>(cell);
    const sequence = [...order].sort((p, q) => {
      const pp = at(p);
      const qq = at(q);
      return Math.hypot(pp.x - sx, pp.y - sy) - Math.hypot(qq.x - sx, qq.y - sy) || rank.get(p)! - rank.get(q)!;
    });
    for (let si = 0; si < sequence.length; si++) {
      const n = sequence[si]!;
      let { x, y } = at(n);
      const rl = Math.hypot(x - sx, y - sy);
      const [ux, uy] = rl > EPS ? [(x - sx) / rl, (y - sy) / rl] : tieDirection(n, selected, si);
      // Untouched nodes never move and settled nodes are final, so `n` only
      // needs those two grids; not-yet-settled moved nodes are ignored.
      const minStep = Math.max(0.5, n.side / 4);
      for (let guard = 0; guard < 4096; guard++) {
        const deficit = collidesAt(n, x, y, fixedGrid, settledGrid);
        if (deficit <= 0) break;
        const step = Math.max(deficit, minStep);
        x += ux * step;
        y += uy * step;
      }
      pos.set(n, { x, y });
      settledGrid.insert(n, x, y);
    }
  }

  return order.map((n) => {
    const p = pos.get(n)!;
    return { node: n, ox: n.x, oy: n.y, dx: p.x - n.x, dy: p.y - n.y };
  });
}

/** All overlapping rendered-square pairs after applying `displaced` (for tests/diagnostics). */
export function findRenderedOverlaps<N extends DisplaceableNode>(
  nodes: readonly N[],
  selected: N | null,
  selectedSide: number,
  displaced: readonly SelectionDisplacement<N>[],
  gap = 0
): Array<[N, N]> {
  const off = new Map(displaced.map((d) => [d.node, d]));
  const px = (n: N) => n.x + (off.get(n)?.dx ?? 0);
  const py = (n: N) => n.y + (off.get(n)?.dy ?? 0);
  const side = (n: N) => (n === selected ? Math.max(n.side, selectedSide) : n.side);
  const out: Array<[N, N]> = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]!;
      const b = nodes[j]!;
      if (squaresOverlap(px(a), py(a), side(a), px(b), py(b), side(b), gap)) out.push([a, b]);
    }
  }
  return out;
}
