/**
 * Local neighbour displacement for a selected (enlarged) avatar — an
 * order-preserving radial sweep.
 *
 * Nodes are placed nearest-first (by base distance from the selected avatar).
 * Nodes inside the selected opening move outward along their own rays by the
 * minimum distance that
 *   0. (with `orbitMultiplier`) clears the circular opening with the node's
 *      nearest EDGE (see `selectionOpening`), whatever its size or direction,
 *   1. clears the grown selected square (+ selectedGap),
 *   2. clears every already-placed node (+ neighborGap), and
 *   3. keeps the base above/below (or left/right) order with every already-
 *      placed, locally related neighbour (see `orderRelation`).
 * Neighbours just outside the opening may instead move inward along their rays,
 * relinquishing spare follower-based spacing while preserving clearance and
 * local order. Pulls that would cross another moving node are withheld.
 * Free points on each ray are computed from square-overlap intervals.
 *
 * Consequences: a farther node is never overtaken by a nearer one, so the
 * visitor's initial layout stays recognisable; nodes nothing reaches stay
 * exactly put (inward relaxation is restricted to a local rim band); the
 * selected node never moves; results are deterministic and pure (offsets are
 * measured from base positions, so restoring them never drifts).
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
  /**
   * Enables the rounded breathing space around the selected avatar (> 0).
   * Omitted/0 = square clearance only. (Kept as the switch for API compatibility;
   * the opening's geometry comes from `selectionOpening`.)
   */
  orbitMultiplier?: number;
  /** @deprecated Kept for API compatibility; the sweep is a single exact pass. */
  maxIterations?: number;
  /** @deprecated Kept for API compatibility; the sweep stops naturally where nothing is reached. */
  maxDisplaced?: number;
};

const EPS = 1e-6;

/** Rendered corner radius of an avatar of `side` (matches the canvas draw). */
export function avatarCornerRadius(side: number): number {
  return Math.min(14, Math.max(0, side) * 0.22);
}

/**
 * Opening around a selected avatar of `selectedSide`: a rounded square of the
 * avatar's half-extent whose corner radius is 2.2x the avatar's own corner radius
 * (so the avatar's corners never poke through), and a visible gap of
 * 0.30·side + 1 from that outline to every neighbour's nearest edge.
 */
export function selectionHaloParams(selectedSide: number): { half: number; cornerRadius: number; gap: number } {
  const side = Math.max(1, selectedSide);
  const half = side / 2;
  return { half, cornerRadius: Math.min(half, 2.2 * avatarCornerRadius(side)), gap: 0.3 * side + 1 };
}

/**
 * Round opening around a selected avatar of `selectedSide` (selection priority):
 * a circle through the avatar's rounded corners plus a visible gap of
 * 0.30·side + 1, so the empty space is equally deep in every direction —
 * rounder than a rounded square and larger along the axes.
 */
export function selectionOpening(selectedSide: number): { radius: number; gap: number; cornerDistance: number } {
  const side = Math.max(1, selectedSide);
  const half = side / 2;
  const rc = avatarCornerRadius(side);
  const cornerDistance = (half - rc) * Math.SQRT2 + rc;
  const gap = 0.3 * side + 1;
  return { radius: cornerDistance + gap, gap, cornerDistance };
}

/**
 * Distance from the round opening (centre sx, sy) to the nearest EDGE of a
 * neighbour square of half-side `h` centred at (x, y). Negative = inside the
 * opening. Edge-based, so large and tiny neighbours line the opening alike.
 */
export function selectionOpeningGap(sx: number, sy: number, selectedSide: number, x: number, y: number, h: number): number {
  const { radius } = selectionOpening(selectedSide);
  return Math.hypot(Math.max(Math.abs(x - sx) - h, 0), Math.max(Math.abs(y - sy) - h, 0)) - radius;
}

/**
 * Visible distance from the selected avatar's halo outline (centre sx, sy) to a
 * neighbour square of half-side `h` centred at (x, y). Negative = inside.
 */
export function selectionHaloGap(sx: number, sy: number, selectedSide: number, x: number, y: number, h: number): number {
  const { half, cornerRadius } = selectionHaloParams(selectedSide);
  const core = half - cornerRadius;
  return Math.hypot(Math.max(Math.abs(x - sx) - core - h, 0), Math.max(Math.abs(y - sy) - core - h, 0)) - cornerRadius;
}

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

/** Reach of the local order relation, in half-side sums (+ ORDER_REACH_PAD). */
const ORDER_REACH = 2.5;
const ORDER_REACH_PAD = 24;

/**
 * Locally ordered pair at base positions: stacked (x-extents overlap -> above/
 * below matters) or side-by-side (y-extents overlap -> left/right matters), with
 * centres nearby. Returns the axis and the sign of (b - a) on it, else null.
 * Far-apart or diagonal pairs carry no order constraint. The reach is wide
 * enough to cover two large portraits with small ones between them (e.g. a
 * large portrait and the larger one directly above it).
 */
export function orderRelation(a: DisplaceableNode, b: DisplaceableNode): { axis: "x" | "y"; sign: number } | null {
  const half = (a.side + b.side) / 2;
  if (Math.hypot(a.x - b.x, a.y - b.y) > ORDER_REACH * half + ORDER_REACH_PAD) return null;
  if (Math.abs(a.x - b.x) < half) return { axis: "y", sign: Math.sign(b.y - a.y) };
  if (Math.abs(a.y - b.y) < half) return { axis: "x", sign: Math.sign(b.x - a.x) };
  return null;
}

/** Minimum separation kept on the ordered axis. */
const ORDER_MARGIN = 0.5;

/** Parameter interval where a square moving along p + t·u overlaps a fixed square (Chebyshev H). */
function overlapInterval(px: number, py: number, ux: number, uy: number, cx: number, cy: number, H: number): [number, number] | null {
  let lo = -Infinity;
  let hi = Infinity;
  const axes: Array<[number, number, number]> = [
    [px, ux, cx],
    [py, uy, cy],
  ];
  for (const [p, u, c] of axes) {
    if (Math.abs(u) < EPS) {
      if (Math.abs(p - c) >= H - EPS) return null;
      continue;
    }
    let t1 = (c - H - p) / u;
    let t2 = (c + H - p) / u;
    if (t1 > t2) [t1, t2] = [t2, t1];
    lo = Math.max(lo, t1);
    hi = Math.min(hi, t2);
  }
  return lo < hi - EPS ? [lo, hi] : null;
}

/** Swept-overlap rounds before inward pulls are given up entirely. */
const PULL_ROUNDS = 4;

/**
 * Neighbours animate linearly from base (u = 0) to their offset (u = 1). A pair
 * can collide part-way even when both ends are clear — typically an inward pull
 * crossing an outward push. Returns the inward-pulled nodes involved in such a
 * mid-motion overlap (pairs where nothing is pulled are the existing sweep's).
 */
function sweptPullConflicts<N extends DisplaceableNode>(out: readonly SelectionDisplacement<N>[], pulled: ReadonlySet<N>): Set<N> {
  const bad = new Set<N>();
  if (pulled.size === 0) return bad;
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i]!;
      const b = out[j]!;
      if (!pulled.has(a.node) && !pulled.has(b.node)) continue;
      const H = ((a.node.side || 0) + (b.node.side || 0)) / 2;
      const px = a.ox - b.ox;
      const py = a.oy - b.oy;
      const vx = a.dx - b.dx;
      const vy = a.dy - b.dy;
      if (Math.max(Math.abs(px), Math.abs(py)) - Math.hypot(vx, vy) >= H) continue; // never close
      const iv = overlapInterval(px, py, vx, vy, 0, 0, H);
      if (!iv || iv[1] <= EPS || iv[0] >= 1 - EPS) continue;
      if (pulled.has(a.node)) bad.add(a.node);
      if (pulled.has(b.node)) bad.add(b.node);
    }
  }
  return bad;
}

export function computeSelectionDisplacement<N extends DisplaceableNode>(
  nodes: readonly N[],
  selected: N,
  options: SelectionDisplacementOptions
): SelectionDisplacement<N>[] {
  // Inward pulls that would cross another moving neighbour mid-animation are
  // withheld and the (pure, local) sweep is recomputed; bounded rounds, ending
  // in the outward-only sweep if needed.
  const noPull = new Set<N>();
  for (let round = 0; ; round++) {
    const pulled = new Set<N>();
    const out = sweepSelection(nodes, selected, options, round < PULL_ROUNDS ? noPull : null, pulled);
    const bad = sweptPullConflicts(out, pulled);
    if (bad.size === 0 || round >= PULL_ROUNDS) return out;
    for (const n of bad) noPull.add(n);
  }
}

function sweepSelection<N extends DisplaceableNode>(
  nodes: readonly N[],
  selected: N,
  options: SelectionDisplacementOptions,
  noPull: ReadonlySet<N> | null,
  pulledOut: Set<N>
): SelectionDisplacement<N>[] {
  const selectedSide = Math.max(selected.side || 0, options.selectedSide || 0, 1);
  const selectedGap = options.selectedGap ?? 8;
  const neighborGap = options.neighborGap ?? 2;
  const sx = selected.x;
  const sy = selected.y;
  const selHalf = selectedSide / 2;
  const orbitMul = Number(options.orbitMultiplier) > 0 ? Number(options.orbitMultiplier) : 0;
  const opening = selectionOpening(selectedSide);
  // Neighbours whose nearest edge lies within this band outside the round
  // opening close up to its rim (selection priority, see 0b). Local by design.
  const pullBand = 0.5 * selectedSide;

  // Nearest first; ties by handle, then input index (deterministic).
  const others = nodes
    .filter((m) => m !== selected)
    .map((m, i) => ({ m, i, d: Math.hypot(m.x - sx, m.y - sy) }))
    .sort((p, q) => p.d - q.d || String(p.m.handle ?? "").localeCompare(String(q.m.handle ?? "")) || p.i - q.i);
  let maxHalf = 0.5;
  for (const { m } of others) maxHalf = Math.max(maxHalf, (m.side || 0) / 2);

  type Placed = { x: number; y: number; h: number; bx: number; by: number };
  const placedGrid = new Grid<Placed>(Math.max(4, 2 * maxHalf + neighborGap));
  const placedOf = new Map<N, Placed>();
  // Base positions, for looking up each node's locally related neighbours.
  const relReach = 2 * maxHalf * ORDER_REACH + ORDER_REACH_PAD;
  const baseGrid = new Grid<N>(Math.max(4, relReach));
  for (const { m } of others) baseGrid.insert(m, m.x, m.y);
  const near: Placed[] = [];
  const relNear: N[] = [];
  const out: SelectionDisplacement<N>[] = [];
  const baseNear: N[] = [];

  /**
   * Inward pull of `m` along its ray (t from 0 down to tRim < 0): the farthest
   * inward point reachable without touching any other avatar on the way (placed
   * ones at their new positions, the rest at base — no passing through or over
   * anyone) and without breaking base order with a locally related neighbour.
   * Ordinary clearance only (neighborGap): the follower-driven extra spacing that
   * the base layout reserved around large accounts is what gets relinquished.
   * Returns null when nothing meaningful is gained.
   */
  function tryPull(m: N, ux: number, uy: number, h: number, tRim: number): number | null {
    let limit = tRim;
    const reach = -tRim / 2 + h + maxHalf + neighborGap;
    const mx = m.x + (ux * tRim) / 2;
    const my = m.y + (uy * tRim) / 2;
    const obstacles: Array<{ x: number; y: number; h: number; bx: number; by: number }> = [];
    for (const q of placedGrid.near(mx, my, reach, near)) obstacles.push(q);
    for (const q of baseGrid.near(mx, my, reach + relReach, baseNear)) {
      if (q === m || placedOf.has(q)) continue;
      obstacles.push({ x: q.x, y: q.y, h: (q.side || 0) / 2, bx: q.x, by: q.y });
    }
    for (const q of obstacles) {
      const baseSep = Math.max(Math.abs(m.x - q.bx), Math.abs(m.y - q.by)) - (h + q.h);
      const gap = Math.max(0, Math.min(neighborGap, baseSep));
      const iv = overlapInterval(m.x, m.y, ux, uy, q.x, q.y, h + q.h + gap);
      if (!iv || iv[1] <= limit + EPS || iv[0] >= -EPS) continue;
      if (iv[1] > EPS) return null; // already touching where it stands
      limit = Math.max(limit, iv[1]);
    }
    for (const q of baseGrid.near(m.x, m.y, relReach, relNear)) {
      if (q === m) continue;
      const rel = orderRelation(q, m);
      if (!rel || rel.sign === 0) continue;
      const pq = placedOf.get(q);
      const qa = rel.axis === "y" ? (pq ? pq.y : q.y) : pq ? pq.x : q.x;
      const ma = rel.axis === "y" ? m.y : m.x;
      const u = rel.axis === "y" ? uy : ux;
      const margin = Math.min(ORDER_MARGIN, Math.abs(rel.axis === "y" ? m.y - q.y : m.x - q.x));
      const cur0 = ma - qa;
      if (Math.sign(cur0) !== rel.sign || Math.abs(cur0) < margin - EPS) return null;
      // Moving inward (t < 0) shrinks the separation when u has the order's sign.
      if (Math.abs(u) < EPS || Math.sign(u) !== rel.sign) continue;
      limit = Math.max(limit, (qa - ma + rel.sign * margin) / u);
    }
    return limit < -0.25 ? limit : null;
  }

  others.forEach(({ m, d }, idx) => {
    const h = (m.side || 0) / 2;
    const [ux, uy] = d < EPS ? tieDirection(m, selected, idx) : [(m.x - sx) / d, (m.y - sy) / d];
    let t = 0;
    let pulled = false;
    if (orbitMul > 0) {
      // Opening gap at distance r along this node's own ray (monotonic in r).
      const gapAt = (r: number) => selectionOpeningGap(sx, sy, selectedSide, sx + ux * r, sy + uy * r, h);
      const g0 = gapAt(d);
      if (g0 < -EPS) {
        // 0a. Inside the round opening: the smallest outward move whose nearest
        //     edge clears it (bisection on a guaranteed bracket).
        let lo = d;
        let hi = d + opening.radius + 2 * h + 4;
        for (let grow = 0; grow < 64 && gapAt(hi) < 0; grow++) {
          lo = hi;
          hi = d + (hi - d) * 2 + 1;
        }
        for (let i = 0; i < 60 && hi - lo > 1e-7; i++) {
          const mid = (lo + hi) / 2;
          if (gapAt(mid) >= 0) hi = mid;
          else lo = mid;
        }
        t = hi - d;
      } else if (noPull && !noPull.has(m) && g0 > EPS && g0 <= pullBand) {
        // 0b. Selection priority — local inward relaxation: a neighbour just
        //     outside the opening (e.g. held off by a large account's follower
        //     spacing) closes up to the round rim along its own ray, when the
        //     path is clear (see tryPull); otherwise it stays exactly put.
        let lo = 0;
        let hi = d;
        for (let i = 0; i < 60 && hi - lo > 1e-7; i++) {
          const mid = (lo + hi) / 2;
          if (gapAt(mid) >= 0) hi = mid;
          else lo = mid;
        }
        const tRim = hi - d; // ≤ 0
        const tp = tryPull(m, ux, uy, h, tRim);
        if (tp != null) {
          t = tp;
          pulled = true;
          pulledOut.add(m);
        }
      }
    }
    for (let guard = 0; guard < 1024 && !pulled; guard++) {
      let next = t;
      // 1. Clear the grown selected square.
      const sel = overlapInterval(m.x, m.y, ux, uy, sx, sy, h + selHalf + selectedGap);
      if (sel && sel[0] <= t + EPS && sel[1] > t) next = Math.max(next, sel[1]);
      // 2. Clear already-placed nodes.
      const px = m.x + ux * t;
      const py = m.y + uy * t;
      for (const q of placedGrid.near(px, py, h + maxHalf + neighborGap, near)) {
        // Never demand more clearance than the pair already had in the base layout,
        // so untouched pairs stay exactly where the visitor saw them.
        const baseSep = Math.max(Math.abs(m.x - q.bx), Math.abs(m.y - q.by)) - (h + q.h);
        const gap = Math.min(neighborGap, baseSep);
        const iv = overlapInterval(m.x, m.y, ux, uy, q.x, q.y, h + q.h + gap);
        if (iv && iv[0] <= t + EPS && iv[1] > t) next = Math.max(next, iv[1]);
      }
      // 3. Keep base order with already-placed, locally related neighbours.
      for (const q of baseGrid.near(m.x, m.y, relReach, relNear)) {
        if (q === m) continue;
        const pq = placedOf.get(q);
        if (!pq) continue;
        const rel = orderRelation(q, m);
        if (!rel || rel.sign === 0) continue;
        const u = rel.axis === "y" ? uy : ux;
        const cur = rel.axis === "y" ? m.y + uy * t - pq.y : m.x + ux * t - pq.x;
        const baseDiff = Math.abs(rel.axis === "y" ? m.y - pq.by : m.x - pq.bx);
        const margin = Math.min(ORDER_MARGIN, baseDiff);
        if (Math.sign(cur) === rel.sign && Math.abs(cur) >= margin) continue;
        // Only an outward move in the right direction can restore it.
        if (Math.abs(u) < EPS || Math.sign(u) !== rel.sign) continue;
        const need = ((rel.axis === "y" ? pq.y - m.y : pq.x - m.x) + rel.sign * margin) / u;
        next = Math.max(next, need);
      }
      if (next <= t + EPS) break;
      t = next;
    }
    const x = m.x + ux * t;
    const y = m.y + uy * t;
    const placed = { x, y, h, bx: m.x, by: m.y };
    placedGrid.insert(placed, x, y);
    placedOf.set(m, placed);
    if (Math.abs(t) > EPS) out.push({ node: m, ox: m.x, oy: m.y, dx: x - m.x, dy: y - m.y });
  });
  return out;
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
