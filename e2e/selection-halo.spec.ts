/** Selected-avatar halo on desktop/mobile; the same (stacked) phone layout for everyone. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { mockOAuthLogin, skipNewStancesIntro, stanceChoiceDialog } from "./helpers";
import { graphFitViewport } from "../src/utils/galaxyViewport";

type Stance = "against" | "neutral" | "approve";
/** `s`: screen px per world px for this draw (from the canvas transform). */
type Rect = { x: number; y: number; w: number; s: number; stance: Stance | null; src: string };

/** Records each drawn avatar with the stance read from the ring stroked right after it. */
async function instrument(page: Page) {
  await skipNewStancesIntro(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __rects: Rect[]; __cur: Rect[]; __cam: number[]; __pending: Rect | null };
    w.__rects = [];
    w.__cur = [];
    w.__cam = [];
    w.__pending = null;
    const isMain = (c: HTMLCanvasElement) => c.isConnected && c.style.touchAction === "none";
    const proto = CanvasRenderingContext2D.prototype;
    const clear = proto.clearRect;
    const draw = proto.drawImage as unknown as (this: CanvasRenderingContext2D, ...a: unknown[]) => void;
    const stroke = proto.stroke as unknown as (this: CanvasRenderingContext2D, ...a: unknown[]) => void;
    proto.clearRect = function (...a: [number, number, number, number]) {
      if (isMain(this.canvas) && a[0] === 0 && a[1] === 0) {
        if (w.__cur.length) w.__rects = w.__cur;
        w.__cur = [];
      }
      return clear.apply(this, a);
    };
    (proto as unknown as { drawImage: unknown }).drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      if (isMain(this.canvas) && a[0] instanceof HTMLImageElement && a.length === 5) {
        const t = this.getTransform();
        const v = a as [HTMLImageElement, number, number, number, number];
        const r = this.canvas.getBoundingClientRect();
        const dpr = this.canvas.width / r.width;
        w.__cam = [t.a, t.d, t.e, t.f];
        const rect: Rect = {
          x: r.left + (v[1] * t.a + t.e) / dpr,
          y: r.top + (v[2] * t.d + t.f) / dpr,
          w: (v[3] * t.a) / dpr,
          s: t.a / dpr,
          stance: null,
          src: (v[0].currentSrc || v[0].src).replace(/^https?:\/\/[^/]+/, ""),
        };
        w.__cur.push(rect);
        w.__pending = rect;
      }
      return draw.apply(this, a);
    };
    (proto as unknown as { stroke: unknown }).stroke = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      if (isMain(this.canvas) && w.__pending) {
        const m = String(this.strokeStyle).match(/\d+(\.\d+)?/g);
        if (m && m.length >= 3) {
          const [r, g] = [Number(m[0]), Number(m[1])];
          w.__pending.stance = r - g > 40 ? "against" : g - r > 40 ? "approve" : "neutral";
        }
        w.__pending = null;
      }
      return stroke.apply(this, a);
    };
  });
}

const latest = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __rects: Rect[]; __cur: Rect[] };
    return (w.__cur.length ? w.__cur : w.__rects).map((r) => ({ ...r }));
  });
const camera = (page: Page) => page.evaluate(() => [...(window as unknown as { __cam: number[] }).__cam]);

async function settled(page: Page): Promise<Rect[]> {
  await page.waitForTimeout(600);
  let prev = JSON.stringify(await latest(page));
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(150);
    const next = JSON.stringify(await latest(page));
    if (next === prev) return JSON.parse(next);
    prev = next;
  }
  return JSON.parse(prev);
}

type Group = { n: number; cx: number; cy: number; minX: number; maxX: number; minY: number; maxY: number };
function groups(rects: Rect[]): Partial<Record<Stance, Group>> {
  const out: Partial<Record<Stance, Group>> = {};
  for (const s of ["against", "neutral", "approve"] as Stance[]) {
    const rs = rects.filter((r) => r.stance === s);
    if (!rs.length) continue;
    out[s] = {
      n: rs.length,
      cx: rs.reduce((a, r) => a + r.x + r.w / 2, 0) / rs.length,
      cy: rs.reduce((a, r) => a + r.y + r.w / 2, 0) / rs.length,
      minX: Math.min(...rs.map((r) => r.x)),
      maxX: Math.max(...rs.map((r) => r.x + r.w)),
      minY: Math.min(...rs.map((r) => r.y)),
      maxY: Math.max(...rs.map((r) => r.y + r.w)),
    };
  }
  return out;
}

const canvasBox = async (page: Page) => (await page.locator('canvas[style*="touch-action: none"]').boundingBox())!;

async function openGalaxy(page: Page, path: string, opts: { signedIn?: boolean } = {}) {
  await page.goto(path);
  await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible({ timeout: 30_000 });
  if (opts.signedIn) await dismissOwnStancePrompt(page);
  const c = await canvasBox(page);
  await page.mouse.move(c.x + 2, c.y + c.height - 2);
}

/** A signed-in account without a stance may get the own-stance prompt; dismiss it (no write). */
async function dismissOwnStancePrompt(page: Page) {
  const dialog = stanceChoiceDialog(page);
  try {
    await dialog.waitFor({ state: "visible", timeout: 2_500 });
  } catch {
    return;
  }
  await dialog.getByRole("button", { name: "Not now" }).click();
  await expect(dialog).toHaveCount(0);
}

/** Authenticate the admin for the unchanged-mobile-layout regression check. */
async function loginAdmin(page: Page) {
  await mockOAuthLogin(page, { e2eUser: "privileged_admin", path: "/overview" });
  await expect(page.getByRole("button", { name: "Account menu for @zndtoshi" })).toBeVisible({ timeout: 30_000 });
}

/**
 * Controlled dense cloud for halo measurements: 160 BIP448 accounts with a fixed
 * heavy-tailed follower distribution (many small, few large), mostly one stance,
 * each reusing a distinct real seed portrait so identities can be tracked.
 */
async function mockDenseScene(page: Page) {
  const res = await page.request.get("/api/community?proposal=bip110");
  const data = await res.json();
  const seeds = (Array.isArray(data) ? data : data.accounts) as Array<{ avatar_path?: string }>;
  const paths = [...new Set(seeds.map((s) => String(s.avatar_path || "").trim()).filter(Boolean))].sort().slice(0, 160);
  expect(paths.length, "enough distinct seed portraits").toBeGreaterThanOrEqual(130);
  const accounts = paths.map((p, i) => ({
    x_user_id: `889500000000${String(i).padStart(4, "0")}`,
    handle: `mchd_${i}`,
    name: `mchd ${i}`,
    // Heavy tail: deterministic, many 50–2k followers, a few up to ~1.5M.
    followers_count: Math.round(50 + 1_500_000 * ((((i * 7919) % 160) / 160) ** 6)),
    stance: i % 9 === 0 ? "approve" : i % 13 === 0 ? "neutral" : "against",
    avatar_path: p,
    stance_explanation: null,
  }));
  await page.route(/\/api\/community\?proposal=bip448(&|$)/, (route) => route.fulfill({ json: accounts }));
}

/** Visible gap between the selected avatar's outline and a neighbour rect (screen px). */
function visibleGap(sel: Rect, o: Rect) {
  // The canvas corner radius is min(14, 0.22·side) in world units; scale it to screen.
  const s = sel.s > 0 ? sel.s : 1;
  const r = Math.min(14, (sel.w / s) * 0.22) * s;
  const core = sel.w / 2 - r;
  const sx = sel.x + sel.w / 2, sy = sel.y + sel.w / 2;
  const ox = o.x + o.w / 2, oy = o.y + o.w / 2;
  return Math.hypot(Math.max(Math.abs(ox - sx) - core - o.w / 2, 0), Math.max(Math.abs(oy - sy) - core - o.w / 2, 0)) - r;
}

/**
 * Edge distance from the ROUND opening (CH-SELECTION-HALO-PRIORITY): a circle
 * through the selected avatar's rounded corners plus a modest 0.12·side + 2 world
 * px (selectionOpening, Rev 2), to a neighbour rect's nearest edge — screen px.
 */
function roundGap(sel: Rect, o: Rect) {
  const s = sel.s > 0 ? sel.s : 1;
  const side = sel.w / s;
  const rc = Math.min(14, side * 0.22);
  const R = ((side / 2 - rc) * Math.SQRT2 + rc + 0.12 * side + 2) * s;
  const sx = sel.x + sel.w / 2, sy = sel.y + sel.w / 2;
  const ox = o.x + o.w / 2, oy = o.y + o.w / 2;
  return Math.hypot(Math.max(Math.abs(ox - sx) - o.w / 2, 0), Math.max(Math.abs(oy - sy) - o.w / 2, 0)) - R;
}

/**
 * Mean evenness over three tiny and three large selections in the controlled dense
 * scene. Measured: rule C 0.70–0.88 (tiny ≥ 0.697); previous centre-circle rule
 * 0.26–0.49 — every mean below this floor.
 */
const HALO_EVENNESS_MIN = 0.6;

/**
 * Share of occupied 15° sectors (neighbour within 30 world px of the grown
 * outline before selection) whose nearest visible gap is within 8 world px of
 * the tightest. Screen rects are converted with the frame's real world-to-screen
 * scale (`sel.s`, from the canvas transform), whatever the selected size.
 */
function evenness(sel: Rect, baseSel: Rect, base: Rect[], after: Rect[]): number | null {
  const S = 24;
  const scale = sel.s;
  const grownBase: Rect = { ...baseSel, x: sel.x, y: sel.y, w: sel.w, s: sel.s };
  const sectorGaps = (rects: Rect[]) => {
    const g = new Array(S).fill(Infinity);
    const sx = sel.x + sel.w / 2, sy = sel.y + sel.w / 2;
    for (const o of rects) {
      if (o.src === sel.src) continue;
      // Measured from the round opening (superseded the rounded-square outline).
      const v = roundGap(grownBase, o);
      const ox = o.x + o.w / 2, oy = o.y + o.w / 2;
      const a0 = Math.atan2(oy - sy, ox - sx);
      const half = Math.atan2(o.w / 2, Math.max(1, Math.hypot(ox - sx, oy - sy)));
      for (let k = 0; k < S; k++) {
        const a = -Math.PI + (k + 0.5) * ((2 * Math.PI) / S);
        let da = Math.abs(a - a0);
        if (da > Math.PI) da = 2 * Math.PI - da;
        if (da <= half + Math.PI / S) g[k] = Math.min(g[k], v);
      }
    }
    return g;
  };
  const b = sectorGaps(base.filter((r) => r.src !== baseSel.src));
  const a = sectorGaps(after);
  const served = a.filter((_, k) => b[k]! < 30 * scale);
  if (served.length < 6) return null;
  const min = Math.min(...served);
  return +(served.filter((v) => v <= min + 8 * scale).length / served.length).toFixed(3);
}

test.describe("rounded selection halo", () => {
  for (const vp of [
    { name: "mobile-touch", width: 390, height: 844, touch: true },
    { name: "desktop-mouse", width: 1280, height: 800, touch: false },
  ]) {
    test.describe(vp.name, () => {
      test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.touch });

      test("tiny and large portraits: rounded clearance, camera fixed, exact restore", async ({ page }, testInfo) => {
        test.setTimeout(180_000);
        await instrument(page);
        // Controlled dense scene (independent of other specs' data): one heavy-tailed
        // cloud of distinct real portraits on BIP448.
        await mockDenseScene(page);
        await openGalaxy(page, "/bip/448");
        await settled(page);
        const c0 = await canvasBox(page);
        // Hover is hit-tested only on pointer move: openGalaxy parks the pointer
        // while the cloud is still being laid out, which can leave a stale hover
        // (×1.14) on whichever avatar passed under it. Re-park over the settled
        // scene so the baseline has no hovered avatar.
        await page.mouse.move(c0.x + 3, c0.y + c0.height - 3);
        await page.mouse.move(c0.x + 2, c0.y + c0.height - 2);
        const base = await settled(page);
        const cam0 = await camera(page);
        const unique = base.filter((r) => !r.src.includes("_missing"));
        expect(unique.length, "distinct portraits in the controlled scene").toBeGreaterThan(120);
        const sorted = [...unique].sort((a, b) => a.w - b.w);
        const c = await canvasBox(page);
        const inside = (r: Rect) => r.x > c.x + 30 && r.y > c.y + 100 && r.x + r.w < c.x + c.width - 30 && r.y + r.w < c.y + c.height - 90;
        const dense = (r: Rect) => unique.filter((o) => Math.hypot(o.x - r.x, o.y - r.y) < r.w * 6 + 40).length > 8;
        const tinies = sorted.filter((r) => inside(r) && dense(r)).slice(0, 3);
        const larges = [...sorted].reverse().filter(inside).slice(0, 3);
        expect(tinies.length).toBe(3);
        expect(larges.length).toBe(3);
        const evenBy: Record<string, number[]> = { tiny: [], large: [] };
        const targets = [...tinies.map((t, i) => [`tiny${i}`, t] as const), ...larges.map((t, i) => [`large${i}`, t] as const)];
        for (const [label, target] of targets) {
          const px = target.x + target.w / 2, py = target.y + target.w / 2;
          if (vp.touch) await page.touchscreen.tap(px, py);
          else await page.mouse.click(px, py);
          await expect(page.locator(".selectedUserCard")).toBeVisible();
          await page.mouse.move(c.x + 2, c.y + c.height - 2);
          const after = await settled(page);
          expect(await camera(page), `${label}: camera unchanged`).toEqual(cam0);
          const sel = after.find((r) => r.src === target.src)!;
          expect(sel.w).toBeGreaterThan(target.w);
          // Rounded clearance: no neighbour touches the grown avatar, and the opening
          // is even — most occupied directions have their nearest neighbour within
          // 8 px (screen-scaled from world units) of the tightest gap.
          const others = after.filter((r) => r.src !== sel.src);
          const minGap = Math.min(...others.map((o) => visibleGap(sel, o)));
          expect(minGap, `${label}: tightest visible gap`).toBeGreaterThan(0);
          // Every neighbour EDGE stays outside the round opening (1 px rendering tolerance).
          const rimGap = Math.min(...others.map((o) => roundGap(sel, o)));
          expect(rimGap, `${label}: round opening clear`).toBeGreaterThan(-1);
          const even = evenness(sel, target, base, after);
          console.log("HALO", vp.name, label, JSON.stringify({ selW: +sel.w.toFixed(1), minGap: +minGap.toFixed(1), rimGap: +rimGap.toFixed(1), even }));
          if (even !== null) evenBy[label.startsWith("tiny") ? "tiny" : "large"]!.push(even);
          if (label === "tiny0" || label === "large0") {
            await page.screenshot({ path: testInfo.outputPath(`halo-${vp.name}-${label}.png`) });
          }
          // Deselect: every portrait returns exactly.
          await page.keyboard.press("Escape");
          await page.mouse.click(c.x + 3, c.y + c.height - 3);
          await expect(page.locator(".selectedUserCard")).toHaveCount(0);
          const back = await settled(page);
          const bm = new Map(base.filter((r) => !r.src.includes("_missing")).map((r) => [r.src, r]));
          for (const r of back.filter((x) => bm.has(x.src))) {
            const b = bm.get(r.src)!;
            expect(Math.abs(b.x - r.x) + Math.abs(b.y - r.y) + Math.abs(b.w - r.w), `${label}: ${r.src} restored`).toBeLessThan(0.02);
          }
        }
        // Even rounded opening, averaged over three selections of each kind.
        for (const kind of ["tiny", "large"] as const) {
          const v = evenBy[kind]!;
          expect(v.length, `${kind}: measured selections`).toBeGreaterThanOrEqual(2);
          const mean = v.reduce((a, b) => a + b, 0) / v.length;
          console.log("HALO-MEAN", vp.name, kind, mean.toFixed(3));
          expect(mean, `${kind}: mean evenness ${v.join(", ")}`).toBeGreaterThanOrEqual(HALO_EVENNESS_MIN);
        }
      });
    });
  }

  test("keyboard selection opens the same halo on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await instrument(page);
    await openGalaxy(page, "/bip/110");
    const base = await settled(page);
    const cam0 = await camera(page);
    await page.getByRole("listbox", { name: /^Avatars in / }).focus();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(page.locator(".selectedUserCard")).toBeVisible();
    const after = await settled(page);
    expect(await camera(page)).toEqual(cam0);
    expect(after.length).toBe(base.length);
  });
});

async function expectPublicPhone(page: Page, width: number, label: string) {
  const g = groups(await settled(page));
  // Upright phone: stacked column, against above neutral above approve.
  const order = (["against", "neutral", "approve"] as const).map((s) => g[s]).filter(Boolean) as Group[];
  for (let i = 1; i < order.length; i++) {
    expect(order[i - 1]!.cy, `${label}: stacked order`).toBeLessThan(order[i]!.cy);
  }
  // No preview header chrome; floating galaxies and footer text remain.
  await expect(page.locator(".appHeader[data-mobile-preview]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Previous galaxy: / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Next galaxy: / })).toHaveCount(0);
  await expect(page.getByLabel(/^About this proposal: /)).toHaveCount(0);
  // Owner request (CH-MOBILE-CHROME-AVATAR): on phones the footer explanation is
  // behind a bottom-left circled-i button (closed by default) with the same text.
  const info = page.getByRole("button", { name: "About these positions" });
  await expect(info).toBeVisible();
  await expect(info).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText("Size of avatars is proportional to number of followers.")).toHaveCount(0);
  // Background galaxy shortcuts were removed for everyone (owner, 2026-12-07).
  await expect(page.locator(".distantGalaxy")).toHaveCount(0);
  // Compact phone header: brand text visually hidden but still accessible; brand,
  // search, title and controls never overlap.
  if (width <= 720) {
    await expect(page.locator(".appHeader__brandText")).toHaveCount(1);
    const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
    const parts = [await box(".appHeader__brand"), await box(".appHeader__search"), await box(".galaxyHeaderNav__trigger"), await box(".appHeader__controls")];
    for (let i = 0; i < parts.length; i++)
      for (let j = i + 1; j < parts.length; j++) {
        const a = parts[i]!, b = parts[j]!;
        const ox = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        expect(ox <= 0.5 || oy <= 0.5, `${label}: header parts ${i} and ${j} overlap`).toBe(true);
      }
  }
  // Phone fit: clouds start below the selected-card clearance; bottom controls at right/bottom 18.
  const c = await canvasBox(page);
  const top = Math.min(...Object.values(g).map((x) => x!.minY));
  const vp = page.viewportSize()!;
  expect(top, `${label}: phone fit clearance`).toBeGreaterThanOrEqual(c.y + graphFitViewport(c.height, c.width, vp).top - 0.5);
  const bar = (await page.locator('button:has-text("Donate")').locator("xpath=..").boundingBox())!;
  expect(Math.round(vp.height - (bar.y + bar.height))).toBe(18);
}


// Same phone layout for everyone (no admin-only preview): stacked clouds,
// phone fit, compact header and footer info button.
test.describe("same mobile layout for everyone", () => {
  for (const admin of [false, true]) {
    test(admin ? "zndtoshi gets the same mobile layout" : "signed-out visitor gets the same mobile layout", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await instrument(page);
      if (admin) await loginAdmin(page);
      await openGalaxy(page, "/bip/110", { signedIn: admin });
      await expectPublicPhone(page, 390, admin ? "zndtoshi" : "signed-out");
    });
  }
});
