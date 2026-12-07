/**
 * Reviewed navigation / UX improvements (contributor PRs #2 and #3, adapted):
 * shell kept across question switches, destination-scoped loading/error,
 * navigation intents cancel in-flight travel, latest pick wins, roster prefetch,
 * header menus/search/Escape ownership, background view reset, footer clear of
 * the bottom bar, and no background galaxy shortcuts.
 * Real API + built dist + disposable Postgres. Test-owned uxr_* accounts.
 */
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, newContextWithClientIp, test } from "./fixtures";
import { e2eHandleForUser, mockOAuthLogin, skipNewStancesIntro } from "./helpers";

const dbUrl = () =>
  String(process.env.E2E_DATABASE_URL || process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "");
type Stance = "against" | "neutral" | "approve";
type Seed = { h: string; p: string; f: number; st: Stance };
const STANCES: Stance[] = ["against", "neutral", "approve"];
const SEEDS: Seed[] = [
  ...Array.from({ length: 18 }, (_, i): Seed => ({ h: `uxr_a${i}`, p: "bip448", f: 900 + i * 2500, st: STANCES[i % 3]! })),
  ...Array.from({ length: 18 }, (_, i): Seed => ({ h: `uxr_b${i}`, p: "bip460", f: 700 + i * 2300, st: STANCES[i % 3]! })),
  ...Array.from({ length: 12 }, (_, i): Seed => ({ h: `uxr_c${i}`, p: "bip54", f: 500 + i * 1900, st: STANCES[i % 3]! })),
];
let pool: pg.Pool;

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(process.env.E2E_REAL_BACKEND !== "1", "Requires disposable Postgres");
  // Tests tagged [intro] need the first-visit new-stances intro to run.
  if (!testInfo.title.includes("[intro]")) await skipNewStancesIntro(page);
});

test.beforeAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  pool = new pg.Pool({ connectionString: dbUrl(), max: 2 });
  for (const [i, s] of SEEDS.entries()) {
    const xid = `886100000000${String(i).padStart(4, "0")}`;
    await pool.query(
      `INSERT INTO community_users (x_user_id, handle, name, followers_count) VALUES ($1, $2, $2, $3) ON CONFLICT DO NOTHING`,
      [xid, s.h, s.f]
    );
    await pool.query(
      `INSERT INTO user_proposal_stances (x_user_id, proposal_id, stance) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [xid, s.p, s.st]
    );
    await pool.query(
      `INSERT INTO user_proposal_stance_history (x_user_id, proposal_id, previous_stance, new_stance, changed_by) VALUES ($1, $2, NULL, $3, 'user')`,
      [xid, s.p, s.st]
    );
  }
});

test.afterAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  const own = `SELECT x_user_id FROM community_users WHERE handle LIKE 'uxr\\_%'`;
  await pool.query(`DELETE FROM user_proposal_stance_history WHERE x_user_id IN (${own})`);
  await pool.query(`DELETE FROM user_proposal_stances WHERE x_user_id IN (${own})`);
  await pool.query(`DELETE FROM community_users WHERE handle LIKE 'uxr\\_%'`);
  await pool.end();
});

type Frame = { h: string; img: number };
type Rect = { x: number; y: number; w: number };

/** Per-frame header + image count, last avatar rects and the canvas camera. */
async function instrument(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __frames: Frame[];
      __cur: { h: string; img: number; rects: Rect[] } | null;
      __rects: Rect[];
      __cam: number[] | null;
    };
    w.__frames = [];
    w.__cur = null;
    w.__rects = [];
    w.__cam = null;
    const isMain = (c: HTMLCanvasElement) => c.isConnected && c.style.touchAction === "none";
    const header = () => document.querySelector(".galaxyHeaderNav__current")?.textContent?.trim() || "-";
    const proto = CanvasRenderingContext2D.prototype;
    const clear = proto.clearRect;
    const draw = proto.drawImage as unknown as (this: CanvasRenderingContext2D, ...a: unknown[]) => void;
    proto.clearRect = function (...a: Parameters<typeof clear>) {
      if (isMain(this.canvas) && a[0] === 0 && a[1] === 0) {
        if (w.__cur) {
          w.__frames.push({ h: w.__cur.h, img: w.__cur.img });
          if (w.__cur.rects.length) w.__rects = w.__cur.rects;
        }
        w.__cur = { h: header(), img: 0, rects: [] };
      }
      return clear.apply(this, a);
    };
    proto.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      if (isMain(this.canvas) && w.__cur && a[0] instanceof HTMLImageElement && a.length === 5) {
        const t = this.getTransform();
        const r = this.canvas.getBoundingClientRect();
        const dpr = this.canvas.width / r.width;
        const v = a as [unknown, number, number, number, number];
        w.__cur.img += 1;
        w.__cur.rects.push({ x: r.left + (v[1] * t.a + t.e) / dpr, y: r.top + (v[2] * t.d + t.f) / dpr, w: (v[3] * t.a) / dpr });
        w.__cam = [t.a, t.e, t.f];
      }
      return draw.apply(this, a);
    };
  });
}

const frames = (page: Page) => page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames.slice());
const resetFrames = (page: Page) => page.evaluate(() => ((window as unknown as { __frames: Frame[] }).__frames = []));
const lastRects = (page: Page) => page.evaluate(() => (window as unknown as { __rects: Rect[] }).__rects.slice());
const camera = (page: Page) => page.evaluate(() => (window as unknown as { __cam: number[] | null }).__cam);
const header = (page: Page) => page.locator(".galaxyHeaderNav__current");
const trigger = (page: Page) => page.locator(".galaxyHeaderNav__trigger");

async function settled(page: Page) {
  let prev = "";
  await expect
    .poll(
      async () => {
        const sig = JSON.stringify((await lastRects(page)).map((r) => [Math.round(r.x), Math.round(r.y), Math.round(r.w)]));
        const same = sig === prev && sig.length > 10;
        prev = sig;
        return same;
      },
      { timeout: 30_000, intervals: [300] }
    )
    .toBe(true);
  return lastRects(page);
}

/**
 * The destination's OWN roster is on screen — independent of fixtures other
 * specs may have left on the same question: the accessible avatar list matches
 * the live /api/community roster exactly (handle identity), includes every
 * account this spec seeded there, contains none of the source question's seeds,
 * and the canvas draws exactly that many avatars.
 */
async function expectOwnRoster(page: Page, proposal: string, title: string, ownPrefix: string, sourcePrefix: string) {
  const apiHandles = await page.evaluate(async (p) => {
    const r = await fetch(`/api/community?proposal=${p}`);
    const j = await r.json();
    return ((Array.isArray(j) ? j : j.accounts) as Array<{ handle: string }>).map((a) => String(a.handle).toLowerCase()).sort();
  }, proposal);
  const ownSeeded = SEEDS.filter((s) => s.p === proposal && s.h.startsWith(ownPrefix)).map((s) => s.h);
  expect(ownSeeded.length).toBeGreaterThan(0);
  for (const h of ownSeeded) expect(apiHandles, `${h} is in the live ${title} roster`).toContain(h);
  const listbox = page.getByRole("listbox", { name: `Avatars in ${title}` });
  await expect
    .poll(async () => (await listbox.getByRole("option").allTextContents()).map((t) => t.split(",")[0]!.replace(/^@/, "").trim().toLowerCase()).sort(), {
      timeout: 20_000,
    })
    .toEqual(apiHandles);
  expect(apiHandles.filter((h) => h.startsWith(sourcePrefix)), "no source-question account").toEqual([]);
  const rects = await settled(page);
  expect(rects.length, `the canvas draws exactly the live ${title} roster`).toBe(apiHandles.length);
}

async function pickFromDropdown(page: Page, title: string | RegExp) {
  await trigger(page).click();
  const options = page.getByRole("listbox", { name: "Proposals and questions" }).getByRole("option");
  await options.filter({ hasText: title }).first().click();
}

async function openGalaxy(page: Page, path: string, title: string) {
  await page.goto(path);
  await expect(header(page)).toHaveText(title, { timeout: 30_000 });
}

async function popTo(page: Page, path: string) {
  await page.evaluate((p) => {
    history.pushState({}, "", p);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

test.describe("shell kept across question switches (desktop)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the header stays mounted during a slow switch; loading is in-shell; no source avatar under the new title", async ({ page }) => {
    await instrument(page);
    await openGalaxy(page, "/bip/460", "BIP460");
    await settled(page);
    // Hold the destination's roster until the test releases it.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route(/\/api\/community\?proposal=bip448/, async (route) => {
      await held;
      return route.fallback();
    });
    await resetFrames(page);
    await pickFromDropdown(page, "BIP448");
    await expect(header(page)).toHaveText("BIP448", { timeout: 10_000 });
    // Shell is still there while the destination loads.
    await expect(trigger(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Options" })).toBeVisible();
    await expect(page.getByTestId("galaxy-loading")).toBeVisible();
    await expect(page.locator(".selectedUserCard")).toHaveCount(0);
    await page.waitForTimeout(600);
    // While the response is still held, BIP448 has no data of its own: any avatar
    // painted under its title could only be the source question's.
    const whileHeld = await frames(page);
    expect(whileHeld.some((f) => f.h === "BIP448"), "frames were recorded under BIP448").toBe(true);
    expect(whileHeld.filter((f) => f.h === "BIP448" && f.img > 0), "no avatar painted under BIP448 while loading").toEqual([]);
    release();
    await expect(page.getByTestId("galaxy-loading")).toHaveCount(0, { timeout: 20_000 });
    await expectOwnRoster(page, "bip448", "BIP448", "uxr_a", "uxr_b");
    // Never a frame with avatars under any title other than source/destination.
    expect((await frames(page)).filter((f) => f.img > 0 && f.h !== "BIP460" && f.h !== "BIP448")).toEqual([]);
  });

  test("a failed destination shows an in-shell alert; the dropdown still works; Retry recovers", async ({ page }) => {
    await instrument(page);
    await openGalaxy(page, "/bip/460", "BIP460");
    await settled(page);
    let fail = true;
    await page.route(/\/api\/community\?proposal=bip448/, (route) =>
      fail ? route.fulfill({ status: 503, json: { error: "unavailable" } }) : route.fallback()
    );
    await resetFrames(page);
    await pickFromDropdown(page, "BIP448");
    const alert = page.getByRole("alert").filter({ hasText: "having trouble loading" });
    await expect(alert).toBeVisible({ timeout: 20_000 });
    await expect(header(page)).toHaveText("BIP448");
    expect((await frames(page)).filter((f) => f.h === "BIP448" && f.img > 0)).toEqual([]);
    // The rest of the app is still usable: go elsewhere, the alert does not follow.
    await pickFromDropdown(page, "BIP54");
    await expect(header(page)).toHaveText("BIP54", { timeout: 20_000 });
    await expect(alert).toHaveCount(0);
    await settled(page);
    // Back to the failing question, then Retry once it recovers.
    await pickFromDropdown(page, "BIP448");
    await expect(alert).toBeVisible({ timeout: 20_000 });
    fail = false;
    await alert.getByRole("button", { name: "Retry" }).click();
    await expect(alert).toHaveCount(0, { timeout: 20_000 });
    await settled(page);
  });
});

/** Every animation frame: what is actually presented (DOM), keyed by header. */
async function samplePresented(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __presented: Array<Record<string, unknown>> };
    w.__presented = [];
    const visible = (el: Element | null) => {
      if (!el) return false;
      const s = getComputedStyle(el as HTMLElement);
      return s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0.01;
    };
    const sample = () => {
      const tip = document.querySelector("[data-hover-tooltip]");
      w.__presented.push({
        h: document.querySelector(".galaxyHeaderNav__current")?.textContent?.trim() || "-",
        flights: document.querySelectorAll(".newStancesFlightLayer > *").length,
        panel: visible(document.querySelector(".newStancesPanel")),
        heading: visible(document.querySelector(".newStancesHeading")),
        card: document.querySelector(".selectedUserCard__handle")?.textContent?.trim() || "",
        tooltip: Boolean(tip) && visible(tip),
      });
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

test.describe("source-owned overlays never survive a switch (desktop)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("[intro] switching during the new-stances intro: no flight, panel or heading under the new title", async ({ page }) => {
    await samplePresented(page);
    // The destination has no new stances of its own, so any intro overlay shown
    // under BIP448 can only be the source's.
    await page.route(/\/api\/stances\/new\?.*proposal=bip448/, (route) =>
      route.fulfill({ json: { generated_at: new Date().toISOString(), proposal_id: "bip448", items: [] } })
    );
    await page.goto("/bip/460");
    await expect(header(page)).toHaveText("BIP460", { timeout: 30_000 });
    await expect(page.locator(".newStancesHeading")).toBeVisible({ timeout: 20_000 });
    await popTo(page, "/bip/448");
    await expect(header(page)).toHaveText("BIP448", { timeout: 20_000 });
    await page.waitForTimeout(800);
    const all = await page.evaluate(() => (window as unknown as { __presented: Array<Record<string, unknown>> }).__presented);
    const under448 = all.filter((s) => s.h === "BIP448");
    expect(under448.length).toBeGreaterThan(5);
    const leaked = under448.filter((s) => s.flights || s.panel || s.heading);
    expect(leaked.slice(0, 3), "source intro overlays presented under BIP448").toEqual([]);
  });

  test("switching while an avatar is hovered: no tooltip or card under the new title", async ({ page }) => {
    await instrument(page);
    await samplePresented(page);
    await openGalaxy(page, "/bip/460", "BIP460");
    const r = (await settled(page)).filter((x) => x.w >= 10).sort((a, b) => b.w - a.w)[0]!;
    await page.mouse.move(r.x + r.w / 2, r.y + r.w / 2);
    await expect(page.locator("[data-hover-tooltip]"), "the tooltip is really shown before the switch").toBeVisible();
    await popTo(page, "/bip/448");
    await expect(header(page)).toHaveText("BIP448", { timeout: 20_000 });
    await page.waitForTimeout(500);
    const all = await page.evaluate(() => (window as unknown as { __presented: Array<Record<string, unknown>> }).__presented);
    const under448 = all.filter((s) => s.h === "BIP448");
    expect(under448.length).toBeGreaterThan(5);
    expect(under448.filter((s) => s.tooltip || s.card).slice(0, 3)).toEqual([]);
  });
});

test.describe("navigation intents cancel in-flight travel (desktop)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("back during a travel lands on the history entry; the cancelled travel pushes nothing", async ({ page }) => {
    await openGalaxy(page, "/bip/460", "BIP460");
    await pickFromDropdown(page, "BIP54");
    await expect(header(page)).toHaveText("BIP54", { timeout: 20_000 });
    await expect(page).toHaveURL(/\/bip\/54$/);
    const len = await page.evaluate(() => history.length);
    await pickFromDropdown(page, "BIP448"); // 700 ms travel; swap at ~45 %
    await page.goBack(); // before the swap: back to BIP460
    await expect(page).toHaveURL(/\/bip\/460$/, { timeout: 10_000 });
    await page.waitForTimeout(1200); // well past where the old travel would have swapped
    await expect(page).toHaveURL(/\/bip\/460$/);
    await expect(header(page)).toHaveText("BIP460");
    expect(await page.evaluate(() => history.length)).toBe(len);
  });

  test("Overview and an information page (back/forward) each win over a travel", async ({ page }) => {
    await openGalaxy(page, "/bip/460", "BIP460");
    await pickFromDropdown(page, "BIP448");
    await pickFromDropdown(page, "All proposals");
    await page.waitForTimeout(1200);
    await expect(page).toHaveURL(/\/overview$/);
    await expect(page.getByRole("region", { name: "Consensus Overview" })).toBeVisible();

    // A real, app-created information-page history entry: Statistics → Privacy,
    // then close it (the app resumes BIP460 and writes its route).
    await openGalaxy(page, "/bip/460", "BIP460");
    await page.getByRole("button", { name: /Statistics|Final Results/i }).first().click();
    await page.getByRole("button", { name: "Privacy", exact: true }).first().click();
    const privacy = page.getByRole("dialog", { name: "Privacy" });
    await expect(privacy).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await expect(privacy).toHaveCount(0);
    await expect(page).toHaveURL(/\/bip\/460$/);
    // Statistics stays open under Privacy by design: close it too.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const len = await page.evaluate(() => history.length);
    // Travel away, and go back onto the Privacy entry before the travel's swap.
    await pickFromDropdown(page, "BIP448");
    await page.goBack();
    await expect(privacy).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(1200); // past where the cancelled travel would have swapped
    await expect(page).toHaveURL(/\/privacy$/);
    expect(await page.evaluate(() => history.length), "the cancelled travel pushed nothing").toBe(len);
    await expect(header(page)).toHaveText("BIP460");
  });

  test("rapid picks resolve to the latest destination", async ({ page }) => {
    await instrument(page);
    await openGalaxy(page, "/bip/460", "BIP460");
    for (const t of ["BIP54", "BIP448", "BIP460", "BIP448"]) await pickFromDropdown(page, t);
    await expect(header(page)).toHaveText("BIP448", { timeout: 20_000 });
    await page.waitForTimeout(1200);
    await expect(header(page)).toHaveText("BIP448");
    await expect(page).toHaveURL(/\/bip\/448$/);
    await expectOwnRoster(page, "bip448", "BIP448", "uxr_a", "uxr_b");
  });

  test("after logout the next question still loads (session settles to signed out)", async ({ page }) => {
    await mockOAuthLogin(page, { e2eUser: "uxr_viewer", path: "/bip/460" });
    const handle = e2eHandleForUser("uxr_viewer");
    // A signed-in account without a stance gets the own-stance prompt: dismiss it (no write).
    const notNow = page.getByRole("button", { name: "Not now" });
    await notNow.first().click({ timeout: 10_000 }).catch(() => undefined);
    await expect(page.locator(".stanceChoiceOverlay")).toHaveCount(0, { timeout: 10_000 });
    await page.getByRole("button", { name: `Account menu for @${handle}` }).click({ timeout: 10_000 });
    await page.getByRole("menuitem", { name: /Log out/ }).click();
    await expect(page.getByRole("button", { name: /Login with/i })).toBeVisible({ timeout: 20_000 });
    await pickFromDropdown(page, "BIP448");
    await expect(header(page)).toHaveText("BIP448", { timeout: 20_000 });
    await expect(page.getByTestId("galaxy-loading")).toHaveCount(0, { timeout: 20_000 });
  });
});

test.describe("roster prefetch (desktop)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("hovering a dropdown option prefetches once; picking it makes no second request", async ({ page }) => {
    await openGalaxy(page, "/bip/460", "BIP460");
    const requests: string[] = [];
    page.on("request", (r) => {
      if (/\/api\/community\?proposal=bip448/.test(r.url())) requests.push(r.url());
    });
    await trigger(page).click();
    const option = page.getByRole("listbox", { name: "Proposals and questions" }).getByRole("option").filter({ hasText: "BIP448" });
    await option.hover();
    await expect.poll(() => requests.length, { timeout: 5_000 }).toBe(1);
    await option.click();
    await expect(header(page)).toHaveText("BIP448", { timeout: 20_000 });
    await page.waitForTimeout(800);
    expect(requests.length, "the prefetched roster was used").toBe(1);
  });

  test("a stalled prefetch never blocks the question: a fresh request loads it", async ({ page }) => {
    test.setTimeout(60_000);
    await instrument(page);
    await openGalaxy(page, "/bip/460", "BIP460");
    await settled(page);
    let seen = 0;
    await page.route(/\/api\/community\?proposal=bip448/, async (route) => {
      seen += 1;
      if (seen === 1) return; // the prefetch: never answered (hung)
      return route.fallback();
    });
    const option = page.getByRole("listbox", { name: "Proposals and questions" }).getByRole("option").filter({ hasText: "BIP448" });
    await trigger(page).click();
    await option.hover();
    await expect.poll(() => seen, { timeout: 5_000, message: "the prefetch request really started" }).toBe(1);
    await option.click();
    await expect(header(page)).toHaveText("BIP448", { timeout: 20_000 });
    // The hung prefetch times out (8 s) and a fresh request loads the roster.
    await expect.poll(() => seen, { timeout: 20_000, message: "a fresh request followed" }).toBeGreaterThanOrEqual(2);
    await expect
      .poll(async () => (await frames(page)).some((f) => f.h === "BIP448" && f.img > 0), { timeout: 20_000 })
      .toBe(true);
    // The destination roster is actually painted — its own accounts, exactly.
    await expectOwnRoster(page, "bip448", "BIP448", "uxr_a", "uxr_b");
  });
});

test.describe("no background galaxy shortcuts", () => {
  for (const vp of [
    { w: 320, h: 640 },
    { w: 390, h: 844 },
    { w: 430, h: 932 },
    { w: 844, h: 390 },
    { w: 1280, h: 800 },
    { w: 1920, h: 1080 },
  ]) {
    test(`${vp.w}×${vp.h}: none rendered or focusable; dropdown and Overview list every galaxy`, async ({ page }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await openGalaxy(page, "/topic/quantum-freeze", "Coin freeze");
      await expect(page.locator(".distantGalaxy, .distantGalaxies")).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^Travel to / })).toHaveCount(0);
      for (let i = 0; i < 25; i++) {
        await page.keyboard.press("Tab");
        const label = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") || "");
        expect(label.startsWith("Travel to"), `Tab stop ${i}`).toBe(false);
      }
      await trigger(page).click();
      const texts = await page
        .getByRole("listbox", { name: "Proposals and questions" })
        .getByRole("option")
        .evaluateAll((els) => els.map((e) => e.querySelector("strong")?.textContent));
      expect(texts).toEqual(["All proposals", "Coin freeze", "BIP110", "BIP54", "BIP448", "BIP460"]);
      await page.keyboard.press("Escape");
      if (vp.w === 1280) {
        await page.goto("/overview");
        const overview = page.getByRole("region", { name: "Consensus Overview" });
        await expect(overview).toBeVisible({ timeout: 30_000 });
        for (const t of ["BIP110", "BIP54", "BIP448", "BIP460"]) await expect(overview.getByText(t).first()).toBeVisible();
      }
    });
  }
});

test.describe("header menus, search and Escape ownership", () => {
  for (const vp of [
    { w: 320, h: 640 },
    { w: 390, h: 844 },
    { w: 430, h: 932 },
    { w: 844, h: 390 },
  ]) {
    test(`${vp.w}×${vp.h} signed in: the Options menu opens fully on screen and its controls take a normal click`, async ({ page }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await mockOAuthLogin(page, { e2eUser: `uxr_opts${vp.w}`, path: "/bip/460" });
      await expect(header(page)).toHaveText("BIP460", { timeout: 30_000 });
      // A signed-in account without a stance gets the own-stance prompt: dismiss it (no write).
      await page.getByRole("button", { name: "Not now" }).first().click({ timeout: 10_000 }).catch(() => undefined);
      await expect(page.locator(".stanceChoiceOverlay")).toHaveCount(0, { timeout: 10_000 });
      await page.getByRole("button", { name: "Options" }).click({ timeout: 10_000 });
      const box = page.getByRole("checkbox", { name: /^Equal avatar size/ });
      await expect(box).toBeInViewport({ ratio: 1 });
      const menu = (await box.locator("xpath=ancestor::div[1]").boundingBox())!;
      expect(menu.x).toBeGreaterThanOrEqual(0);
      expect(menu.x + menu.width).toBeLessThanOrEqual(vp.w);
      expect(menu.y + menu.height).toBeLessThanOrEqual(vp.h + 0.5);
      await box.click({ timeout: 10_000 });
      await expect(box).toBeChecked();
      await box.click({ timeout: 10_000 });
    });
  }

  test("Escape closes the owning menu first; only a free Escape deselects", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await instrument(page);
    await openGalaxy(page, "/bip/460", "BIP460");
    const rects = (await settled(page)).filter((r) => r.w >= 8).sort((a, b) => b.w - a.w);
    const r = rects[0]!;
    await page.mouse.click(r.x + r.w / 2, r.y + r.w / 2);
    const card = page.locator(".selectedUserCard");
    await expect(card).toBeVisible();
    const park = async () => page.mouse.move(5, 795);
    await park();

    // Options
    const options = page.getByRole("button", { name: "Options" });
    await options.click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("checkbox", { name: /^Equal avatar size/ })).toHaveCount(0);
    await expect(card).toBeVisible();
    await expect(options).toBeFocused();
    // Search: Escape in the field closes search, keeps the selection.
    await page.getByRole("button", { name: "Search @handle" }).click();
    await expect(page.getByRole("textbox", { name: "Search @handle" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("textbox", { name: "Search @handle" })).toHaveCount(0);
    await expect(card).toBeVisible();
    // Question dropdown.
    await trigger(page).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox", { name: "Proposals and questions" })).toHaveCount(0);
    await expect(card).toBeVisible();
    // Nothing else open: Escape deselects.
    await page.locator("body").focus();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
  });

  test("search: discoverable close control, no-results feedback, Enter picks a current result", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openGalaxy(page, "/bip/460", "BIP460");
    await page.getByRole("button", { name: "Search @handle" }).click();
    const input = page.getByRole("textbox", { name: "Search @handle" });
    await input.fill("zzzz_nobody");
    await expect(page.getByRole("status").filter({ hasText: "No matching @handle in BIP460" })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.locator(".selectedUserCard")).toHaveCount(0);
    await input.fill("uxr_b1");
    // Enter picks exactly the FIRST currently listed result (several handles match).
    const listed = page.locator(".appHeader__searchDropdown button");
    await expect(listed.first()).toBeVisible();
    const first = ((await listed.first().textContent()) || "").trim();
    expect(first).toMatch(/^@uxr_b1/);
    await page.keyboard.press("Enter");
    await expect(page.locator(".selectedUserCard__handle")).toHaveText(first);
    await expect(input).toHaveCount(0);
    // The toggle is the close control while open.
    await page.getByRole("button", { name: "Search @handle" }).click();
    await page.getByRole("button", { name: "Close search" }).click();
    await expect(page.getByRole("textbox", { name: "Search @handle" })).toHaveCount(0);
  });

  test("touch: a tap on the canvas closes the Options menu", async ({ browser, testClientIp }) => {
    const context = await newContextWithClientIp(browser, testClientIp, {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await skipNewStancesIntro(page);
    await openGalaxy(page, "/bip/460", "BIP460");
    await page.getByRole("button", { name: "Options" }).tap();
    await expect(page.getByRole("checkbox", { name: /^Equal avatar size/ })).toBeVisible();
    const c = (await page.locator("canvas[style*='touch-action: none']").first().boundingBox())!;
    await page.touchscreen.tap(c.x + 10, c.y + c.height - 10);
    await expect(page.getByRole("checkbox", { name: /^Equal avatar size/ })).toHaveCount(0);
    await context.close();
  });
});

test.describe("view reset on empty background", () => {
  async function zoomAndPan(page: Page) {
    const c = (await page.locator("canvas[style*='touch-action: none']").first().boundingBox())!;
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -120);
    await page.mouse.move(c.x + 20, c.y + c.height - 20);
    await page.mouse.down();
    await page.mouse.move(c.x + 120, c.y + c.height - 60, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    return c;
  }

  test("double-click on background returns to the default view; on an avatar it does not", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await instrument(page);
    await openGalaxy(page, "/bip/460", "BIP460");
    await settled(page);
    const home = await camera(page);
    const c = await zoomAndPan(page);
    const moved = await camera(page);
    expect(moved).not.toEqual(home);
    // On an avatar: no reset.
    const r = (await lastRects(page)).filter((x) => x.w >= 10)[0]!;
    await page.mouse.dblclick(r.x + r.w / 2, r.y + r.w / 2);
    await page.waitForTimeout(600);
    expect(await camera(page)).toEqual(moved);
    // On empty background: eases back to exactly the default.
    await page.keyboard.press("Escape");
    await page.mouse.dblclick(c.x + 6, c.y + c.height - 6);
    await expect.poll(async () => JSON.stringify(await camera(page)), { timeout: 5_000 }).toBe(JSON.stringify(home));
  });

  test("touch double tap on background resets; an information page opened mid-reset stops it", async ({ browser, testClientIp }) => {
    const context = await newContextWithClientIp(browser, testClientIp, {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await skipNewStancesIntro(page);
    await instrument(page);
    await openGalaxy(page, "/bip/460", "BIP460");
    await settled(page);
    const home = await camera(page);
    const c = (await page.locator("canvas[style*='touch-action: none']").first().boundingBox())!;
    const cdp = await context.newCDPSession(page);
    const pinch = async () => {
      const send = (type: string, pts: Array<[number, number]>) =>
        cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) } as never);
      const cx = c.x + c.width / 2;
      const cy = c.y + c.height / 2;
      await send("touchStart", [[cx - 30, cy], [cx + 30, cy]]);
      for (let i = 1; i <= 10; i++) await send("touchMove", [[cx - 30 - i * 8, cy], [cx + 30 + i * 8, cy]]);
      await send("touchEnd", []);
      await page.waitForTimeout(300);
    };
    await pinch();
    expect(await camera(page)).not.toEqual(home);
    const bx = c.x + 8;
    const by = c.y + c.height - 8;
    await page.touchscreen.tap(bx, by);
    await page.waitForTimeout(80);
    await page.touchscreen.tap(bx, by);
    await expect.poll(async () => JSON.stringify(await camera(page)), { timeout: 5_000 }).toBe(JSON.stringify(home));

    // Mid-reset navigation intent: an information page opens; the reset stops.
    await pinch();
    await page.touchscreen.tap(bx, by);
    await page.waitForTimeout(80);
    await page.touchscreen.tap(bx, by);
    await page.waitForTimeout(60);
    await popTo(page, "/privacy");
    await expect(page.getByRole("dialog", { name: "Privacy" })).toBeVisible({ timeout: 10_000 });
    const atOpen = await camera(page);
    await page.waitForTimeout(600);
    expect(await camera(page), "no reset frame after the information page opened").toEqual(atOpen);
    await context.close();
  });

  test("reduced motion: the reset is a single jump", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await instrument(page);
    await openGalaxy(page, "/bip/460", "BIP460");
    await settled(page);
    const home = await camera(page);
    const c = await zoomAndPan(page);
    await page.mouse.dblclick(c.x + 6, c.y + c.height - 6);
    await page.waitForTimeout(60);
    expect(await camera(page)).toEqual(home);
  });
});

test.describe("footer disclaimer clear of the bottom controls", () => {
  for (const vp of [
    { w: 320, h: 640 },
    { w: 390, h: 844 },
    { w: 844, h: 390 },
    { w: 1280, h: 800 },
  ]) {
    test(`${vp.w}×${vp.h}: no overlap with Statistics/Donate`, async ({ page }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await openGalaxy(page, "/bip/460", "BIP460");
      // ≤720 px: the explanation is behind the circled-i button (its own spec);
      // the button itself must stay clear of the bar.
      const note =
        vp.w <= 720
          ? (await page.getByRole("button", { name: "About these positions" }).boundingBox())!
          : (await page.locator(".footerNote").boundingBox())!;
      const bar = (await page.locator('button:has-text("Donate")').locator("xpath=..").boundingBox())!;
      const overlapX = Math.min(note.x + note.width, bar.x + bar.width) - Math.max(note.x, bar.x);
      const overlapY = Math.min(note.y + note.height, bar.y + bar.height) - Math.max(note.y, bar.y);
      expect(overlapX <= 0 || overlapY <= 0, JSON.stringify({ note, bar })).toBe(true);
      expect(note.x + note.width).toBeLessThanOrEqual(vp.w);
    });
  }
});
