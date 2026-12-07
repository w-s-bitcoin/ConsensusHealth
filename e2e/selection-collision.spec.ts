/**
 * Selection collision evidence on the real canvas: records every avatar
 * drawImage rectangle (CSS px) of the main cloud canvas and asserts that, after
 * the selection animation settles, no two rendered portraits overlap — selected
 * vs neighbours AND neighbours vs each other — and that deselecting restores the
 * exact base layout (no drift). Real API + built dist + disposable Postgres.
 */
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { skipNewStancesIntro } from "./helpers";
import { graphFitViewport } from "../src/utils/galaxyViewport";

type Rect = { x: number; y: number; w: number; h: number };
type Seed = { key: string; followers: number; stance: string };
type Scene = { name: string; proposal: string; path: string; seed: Seed[] };

// Owner screenshot: a sparse 7-portrait cloud, all in ONE stance cluster, with
// varied follower counts (so square sizes vary). That is the primary scene.
const SINGLE_STANCE: Scene = {
  name: "single-stance",
  proposal: "bip448",
  path: "/bip/448",
  seed: [
    { key: "s1", followers: 1_200_000, stance: "approve" },
    { key: "s2", followers: 420_000, stance: "approve" },
    { key: "s3", followers: 95_000, stance: "approve" },
    { key: "s4", followers: 31_000, stance: "approve" },
    { key: "s5", followers: 8_000, stance: "approve" },
    { key: "s6", followers: 2_400, stance: "approve" },
    { key: "s7", followers: 160_000, stance: "approve" },
  ],
};
// Secondary scene: same sparse size mix spread across all three stance clouds.
const MIXED: Scene = {
  name: "mixed",
  proposal: "bip460",
  path: "/bip/460",
  seed: [
    { key: "a", followers: 1_200_000, stance: "approve" },
    { key: "b", followers: 240_000, stance: "approve" },
    { key: "c", followers: 52_000, stance: "approve" },
    { key: "d", followers: 9_000, stance: "neutral" },
    { key: "e", followers: 3_100, stance: "against" },
    { key: "f", followers: 61_000, stance: "against" },
    { key: "g", followers: 700_000, stance: "against" },
  ],
};
const SCENES = [SINGLE_STANCE, MIXED];

test.beforeEach(() => {
  test.skip(process.env.E2E_REAL_BACKEND !== "1", "Requires disposable Postgres");
});

function dbUrl(): string {
  return String(process.env.E2E_DATABASE_URL || process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "").trim();
}

test.beforeAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  const pool = new pg.Pool({ connectionString: dbUrl(), max: 1 });
  try {
    for (const [si, scene] of SCENES.entries()) {
      for (const [i, s] of scene.seed.entries()) {
        const xid = `77${si}0000000000${String(i).padStart(4, "0")}`;
        await pool.query(
          `INSERT INTO community_users (x_user_id, handle, name, followers_count, stance)
           VALUES ($1, $2, $3, $4, NULL)
           ON CONFLICT (x_user_id) DO UPDATE SET followers_count = EXCLUDED.followers_count`,
          [xid, `coll_${s.key}`, `Collision ${s.key.toUpperCase()}`, s.followers]
        );
        await pool.query(
          `INSERT INTO user_proposal_stances (x_user_id, proposal_id, stance) VALUES ($1, $2, $3)
           ON CONFLICT (x_user_id, proposal_id) DO UPDATE SET stance = EXCLUDED.stance`,
          [xid, scene.proposal, s.stance]
        );
      }
    }
  } finally {
    await pool.end();
  }
});

async function instrument(page: Page) {
  await skipNewStancesIntro(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __frame: Array<{ x: number; y: number; w: number; h: number }> };
    w.__frame = [];
    const original = CanvasRenderingContext2D.prototype.drawImage;
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.isConnected && this.canvas.style.touchAction === "none") w.__frame = [];
      return clear.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.drawImage = function (...args: Parameters<typeof original>) {
      if (this.canvas.isConnected && this.canvas.style.touchAction === "none" && args[0] instanceof HTMLImageElement && args.length === 5) {
        const t = this.getTransform();
        (window as unknown as { __cam: number[] }).__cam = [t.a, t.d, t.e, t.f];
        const v = args as unknown as [unknown, number, number, number, number];
        const rect = this.canvas.getBoundingClientRect();
        const dpr = this.canvas.width / rect.width;
        w.__frame.push({
          x: rect.left + (v[1] * t.a + t.e) / dpr,
          y: rect.top + (v[2] * t.d + t.f) / dpr,
          w: (v[3] * t.a) / dpr,
          h: (v[4] * t.d) / dpr,
        });
      }
      return original.apply(this, args);
    };
  });
}

const frame = (page: Page) =>
  page.evaluate(() => (window as unknown as { __frame: Rect[] }).__frame.map((r) => ({ ...r })));

/** Pairs of rendered rectangles that overlap by more than half a CSS pixel on both axes. */
function overlaps(rects: Rect[]): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i]!;
      const b = rects[j]!;
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 0.5 && oy > 0.5) out.push([i, j, +ox.toFixed(1), +oy.toFixed(1)]);
    }
  }
  return out;
}

const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const key = (r: Rect) => `${Math.round(centre(r).x)},${Math.round(centre(r).y)}`;

for (const viewport of [{ width: 390, height: 844 }, { width: 1907, height: 931 }]) {
  test(`default cloud fills the available area with room for the card at ${viewport.width}px`, async ({ page }) => {
    const base = await openScene(page, viewport.width, viewport.height);
    const box = (await page.locator('canvas[style*="touch-action: none"]').boundingBox())!;
    // The fit uses twice the normal portrait side to allow selection growth.
    const top = Math.min(...base.map((r) => centre(r).y - r.h));
    const bottom = Math.max(...base.map((r) => centre(r).y + r.h));
    const area = graphFitViewport(box.height, viewport.width, viewport);
    const centred = Math.abs((top + bottom) / 2 - (box.y + area.top + area.height / 2)) < 1;
    if (viewport.width < 720) {
      // Owner request (Rev 2): a width-limited phone cloud starts just below the
      // card reserve (reserve + 28 px fit pad); a height-limited one is centred.
      const topAligned = Math.abs(top - (box.y + area.top + 28)) < 1;
      expect(topAligned || centred, `phone cloud placement (top ${top.toFixed(1)})`).toBe(true);
    } else {
      expect(centred).toBe(true);
    }
    const highest = [...base].sort((a, b) => a.y - b.y)[0]!;
    await page.mouse.click(centre(highest).x, centre(highest).y);
    await parkPointer(page);
    const card = page.locator('.selectedUserCard');
    await expect(card).toBeVisible();
    const after = await settled(page);
    const cardBox = (await card.boundingBox())!;
    expect(Math.min(...after.map((r) => r.y))).toBeGreaterThan(cardBox.y + cardBox.height);
    expect(await page.locator('canvas[style*="touch-action: none"]').boundingBox()).toEqual(box);
  });
}

test("small avatar enlargement starts gently and grows smoothly", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await instrument(page);
  await page.goto(SINGLE_STANCE.path);
  await expect.poll(async () => (await frame(page)).length).toBeGreaterThanOrEqual(SINGLE_STANCE.seed.length);
  const base = await settled(page);
  const target = [...base].sort((a, b) => a.w - b.w)[0]!;
  const point = centre(target);
  await page.evaluate(({ x, y }) => {
    const w = window as unknown as {
      __frame: Rect[];
      __growth: { time: number; width: number }[];
    };
    w.__growth = [];
    let first = 0;
    const sample = (now: number) => {
      if (document.querySelector(".selectedUserCard")) {
        if (!first) first = now;
        const r = w.__frame.find((r) => Math.hypot(r.x + r.w / 2 - x, r.y + r.h / 2 - y) < 1);
        if (r) w.__growth.push({ time: now - first, width: r.w });
      }
      if (!first || now - first < 750) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }, point);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator(".selectedUserCard")).toBeVisible();
  await parkPointer(page);
  await page.waitForTimeout(800);
  const samples = await page.evaluate(() => (window as unknown as {
    __growth: { time: number; width: number }[];
  }).__growth);
  expect(samples.length).toBeGreaterThan(10);
  const finalWidth = samples.at(-1)!.width;
  const growth = finalWidth - target.w;
  expect(growth).toBeGreaterThan(20);
  const early = samples.filter((s) => s.time <= 80);
  expect(early.length).toBeGreaterThan(1);
  expect(Math.max(...early.map((s) => (s.width - target.w) / growth))).toBeLessThan(0.3);
  const at20 = samples.find((s) => s.width >= target.w + growth * 0.2)!;
  const at80 = samples.find((s) => s.width >= target.w + growth * 0.8)!;
  expect(at80.time - at20.time).toBeGreaterThanOrEqual(100);
  for (let i = 1; i < samples.length; i++) {
    expect(samples[i]!.width).toBeGreaterThanOrEqual(samples[i - 1]!.width - 0.5);
    expect(samples[i]!.width).toBeLessThanOrEqual(finalWidth + 0.5);
  }
  expect(overlaps(await frame(page))).toEqual([]);
});

async function settled(page: Page): Promise<Rect[]> {
  // Grow animation is 280 ms; wait well past it, then require two identical frames.
  await page.waitForTimeout(700);
  let prev = await frame(page);
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(120);
    const next = await frame(page);
    if (JSON.stringify(next) === JSON.stringify(prev) && next.length > 0) return next;
    prev = next;
  }
  return prev;
}

/** Park the pointer on empty canvas so no neighbour is drawn in its hover size. */
async function parkPointer(page: Page) {
  const box = (await page.locator('canvas[style*="touch-action: none"]').boundingBox())!;
  await page.mouse.move(box.x + 6, box.y + box.height - 6);
}

async function selectedHandle(page: Page): Promise<string> {
  const card = page.locator(".selectedUserCard");
  await expect(card).toBeVisible();
  return ((await card.locator(".selectedUserCard__handle").textContent()) || "").trim().toLowerCase();
}

for (const scene of SCENES) {
  for (const vp of [
    { name: "mobile", width: 390, height: 844 },
    { name: "owner-900", width: 900, height: 900 },
    { name: "desktop", width: 1280, height: 800 },
  ]) {
    test(`${scene.name}: selected and displaced avatars never overlap after settling (${vp.name})`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await instrument(page);
      await page.goto(scene.path);
      await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible({ timeout: 30_000 });
      await expect
        .poll(async () => (await frame(page)).length, { timeout: 30_000 })
        .toBeGreaterThanOrEqual(scene.seed.length);
      await parkPointer(page);
      const base = await settled(page);
      expect(overlaps(base), "base layout has no overlaps").toEqual([]);
      const baseKeys = base.map(key).sort();
      const canvasBox = (await page.locator('canvas[style*="touch-action: none"]').boundingBox())!;

      const visited = new Set<string>();
      const visitedWidths = new Set<number>();
      let current: Rect[] = base;
      let selectedCentre: { x: number; y: number } | null = null;
      // Select every reachable portrait in turn (switching directly between them).
      for (let attempt = 0; attempt < 2 * base.length + 4 && visited.size < base.length; attempt++) {
        // Choose from the LIVE frame (positions after any previous displacement),
        // skipping the enlarged portrait and sizes already exercised; biggest first.
        const live = current
          .filter((r) => !selectedCentre || Math.hypot(centre(r).x - selectedCentre.x, centre(r).y - selectedCentre.y) > 1)
          .filter((r) => !visitedWidths.has(Math.round(r.w * 10)))
          .sort((p, q) => q.w - p.w || p.x - q.x);
        let target: Rect | null = null;
        for (const r of live) {
          const c = centre(r);
          if (c.x < canvasBox.x || c.y < canvasBox.y) continue;
          // Only portraits not covered by floating UI (selected-user card, header).
          const onCanvas = await page.evaluate(
            ({ x, y }) => (document.elementFromPoint(x, y) as HTMLElement | null)?.style?.touchAction === "none",
            c
          );
          if (onCanvas) {
            target = r;
            break;
          }
        }
        if (!target) break;
        const clicked = centre(target);
        visitedWidths.add(Math.round(target.w * 10));
        await page.mouse.click(clicked.x, clicked.y);
        const handle = await selectedHandle(page);
        await parkPointer(page);
        const rects = await settled(page);
        expect(rects.length).toBe(base.length);
        // The click selected the intended live portrait. On a switch the previous
        // ring is restored first, so the newly selected portrait returns to ITS OWN
        // base centre before growing (intended behaviour). Map the clicked portrait
        // to its base entry (same unselected size, nearest base square) and require
        // a portrait drawn there, at least at its unselected size.
        const baseEntry = base
          .filter((r) => Math.abs(r.w - target.w) < 0.25)
          .sort(
            (p, q) =>
              Math.hypot(centre(p).x - clicked.x, centre(p).y - clicked.y) -
              Math.hypot(centre(q).x - clicked.x, centre(q).y - clicked.y)
          )[0]!;
        expect(baseEntry, `base entry for ${handle}`).toBeTruthy();
        const baseCentre = centre(baseEntry);
        const atBase = rects.filter((r) => Math.hypot(centre(r).x - baseCentre.x, centre(r).y - baseCentre.y) < 1.5);
        expect(atBase.length, `selected ${handle} sits at its base centre`).toBe(1);
        expect(atBase[0]!.w).toBeGreaterThanOrEqual(target.w - 0.5);
        expect(overlaps(rects), `no overlaps after selecting ${handle}`).toEqual([]);
        if (visited.size === 0) {
          await page.screenshot({ path: testInfo.outputPath(`${scene.name}-selected-${vp.name}.png`) });
        }
        visited.add(handle);
        selectedCentre = baseCentre;
        current = rects;
      }
      expect(visited.size, "exercised several distinct selections").toBeGreaterThanOrEqual(3);

      // Deselect by clicking empty canvas: every portrait returns to its exact base position.
      await page.mouse.click(canvasBox.x + 6, canvasBox.y + canvasBox.height - 6);
      await expect(page.locator(".selectedUserCard")).toHaveCount(0);
      const after = await settled(page);
      expect(after.map(key).sort(), "no drift after select/switch/deselect").toEqual(baseKeys);
      await page.screenshot({ path: testInfo.outputPath(`${scene.name}-deselected-${vp.name}.png`) });
    });
  }
}

test("rapid same-avatar toggle/reselect mid-animation leaves no drift", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await instrument(page);
  await page.goto(SINGLE_STANCE.path);
  await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(async () => (await frame(page)).length, { timeout: 30_000 })
    .toBeGreaterThanOrEqual(SINGLE_STANCE.seed.length);
  await parkPointer(page);
  const base = await settled(page);
  const baseKeys = base.map(key).sort();
  const canvasBox = (await page.locator('canvas[style*="touch-action: none"]').boundingBox())!;
  const empty = { x: canvasBox.x + 6, y: canvasBox.y + canvasBox.height - 6 };
  // Largest portrait: it has the most neighbours to push.
  const target = centre([...base].sort((p, q) => q.w - p.w)[0]!);
  for (let round = 0; round < 6; round++) {
    await page.mouse.click(target.x, target.y); // grow (280 ms)
    await page.waitForTimeout(90 + round * 20); // interrupt the grow
    await page.mouse.click(empty.x, empty.y); // shrink (240 ms)
    await page.waitForTimeout(60 + round * 25); // interrupt the shrink
  }
  // Reselect mid-shrink one last time, let it settle, check collisions, then fully deselect.
  await page.mouse.click(target.x, target.y);
  await parkPointer(page);
  expect(overlaps(await settled(page))).toEqual([]);
  await page.mouse.click(empty.x, empty.y);
  await expect(page.locator(".selectedUserCard")).toHaveCount(0);
  const after = await settled(page);
  expect(after.map(key).sort(), "rapid toggles must not accumulate drift").toEqual(baseKeys);
});

// ---------------------------------------------------------------------------
// Smooth switching: record EVERY animation frame (all portrait rects + camera)
// and track portraits frame-to-frame by nearest centre.

type Recorded = { t: number; rects: Rect[]; cam: number[] };

async function startRecording(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __frame: Rect[]; __cam: number[]; __rec: Recorded[]; __recOn: boolean };
    w.__rec = [];
    w.__recOn = true;
    const t0 = performance.now();
    const sample = (now: number) => {
      if (!w.__recOn) return;
      if (w.__frame.length) w.__rec.push({ t: now - t0, rects: w.__frame.map((r) => ({ ...r })), cam: [...(w.__cam || [])] });
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

async function stopRecording(page: Page): Promise<Recorded[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __rec: Recorded[]; __recOn: boolean };
    w.__recOn = false;
    return w.__rec;
  });
}

/** Follow one portrait through the recording by nearest centre to its previous position. */
function track(frames: Recorded[], start: Rect): Rect[] {
  const out: Rect[] = [];
  let prev = centre(start);
  for (const f of frames) {
    const best = [...f.rects].sort(
      (a, b) => Math.hypot(centre(a).x - prev.x, centre(a).y - prev.y) - Math.hypot(centre(b).x - prev.x, centre(b).y - prev.y)
    )[0]!;
    out.push(best);
    prev = centre(best);
  }
  return out;
}

function maxFrameMotion(frames: Recorded[]): number {
  let worst = 0;
  for (let i = 1; i < frames.length; i++) {
    for (const r of frames[i]!.rects) {
      const c = centre(r);
      const nearest = Math.min(...frames[i - 1]!.rects.map((p) => Math.hypot(centre(p).x - c.x, centre(p).y - c.y)));
      worst = Math.max(worst, nearest);
    }
  }
  return worst;
}

async function openScene(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await instrument(page);
  await page.goto(SINGLE_STANCE.path);
  await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(async () => (await frame(page)).length, { timeout: 30_000 })
    .toBeGreaterThanOrEqual(SINGLE_STANCE.seed.length);
  await parkPointer(page);
  return settled(page);
}

const liveRectFor = (rects: Rect[], baseRect: Rect) =>
  rects
    .filter((r) => Math.abs(r.w - baseRect.w) < 0.25)
    .sort(
      (a, b) =>
        Math.hypot(centre(a).x - centre(baseRect).x, centre(a).y - centre(baseRect).y) -
        Math.hypot(centre(b).x - centre(baseRect).x, centre(b).y - centre(baseRect).y)
    )[0]!;

for (const vp of [
  { name: "mobile", width: 390, height: 844 },
  { name: "owner-900", width: 900, height: 900 },
]) {
  test(`switching between two enlarging avatars of different sizes is smooth both ways (${vp.name})`, async ({
    page,
  }, testInfo) => {
    const base = await openScene(page, vp.width, vp.height);
    const baseKeys = base.map(key).sort();
    const bySize = [...base].sort((a, b) => a.w - b.w);
    const small = bySize[0]!;
    const canvasBox = (await page.locator('canvas[style*="touch-action: none"]').boundingBox())!;

    // Measure the shared selection target G (grown size of the smallest portrait),
    // then choose the LARGEST other portrait that still genuinely enlarges (< G).
    // The very largest portrait can already exceed the target, so it may not grow.
    await page.mouse.click(centre(small).x, centre(small).y);
    await parkPointer(page);
    const grownSmall = (await settled(page)).find(
      (r) => Math.hypot(centre(r).x - centre(small).x, centre(r).y - centre(small).y) < 1.5
    )!;
    const G = grownSmall.w;
    expect(G, "smallest portrait genuinely enlarges").toBeGreaterThan(small.w + 8);
    await page.mouse.click(canvasBox.x + 6, canvasBox.y + canvasBox.height - 6);
    await expect(page.locator(".selectedUserCard")).toHaveCount(0);
    expect((await settled(page)).map(key).sort()).toEqual(baseKeys);
    const large = [...bySize].reverse().find((r) => r !== small && r.w < G - 8 && r.w > small.w + 4)!;
    expect(large, "a second, larger portrait that still enlarges exists").toBeTruthy();

    for (const [from, to] of [
      [small, large],
      [large, small],
    ] as const) {
      // Select `from` (unless it is already the enlarged selection) and let it settle.
      const now = await frame(page);
      const alreadySelected = now.some(
        (r) => Math.hypot(centre(r).x - centre(from).x, centre(r).y - centre(from).y) < 1.5 && r.w > from.w + 4
      );
      if (!alreadySelected) {
        const fromLive = liveRectFor(now, from);
        await page.mouse.click(centre(fromLive).x, centre(fromLive).y);
      }
      await parkPointer(page);
      const beforeSwitch = await settled(page);
      const fromGrown = beforeSwitch.filter(
        (r) => Math.hypot(centre(r).x - centre(from).x, centre(r).y - centre(from).y) < 1.5
      )[0]!;
      expect(fromGrown.w, "outgoing portrait is genuinely enlarged before the switch").toBeGreaterThan(from.w + 4);
      const camBefore = await page.evaluate(() => (window as unknown as { __cam: number[] }).__cam);

      // Switch directly to `to` (its LIVE position) and record every frame.
      const toLive = liveRectFor(beforeSwitch, to);
      await startRecording(page);
      await page.mouse.click(centre(toLive).x, centre(toLive).y);
      await page.waitForTimeout(900);
      const frames = await stopRecording(page);
      await parkPointer(page);
      expect(frames.length).toBeGreaterThan(20);
      for (const f of frames) {
        expect(f.rects.length).toBe(base.length);
        expect(f.cam, "camera never changes while switching").toEqual(camBefore);
      }

      // Frames from the click onward (sizes start changing).
      const outW = track(frames, fromGrown).map((r) => r.w);
      const inW = track(frames, toLive).map((r) => r.w);
      const outStart = outW.findIndex((w) => w < fromGrown.w - 0.5);
      expect(outStart, "outgoing portrait shrinks").toBeGreaterThanOrEqual(0);
      // NOT an instant reset: the first changed frame is still close to the grown size.
      const firstDrop = (fromGrown.w - outW[outStart]!) / (fromGrown.w - from.w);
      expect(firstDrop, `outgoing first-frame drop ${firstDrop.toFixed(2)}`).toBeLessThan(0.35);
      for (let i = 1; i < frames.length; i++) {
        expect(outW[i]!, "outgoing never grows").toBeLessThanOrEqual(outW[i - 1]! + 0.5);
        expect(inW[i]!, "incoming never shrinks").toBeGreaterThanOrEqual(inW[i - 1]! - 0.5);
      }
      const outEnd = outW.at(-1)!;
      const inEnd = inW.at(-1)!;
      expect(Math.abs(outEnd - from.w), "outgoing ends at its base size").toBeLessThan(0.75);
      expect(inEnd, "incoming genuinely enlarges").toBeGreaterThan(to.w + 4);
      // Smooth: no single frame carries most of either change, and both take time.
      for (const [series, total] of [
        [outW, fromGrown.w - from.w],
        [inW, inEnd - to.w],
      ] as const) {
        expect(total, "both transitions are real size changes").toBeGreaterThan(4);
        let step = 0;
        for (let i = 1; i < series.length; i++) step = Math.max(step, Math.abs(series[i]! - series[i - 1]!));
        expect(step / total, "bounded per-frame size change").toBeLessThan(0.35);
        const t20 = frames[series.findIndex((w) => Math.abs(w - series[0]!) >= total * 0.2)]!.t;
        const t80 = frames[series.findIndex((w) => Math.abs(w - series[0]!) >= total * 0.8)]!.t;
        expect(t80 - t20, "change is spread over time").toBeGreaterThanOrEqual(60);
      }
      expect(maxFrameMotion(frames), "neighbour motion is continuous").toBeLessThan(30);

      // Settled: nothing overlapping, and the layout equals a CLEAN selection of
      // `to` (deselect -> base -> select fresh). The outgoing portrait may sit
      // displaced as a neighbour of the new ring — that is correct.
      const after = await settled(page);
      expect(overlaps(after)).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`switch-${vp.name}-${from === small ? "small-to-large" : "large-to-small"}.png`) });
      const sig = (rs: Rect[]) => rs.map((r) => `${key(r)}:${Math.round(r.w)}`).sort();
      const canvas = (await page.locator('canvas[style*="touch-action: none"]').boundingBox())!;
      await page.mouse.click(canvas.x + 6, canvas.y + canvas.height - 6);
      await expect(page.locator(".selectedUserCard")).toHaveCount(0);
      expect((await settled(page)).map(key).sort(), "deselect restores base").toEqual(baseKeys);
      await page.mouse.click(centre(to).x, centre(to).y);
      await parkPointer(page);
      expect(sig(await settled(page)), "smooth switch settles exactly like a clean selection").toEqual(sig(after));
    }

    // Deselect: every portrait returns to its exact base position and size.
    const box = (await page.locator('canvas[style*="touch-action: none"]').boundingBox())!;
    await page.mouse.click(box.x + 6, box.y + box.height - 6);
    await expect(page.locator(".selectedUserCard")).toHaveCount(0);
    const final = await settled(page);
    expect(final.map(key).sort()).toEqual(baseKeys);
  });
}

test("switch mid-growth and back mid-shrink: no size jumps, clean final state", async ({ page }) => {
  const base = await openScene(page, 900, 900);
  const baseKeys = base.map(key).sort();
  const bySize = [...base].sort((a, b) => a.w - b.w);
  const a = bySize[0]!;
  const b = bySize.at(-1)!;
  await startRecording(page);
  await page.mouse.click(centre(a).x, centre(a).y); // A starts growing
  await page.waitForTimeout(110);
  const midFrame = await frame(page);
  const bLive = liveRectFor(midFrame, b);
  await page.mouse.click(centre(bLive).x, centre(bLive).y); // switch mid-growth
  await page.waitForTimeout(120);
  const aLive = [...(await frame(page))].sort(
    (p, q) => Math.hypot(centre(p).x - centre(a).x, centre(p).y - centre(a).y) - Math.hypot(centre(q).x - centre(a).x, centre(q).y - centre(a).y)
  )[0]!;
  await page.mouse.click(centre(aLive).x, centre(aLive).y); // back to A mid-shrink
  await page.waitForTimeout(900);
  const frames = await stopRecording(page);
  await parkPointer(page);
  const aW = track(frames, a).map((r) => r.w);
  const bW = track(frames, b).map((r) => r.w);
  const finalA = aW.at(-1)!;
  const span = Math.max(finalA - a.w, 1);
  let worst = 0;
  for (let i = 1; i < aW.length; i++) worst = Math.max(worst, Math.abs(aW[i]! - aW[i - 1]!) / span);
  expect(worst, `A never jumps (${worst.toFixed(2)})`).toBeLessThan(0.35);
  expect(Math.abs(bW.at(-1)! - b.w), "B is not stranded large").toBeLessThan(0.75);
  expect(maxFrameMotion(frames)).toBeLessThan(30);
  expect(overlaps(await settled(page))).toEqual([]);
  const box = (await page.locator('canvas[style*="touch-action: none"]').boundingBox())!;
  await page.mouse.click(box.x + 6, box.y + box.height - 6);
  const final = await settled(page);
  expect(final.map(key).sort(), "no drift").toEqual(baseKeys);
});
