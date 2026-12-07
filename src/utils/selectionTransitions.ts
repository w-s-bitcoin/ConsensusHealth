/**
 * Smooth selection switching: one INCOMING layer (the current selection) and any
 * number of OUTGOING layers (previous selections still shrinking back).
 *
 * Each layer owns: the selected node, its target scale, its neighbour offsets
 * (always measured from BASE positions), and its own animation progress `u`.
 * Every frame a touched node is drawn at   base + Σ_layers(w · offset)   with
 * w = u, except that when the layers' u sum exceeds 1 (mid-switch) the weights are
 * normalised to w = u / Σu — a convex blend of base and each layer's order-safe
 * layout, so neighbours keep their local order (see `apply`). Each layer's node is
 * drawn at   1 + (targetScale − 1) · u   (scale is not normalised). So on a switch the old avatar
 * shrinks while the new one grows, and neighbours glide between the two rings —
 * nothing snaps. Re-selecting a node that is still shrinking promotes its layer
 * back from its current `u` (no size jump). A node leaves the touched set as soon
 * as no layer moves it, restoring its exact base position (no drift).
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

export class SelectionTransitions<N extends Positioned> {
  incoming: SelectionLayer<N> | null = null;
  outgoing: SelectionLayer<N>[] = [];
  /** Base position of every node currently moved by any layer. */
  private base = new Map<N, { x: number; y: number }>();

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
