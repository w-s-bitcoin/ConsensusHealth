/**
 * Options membership filters (Plebs / Influencers / all) must leave a centred,
 * fitted cloud — including after scroll-zoom/drag, with an active selection,
 * under rapid toggles and when returning from an empty result. Ordinary clicks
 * must never reset the camera. Real API + built dist + disposable Postgres.
 */
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { graphFitViewport } from "../src/utils/galaxyViewport";

type Rect = { x: number; y: number; w: number; h: number };
const MIXED = "/bip/460";
const dbUrl = () =>
  String(process.env.E2E_DATABASE_URL || process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "");

test.beforeEach(() => {
  test.skip(process.env.E2E_REAL_BACKEND !== "1", "Requires disposable Postgres");
});

test.beforeAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  const pool = new pg.Pool({ connectionString: dbUrl(), max: 1 });
  try {
    // Mixed follower sizes either side of the 3k Plebs/Influencers threshold.
    const followers = [120, 300, 700, 900, 1500, 2100, 2600, 2900, 400, 1800, 3500, 5000, 9000, 15000, 40000, 90000, 250000, 600000, 1200000, 7000];
    for (const [i, f] of followers.entries()) {
      const xid = `881000000000${String(i).padStart(4, "0")}`;
      await pool.query(
        `INSERT INTO community_users (x_user_id, handle, name, followers_count) VALUES ($1, $2, $2, $3) ON CONFLICT (x_user_id) DO NOTHING`,
        [xid, `fcam_${i}`, f]
      );
      await pool.query(
        `INSERT INTO user_proposal_stances (x_user_id, proposal_id, stance) VALUES ($1, 'bip460', $2) ON CONFLICT DO NOTHING`,
        [xid, ["against", "neutral", "approve"][i % 3]]
      );
    }
  } finally {
    await pool.end();
  }
});

// Remove only this spec's own fixture rows so later specs see an unchanged database.
test.afterAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  const pool = new pg.Pool({ connectionString: dbUrl(), max: 1 });
  try {
    const own = `SELECT x_user_id FROM community_users WHERE handle LIKE 'fcam\\_%'`;
    await pool.query(`DELETE FROM user_proposal_stance_history WHERE x_user_id IN (${own})`);
    await pool.query(`DELETE FROM user_proposal_stances WHERE x_user_id IN (${own})`);
    await pool.query(`DELETE FROM community_users WHERE handle LIKE 'fcam\\_%'`);
  } finally {
    await pool.end();
  }
});

async function instrument(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __f: Rect[]; __cam: number[] };
    w.__f = [];
    w.__cam = [];
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.clearRect = function (...a) {
      if (this.canvas.isConnected && this.canvas.style.touchAction === "none") w.__f = [];
      return clear.apply(this, a);
    };
    CanvasRenderingContext2D.prototype.drawImage = function (...a: Parameters<typeof draw>) {
      if (this.canvas.isConnected && this.canvas.style.touchAction === "none" && a[0] instanceof HTMLImageElement && a.length === 5) {
        const t = this.getTransform();
        const v = a as unknown as [unknown, number, number, number, number];
        const r = this.canvas.getBoundingClientRect();
        const dpr = this.canvas.width / r.width;
        w.__cam = [t.a, t.d, t.e, t.f];
        w.__f.push({ x: r.left + (v[1] * t.a + t.e) / dpr, y: r.top + (v[2] * t.d + t.f) / dpr, w: (v[3] * t.a) / dpr, h: (v[4] * t.d) / dpr });
      }
      return draw.apply(this, a);
    };
  });
}

const frame = (page: Page) => page.evaluate(() => (window as unknown as { __f: Rect[] }).__f.map((r) => ({ ...r })));
const camera = (page: Page) => page.evaluate(() => [...(window as unknown as { __cam: number[] }).__cam]);
const canvasBox = async (page: Page) => (await page.locator('canvas[style*="touch-action: none"]').boundingBox())!;

/** Wait until two consecutive frames are identical (layout and fit settled). */
async function settled(page: Page): Promise<Rect[]> {
  await page.waitForTimeout(600);
  let prev = JSON.stringify(await frame(page));
  for (let k = 0; k < 40; k++) {
    await page.waitForTimeout(150);
    const next = JSON.stringify(await frame(page));
    if (next === prev) return JSON.parse(next);
    prev = next;
  }
  return JSON.parse(prev);
}

/** All portraits on canvas, horizontally centred, vertically inside the fixed fit region. */
async function expectCentred(page: Page, label: string) {
  const rects = await settled(page);
  expect(rects.length, `${label}: portraits drawn`).toBeGreaterThan(0);
  const box = await canvasBox(page);
  const off = rects.filter((r) => r.x < box.x - 0.5 || r.y < box.y - 0.5 || r.x + r.w > box.x + box.width + 0.5 || r.y + r.h > box.y + box.height + 0.5);
  expect(off.length, `${label}: portraits off canvas`).toBe(0);
  const minX = Math.min(...rects.map((r) => r.x));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxY = Math.max(...rects.map((r) => r.y + r.h));
  const cloudCx = (minX + maxX) / 2 - box.x;
  expect(Math.abs(cloudCx - box.width / 2), `${label}: horizontally centred`).toBeLessThan(box.width * 0.05);
  const fit = graphFitViewport(box.height, box.width, page.viewportSize()!);
  expect(minY - box.y, `${label}: below the fit region top`).toBeGreaterThanOrEqual(fit.top - 2);
  expect(maxY - box.y, `${label}: above the fit region bottom`).toBeLessThanOrEqual(fit.top + fit.height + 2);
}

async function setFilter(page: Page, label: RegExp, on: boolean) {
  await page.getByRole("button", { name: "Options" }).click();
  const box = page.getByRole("checkbox", { name: label });
  if ((await box.isChecked()) !== on) await box.click();
  await page.getByRole("button", { name: "Options" }).click();
}

async function zoomAndDrag(page: Page) {
  const b = await canvasBox(page);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 300);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + Math.min(220, b.width / 3), b.y + b.height / 2 + 140, { steps: 8 });
  await page.mouse.up();
}

async function park(page: Page) {
  const b = await canvasBox(page);
  await page.mouse.move(b.x + 3, b.y + b.height - 3);
}

for (const vp of [
  { name: "desktop", width: 1906, height: 908 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test(`membership filters keep the cloud centred and fitted (${vp.name})`, async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await instrument(page);
    const open = async (path: string) => {
      await page.goto(path);
      await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible({ timeout: 30_000 });
      await park(page);
    };

    // 1. Plain switching: all -> Plebs -> Influencers -> all.
    await open(MIXED);
    await expectCentred(page, "all");
    await setFilter(page, /Plebs/, true);
    await expectCentred(page, "plebs");
    await setFilter(page, /Influencers/, true);
    await expectCentred(page, "influencers");
    await setFilter(page, /Influencers/, false);
    await expectCentred(page, "all again");

    // 2. Stale scroll-zoom + drag must not survive a membership change.
    await open(MIXED);
    await zoomAndDrag(page);
    await park(page);
    // An ordinary click must never reset the user's camera.
    const before = await settled(page).then(() => camera(page));
    const b = await canvasBox(page);
    await page.mouse.click(b.x + 3, b.y + b.height - 3); // empty canvas
    await settled(page);
    expect(await camera(page), "ordinary click keeps user pan/zoom").toEqual(before);
    await setFilter(page, /Influencers/, true);
    await expectCentred(page, "influencers after zoom+drag");
    await setFilter(page, /Influencers/, false);
    await expectCentred(page, "all after zoom+drag");

    // 3. Active selection (frozen fit during selection FX), then switch.
    await open(MIXED);
    const rects = await settled(page);
    const target = [...rects].sort((p, q) => q.w - p.w)[0]!;
    await page.mouse.click(target.x + target.w / 2, target.y + target.h / 2);
    await expect(page.locator(".selectedUserCard")).toBeVisible();
    await park(page);
    await setFilter(page, /Plebs/, true);
    await expectCentred(page, "plebs with an active selection");
    await setFilter(page, /Plebs/, false);
    await expectCentred(page, "all with selection history");
    await page.screenshot({ path: testInfo.outputPath(`filter-camera-${vp.name}.png`) });

    // 4. Rapid toggles settle centred.
    await open(MIXED);
    await zoomAndDrag(page);
    await page.getByRole("button", { name: "Options" }).click();
    for (const l of [/Plebs/, /Influencers/, /Plebs/, /Influencers/]) await page.getByLabel(l).click();
    await page.getByRole("button", { name: "Options" }).click();
    await park(page);
    await expectCentred(page, "after rapid toggles");

    // 5. Empty result and return: X join year 2006 only. No repo fixture uses 2006
    //    (accounts without a join date are excluded while the filter is on), so the
    //    roster is deterministically empty whatever other specs seeded.
    await open(MIXED);
    await zoomAndDrag(page);
    await park(page);
    await page.getByRole("button", { name: "Options" }).click();
    await page.getByRole("checkbox", { name: /^X join date/ }).check();
    const maxYear = page.getByLabel("Maximum X join year");
    await maxYear.focus();
    await maxYear.press("Home");
    await expect(maxYear).toHaveAttribute("aria-valuenow", "2006");
    await page.getByRole("button", { name: "Options" }).click();
    await park(page);
    await expect.poll(async () => (await frame(page)).length, { message: "join year 2006 roster is empty" }).toBe(0);
    await setFilter(page, /^X join date/, false);
    await expectCentred(page, "return from empty");
  });
}
