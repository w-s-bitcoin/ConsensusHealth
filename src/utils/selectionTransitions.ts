/**
 * Smooth selection switching: one INCOMING layer (the current selection) and any
 * number of OUTGOING layers (previous selections still shrinking back).
 *
 * Each layer owns: the selected node, its target scale, its neighbour offsets
 * (always measured from BASE positions), and its own animation progress `u`.
 * Every frame a touched node starts at   base + Σ_layers(w · offset)   with
 * w = u, except that when the layers' u sum exceeds 1 (mid-switch) the weights are
 * normalised to w = u / Σu — a convex blend of base and each layer's order-safe
 * layout, so neighbours keep their local order (see `apply`). Each layer's node is
 * drawn at   1 + (targetScale − 1) · u   (scale is not normalised). So on a switch the old avatar
 * shrinks while the new one grows, and neighbours glide between the two rings —
 * nothing snaps. Re-selecting a node that is still shrinking promotes its layer
 * back from its current `u` (no size jump). During animation a bounded local
 * separation pass also prevents overlaps between the interpolated layouts;
 * nearby bystanders can yield transiently. Layer and transient offsets both
 * restore exact base positions when no longer needed (no drift).
 *
 * Pure state + arithmetic; time is passed in. The caller applies positions/scales
 * and schedules frames.
 */

import { selectionDuration, selectionEase } from "./selectionMotion";

export type Offset<N> = { node: N; ox: number; oy: number; dx: number; dy: number };

export type SelectionLayer<N> = {
  node: N;
  handle: string | null;
  targetScale: number;
  displaced: Offset<N>[];
  u: number;
  fromU: number;
  toU: number;
  startAt: number;
  dur: number;
};

export type Positioned = { x: number; y: number; side?: number; handle?: string | null };

export type TransitionTiming = {
  growMs: number;
  shrinkMs: number;
  /** Converts a world-space side change into on-screen px (for size-aware duration). */
  worldToScreen?: number;
};

/** In-flight separation passes per frame and the clearance they restore. */
const IN_FLIGHT_PASSES = 8;
const IN_FLIGHT_GAP = 0.5;

export class SelectionTransitions<N extends Positioned> {
  incoming: SelectionLayer<N> | null = null;
  outgoing: SelectionLayer<N>[] = [];
  /** Base position of every node currently moved by any layer. */
  private base = new Map<N, { x: number; y: number }>();
  /**
   * Optional: every drawn node. Untouched ones near the moving neighbourhood take
   * part in the in-flight separation (nudged transiently, restored exactly).
   */
  population: readonly N[] | null = null;

  get active(): boolean {
    return this.incoming != null || this.outgoing.length > 0;
  }

  /** True while any layer is still between its start and target progress. */
  get animating(): boolean {
    const moving = (l: SelectionLayer<N>) => l.u !== l.toU;
    return (this.incoming != null && moving(this.incoming)) || this.outgoing.some(moving);
  }

  layers(): SelectionLayer<N>[] {
    return this.incoming ? [this.incoming, ...this.outgoing] : [...this.outgoing];
  }

  /** Drawn scale for a node (1 when no layer enlarges it). */
  scaleOf(node: N): number {
    let s = 1;
    for (const l of this.layers()) {
      if (l.node === node) s = Math.max(s, 1 + (l.targetScale - 1) * l.u);
    }
    return s;
  }

  /** Outgoing (shrinking) nodes that are still drawn larger than their base size. */
  shrinkingNodes(): Array<{ node: N; scale: number }> {
    const out: Array<{ node: N; scale: number }> = [];
    for (const l of this.outgoing) {
      if (this.incoming && this.incoming.node === l.node) continue;
      const scale = 1 + (l.targetScale - 1) * l.u;
      if (scale > 1.0001) out.push({ node: l.node, scale });
    }
    return out;
  }

  /**
   * Temporarily put every touched node back at its base position, run `fn`
   * (e.g. compute a new layer's displacement from the true layout), then
   * re-apply the composite. Keeps new offsets drift-free.
   */
  withBasePositions<T>(fn: () => T): T {
    for (const [n, b] of this.base) {
      n.x = b.x;
      n.y = b.y;
    }
    try {
      return fn();
    } finally {
      this.apply();
    }
  }

  private durationFor(layer: SelectionLayer<N>, toU: number, baseMs: number, worldToScreen: number) {
    const side = Number(layer.node.side) || 0;
    const sideChangePx = Math.abs((layer.targetScale - 1) * side * (toU - layer.u)) * worldToScreen;
    // Enlarge 10% faster; keep the existing gentle shrink timing unchanged.
    return selectionDuration(baseMs, sideChangePx) * (toU === 1 ? 0.9 : 1);
  }

  private animate(layer: SelectionLayer<N>, toU: number, now: number, baseMs: number, worldToScreen: number) {
    layer.dur = this.durationFor(layer, toU, baseMs, worldToScreen);
    layer.fromU = layer.u;
    layer.toU = toU;
    layer.startAt = now;
  }

  /**
   * Select `node`. `build` computes its target scale and displacement (called
   * with base positions in place) unless the node already has a layer, which is
   * reused so its current size continues smoothly.
   */
  select(
    node: N,
    now: number,
    timing: TransitionTiming,
    build: () => { targetScale: number; displaced: Offset<N>[] }
  ): void {
    const w2s = timing.worldToScreen ?? 1;
    if (this.incoming && this.incoming.node === node) {
      // Same avatar (e.g. re-click while growing): keep growing from where it is.
      this.animate(this.incoming, 1, now, timing.growMs, w2s);
      return;
    }
    const previous = this.incoming;
    this.incoming = null;
    if (previous) {
      this.outgoing.push(previous);
      this.animate(previous, 0, now, timing.shrinkMs, w2s);
    }
    const idx = this.outgoing.findIndex((l) => l.node === node);
    let layer: SelectionLayer<N>;
    if (idx >= 0) {
      // Still shrinking from an earlier selection: promote it back (no jump).
      layer = this.outgoing.splice(idx, 1)[0]!;
    } else {
      const built = this.withBasePositions(build);
      layer = {
        node,
        handle: node.handle ?? null,
        targetScale: Math.max(1, built.targetScale),
        displaced: built.displaced,
        u: 0,
        fromU: 0,
        toU: 0,
        startAt: now,
        dur: 0,
      };
      for (const d of layer.displaced) if (!this.base.has(d.node)) this.base.set(d.node, { x: d.ox, y: d.oy });
    }
    this.incoming = layer;
    this.animate(layer, 1, now, timing.growMs, w2s);
  }

  /** Deselect: the current selection shrinks back over time. */
  deselect(now: number, timing: TransitionTiming): void {
    if (!this.incoming) return;
    const layer = this.incoming;
    this.incoming = null;
    this.outgoing.push(layer);
    this.animate(layer, 0, now, timing.shrinkMs, timing.worldToScreen ?? 1);
  }

  /** Advance every layer to `now`, drop finished outgoing layers, apply positions. */
  tick(now: number): void {
    for (const l of this.layers()) {
      const t = l.dur > 0 ? Math.max(0, Math.min(1, (now - l.startAt) / l.dur)) : 1;
      l.u = t >= 1 ? l.toU : l.fromU + (l.toU - l.fromU) * selectionEase(t);
    }
    this.outgoing = this.outgoing.filter((l) => !(l.toU === 0 && l.u <= 0));
    this.apply();
  }

  /** Snap the current selection to fully grown (used after a layout rebuild). */
  settleIncoming(): void {
    if (this.incoming) {
      this.incoming.u = 1;
      this.incoming.fromU = 1;
      this.incoming.toU = 1;
    }
    this.apply();
  }

  /**
   * Write composite positions; restore nodes no longer moved by any layer.
   *
   * When overlapping layers' weights sum to more than 1 (mid-switch: outgoing
   * shrinking from 1 while incoming grows from 0), they are normalised so the
   * composite is a CONVEX combination of the base layout and each layer's
   * settled layout. Every one of those keeps the local above/below and
   * left/right order, so the blend does too (a plain sum could reverse a pair
   * both layers push the same way). A single layer (Σu ≤ 1) is unchanged.
   */
  apply(): void {
    const sum = new Map<N, { dx: number; dy: number }>();
    let total = 0;
    for (const l of this.layers()) total += Math.max(0, l.u);
    const norm = total > 1 ? 1 / total : 1;
    for (const l of this.layers()) {
      if (l.u === 0) continue;
      const w = l.u * norm;
      for (const d of l.displaced) {
        const acc = sum.get(d.node);
        if (acc) {
          acc.dx += d.dx * w;
          acc.dy += d.dy * w;
        } else sum.set(d.node, { dx: d.dx * w, dy: d.dy * w });
      }
    }
    for (const [n, b] of this.base) {
      const acc = sum.get(n);
      n.x = b.x + (acc ? acc.dx : 0);
      n.y = b.y + (acc ? acc.dy : 0);
    }
    // Forget nodes no live layer references (they now sit exactly at base).
    const referenced = new Set<N>();
    for (const l of this.layers()) for (const d of l.displaced) referenced.add(d.node);
    for (const n of [...this.base.keys()]) if (!referenced.has(n)) this.base.delete(n);
    if (this.animating) this.separateInFlight();
  }

  /**
   * Mid-animation only: each layer's settled layout is overlap-free, but the
   * linear glide between layouts (and between two layers' layouts mid-switch)
   * can briefly bring two avatars together. Nudge such pairs apart along the
   * direction that separated them in the base layout (fixed per pair: the
   * correction never flips axis or side between frames). Moving neighbours and
   * nearby bystanders may yield; the selected avatar never moves. Purely
   * transient: the next frame recomputes from base + blend (bystanders included,
   * via their recorded base), and settled frames are never touched, so end
   * positions stay exact. Bounded: the moving neighbourhood only, a few passes.
   */
  private separateInFlight(): void {
    // The current selection keeps its centre; a shrinking previous selection
    // moves only if another layer displaces it.
    const fixed = new Set<N>();
    if (this.incoming) fixed.add(this.incoming.node);
    for (const l of this.outgoing) if (!this.base.has(l.node)) fixed.add(l.node);
    const movers = [...this.base.keys()].filter((n) => !fixed.has(n));
    if (movers.length === 0) return;
    // Only layer nodes are scaled; everything else draws at its own side.
    const scale = new Map<N, number>();
    for (const l of this.layers()) scale.set(l.node, this.scaleOf(l.node));
    const side = (n: N) => (n.side || 0) * (scale.get(n) ?? 1);
    let maxSide = 1;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of movers) {
      maxSide = Math.max(maxSide, side(n));
      x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x);
      y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y);
    }
    for (const n of fixed) maxSide = Math.max(maxSide, side(n));
    if (this.population) {
      for (const n of this.population) {
        if (this.base.has(n) || fixed.has(n)) continue;
        const r = maxSide + (n.side || 0);
        if (n.x >= x0 - r && n.x <= x1 + r && n.y >= y0 - r && n.y <= y1 + r) movers.push(n);
      }
    }
    for (const n of fixed) maxSide = Math.max(maxSide, side(n));
    // Flat arrays: movers (touched, then nearby bystanders) first (indices < M),
    // then fixed obstacles.
    const all = [...movers, ...fixed];
    const M = movers.length;
    const K = all.length;
    const xs = new Float64Array(K);
    const ys = new Float64Array(K);
    const hs = new Float64Array(K);
    const bxs = new Float64Array(K);
    const bys = new Float64Array(K);
    for (let i = 0; i < K; i++) {
      const n = all[i]!;
      xs[i] = n.x;
      ys[i] = n.y;
      hs[i] = side(n) / 2;
      const b = this.base.get(n);
      bxs[i] = b ? b.x : n.x;
      bys[i] = b ? b.y : n.y;
    }
    // Touched neighbours always scan; a bystander scans only once nudged.
    const touchedCount = movers.findIndex((n) => !this.base.has(n));
    const T = touchedCount < 0 ? movers.length : touchedCount;
    const active = new Uint8Array(K);
    for (let i = 0; i < T; i++) active[i] = 1;
    const cell = maxSide + 1;
    const grid = new Map<number, number[]>();
    const keyOf = (x: number, y: number) => (Math.floor(x / cell) + 32768) * 65536 + (Math.floor(y / cell) + 32768);
    let moved = false;
    for (let pass = 0; pass < IN_FLIGHT_PASSES; pass++) {
      grid.clear();
      for (let i = 0; i < K; i++) {
        const k = keyOf(xs[i]!, ys[i]!);
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
      let movedThisPass = false;
      // Mover pairs first, then fixed obstacles (which have the last word).
      for (let phase = 0; phase < 2; phase++) {
        for (let i = 0; i < M; i++) {
          if (!active[i]) continue;
          const cx = Math.floor(xs[i]! / cell);
          const cy = Math.floor(ys[i]! / cell);
          for (let gx = cx - 1; gx <= cx + 1; gx++) {
            for (let gy = cy - 1; gy <= cy + 1; gy++) {
              const list = grid.get((gx + 32768) * 65536 + (gy + 32768));
              if (!list) continue;
              for (const j of list) {
                if (j === i || (j >= M) !== (phase === 1)) continue;
                const need = hs[i]! + hs[j]! + IN_FLIGHT_GAP;
                const dx = xs[i]! - xs[j]!;
                const dy = ys[i]! - ys[j]!;
                const px = need - Math.abs(dx);
                const py = need - Math.abs(dy);
                if (px <= 0 || py <= 0) continue;
                // Movers share the correction; a fixed avatar (selected or
                // untouched) takes none.
                const fixedJ = j >= M;
                const share = fixedJ ? 1 : 0.5;
                // Separate along the pair's BASE-layout direction (fixed per pair,
                // so the correction never flips axis or side between frames), by the
                // shortest move along it that clears either axis.
                let ux = bxs[i]! - bxs[j]!;
                let uy = bys[i]! - bys[j]!;
                let ul = Math.hypot(ux, uy);
                if (ul < 1e-9) {
                  ux = dx;
                  uy = dy;
                  ul = Math.hypot(ux, uy);
                }
                if (ul < 1e-9) {
                  ux = 1;
                  uy = 0;
                  ul = 1;
                }
                ux /= ul;
                uy /= ul;
                const tx = Math.abs(ux) > 1e-9 ? (need - Math.sign(ux) * dx) / Math.abs(ux) : Infinity;
                const ty = Math.abs(uy) > 1e-9 ? (need - Math.sign(uy) * dy) / Math.abs(uy) : Infinity;
                const tmove = Math.min(tx, ty);
                if (!(tmove > 0) || !Number.isFinite(tmove)) continue;
                const step = tmove * share;
                xs[i] = xs[i]! + ux * step;
                ys[i] = ys[i]! + uy * step;
                if (!fixedJ) {
                  xs[j] = xs[j]! - ux * step;
                  ys[j] = ys[j]! - uy * step;
                  active[j] = 1;
                }
                movedThisPass = true;
              }
            }
          }
        }
      }
      if (!movedThisPass) break;
      moved = true;
    }
    if (!moved) return;
    for (let i = 0; i < M; i++) {
      const n = movers[i]!;
      if (n.x === xs[i] && n.y === ys[i]) continue;
      // A bystander nudged this frame is tracked from its exact base, so the next
      // apply() puts it straight back (and forgets it) once no longer needed.
      if (!this.base.has(n)) this.base.set(n, { x: n.x, y: n.y });
      n.x = xs[i]!;
      n.y = ys[i]!;
    }
  }

  /**
   * The node's undisplaced (layout) position. Nodes no selection layer has
   * touched are already at base, so their current position is returned.
   */
  basePositionOf(n: N): { x: number; y: number } {
    const b = this.base.get(n);
    return b ? { x: b.x, y: b.y } : { x: n.x, y: n.y };
  }

  /** Drop everything immediately and restore every touched node to base. */
  clear(): void {
    for (const [n, b] of this.base) {
      n.x = b.x;
      n.y = b.y;
    }
    this.base.clear();
    this.incoming = null;
    this.outgoing = [];
  }
}
