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
import { checkTransitionCoverage, type CovFrame, type CovWindow } from "./transitionCoverage";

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
    // Actual click time, on the same (possibly fake) clock as the rAF timestamps.
    window.addEventListener(
      "click",
      () => {
        (window as unknown as { __lastClickT: number }).__lastClickT = performance.now();
      },
      true
    );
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

/**
 * Pages driven by Playwright's fake clock. `clock.install()` alone keeps time
 * flowing at the real-time rate; once the test calls `clock.pauseAt()`, time
 * (rAF, timers, performance.now) advances ONLY through `runFor`, so animation
 * sampling no longer depends on host speed. Real rAF callbacks and real draws
 * still run for every frame.
 */
const clocked = new WeakSet<Page>();
async function wait(page: Page, ms: number) {
  if (clocked.has(page)) await page.clock.runFor(ms);
  else await page.waitForTimeout(ms);
}

async function settled(page: Page): Promise<Item[]> {
  await wait(page, 650);
  let prev = JSON.stringify(await current(page));
  for (let k = 0; k < 25; k++) {
    await wait(page, 120);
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
    // Freeze the fake clock after the shell loads but before measuring layout, so
    // every 16 ms of animation is sampled no matter how slow the runner is
    // (replaces a raw frame-count floor).
    // A fixed, next-day anchor avoids racing a Date.now()+20ms deadline across
    // two browser round trips. Allow startup timers to reveal the shell first.
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    clocked.add(page);
    await page.goto("/bip/110");
    await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible({ timeout: 30_000 });
    await page.clock.pauseAt(new Date("2026-01-02T00:00:00Z"));
    for (let k = 0; k < 300 && (await current(page)).length <= 40; k++) await wait(page, 100);
    expect((await current(page)).length, "cloud painted").toBeGreaterThan(40);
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
    // Page-clock time of each click (same clock as the rAF frame timestamps).
    const clicks: Array<{ t: number; src: string }> = [];
    const cardHandle = async () =>
      ((await page.locator(".selectedUserCard__handle").textContent({ timeout: 5_000 }).catch(() => "")) || "").trim();
    const clickLive = async (target: Item) => {
      const live = (await current(page)).find((i) => i.src === target.src)!;
      expect(live, `live portrait for ${target.src}`).toBeTruthy();
      const before = handles.at(-1) ?? "";
      await page.mouse.click(cx(live), cy(live));
      // The actual DOM event time (same clock as the rAF frame timestamps),
      // recorded by a capture listener — not Playwright's send time.
      const t = await page.evaluate(() => (window as unknown as { __lastClickT: number }).__lastClickT);
      clicks.push({ t, src: target.src });
      await expect.poll(cardHandle, { timeout: 5_000 }).not.toBe(before);
      handles.push(await cardHandle());
    };

    // The clock is already paused; time moves only through runFor().
    await startRec(page);
    await clickLive(A); // small avatar grows
    await wait(page, 700);
    await clickLive(B); // switch
    await wait(page, 120);
    await clickLive(A); // rapid back, mid-transition
    await wait(page, 90);
    await clickLive(B); // and again
    await wait(page, 800);
    await clickLive(C);
    await park(page);
    await wait(page, 900);
    const frames = await stopRec(page);
    // Transition-specific coverage (replaces a raw frame-count floor, which mostly
    // counted idle frames): every grow/shrink segment is sampled at its start,
    // without gaps, through intermediate sizes, monotonic, and the long windows
    // settle (incoming plateau, outgoing back to its exact base size).
    const sizeFrames: CovFrame[] = frames.map((f) => ({
      t: f.t,
      sizes: Object.fromEntries(f.items.filter((i) => base.has(i.src)).map((i) => [i.src, i.w])),
    }));
    const longWindow = [true, false, false, true, true]; // waits after each click: 700, 120, 90, 800, 900 ms
    const windows: CovWindow[] = clicks.map((c, i) => ({
      start: c.t,
      end: i + 1 < clicks.length ? clicks[i + 1]!.t : frames.at(-1)!.t + 1,
      incoming: c.src,
      outgoing: i > 0 ? clicks[i - 1]!.src : null,
      long: longWindow[i]!,
      outgoingBase: i > 0 ? base.get(clicks[i - 1]!.src)?.w : undefined,
    }));
    expect(checkTransitionCoverage(sizeFrames, windows), "selection transitions covered frame by frame").toEqual([]);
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

// The coverage gate itself must reject captures that would have passed a raw
// frame-count floor: empty, frozen (idle frames only) and snapped transitions.
test("transition coverage rejects empty, idle-only and snapped captures (no browser)", () => {
  const win: CovWindow[] = [{ start: 0, end: 400, incoming: "a", outgoing: "b", long: true, outgoingBase: 10 }];
  const animated: CovFrame[] = Array.from({ length: 25 }, (_, i) => {
    const u = Math.min(1, i / 15);
    return { t: i * 16, sizes: { a: 10 + 40 * u, b: 50 - 40 * u } };
  });
  expect(checkTransitionCoverage(animated, win)).toEqual([]);
  expect(checkTransitionCoverage([], win).length, "empty capture").toBeGreaterThan(0);
  const idle: CovFrame[] = Array.from({ length: 80 }, (_, i) => ({ t: i * 5, sizes: { a: 10, b: 50 } }));
  expect(checkTransitionCoverage(idle, win).join(" | "), "80 idle frames").toMatch(/did not grow/);
  const snapped: CovFrame[] = Array.from({ length: 25 }, (_, i) => ({ t: i * 16, sizes: { a: i < 3 ? 10 : 50, b: i < 3 ? 50 : 10 } }));
  // Interrupting (short) window: one slow frame that progresses passes; a frame
  // with no change (idle / ignored switch) or no frame at all fails.
  const shortWin: CovWindow[] = [{ start: 100, end: 190, incoming: "a", outgoing: "b", long: false }];
  const pre: CovFrame = { t: 95, sizes: { a: 30, b: 40 } };
  expect(checkTransitionCoverage([pre, { t: 150, sizes: { a: 33, b: 37 } }], shortWin)).toEqual([]);
  // Eased start: the incoming barely moves, but the outgoing visibly shrinks — acting.
  expect(checkTransitionCoverage([pre, { t: 150, sizes: { a: 30.1, b: 37 } }], shortWin)).toEqual([]);
  // Ignored switch: nothing changes.
  expect(checkTransitionCoverage([pre, { t: 150, sizes: { a: 30, b: 40 } }], shortWin).join(" | ")).toMatch(/did not act/);
  // One-frame lag (previous motion continues), then the switch acts: passes.
  expect(checkTransitionCoverage([pre, { t: 120, sizes: { a: 29, b: 41 } }, { t: 150, sizes: { a: 31, b: 38 } }], shortWin)).toEqual([]);
  // Reversal after the turning point fails.
  expect(
    checkTransitionCoverage([pre, { t: 120, sizes: { a: 29, b: 41 } }, { t: 140, sizes: { a: 32, b: 38 } }, { t: 160, sizes: { a: 30, b: 39 } }], shortWin).join(" | ")
  ).toMatch(/reversed/);
  expect(checkTransitionCoverage([pre], shortWin).join(" | ")).toMatch(/no frame inside/);
  expect(checkTransitionCoverage(snapped, win).join(" | "), "snap").toMatch(/snapped/);
  // A host stall that drops frames mid-transition is NOT a failure on its own…
  const stalled = animated.filter((_, i) => i < 3 || i > 9);
  expect(checkTransitionCoverage(stalled, win), "stall with some mid-way frames").toEqual([]);
  // …but reversing direction (a real animation defect) is.
  const reversed = animated.map((f, i) => (i === 8 ? { t: f.t, sizes: { a: 12, b: 48 } } : f));
  expect(checkTransitionCoverage(reversed, win).join(" | "), "reversal").toMatch(/reversed/);
  // Outgoing that never returns to base in a long window fails.
  const stuck = animated.map((f) => ({ t: f.t, sizes: { a: f.sizes.a!, b: Math.max(20, f.sizes.b!) } }));
  expect(checkTransitionCoverage(stuck, win).join(" | "), "outgoing stuck").toMatch(/base size/);
  expect(checkTransitionCoverage(animated, []), "no windows").toEqual(["no transition windows"]);
});
