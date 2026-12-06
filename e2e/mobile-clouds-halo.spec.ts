/**
 * Narrow screens (<720): stacked stance clouds (against / neutral / approve, top
 * to bottom, no labels), compact two-row header with previous/next galaxies,
 * full-description disclosure, info button for the disclaimer, safe-area-aware
 * fit. Wide screens keep the horizontal row. Selection halo on both.
 * Real API + built dist + disposable Postgres; controlled rosters via a narrowly
 * mocked /api/community response where the test needs exact group shapes.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { e2eHandleForUser, mockOAuthLogin, skipNewStancesIntro, stanceChoiceDialog } from "./helpers";
import { cloudFitViewport } from "../src/utils/galaxyViewport";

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

/** The mobile view is an admin-only preview: sign in with the strict-test-mode admin identity. */
async function loginAdmin(page: Page) {
  await mockOAuthLogin(page, { e2eUser: "privileged_admin", path: "/overview" });
  await expect(page.getByRole("button", { name: "Account menu for @zndtoshi" })).toBeVisible({ timeout: 30_000 });
}

async function logout(page: Page, handle: string) {
  await page.getByRole("button", { name: `Account menu for @${handle}` }).click();
  await page.getByRole("menuitem", { name: /Log out/ }).click();
  await expect(page.getByRole("button", { name: `Account menu for @${handle}` })).toHaveCount(0, { timeout: 20_000 });
}

/** Every avatar inside the canvas, below the fit top and above the bottom controls. */
async function expectFitted(page: Page, rects: Rect[], label: string, preview = true) {
  const c = await canvasBox(page);
  const bar = (await page.locator('button:has-text("Donate")').locator("xpath=..").boundingBox())!;
  const header = (await page.locator(".appHeader").boundingBox())!;
  // The fit's top reserve (identity-card space) and the header both sit above the cloud.
  const fitTop = c.y + cloudFitViewport(c.height, c.width, 0, preview).top;
  for (const r of rects) {
    expect(r.y, `${label}: below the fit top reserve`).toBeGreaterThanOrEqual(fitTop - 0.5);
    expect(r.y, `${label}: below the header`).toBeGreaterThanOrEqual(header.y + header.height - 0.5);
    expect(r.x, `${label}: inside left`).toBeGreaterThanOrEqual(c.x - 0.5);
    expect(r.x + r.w, `${label}: inside right`).toBeLessThanOrEqual(c.x + c.width + 0.5);
    expect(r.y + r.w, `${label}: above the bottom controls`).toBeLessThanOrEqual(bar.y + 0.5);
  }
}

/** Controlled roster for bip448 (frontend layout only). */
async function mockRoster(page: Page, counts: Record<Stance, number>) {
  const accounts: Array<Record<string, unknown>> = [];
  let i = 0;
  for (const s of ["against", "neutral", "approve"] as Stance[]) {
    for (let k = 0; k < counts[s]; k++, i++) {
      accounts.push({
        x_user_id: `889000000000${String(i).padStart(4, "0")}`,
        handle: `mch_${s}_${k}`,
        name: `mch ${s} ${k}`,
        followers_count: 200 + ((k * 7919) % 90000),
        stance: s,
        stance_explanation: null,
      });
    }
  }
  await page.route(/\/api\/community\?proposal=bip448(&|$)/, (route) => route.fulfill({ json: accounts }));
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

const NARROW = [
  { name: "320", width: 320, height: 640 },
  { name: "390", width: 390, height: 844 },
  { name: "430", width: 430, height: 932 },
];

test.describe("stacked stance clouds", () => {
  for (const vp of NARROW) {
    test(`dense BIP110 at ${vp.name}px: against above neutral above approve, centred, compact, fitted, no labels`, async ({ page }, testInfo) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await instrument(page);
      await loginAdmin(page);
      await openGalaxy(page, "/bip/110", { signedIn: true });
      const rects = await settled(page);
      const g = groups(rects);
      expect(Object.keys(g).sort()).toEqual(["against", "approve", "neutral"]);
      const c = await canvasBox(page);
      expect(g.against!.cy).toBeLessThan(g.neutral!.cy);
      expect(g.neutral!.cy).toBeLessThan(g.approve!.cy);
      for (const s of ["against", "neutral", "approve"] as Stance[]) {
        const gr = g[s]!;
        expect(Math.abs(gr.cx - (c.x + c.width / 2)), `${s} centred`).toBeLessThan(c.width * 0.12);
        // Compact organic cloud, not a flattened band.
        const aspect = (gr.maxX - gr.minX) / (gr.maxY - gr.minY);
        expect(aspect, `${s} cloud aspect`).toBeGreaterThan(0.45);
        expect(aspect, `${s} cloud aspect`).toBeLessThan(2.2);
      }
      // Distinct clouds: centres far apart relative to their size.
      // Separate clouds: rendered bounds do not overlap (1 px tolerance).
      expect(g.neutral!.minY, "neutral starts below the against cloud").toBeGreaterThanOrEqual(g.against!.maxY - 1);
      expect(g.approve!.minY, "approve starts below the neutral cloud").toBeGreaterThanOrEqual(g.neutral!.maxY - 1);
      await expectFitted(page, rects, `bip110 ${vp.name}`);
      // No stance headings or counts drawn or rendered above the clouds.
      await expect(page.getByText(/^(Against|Neutral|Approve|Support|Oppose)\b.*\d/)).toHaveCount(0);
      // No horizontal page overflow.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(vp.width);
      await page.screenshot({ path: testInfo.outputPath(`stacked-bip110-${vp.name}.png`) });
    });
  }

  test("desktop keeps the horizontal row for everyone, including the admin preview", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await instrument(page);
    const expectRow = async () => {
      const g = groups(await settled(page));
      expect(g.against!.cx).toBeLessThan(g.neutral!.cx);
      expect(g.neutral!.cx).toBeLessThan(g.approve!.cx);
      expect(Math.abs(g.against!.cy - g.approve!.cy)).toBeLessThan(120);
      await expect(page.getByRole("button", { name: /^Previous galaxy: / })).toHaveCount(0);
      await expect(page.locator(".distantGalaxy").first()).toBeVisible();
    };
    await openGalaxy(page, "/bip/110");
    await expectRow();
    await loginAdmin(page);
    await openGalaxy(page, "/bip/110", { signedIn: true });
    await expectRow();
  });

  test("one, two and lopsided groups stay centred and truthful; empty question shows the empty state", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await instrument(page);
    await loginAdmin(page);
    const cases: Array<[string, Record<Stance, number>]> = [
      ["one", { against: 0, neutral: 14, approve: 0 }],
      ["two", { against: 22, neutral: 0, approve: 9 }],
      ["lopsided", { against: 160, neutral: 6, approve: 9 }],
    ];
    for (const [name, counts] of cases) {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await mockRoster(page, counts);
      await openGalaxy(page, "/bip/448", { signedIn: true });
      const rects = await settled(page);
      const g = groups(rects);
      const present = (["against", "neutral", "approve"] as Stance[]).filter((s) => counts[s] > 0);
      expect(Object.keys(g).sort(), `${name}: only real groups drawn`).toEqual([...present].sort());
      for (const s of present) expect(g[s]!.n, `${name}: ${s} count`).toBe(counts[s]);
      const ys = present.map((s) => g[s]!.cy);
      expect([...ys].sort((a, b) => a - b), `${name}: stacking order`).toEqual(ys);
      const c = await canvasBox(page);
      const top = Math.min(...present.map((s) => g[s]!.minY));
      const bottom = Math.max(...present.map((s) => g[s]!.maxY));
      const mid = (top + bottom) / 2;
      expect(Math.abs((Math.min(...present.map((s) => g[s]!.minX)) + Math.max(...present.map((s) => g[s]!.maxX))) / 2 - (c.x + c.width / 2))).toBeLessThan(c.width * 0.08);
      expect(mid).toBeGreaterThan(c.y);
      await expectFitted(page, rects, name);
      if (name === "lopsided") {
        // Small groups stay small (no artificial inflation).
        const span = (s: Stance) => g[s]!.maxY - g[s]!.minY;
        expect(span("against")).toBeGreaterThan(2 * span("neutral"));
      }
      await page.screenshot({ path: testInfo.outputPath(`stacked-${name}.png`) });
    }
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.route(/\/api\/community\?proposal=bip448(&|$)/, (route) => route.fulfill({ json: [] }));
    await openGalaxy(page, "/bip/448", { signedIn: true });
    await expect(page.locator(".galaxyEmptyState")).toBeVisible();
    expect((await latest(page)).length).toBe(0);
  });

  test("equal avatar size on a phone (preview): equal sides, stacked separate bands, no overlaps; off restores", async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await instrument(page);
    await loginAdmin(page);
    await openGalaxy(page, "/bip/110", { signedIn: true });
    const before = await settled(page);
    const toggle = async (on: boolean) => {
      await page.getByRole("button", { name: "Options" }).click();
      const box = page.getByRole("checkbox", { name: /^Equal avatar size/ });
      if ((await box.isChecked()) !== on) await box.click();
      await page.getByRole("button", { name: "Options" }).click();
      const c = await canvasBox(page);
      await page.mouse.move(c.x + 2, c.y + c.height - 2);
    };
    await toggle(true);
    const eq = await settled(page);
    expect(eq.length).toBe(before.length);
    const side = eq[0]!.w;
    for (const r of eq) expect(Math.abs(r.w - side), "equal sides").toBeLessThan(0.5);
    const g = groups(eq);
    expect(g.neutral!.minY, "neutral band below against").toBeGreaterThanOrEqual(g.against!.maxY - 1);
    expect(g.approve!.minY, "approve band below neutral").toBeGreaterThanOrEqual(g.neutral!.maxY - 1);
    for (let i = 0; i < eq.length; i++)
      for (let j = i + 1; j < eq.length; j++) {
        const a = eq[i]!, b = eq[j]!;
        const overlap = Math.abs(a.x - b.x) < side - 0.5 && Math.abs(a.y - b.y) < side - 0.5;
        expect(overlap, "no overlapping equal-size avatars").toBe(false);
      }
    await expectFitted(page, eq, "equal size");
    await page.screenshot({ path: testInfo.outputPath("stacked-equal-size-390.png") });
    await toggle(false);
    const back = await settled(page);
    expect(new Set(back.map((r) => Math.round(r.w))).size, "follower-proportional sizes again").toBeGreaterThan(5);
    const gb = groups(back);
    expect(gb.against!.cy).toBeLessThan(gb.neutral!.cy);
    expect(gb.neutral!.cy).toBeLessThan(gb.approve!.cy);
  });

  test("notched phone (preview): fitted avatars clear the bottom controls above the safe-area inset", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await instrument(page);
    await loginAdmin(page);
    // Three similar groups make a tall, height-limited stack that reaches the fit's bottom.
    await mockRoster(page, { against: 70, neutral: 60, approve: 70 });
    await openGalaxy(page, "/bip/448", { signedIn: true });
    const flat = await settled(page);
    const flatBar = (await page.locator('button:has-text("Donate")').locator("xpath=..").boundingBox())!;
    const flatGap = flatBar.y - Math.max(...flat.map((r) => r.y + r.w));
    // Simulate a 34 px home-indicator inset, then let the app re-measure (as on rotation).
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--ch-safe-bottom", "34px");
      window.dispatchEvent(new Event("resize"));
    });
    const rects = await settled(page);
    const bar = (await page.locator('button:has-text("Donate")').locator("xpath=..").boundingBox())!;
    expect(844 - (bar.y + bar.height), "bar sits above the inset").toBeGreaterThanOrEqual(18 + 34 - 1);
    await expectFitted(page, rects, "inset 34");
    // The notch costs no breathing room: the fit reserves the inset itself rather
    // than leaning on the fit's own padding (≈4 px left if the inset were ignored).
    const lowest = Math.max(...rects.map((r) => r.y + r.w));
    // Same breathing room above the raised bar as without a notch (±2 px).
    expect(bar.y - lowest, `space above the bar with the inset (without: ${flatGap.toFixed(1)})`).toBeGreaterThanOrEqual(flatGap - 2);
  });

  test("rotation (preview): portrait stacks, landscape (>=720) returns to the row, and back", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await instrument(page);
    await loginAdmin(page);
    await openGalaxy(page, "/bip/110", { signedIn: true });
    let g = groups(await settled(page));
    expect(g.against!.cy).toBeLessThan(g.approve!.cy);
    await page.setViewportSize({ width: 844, height: 390 });
    g = groups(await settled(page));
    expect(g.against!.cx).toBeLessThan(g.approve!.cx);
    await page.setViewportSize({ width: 390, height: 844 });
    g = groups(await settled(page));
    expect(g.against!.cy).toBeLessThan(g.approve!.cy);
  });
});

test.describe("compact chrome below 720px (admin preview)", () => {
  test("two-row header with previous/next galaxies; wide header unchanged", async ({ page }) => {
    test.setTimeout(120_000);
    await instrument(page);
    await loginAdmin(page);
    for (const width of [390, 600, 719]) {
      await page.setViewportSize({ width, height: 844 });
      await openGalaxy(page, "/bip/110", { signedIn: true });
      const prev = page.getByRole("button", { name: /^Previous galaxy: / });
      const next = page.getByRole("button", { name: /^Next galaxy: / });
      await expect(prev).toBeVisible();
      await expect(next).toBeVisible();
      await expect(page.locator(".distantGalaxy")).toHaveCount(0);
      // Logo, search and controls share the first row; the question sits below.
      const brand = (await page.locator(".appHeader__brand").boundingBox())!;
      const opts = (await page.getByRole("button", { name: "Options" }).boundingBox())!;
      const title = (await page.locator(".galaxyHeaderNav__current").boundingBox())!;
      expect(Math.abs(brand.y + brand.height / 2 - (opts.y + opts.height / 2))).toBeLessThan(12);
      expect(title.y).toBeGreaterThan(opts.y + opts.height - 2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      // Essential controls stay reachable: the Options menu opens fully on screen.
      await page.getByRole("button", { name: "Options" }).click();
      const equal = page.getByRole("checkbox", { name: /^Equal avatar size/ });
      await expect(equal).toBeInViewport({ ratio: 1 });
      const menu = (await equal.locator("xpath=ancestor::div[1]").boundingBox())!;
      expect(menu.x, `${width}: menu left edge on screen`).toBeGreaterThanOrEqual(0);
      expect(menu.x + menu.width, `${width}: menu right edge on screen`).toBeLessThanOrEqual(width);
      await page.getByRole("button", { name: "Options" }).click();
    }
    // Next galaxy navigates in catalog order; dropdown still lists every galaxy.
    await page.setViewportSize({ width: 390, height: 844 });
    await openGalaxy(page, "/bip/110", { signedIn: true });
    const nextName =(await page.getByRole("button", { name: /^Next galaxy: / }).getAttribute("aria-label"))!.replace("Next galaxy: ", "");
    await page.getByRole("button", { name: /^Next galaxy: / }).click();
    await expect(page.locator(".galaxyHeaderNav__current")).toHaveText(nextName, { timeout: 20_000 });
    await dismissOwnStancePrompt(page);
    await page.locator(".galaxyHeaderNav__trigger").click();
    const options = page.getByRole("listbox", { name: "Proposals and questions" }).getByRole("option");
    expect(await options.count()).toBeGreaterThanOrEqual(5);
    await page.keyboard.press("Escape");
    // Wide: no neighbours, floating galaxies back.
    await page.setViewportSize({ width: 1280, height: 800 });
    await openGalaxy(page, "/bip/110", { signedIn: true });
    await expect(page.getByRole("button", { name: /^Previous galaxy: / })).toBeHidden();
    await expect(page.locator(".distantGalaxy").first()).toBeVisible();
  });

  test("description: one line, full wording by tap and keyboard; Escape and outside tap close it", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await instrument(page);
    await loginAdmin(page);
    await openGalaxy(page, "/bip/110", { signedIn: true });
    const desc = page.locator(".galaxyHeaderNav__description");
    const lineH = await desc.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || 14);
    expect((await desc.boundingBox())!.height).toBeLessThan(lineH * 1.6);
    const toggle = page.getByLabel(/^About this proposal: /);
    const full = page.locator(".galaxyHeaderNav__descFull");
    await toggle.click();
    await expect(full).toBeVisible();
    expect((await full.textContent())!.length).toBeGreaterThan(5);
    await page.keyboard.press("Escape");
    await expect(full).toBeHidden();
    expect(await toggle.evaluate((el) => el === document.activeElement)).toBe(true);
    await page.keyboard.press("Enter");
    await expect(full).toBeVisible();
    const c = await canvasBox(page);
    await page.mouse.click(c.x + c.width / 2, c.y + c.height - 80);
    await expect(full).toBeHidden();
  });

  test("info button carries the disclaimer; opens and closes by tap and keyboard", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await instrument(page);
    await loginAdmin(page);
    await openGalaxy(page, "/bip/110", { signedIn: true });
    const info = page.getByRole("button", { name: "About these positions" });
    const panel = page.getByRole("region", { name: "About these positions" });
    await expect(info).toBeVisible();
    await info.click();
    await expect(panel).toContainText("Size of avatars is proportional to number of followers.");
    await expect(panel).toContainText(/self-reported/);
    const bar = (await page.locator('button:has-text("Donate")').locator("xpath=..").boundingBox())!;
    const p = (await panel.boundingBox())!;
    expect(p.y + p.height <= bar.y || p.x + p.width <= bar.x, "panel does not cover Statistics/Donate").toBe(true);
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    expect(await info.evaluate((el) => el === document.activeElement)).toBe(true);
    await page.keyboard.press("Enter");
    await expect(panel).toBeVisible();
    await page.mouse.click(200, 300);
    await expect(panel).toBeHidden();
    // Wide screens keep the visible footer text.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(info).toBeHidden();
    await expect(page.getByText("Size of avatars is proportional to number of followers.")).toBeVisible();
  });
});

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
      const v = visibleGap(grownBase, o);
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
          const even = evenness(sel, target, base, after);
          console.log("HALO", vp.name, label, JSON.stringify({ selW: +sel.w.toFixed(1), minGap: +minGap.toFixed(1), even }));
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

/**
 * Rev5: the mobile view is an admin-only preview. Signed-out visitors and every
 * other signed-in account keep the Base HEAD phone presentation.
 */
async function expectPublicPhone(page: Page, width: number, label: string) {
  const g = groups(await settled(page));
  // Horizontal row, not stacked.
  expect(g.against!.cx, `${label}: row order`).toBeLessThan(g.neutral!.cx);
  expect(g.neutral!.cx, `${label}: row order`).toBeLessThan(g.approve!.cx);
  // No preview header chrome; floating galaxies and footer text remain.
  await expect(page.locator(".appHeader[data-mobile-preview]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Previous galaxy: / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Next galaxy: / })).toHaveCount(0);
  await expect(page.getByLabel(/^About this proposal: /)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "About these positions" })).toHaveCount(0);
  await expect(page.getByText("Size of avatars is proportional to number of followers.")).toBeVisible();
  await expect(page.locator(".distantGalaxy").first()).toBeAttached();
  // Base header at <=520: brand row above the controls row (three-row grid).
  if (width <= 520) {
    const brand = (await page.locator(".appHeader__brand").boundingBox())!;
    const ctrls = (await page.locator(".appHeader__controls").boundingBox())!;
    expect(ctrls.y, `${label}: controls on their own row below the brand`).toBeGreaterThanOrEqual(brand.y + brand.height - 2);
    await expect(page.locator(".appHeader__brandText")).toBeVisible();
  }
  // Base fit: 176 px card reserve (public), bottom controls at right/bottom 18.
  const c = await canvasBox(page);
  const top = Math.min(...Object.values(g).map((x) => x!.minY));
  expect(top, `${label}: public 176 px fit reserve`).toBeGreaterThanOrEqual(c.y + cloudFitViewport(c.height, c.width).top - 0.5);
  const bar = (await page.locator('button:has-text("Donate")').locator("xpath=..").boundingBox())!;
  const vp = page.viewportSize()!;
  expect(Math.round(vp.height - (bar.y + bar.height))).toBe(18);
}

async function expectPreviewPhone(page: Page, label: string) {
  const g = groups(await settled(page));
  expect(g.against!.cy, `${label}: stacked`).toBeLessThan(g.neutral!.cy);
  expect(g.neutral!.cy, `${label}: stacked`).toBeLessThan(g.approve!.cy);
  await expect(page.locator(".appHeader[data-mobile-preview]")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Previous galaxy: / })).toBeVisible();
  await expect(page.getByRole("button", { name: "About these positions" })).toBeVisible();
  await expect(page.locator(".distantGalaxy")).toHaveCount(0);
}

test.describe("mobile preview is admin-only", () => {
  for (const vp of NARROW) {
    test(`signed-out visitor at ${vp.name}px keeps the pre-task phone layout`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await instrument(page);
      await openGalaxy(page, "/bip/110");
      await expectPublicPhone(page, vp.width, `signed-out ${vp.name}`);
    });
  }

  test("ordinary signed-in account at 390px keeps the pre-task phone layout", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await instrument(page);
    await mockOAuthLogin(page, { e2eUser: "mch_ordinary", path: "/overview" });
    const handle = e2eHandleForUser("mch_ordinary");
    await expect(page.getByRole("button", { name: `Account menu for @${handle}` })).toBeVisible({ timeout: 30_000 });
    await openGalaxy(page, "/bip/110", { signedIn: true });
    await expectPublicPhone(page, 390, "ordinary");
  });

  test("login and logout switch eligibility cleanly at phone width (no stale preview chrome or positions)", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await instrument(page);
    await openGalaxy(page, "/bip/110");
    await expectPublicPhone(page, 390, "before login");
    await loginAdmin(page);
    await openGalaxy(page, "/bip/110", { signedIn: true });
    await expectPreviewPhone(page, "admin");
    await logout(page, "zndtoshi");
    await expectPublicPhone(page, 390, "after logout");
    // Ordinary account after the admin session: still public.
    await mockOAuthLogin(page, { e2eUser: "mch_ordinary2", path: "/overview" });
    await openGalaxy(page, "/bip/110", { signedIn: true });
    await expectPublicPhone(page, 390, "ordinary after admin");
  });

  test("equal avatar size: public phone keeps side-by-side bands; admin preview stacks them", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await instrument(page);
    // Preview: real click plus on-screen bounds. Public (pre-existing Base HEAD
    // header, whose Options menu is clipped at the left on signed-in phones and is
    // deliberately left unchanged): genuine keyboard focus and Space.
    const toggle = async (on: boolean, mode: "preview" | "public") => {
      const opts = page.getByRole("button", { name: "Options" });
      await opts.click({ timeout: 10_000 });
      const box = page.getByRole("checkbox", { name: /^Equal avatar size/ });
      await expect(box).toBeAttached({ timeout: 10_000 });
      if ((await box.isChecked()) !== on) {
        if (mode === "preview") {
          await expect(box).toBeInViewport({ ratio: 1, timeout: 10_000 });
          await box.click({ timeout: 10_000 });
        } else {
          await box.focus({ timeout: 10_000 });
          await page.keyboard.press("Space");
        }
      }
      await expect(box).toBeChecked({ checked: on, timeout: 10_000 });
      await opts.click({ timeout: 10_000 });
    };
    const equalGroups = async () => {
      const rects = await settled(page);
      expect(new Set(rects.map((r) => Math.round(r.w))).size, "equal sides").toBe(1);
      return groups(rects);
    };
    await mockOAuthLogin(page, { e2eUser: "mch_equal", path: "/overview" });
    await openGalaxy(page, "/bip/110", { signedIn: true });
    await toggle(true, "public");
    let g = await equalGroups();
    expect(g.against!.cx).toBeLessThan(g.approve!.cx);
    expect(Math.abs(g.against!.cy - g.approve!.cy)).toBeLessThan(g.against!.maxY - g.against!.minY);
    await toggle(false, "public");
    await logout(page, e2eHandleForUser("mch_equal"));
    await loginAdmin(page);
    await openGalaxy(page, "/bip/110", { signedIn: true });
    await toggle(true, "preview");
    g = await equalGroups();
    expect(g.against!.maxY).toBeLessThanOrEqual(g.approve!.minY);
    await toggle(false, "preview");
    await logout(page, "zndtoshi");
    // Equal-size cache after the admin session must not leak the stacked bands.
    await toggle(true, "public");
    g = await equalGroups();
    expect(g.against!.cx).toBeLessThan(g.approve!.cx);
    await toggle(false, "public");
  });
});
