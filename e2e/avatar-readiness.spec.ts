/**
 * Avatar readiness on a phone-sized touch viewport, with NO user input:
 * - late, out-of-order portraits (0.2–6 s) are painted as soon as they load,
 *   including while a new-stances intro runs and after it ends;
 * - after switching away mid-load and back, every portrait (now cached) is
 *   painted without input, and late source loads never paint under the other
 *   question;
 * - a portrait whose first request fails, followed by a layout rebuild inside
 *   the failure window (mobile URL-bar resize), shows the existing `_missing`
 *   placeholder — never an indefinitely blank box (reproduced before the fix:
 *   151 nodes, 141 images painted, 10 blank boxes after idle and after a tap).
 * Uses the shared page fixture (failure diagnostics apply). Real API + built dist
 * + disposable Postgres; the BIP448 roster is a controlled route of real seed
 * portraits (unique paths).
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { skipNewStancesIntro } from "./helpers";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(process.env.E2E_REAL_BACKEND !== "1", "Requires disposable Postgres");
  if (!testInfo.title.includes("[intro]")) await skipNewStancesIntro(page);
  await probe(page);
});

/** Header + image paths of the most recent complete main-canvas frame. */
async function probe(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __last: { h: string; srcs: string[] }; __foreign: string[] };
    w.__last = { h: "", srcs: [] };
    w.__foreign = [];
    let cur: { h: string; srcs: string[] } | null = null;
    const isMain = (c: HTMLCanvasElement) => c.isConnected && c.style.touchAction === "none";
    const header = () => document.querySelector(".galaxyHeaderNav__current")?.textContent?.trim() || "-";
    const P = CanvasRenderingContext2D.prototype;
    const clear = P.clearRect;
    const draw = P.drawImage as unknown as (this: CanvasRenderingContext2D, ...a: unknown[]) => void;
    P.clearRect = function (...a: Parameters<typeof clear>) {
      if (isMain(this.canvas) && a[0] === 0 && a[1] === 0) {
        if (cur && cur.srcs.length) w.__last = cur;
        cur = { h: header(), srcs: [] };
      }
      return clear.apply(this, a);
    };
    (P as unknown as { drawImage: unknown }).drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      if (cur && isMain(this.canvas) && a[0] instanceof HTMLImageElement && a.length === 5) {
        const p = new URL(a[0].src).pathname;
        cur.srcs.push(p);
        // Controlled BIP448 portraits ever painted under another title.
        if (cur.h !== "BIP448" && p.startsWith("/avatars/") && (window as unknown as { __roster?: Set<string> }).__roster?.has(p)) {
          w.__foreign.push(`${cur.h}:${p}`);
        }
      }
      return draw.apply(this, a);
    };
  });
}
const last = (page: Page) => page.evaluate(() => (window as unknown as { __last: { h: string; srcs: string[] } }).__last);
const foreign = (page: Page) => page.evaluate(() => (window as unknown as { __foreign: string[] }).__foreign.slice());

type Account = { x_user_id: string; handle: string; avatar_path: string };

async function controlledRoster(page: Page, count = 120) {
  const res = await page.request.get("/api/community?proposal=bip110");
  const seeds = (await res.json()) as Array<{ avatar_path?: string }>;
  const paths = [...new Set(seeds.map((s) => String(s.avatar_path || "").trim()).filter(Boolean))].sort().slice(0, count);
  expect(paths.length, "enough distinct seed portraits").toBeGreaterThanOrEqual(100);
  const accounts = paths.map((p, i) => ({
    x_user_id: `88980000000${String(i).padStart(5, "0")}`,
    handle: `avr_${i}`,
    name: `avr ${i}`,
    followers_count: Math.round(50 + 900_000 * (((i * 7919) % paths.length) / paths.length) ** 5),
    stance: i % 7 === 0 ? "approve" : "against",
    avatar_path: p,
    stance_explanation: null,
  }));
  await page.route(/\/api\/community\?proposal=bip448(&|$)/, (r) => r.fulfill({ json: accounts }));
  const unique = [...new Set(paths.map((p) => p.split("?")[0]!))];
  await page.addInitScript((list) => {
    (window as unknown as { __roster: Set<string> }).__roster = new Set(list);
  }, unique);
  return { accounts: accounts as Account[], unique };
}

/** Completed responses for the controlled BIP448 portraits only. */
function trackAvatarResponses(page: Page, only?: readonly string[]) {
  const done = new Set<string>();
  const allowed = only ? new Set(only) : null;
  page.on("requestfinished", (r) => {
    const p = new URL(r.url()).pathname;
    if (!p.startsWith("/avatars/") || p.includes("_missing")) return;
    if (allowed && !allowed.has(p)) return;
    done.add(p);
  });
  return done;
}

async function delayAvatars(page: Page, minMs: number, spreadMs: number) {
  let seq = 0;
  await page.route(/\/avatars\/(?!_missing)/, async (r) => {
    await new Promise((x) => setTimeout(x, minMs + ((seq++ * 7919) % spreadMs)));
    await r.fallback();
  });
}

async function expectAllLoadedPainted(page: Page, done: Set<string>, label: string) {
  await expect
    .poll(
      async () => {
        const f = await last(page);
        if (f.h !== "BIP448") return -1;
        const drawn = new Set(f.srcs);
        return [...done].filter((p) => !drawn.has(p)).length;
      },
      { timeout: 6_000, message: `${label}: loaded portraits not painted while idle` }
    )
    .toBe(0);
}

test("late, out-of-order portraits are painted while idle (no input)", async ({ page }) => {
  test.setTimeout(120_000);
  const { unique } = await controlledRoster(page);
  await delayAvatars(page, 200, 5800);
  const done = trackAvatarResponses(page);
  await page.goto("/bip/448");
  await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("BIP448", { timeout: 30_000 });
  await expect.poll(() => done.size, { timeout: 60_000 }).toBe(unique.length);
  await expectAllLoadedPainted(page, done, "delayed success");
});

test("[intro] portraits that load during the new-stances intro are painted after it, with no input", async ({ page }) => {
  test.setTimeout(120_000);
  const { accounts, unique } = await controlledRoster(page);
  // Three controlled arrivals so a real intro runs on BIP448.
  const items = accounts.slice(0, 3).map((a, i) => ({
    eventId: 900_000_000 + i,
    xUserId: a.x_user_id,
    handle: a.handle,
    displayName: a.handle,
    stance: "against",
    createdAt: new Date(Date.now() - i * 1000).toISOString(),
    avatarPath: a.avatar_path,
    hasAvatarBlob: false,
  }));
  await page.route(/\/api\/stances\/new\?.*proposal=bip448/, (r) =>
    r.fulfill({ json: { generated_at: new Date().toISOString(), proposal_id: "bip448", items } })
  );
  await delayAvatars(page, 500, 6000);
  const done = trackAvatarResponses(page);
  await page.goto("/bip/448");
  await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("BIP448", { timeout: 30_000 });
  await expect(page.locator(".newStancesHeading")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".newStancesHeading")).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => done.size, { timeout: 60_000 }).toBe(unique.length);
  await expectAllLoadedPainted(page, done, "after intro");
});

test("switching away mid-load and back: cached portraits are painted, none under the other question", async ({ page }) => {
  test.setTimeout(120_000);
  const { unique } = await controlledRoster(page);
  // The other question is EMPTY here (disjoint: no portrait of its own), so any
  // controlled portrait painted under it would be a stale source callback.
  await page.route(/\/api\/community\?proposal=quantum-freeze(&|$)/, (r) => r.fulfill({ json: [] }));
  await delayAvatars(page, 300, 4000);
  const done = trackAvatarResponses(page, unique);
  await page.goto("/bip/448");
  await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("BIP448", { timeout: 30_000 });
  await expect.poll(() => done.size, { timeout: 20_000 }).toBeGreaterThan(5);
  expect(done.size, "most portraits still in flight when leaving").toBeLessThan(unique.length);
  // Leave while most portraits are still in flight; they finish under Coin freeze.
  await page.locator(".galaxyHeaderNav__trigger").click();
  await page.getByRole("listbox", { name: "Proposals and questions" }).getByRole("option").filter({ hasText: "Coin freeze" }).click();
  await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("Coin freeze", { timeout: 20_000 });
  await expect.poll(() => done.size, { timeout: 60_000 }).toBe(unique.length);
  await page.waitForTimeout(500);
  expect(await foreign(page), "no BIP448 portrait painted under another question").toEqual([]);
  // Back: every portrait is cached now and painted without input.
  await page.locator(".galaxyHeaderNav__trigger").click();
  await page.getByRole("listbox", { name: "Proposals and questions" }).getByRole("option").filter({ hasText: "BIP448" }).click();
  await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("BIP448", { timeout: 20_000 });
  await expectAllLoadedPainted(page, done, "cached on return");
});

test("a failed portrait shows the placeholder, also after a rebuild inside the failure window", async ({ page }) => {
  test.setTimeout(120_000);
  const { unique } = await controlledRoster(page);
  const failOnce = new Set(unique.slice(40, 50));
  const failed = new Set<string>();
  await page.route(/\/avatars\/(?!_missing)/, async (r) => {
    const p = new URL(r.request().url()).pathname;
    if (failOnce.has(p) && !failed.has(p)) {
      failed.add(p);
      return r.abort("connectionreset");
    }
    await new Promise((x) => setTimeout(x, 100));
    return r.fallback();
  });
  const done = trackAvatarResponses(page);
  await page.goto("/bip/448");
  await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("BIP448", { timeout: 30_000 });
  await expect.poll(() => failed.size, { timeout: 30_000 }).toBe(failOnce.size);
  await expect.poll(() => done.size, { timeout: 30_000 }).toBe(unique.length - failOnce.size);
  // Mobile URL bar hide/show: canvas height changes → layout rebuild within the window.
  await page.setViewportSize({ width: 390, height: 780 });
  await page.waitForTimeout(1500);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(
      async () => {
        const f = await last(page);
        return { painted: f.srcs.length, placeholders: f.srcs.filter((s) => s.includes("_missing")).length };
      },
      { timeout: 10_000, message: "every box shows a portrait or the placeholder" }
    )
    .toEqual({ painted: unique.length, placeholders: failOnce.size });
});
