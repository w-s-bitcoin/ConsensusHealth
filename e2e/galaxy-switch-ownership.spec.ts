/**
 * Galaxy navigation never shows (or lets you click) the previous question's
 * avatars under the destination question. Frame-level: every main-canvas frame
 * is recorded with the header shown at that moment; the intro's frozen
 * background snapshot must equal the frame it copied (no earlier galaxy pixels).
 * Real API + built dist + disposable Postgres. Test-owned gsw_* accounts.
 */
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const dbUrl = () =>
  String(process.env.E2E_DATABASE_URL || process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "");
type Seed = { h: string; p: string; f: number; st: "against" | "neutral" | "approve" };
const SEEDS: Seed[] = [
  ...[0, 1, 2].map((i): Seed => ({ h: `gsw_d${i}`, p: "bip448", f: 4000 * (i + 1), st: (["against", "neutral", "approve"] as const)[i]! })),
  ...Array.from({ length: 24 }, (_, i): Seed => ({ h: `gsw_s${i}`, p: "bip460", f: 500 + i * 3000, st: (["against", "neutral", "approve"] as const)[i % 3]! })),
];
let pool: pg.Pool;

test.beforeEach(() => {
  test.skip(process.env.E2E_REAL_BACKEND !== "1", "Requires disposable Postgres");
});

test.beforeAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  pool = new pg.Pool({ connectionString: dbUrl(), max: 2 });
  for (const [i, s] of SEEDS.entries()) {
    const xid = `887000000000${String(i).padStart(4, "0")}`;
    await pool.query(
      `INSERT INTO community_users (x_user_id, handle, name, followers_count) VALUES ($1, $2, $2, $3) ON CONFLICT DO NOTHING`,
      [xid, s.h, s.f]
    );
    await pool.query(`INSERT INTO user_proposal_stances (x_user_id, proposal_id, stance) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [xid, s.p, s.st]);
    await pool.query(
      `INSERT INTO user_proposal_stance_history (x_user_id, proposal_id, previous_stance, new_stance, changed_by) VALUES ($1, $2, NULL, $3, 'user')`,
      [xid, s.p, s.st]
    );
  }
});

test.afterAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  const own = `SELECT x_user_id FROM community_users WHERE handle LIKE 'gsw\\_%'`;
  await pool.query(`DELETE FROM user_proposal_stance_history WHERE x_user_id IN (${own})`);
  await pool.query(`DELETE FROM user_proposal_stances WHERE x_user_id IN (${own})`);
  await pool.query(`DELETE FROM community_users WHERE handle LIKE 'gsw\\_%'`);
  await pool.end();
});

type Frame = { h: string; img: number; paint: number; srcs: string[] };
/** The three real drawImage call shapes (Parameters<> would keep only the 9-arg overload). */
type DrawImageArgs =
  | [CanvasImageSource, number, number]
  | [CanvasImageSource, number, number, number, number]
  | [CanvasImageSource, number, number, number, number, number, number, number, number];
type DrawImageFn = (this: CanvasRenderingContext2D, ...args: DrawImageArgs) => void;
type Rect = { x: number; y: number; w: number };

async function instrument(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __frames: Frame[];
      __cur: (Frame & { rects: Rect[]; srcSet: Set<string> }) | null;
      __lastRects: Record<string, Rect[]>;
      __snapStale: number[];
    };
    w.__frames = [];
    w.__cur = null;
    w.__lastRects = {};
    w.__snapStale = [];
    const isMain = (c: HTMLCanvasElement) => c.isConnected && c.style.touchAction === "none";
    const header = () => document.querySelector(".galaxyHeaderNav__current")?.textContent?.trim() || "-";
    const flush = () => {
      if (!w.__cur) return;
      w.__frames.push({ h: w.__cur.h, img: w.__cur.img, paint: w.__cur.paint, srcs: [...w.__cur.srcSet] });
      if (w.__cur.rects.length) w.__lastRects[w.__cur.h] = w.__cur.rects;
      w.__cur = null;
    };
    const proto = CanvasRenderingContext2D.prototype;
    const clear = proto.clearRect;
    const draw = proto.drawImage as unknown as DrawImageFn;
    proto.clearRect = function (...a: Parameters<typeof clear>) {
      if (isMain(this.canvas) && a[0] === 0 && a[1] === 0) {
        flush();
        w.__cur = { h: header(), img: 0, paint: 0, rects: [], srcs: [], srcSet: new Set() };
      }
      return clear.apply(this, a);
    };
    // Every other paint on the main canvas (avatars' glows/rings, explanation
    // badges, cloud captions, halos) counts too: an unowned frame paints nothing.
    for (const name of ["fill", "stroke", "fillText", "strokeText", "fillRect"] as const) {
      const orig = proto[name] as unknown as (...a: unknown[]) => unknown;
      (proto as unknown as Record<string, unknown>)[name] = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
        if (isMain(this.canvas) && w.__cur) w.__cur.paint += 1;
        return orig.apply(this, a);
      };
    }
    proto.drawImage = function (this: CanvasRenderingContext2D, ...a: DrawImageArgs) {
      const src = a[0] as unknown;
      // Intro snapshot capture: main canvas copied into the offscreen snapshot.
      const capture = src instanceof HTMLCanvasElement && isMain(src) && !this.canvas.isConnected && a.length === 3;
      const out = draw.apply(this, a);
      if (capture) {
        try {
          const W = this.canvas.width;
          const H = this.canvas.height;
          const snap = this.getImageData(0, 0, W, H).data;
          const live = (src as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, W, H).data;
          // A same-size copy of a cleared snapshot equals the frame exactly; any
          // difference is an earlier snapshot's pixels showing through.
          let stale = 0;
          for (let i = 0; i < snap.length; i += 4) {
            if (
              Math.abs(snap[i]! - live[i]!) > 2 ||
              Math.abs(snap[i + 1]! - live[i + 1]!) > 2 ||
              Math.abs(snap[i + 2]! - live[i + 2]!) > 2 ||
              Math.abs(snap[i + 3]! - live[i + 3]!) > 2
            )
              stale += 1;
          }
          w.__snapStale.push(stale);
        } catch {
          w.__snapStale.push(-1);
        }
      }
      // Any image or bitmap blit onto the main canvas is a paint.
      if (isMain(this.canvas) && w.__cur) w.__cur.paint += 1;
      if (isMain(this.canvas) && w.__cur && src instanceof HTMLImageElement && a.length === 5) {
        const t = this.getTransform();
        const v = a as unknown as [unknown, number, number, number, number];
        const r = this.canvas.getBoundingClientRect();
        const dpr = this.canvas.width / r.width;
        w.__cur.img += 1;
        const u = (src as HTMLImageElement).currentSrc || (src as HTMLImageElement).src;
        w.__cur.srcSet.add(u.replace(/^https?:\/\/[^/]+/, ""));
        w.__cur.rects.push({ x: r.left + (v[1] * t.a + t.e) / dpr, y: r.top + (v[2] * t.d + t.f) / dpr, w: (v[3] * t.a) / dpr });
      }
      return out;
    };
    (window as unknown as { __flush: () => void }).__flush = flush;

    // What is actually PRESENTED each animation frame (a stale bitmap or card can
    // survive without any draw call): header, selected card, canvas coverage.
    const pw = window as unknown as { __presented: Array<{ h: string; card: string; op: number }> };
    pw.__presented = [];
    const thumb = document.createElement("canvas");
    thumb.width = 64;
    thumb.height = 40;
    const tctx = thumb.getContext("2d", { willReadFrequently: true })!;
    const sample = () => {
      const c = document.querySelector('canvas[style*="touch-action: none"]') as HTMLCanvasElement | null;
      let op = -1;
      if (c && c.width && c.height) {
        try {
          tctx.clearRect(0, 0, 64, 40);
          draw.call(tctx, c, 0, 0, 64, 40);
          const d = tctx.getImageData(0, 0, 64, 40).data;
          op = 0;
          // Near-opaque only: avatar bodies count, translucent stance halos do not.
          for (let i = 3; i < d.length; i += 4) if (d[i]! >= 200) op += 1;
        } catch {
          op = -2;
        }
      }
      const card = document.querySelector(".selectedUserCard__handle")?.textContent?.trim() || "";
      pw.__presented.push({ h: header(), card, op });
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

const presented = (page: Page) =>
  page.evaluate(() => (window as unknown as { __presented: Array<{ h: string; card: string; op: number }> }).__presented.slice());
const resetPresented = (page: Page) =>
  page.evaluate(() => ((window as unknown as { __presented: unknown[] }).__presented = []));

const frames = async (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __flush: () => void; __frames: Frame[] };
    w.__flush();
    return w.__frames.slice();
  });
const resetFrames = (page: Page) => page.evaluate(() => ((window as unknown as { __frames: Frame[] }).__frames = []));
const rosterCount = (page: Page, proposal: string) =>
  page.evaluate(async (p) => {
    const r = await fetch(`/api/community?proposal=${p}`);
    const j = await r.json();
    return (Array.isArray(j) ? j : j.accounts).length as number;
  }, proposal);
const header = (page: Page) => page.locator(".galaxyHeaderNav__current");
const introHeading = (page: Page) => page.locator(".newStancesHeading");

async function switchQuestion(page: Page, path: string) {
  await page.evaluate((p) => {
    history.pushState({}, "", p);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

const isPlaceholder = (u: string) => u.includes("_missing");
/** Unique (non-placeholder) portraits painted under `title`. */
const portraitsUnder = (all: Frame[], title: string) =>
  new Set(all.filter((f) => f.h === title).flatMap((f) => f.srcs).filter((u) => !isPlaceholder(u)));
/** No portrait painted under `title` belongs to another question's cloud. */
function expectNoForeignPortraits(all: Frame[], title: string, foreign: Set<string>) {
  const leaked = [...portraitsUnder(all, title)].filter((u) => foreign.has(u));
  expect(leaked, `${title}: portraits from the previous question`).toEqual([]);
}

/** No frame drawn under `title` may contain more avatars than that question has. */
function expectNoForeignFrames(all: Frame[], title: string, max: number) {
  const under = all.filter((f) => f.h === title);
  expect(under.length, `frames drawn under ${title}`).toBeGreaterThan(0);
  const worst = Math.max(...under.map((f) => f.img));
  expect(worst, `${title}: most avatars in one frame (its roster has ${max})`).toBeLessThanOrEqual(max);
}

async function delayCommunity(page: Page, proposal: string, ms: number) {
  await page.route(new RegExp(`/api/community\\?proposal=${proposal}(&|$)`), async (route) => {
    await new Promise((r) => setTimeout(r, ms));
    await route.continue();
  });
}

for (const vp of [
  { name: "desktop", width: 1280, height: 800 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test.describe(`galaxy switch ownership (${vp.name})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("large BIP110 cloud -> populated BIP448 (delayed, first-visit intro): no BIP110 frame, no stale hit target", async ({ page }) => {
      test.setTimeout(120_000);
      await instrument(page);
      await page.goto("/bip/110");
      await expect(header(page)).toHaveText("BIP110", { timeout: 30_000 });
      const sourceCount = await rosterCount(page, "bip110");
      const destCount = await rosterCount(page, "bip448");
      expect(sourceCount, "source cloud is much larger than the destination").toBeGreaterThan(destCount + 20);
      await page.waitForTimeout(1500);
      const oldRects = await page.evaluate(() => (window as unknown as { __lastRects: Record<string, Rect[]> }).__lastRects["BIP110"] || []);
      expect(oldRects.length).toBeGreaterThan(20);
      // Select a BIP110 account so a card is showing when we leave.
      const pickOld = oldRects.find((r) => r.w > 18)!;
      await page.mouse.click(pickOld.x + pickOld.w / 2, pickOld.y + pickOld.w / 2);
      await expect(page.locator(".selectedUserCard__handle")).toBeVisible();
      const oldCard = (await page.locator(".selectedUserCard__handle").textContent())!.trim();
      const sourceOp = Math.max(...(await presented(page)).filter((p) => p.h === "BIP110").slice(-5).map((p) => p.op));
      const sourcePortraits = portraitsUnder(await frames(page), "BIP110");
      expect(sourcePortraits.size, "source cloud has distinct portraits").toBeGreaterThan(20);
      await delayCommunity(page, "bip448", 1200);
      await resetFrames(page);
      await resetPresented(page);
      await switchQuestion(page, "/bip/448");
      await expect(header(page)).toHaveText("BIP448", { timeout: 20_000 });
      await expect(introHeading(page)).toBeVisible({ timeout: 20_000 }); // destination intro still plays
      await expect(introHeading(page)).toHaveCount(0, { timeout: 20_000 });
      expectNoForeignFrames(await frames(page), "BIP448", destCount);
      expectNoForeignPortraits(await frames(page), "BIP448", sourcePortraits);
      // What was actually presented (independent of draw calls).
      const pres = (await presented(page)).filter((p) => p.h === "BIP448" && p.op >= 0);
      expect(pres.length).toBeGreaterThan(10);
      const settledOp = Math.max(...pres.slice(-10).map((p) => p.op));
      // The source cloud covers clearly more than the destination (so this can
      // discriminate); every presented frame must be nearer the destination's own
      // coverage than the source's — a frame showing the old cloud cannot pass.
      expect(sourceOp, "source coverage clearly exceeds the destination's").toBeGreaterThan(settledOp + 20);
      const midpoint = settledOp + (sourceOp - settledOp) / 2;
      expect(Math.max(...pres.map((p) => p.op)), `presented coverage under BIP448 (settled ${settledOp}, source ${sourceOp})`).toBeLessThan(midpoint);
      expect(pres.filter((p) => p.card === oldCard), "outgoing selected card never shown under BIP448").toEqual([]);
      // Where a BIP110-only avatar used to be (and no BIP448 avatar is), nothing is clickable.
      const newRects = await page.evaluate(() => (window as unknown as { __lastRects: Record<string, Rect[]> }).__lastRects["BIP448"] || []);
      const free = oldRects.find(
        (o) => !newRects.some((n) => Math.abs(n.x + n.w / 2 - (o.x + o.w / 2)) < n.w / 2 + o.w && Math.abs(n.y + n.w / 2 - (o.y + o.w / 2)) < n.w / 2 + o.w)
      )!;
      expect(free).toBeTruthy();
      await page.mouse.click(free.x + free.w / 2, free.y + free.w / 2);
      await page.waitForTimeout(400);
      await expect(page.locator(".selectedUserCard")).toHaveCount(0);
    });
  });
}

test.describe("galaxy switch ownership (desktop)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("sequential first-visit intros: the destination's frozen background is exactly its own frame", async ({ page }) => {
    test.setTimeout(120_000);
    await instrument(page);
    const captures = () => page.evaluate(() => (window as unknown as { __snapStale: number[] }).__snapStale.length);
    await page.goto("/bip/460");
    await expect(header(page)).toHaveText("BIP460", { timeout: 30_000 });
    // Source intro reaches its frozen phase (populates the reusable snapshot).
    // Wait for the capture itself, not just a heading: on a slow runner the first
    // intro is legitimately interrupted when the header settles and the canvas
    // resizes (roster rebuild), then a fresh intro starts and completes. A
    // heading that shows and goes away is therefore not proof of a capture.
    await expect.poll(captures, { timeout: 30_000, message: "source intro captured its snapshot" }).toBeGreaterThan(0);
    await expect(introHeading(page)).toHaveCount(0, { timeout: 20_000 });
    const firstCaptures = await captures();
    const destCount = await rosterCount(page, "bip448");
    await resetFrames(page);
    await switchQuestion(page, "/bip/448");
    await expect(header(page)).toHaveText("BIP448", { timeout: 20_000 });
    // Same causal precondition for the destination's own intro.
    await expect
      .poll(captures, { timeout: 30_000, message: "destination intro captured its snapshot" })
      .toBeGreaterThan(firstCaptures);
    await expect(introHeading(page)).toHaveCount(0, { timeout: 20_000 });
    const stale = await page.evaluate(() => (window as unknown as { __snapStale: number[] }).__snapStale);
    expect(stale.length, "destination intro captured its snapshot").toBeGreaterThan(firstCaptures);
    expect(stale.slice(firstCaptures), "snapshot pixels differing from the copied frame").toEqual(
      stale.slice(firstCaptures).map(() => 0)
    );
    expectNoForeignFrames(await frames(page), "BIP448", destCount);
  });

  test("BIP110 -> empty Coin freeze via the dropdown: nothing is drawn, the empty state is truthful", async ({ page }) => {
    test.setTimeout(90_000);
    await instrument(page);
    await page.goto("/bip/110");
    await expect(header(page)).toHaveText("BIP110", { timeout: 30_000 });
    expect(await rosterCount(page, "quantum-freeze")).toBe(0);
    await page.waitForTimeout(1200);
    const sourcePortraits = portraitsUnder(await frames(page), "BIP110");
    await delayCommunity(page, "quantum-freeze", 1000);
    await resetFrames(page);
    await page.locator(".galaxyHeaderNav__trigger").click();
    await page.getByRole("listbox", { name: "Proposals and questions" }).getByRole("option", { name: /Coin freeze/ }).click();
    await expect(header(page)).toHaveText("Coin freeze", { timeout: 20_000 });
    await expect(page.locator(".galaxyEmptyState")).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1000);
    const all = await frames(page);
    const under = all.filter((f) => f.h === "Coin freeze");
    expect(Math.max(0, ...under.map((f) => f.img)), "no avatar under the empty question").toBe(0);
    expect(all.filter((f) => f.h !== "Coin freeze" && f.h !== "BIP110" && f.h !== "-").length).toBe(0);
    expectNoForeignPortraits(all, "Coin freeze", sourcePortraits);
    const pres = (await presented(page)).filter((p) => p.h === "Coin freeze" && p.op >= 0);
    expect(Math.max(0, ...pres.map((p) => p.op)), "no opaque avatar pixels presented under the empty question").toBe(0);
  });

  test("rapid A -> B -> C -> A with late, out-of-order responses ends on A's own cloud only", async ({ page }) => {
    test.setTimeout(120_000);
    await instrument(page);
    await page.goto("/bip/110");
    await expect(header(page)).toHaveText("BIP110", { timeout: 30_000 });
    const counts = {
      BIP110: await rosterCount(page, "bip110"),
      BIP460: await rosterCount(page, "bip460"),
      BIP448: await rosterCount(page, "bip448"),
    };
    await page.waitForTimeout(1200);
    const sourcePortraits = portraitsUnder(await frames(page), "BIP110");
    await delayCommunity(page, "bip460", 2500); // B answers last, long after we left
    await delayCommunity(page, "bip448", 600);
    await resetFrames(page);
    await switchQuestion(page, "/bip/460");
    await page.waitForTimeout(150);
    await switchQuestion(page, "/bip/448");
    await page.waitForTimeout(150);
    await switchQuestion(page, "/bip/110");
    await expect(header(page)).toHaveText("BIP110", { timeout: 20_000 });
    await page.waitForTimeout(3500); // B's late response has arrived and must be ignored
    const all = await frames(page);
    for (const [title, max] of Object.entries(counts)) {
      const under = all.filter((f) => f.h === title);
      if (under.length) expect(Math.max(...under.map((f) => f.img)), `${title} frames`).toBeLessThanOrEqual(max);
    }
    expectNoForeignPortraits(all, "BIP460", sourcePortraits);
    expectNoForeignPortraits(all, "BIP448", sourcePortraits);
    const last = all.filter((f) => f.h === "BIP110").at(-1)!;
    expect(last.img, "A shows its own full cloud again").toBeGreaterThan(counts.BIP448 + 20);
    await expect(header(page)).toHaveText("BIP110");
  });

  test("failed destination load shows a truthful error, and Retry shows only the destination", async ({ page }) => {
    test.setTimeout(90_000);
    await instrument(page);
    await page.goto("/bip/110");
    await expect(header(page)).toHaveText("BIP110", { timeout: 30_000 });
    const destCount = await rosterCount(page, "bip448");
    await page.waitForTimeout(1200);
    const sourcePortraits = portraitsUnder(await frames(page), "BIP110");
    let fail = true;
    await page.route(/\/api\/community\?proposal=bip448(&|$)/, (route) =>
      fail ? route.fulfill({ status: 500, json: { error: "internal" } }) : route.continue()
    );
    await resetFrames(page);
    await switchQuestion(page, "/bip/448");
    await expect(page.getByRole("alert")).toContainText("having trouble loading", { timeout: 20_000 });
    const whileFailed = await frames(page);
    // The page shell (and so the canvas) stays mounted across a switch, so the
    // canvas may be CLEARED under the new header; nothing may be PAINTED there —
    // no avatar, glow, badge, caption or halo (every paint call is counted).
    expect(
      whileFailed.filter((f) => f.h === "BIP448" && (f.img > 0 || f.paint > 0)),
      "nothing painted under BIP448 while it failed"
    ).toEqual([]);
    expect(whileFailed.filter((f) => f.h !== "BIP110" && f.img > 0).length, "no avatars under any other header").toBe(0);
    fail = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(header(page)).toHaveText("BIP448", { timeout: 20_000 });
    await page.waitForTimeout(1500);
    expectNoForeignFrames(await frames(page), "BIP448", destCount);
    expectNoForeignPortraits(await frames(page), "BIP448", sourcePortraits);
  });
});
