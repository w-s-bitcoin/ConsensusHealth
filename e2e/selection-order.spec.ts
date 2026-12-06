/**
 * Selection must not reorder neighbours (owner report: a nearby portrait leapt
 * above the one that was above it when a small avatar grew).
 *
 * Uses the real BIP110 galaxy (bundled curated accounts: a dense, heterogeneous
 * cloud with real portraits) and tracks every portrait by its IMAGE SOURCE
 * (identity), not by nearest centre, so crossing portraits cannot be confused.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { skipNewStancesIntro } from "./helpers";

type Item = { src: string; x: number; y: number; w: number; h: number };
type Frame = { t: number; items: Item[]; cam: number[] };

test.beforeEach(() => {
  test.skip(process.env.E2E_REAL_BACKEND !== "1", "Requires disposable Postgres");
});

async function instrument(page: Page) {
  await skipNewStancesIntro(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __items: Item[]; __cam: number[]; __rec: Frame[] | null };
    w.__items = [];
    w.__cam = [];
    w.__rec = null;
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.isConnected && this.canvas.style.touchAction === "none") w.__items = [];
      return clear.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.drawImage = function (...args: Parameters<typeof draw>) {
      if (this.canvas.isConnected && this.canvas.style.touchAction === "none" && args[0] instanceof HTMLImageElement && args.length === 5) {
        const t = this.getTransform();
        const v = args as unknown as [HTMLImageElement, number, number, number, number];
        const rect = this.canvas.getBoundingClientRect();
        const dpr = this.canvas.width / rect.width;
        w.__cam = [t.a, t.d, t.e, t.f];
        w.__items.push({
          src: v[0].currentSrc || v[0].src,
          x: rect.left + (v[1] * t.a + t.e) / dpr,
          y: rect.top + (v[2] * t.d + t.f) / dpr,
          w: (v[3] * t.a) / dpr,
          h: (v[4] * t.d) / dpr,
        });
      }
      return draw.apply(this, args);
    };
    const tick = (now: number) => {
      if (w.__rec) w.__rec.push({ t: now, items: w.__items.map((i) => ({ ...i })), cam: [...w.__cam] });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

const current = (page: Page) =>
  page.evaluate(() => (window as unknown as { __items: Item[] }).__items.map((i) => ({ ...i })));
const camera = (page: Page) => page.evaluate(() => [...(window as unknown as { __cam: number[] }).__cam]);
const startRec = (page: Page) => page.evaluate(() => ((window as unknown as { __rec: Frame[] | null }).__rec = []));
const stopRec = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __rec: Frame[] | null };
    const r = w.__rec || [];
    w.__rec = null;
    return r;
  });

const cx = (i: Item) => i.x + i.w / 2;
const cy = (i: Item) => i.y + i.h / 2;

/** The shared "no avatar" placeholder is never an identity, even if only one account uses it. */
const isPlaceholder = (src: string) => /\/avatars\/_missing\.svg/.test(src);

/**
 * Map image source -> item for real, unique portraits only. Placeholder images are
 * always excluded (in CI's shared database exactly one integration-test fixture
 * account uses the placeholder, which made it look unique), as is any image drawn
 * more than once.
 */
function byIdentity(items: Item[]): Map<string, Item> {
  const count = new Map<string, number>();
  for (const i of items) count.set(i.src, (count.get(i.src) || 0) + 1);
  return new Map(items.filter((i) => !isPlaceholder(i.src) && count.get(i.src) === 1).map((i) => [i.src, i]));
}

async function settled(page: Page): Promise<Item[]> {
  await page.waitForTimeout(650);
  let prev = JSON.stringify(await current(page));
  for (let k = 0; k < 25; k++) {
    await page.waitForTimeout(120);
    const next = JSON.stringify(await current(page));
    if (next === prev) return JSON.parse(next);
    prev = next;
  }
  return JSON.parse(prev);
}

async function park(page: Page) {
  const box = (await page.locator('canvas[style*="touch-action: none"]').boundingBox())!;
  await page.mouse.move(box.x + 4, box.y + box.height - 4);
}

/** Same local-order definition as the unit tests, evaluated in world units (px / camera scale). */
function relations(base: Map<string, Item>, scale: number) {
  const list = [...base.values()];
  const out: Array<{ a: string; b: string; axis: "x" | "y"; sign: number }> = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]!;
      const b = list[j]!;
      const half = (a.w + b.w) / 2 / scale;
      const dx = (cx(b) - cx(a)) / scale;
      const dy = (cy(b) - cy(a)) / scale;
      if (Math.hypot(dx, dy) > 2.5 * half + 24) continue; // same reach as orderRelation
      if (Math.abs(dx) < half && dy) out.push({ a: a.src, b: b.src, axis: "y", sign: Math.sign(dy) });
      else if (Math.abs(dy) < half && dx) out.push({ a: a.src, b: b.src, axis: "x", sign: Math.sign(dx) });
    }
  }
  return out;
}

function overlaps(items: Item[]) {
  const out: string[] = [];
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!;
      const b = items[j]!;
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 0.5 && oy > 0.5) out.push(`${a.src.split("/").pop()} x ${b.src.split("/").pop()}`);
    }
  return out;
}

for (const vp of [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 800 },
]) {
  test(`selection keeps neighbour order in a dense cloud, incl. rapid switches (${vp.name})`, async ({ page }, testInfo) => {
    test.setTimeout(150_000); // long multi-step scenario with per-frame checks
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await instrument(page);
    await page.goto("/bip/110");
    await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await current(page)).length, { timeout: 30_000 }).toBeGreaterThan(40);
    await park(page);
    const baseItems = await settled(page);
    const base = byIdentity(baseItems);
    expect(base.size, "most portraits have a unique image").toBeGreaterThan(30);
    expect(overlaps(baseItems), "base layout has no overlaps").toEqual([]);
    const cam0 = await camera(page);
    const scale = cam0[0]! / ((await page.evaluate(() => window.devicePixelRatio)) || 1);
    const rels = relations(base, scale);
    expect(rels.length, "plenty of local stacked/side-by-side pairs").toBeGreaterThan(20);

    // Small portraits inside the dense part of the cloud, clickable on canvas.
    const box = (await page.locator('canvas[style*="touch-action: none"]').boundingBox())!;
    const candidates: Item[] = [];
    for (const it of [...base.values()].sort((p, q) => p.w - q.w)) {
      const neighbours = [...base.values()].filter(
        (o) => o !== it && Math.hypot(cx(o) - cx(it), cy(o) - cy(it)) < 3.5 * Math.max(it.w, 12)
      ).length;
      if (neighbours < 4 || cx(it) < box.x + 4 || cy(it) < box.y + 4) continue;
      const onCanvas = await page.evaluate(
        ({ x, y }) => (document.elementFromPoint(x, y) as HTMLElement | null)?.style?.touchAction === "none",
        { x: cx(it), y: cy(it) }
      );
      if (onCanvas) candidates.push(it);
      if (candidates.length === 3) break;
    }
    expect(candidates.length, "three small avatars in a dense cluster").toBe(3);
    expect(candidates.some((c) => isPlaceholder(c.src)), "candidates are real-image portraits").toBe(false);
    const [A, B, C] = candidates as [Item, Item, Item];

    /**
     * Click a portrait at its LIVE position (found by identity) and prove the
     * selection actually happened: the selected card must switch to a new account
     * (a card or overlay intercepting the click would fail here, not pass vacuously).
     */
    const handles: string[] = [];
    const cardHandle = async () =>
      ((await page.locator(".selectedUserCard__handle").textContent({ timeout: 5_000 }).catch(() => "")) || "").trim();
    const clickLive = async (target: Item) => {
      const live = (await current(page)).find((i) => i.src === target.src)!;
      expect(live, `live portrait for ${target.src}`).toBeTruthy();
      const before = handles.at(-1) ?? "";
      await page.mouse.click(cx(live), cy(live));
      await expect.poll(cardHandle, { timeout: 5_000 }).not.toBe(before);
      handles.push(await cardHandle());
    };

    await startRec(page);
    await clickLive(A); // small avatar grows
    await page.waitForTimeout(700);
    await clickLive(B); // switch
    await page.waitForTimeout(120);
    await clickLive(A); // rapid back, mid-transition
    await page.waitForTimeout(90);
    await clickLive(B); // and again
    await page.waitForTimeout(800);
    await clickLive(C);
    await park(page);
    await page.waitForTimeout(900);
    const frames = await stopRec(page);
    expect(frames.length).toBeGreaterThan(60);
    // Every click selected the intended portrait: A, B, A, B, C with three distinct accounts.
    expect(handles).toHaveLength(5);
    expect(new Set(handles).size, `distinct selections ${handles.join(" -> ")}`).toBe(3);
    expect([handles[0], handles[1]]).toEqual([handles[2], handles[3]]);

    let worstMove = 0;
    for (const [fi, f] of frames.entries()) {
      expect(f.cam, `camera fixed (frame ${fi})`).toEqual(cam0);
      const now = byIdentity(f.items);
      const flipped: string[] = [];
      for (const r of rels) {
        const a = now.get(r.a);
        const b = now.get(r.b);
        if (!a || !b) continue;
        const d = r.axis === "y" ? cy(b) - cy(a) : cx(b) - cx(a);
        if (Math.sign(d) !== r.sign) flipped.push(`${r.axis}-order ${r.a.split("/").pop()} / ${r.b.split("/").pop()}`);
      }
      expect(flipped, `frame ${fi}: local order flips`).toEqual([]);
      for (const [src, it] of now) {
        const b0 = base.get(src);
        if (b0) worstMove = Math.max(worstMove, Math.hypot(cx(it) - cx(b0), cy(it) - cy(b0)));
      }
    }
    const final = await settled(page);
    expect(overlaps(final), "no residual overlap after settling").toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`order-${vp.name}-selected.png`) });
    testInfo.annotations.push({ type: "worst-displacement-css-px", description: worstMove.toFixed(1) });
    expect(worstMove, "displacement stays local (CSS px)").toBeLessThan(140);

    // Deselect: every identified portrait returns to its exact base rectangle.
    await page.mouse.click(box.x + 4, box.y + box.height - 4);
    await expect(page.locator(".selectedUserCard")).toHaveCount(0);
    const restored = byIdentity(await settled(page));
    for (const [src, b0] of base) {
      const it = restored.get(src)!;
      expect(Math.abs(cx(it) - cx(b0)) + Math.abs(cy(it) - cy(b0)), `restored ${src.split("/").pop()}`).toBeLessThan(0.5);
    }
    await page.screenshot({ path: testInfo.outputPath(`order-${vp.name}-deselected.png`) });
  });
}
