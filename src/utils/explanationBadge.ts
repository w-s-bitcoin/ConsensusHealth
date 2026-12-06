/**
 * Stance-explanation badge: a white speech bubble with two dark lines on a dark
 * circular backing, slightly overlapping an avatar's bottom-right edge.
 *
 * All geometry is in screen (CSS) pixels so the badge stays readable at every
 * zoom. Paint-only: it never changes avatar size, layout or position. A badge
 * that cannot fit without touching a neighbouring avatar body or another badge
 * is hidden (eligibility is unaffected — the filter still finds it).
 */

/** Preferred badge diameter (CSS px) when the avatar has room. */
export const BADGE_PX = 17;
/** Smallest legible diameter; badges never shrink below this. */
export const BADGE_MIN_PX = 14;
/** Avatars smaller than this on screen carry no badge (it would dwarf them). */
export const BADGE_MIN_AVATAR_PX = 12;
/** How far the badge centre sits inside the avatar corner, as a share of its diameter. */
const CORNER_INSET = 0.3;
/** Dark circular backing colour (also lets tests recognise painted badges). */
export const BADGE_BACKING = "#0b1220";
/** Clear gap kept from neighbours and other badges (CSS px). */
const GAP_PX = 1;

export type ScreenAvatar = {
  key: string;
  x: number;
  y: number;
  side: number;
  /** Has a displayable explanation for the current question/stance. */
  eligible: boolean;
  /** Higher places first (e.g. selected/focused/hovered, then larger avatars). */
  priority: number;
};

export type BadgeCircle = { cx: number; cy: number; r: number };

/** Screen-space badge circle for an avatar square, or null when the avatar is too small. */
export function badgeGeometry(x: number, y: number, side: number): BadgeCircle | null {
  if (![x, y, side].every(Number.isFinite) || side < BADGE_MIN_AVATAR_PX) return null;
  const d = Math.min(BADGE_PX, Math.max(BADGE_MIN_PX, side * 0.5));
  const inset = d * CORNER_INSET;
  return { cx: x + side - inset, cy: y + side - inset, r: d / 2 };
}

function circleHitsRect(c: BadgeCircle, x: number, y: number, side: number, gap: number): boolean {
  const nx = Math.max(x, Math.min(c.cx, x + side));
  const ny = Math.max(y, Math.min(c.cy, y + side));
  const dx = c.cx - nx;
  const dy = c.cy - ny;
  const reach = c.r + gap;
  return dx * dx + dy * dy < reach * reach;
}

/**
 * Deterministic greedy placement. O(n) grid insertion plus a bounded neighbourhood
 * scan per eligible avatar, so it is safe to run every frame for dense rosters.
 */
export function placeExplanationBadges(avatars: readonly ScreenAvatar[]): Map<string, BadgeCircle> {
  const placed = new Map<string, BadgeCircle>();
  if (!avatars.length) return placed;
  const cell = 48;
  const grid = new Map<string, number[]>();
  const cellKey = (cx: number, cy: number) => `${cx},${cy}`;
  const cover = (x0: number, y0: number, x1: number, y1: number, visit: (k: string) => void) => {
    const c0 = Math.floor(x0 / cell), c1 = Math.floor(x1 / cell);
    const r0 = Math.floor(y0 / cell), r1 = Math.floor(y1 / cell);
    // Very large (enlarged) avatars span many cells; cap the scan defensively.
    if ((c1 - c0 + 1) * (r1 - r0 + 1) > 4096) {
      visit("*");
      return;
    }
    for (let cx = c0; cx <= c1; cx++) for (let cy = r0; cy <= r1; cy++) visit(cellKey(cx, cy));
  };
  avatars.forEach((a, i) => {
    if (![a.x, a.y, a.side].every(Number.isFinite) || a.side <= 0) return;
    cover(a.x, a.y, a.x + a.side, a.y + a.side, (k) => {
      let list = grid.get(k);
      if (!list) grid.set(k, (list = []));
      list.push(i);
    });
  });
  const huge = grid.get("*") || [];
  const order = avatars
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => a.eligible)
    .sort((p, q) => q.a.priority - p.a.priority || (p.a.key < q.a.key ? -1 : p.a.key > q.a.key ? 1 : p.i - q.i));
  const badges: BadgeCircle[] = [];
  for (const { a, i } of order) {
    if (placed.has(a.key)) continue;
    const c = badgeGeometry(a.x, a.y, a.side);
    if (!c) continue;
    let blocked = false;
    const seen = new Set<number>();
    const check = (j: number) => {
      if (blocked || j === i || seen.has(j)) return;
      seen.add(j);
      const o = avatars[j]!;
      if (o.key === a.key) return;
      if (circleHitsRect(c, o.x, o.y, o.side, GAP_PX)) blocked = true;
    };
    cover(c.cx - c.r - GAP_PX, c.cy - c.r - GAP_PX, c.cx + c.r + GAP_PX, c.cy + c.r + GAP_PX, (k) => {
      const list = grid.get(k);
      if (list) for (const j of list) check(j);
    });
    for (const j of huge) check(j);
    if (!blocked) {
      for (const b of badges) {
        const reach = b.r + c.r + GAP_PX;
        if ((b.cx - c.cx) ** 2 + (b.cy - c.cy) ** 2 < reach * reach) {
          blocked = true;
          break;
        }
      }
    }
    if (blocked) continue;
    badges.push(c);
    placed.set(a.key, c);
  }
  return placed;
}

/** True when a screen point lies on a placed badge. */
export function badgeContains(c: BadgeCircle, px: number, py: number): boolean {
  return (px - c.cx) ** 2 + (py - c.cy) ** 2 <= c.r * c.r;
}

/** Paint a badge circle in the context's current units (screen px under a dpr transform). */
export function paintExplanationBadge(ctx: CanvasRenderingContext2D, c: BadgeCircle): void {
  const { cx, cy, r } = c;
  ctx.save();
  ctx.fillStyle = BADGE_BACKING;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.stroke();
  // Speech bubble (unit square mapped onto the circle's inner box).
  const s = r * 2;
  const ox = cx - r;
  const oy = cy - r;
  const P = (u: number, v: number): [number, number] => [ox + u * s, oy + v * s];
  ctx.beginPath();
  const rr = s * 0.09;
  const [l, t] = P(0.2, 0.24);
  const [rgt, b] = P(0.8, 0.64);
  ctx.moveTo(l + rr, t);
  ctx.lineTo(rgt - rr, t);
  ctx.quadraticCurveTo(rgt, t, rgt, t + rr);
  ctx.lineTo(rgt, b - rr);
  ctx.quadraticCurveTo(rgt, b, rgt - rr, b);
  ctx.lineTo(...P(0.46, 0.64));
  ctx.lineTo(...P(0.3, 0.8));
  ctx.lineTo(...P(0.33, 0.64));
  ctx.lineTo(l + rr, b);
  ctx.quadraticCurveTo(l, b, l, b - rr);
  ctx.lineTo(l, t + rr);
  ctx.quadraticCurveTo(l, t, l + rr, t);
  ctx.closePath();
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  // Two short dark interior lines.
  ctx.strokeStyle = "#0b1220";
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1, s * 0.075);
  ctx.beginPath();
  ctx.moveTo(...P(0.31, 0.38));
  ctx.lineTo(...P(0.69, 0.38));
  ctx.moveTo(...P(0.31, 0.51));
  ctx.lineTo(...P(0.58, 0.51));
  ctx.stroke();
  ctx.restore();
}
