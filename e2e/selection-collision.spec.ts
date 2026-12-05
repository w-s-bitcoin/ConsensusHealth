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
