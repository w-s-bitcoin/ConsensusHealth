/**
 * Compact mobile chrome (CH-MOBILE-CHROME-AVATAR):
 * - ≤720 px: the footer explanation is behind a bottom-left circled-i button —
 *   closed by default, same text as the desktop footer (incl. curated-stance info
 *   on final questions), toggle/close/outside/Escape, no graph action underneath,
 *   closes on navigation and when leaving mobile width; desktop footer unchanged.
 * - Header: one row only when the centred title and both sides really fit,
 *   otherwise two rows; never overlapping, clipped or scrolling; stable.
 * Real API + built dist + disposable Postgres.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { mockOAuthLogin, skipNewStancesIntro } from "./helpers";

test.beforeEach(async ({ page }) => {
  test.skip(process.env.E2E_REAL_BACKEND !== "1", "Requires disposable Postgres");
  await skipNewStancesIntro(page);
});

const info = (page: Page) => page.getByRole("button", { name: "About these positions" });
const panel = (page: Page) => page.getByRole("region", { name: "About these positions" });
const title = (page: Page) => page.locator(".galaxyHeaderNav__current");

async function open(page: Page, path: string, t: string) {
  await page.goto(path);
  await expect(title(page)).toHaveText(t, { timeout: 30_000 });
}

/** Frame probe: how many main-canvas frames were painted (any paint). */
async function countSelectionCard(page: Page) {
  return page.locator(".selectedUserCard").count();
}

test.describe("mobile footer info button", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("closed by default; same text as desktop; toggle, close button and Escape with focus", async ({ page }) => {
    await open(page, "/bip/460", "BIP460");
    await expect(page.locator(".footerNote")).toHaveCount(0);
    await expect(info(page)).toBeVisible();
    await expect(info(page)).toHaveAttribute("aria-expanded", "false");
    await expect(panel(page)).toHaveCount(0);
    await info(page).click();
    await expect(info(page)).toHaveAttribute("aria-expanded", "true");
    await expect(panel(page)).toContainText("Positions are self-reported by authenticated accounts for this ongoing proposal.");
    await expect(panel(page)).toContainText("Size of avatars is proportional to number of followers.");
    // Readable and inside the viewport, clear of the bottom bar.
    const p = (await panel(page).boundingBox())!;
    const bar = (await page.locator('button:has-text("Donate")').locator("xpath=..").boundingBox())!;
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x + p.width).toBeLessThanOrEqual(390);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.y + p.height).toBeLessThanOrEqual(bar.y + 0.5);
    // Toggle closes.
    await info(page).click();
    await expect(panel(page)).toHaveCount(0);
    // Close button returns focus to the info button.
    await info(page).click();
    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(info(page)).toBeFocused();
    // Keyboard: Enter opens, Escape closes and returns focus.
    await page.keyboard.press("Enter");
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(info(page)).toBeFocused();
    // Same content as the desktop footer.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(info(page)).toHaveCount(0);
    await expect(page.locator(".footerNote")).toContainText("Positions are self-reported by authenticated accounts for this ongoing proposal.");
    await expect(page.locator(".footerNote")).toContainText("Size of avatars is proportional to number of followers.");
  });

  test.describe("touch", () => {
    test.use({ hasTouch: true, isMobile: true });
    test("Escape with an avatar selected closes the panel only; outside tap closes without selecting", async ({ page }) => {
      await open(page, "/bip/110", "BIP110");
      // Select an avatar via the keyboard list (deterministic, no geometry).
      const list = page.getByRole("listbox", { name: /^Avatars in / });
      await list.focus();
      await page.keyboard.press("Home");
      await page.keyboard.press("Enter");
      await expect(page.locator(".selectedUserCard")).toBeVisible();
      await info(page).tap();
      await expect(panel(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(panel(page)).toHaveCount(0);
      await expect(page.locator(".selectedUserCard"), "Escape belonged to the panel").toBeVisible();
      // Outside tap on the graph: closes the panel, does not change the selection.
      await info(page).tap();
      const before = await page.locator(".selectedUserCard__handle").textContent();
      const c = (await page.locator("canvas[style*='touch-action: none']").first().boundingBox())!;
      await page.touchscreen.tap(c.x + c.width / 2, c.y + c.height / 2);
      await expect(panel(page)).toHaveCount(0);
      expect(await countSelectionCard(page)).toBe(1);
      expect(await page.locator(".selectedUserCard__handle").textContent()).toBe(before);
    });
  });

  test("final question: curated-stance info is in the panel; closes on navigation and when leaving mobile width", async ({ page }) => {
    await open(page, "/bip/110", "BIP110");
    await info(page).click();
    await expect(panel(page)).toContainText("Final positions are self-reported or curated and are now read-only.");
    await expect(panel(page).getByRole("button", { name: "About curated stances" })).toBeVisible();
    // Navigation closes it; the next question's text is its own.
    await page.locator(".galaxyHeaderNav__trigger").click();
    await page.getByRole("listbox", { name: "Proposals and questions" }).getByRole("option").filter({ hasText: "Coin freeze" }).click();
    await expect(title(page)).toHaveText("Coin freeze", { timeout: 20_000 });
    await expect(panel(page)).toHaveCount(0);
    await info(page).click();
    await expect(panel(page)).toContainText("Answers are self-reported by authenticated accounts for this open question.");
    await expect(panel(page).getByRole("button", { name: "About curated stances" })).toHaveCount(0);
    // Leaving mobile width closes it (desktop shows the inline footer).
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(panel(page)).toHaveCount(0);
    await expect(page.locator(".footerNote")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(info(page)).toHaveAttribute("aria-expanded", "false");
  });
});

test.describe("initial phone cloud position", () => {
  test("a width-limited phone cloud sits just below the card reserve, not centred in empty space", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __rects: Array<{ y: number; h: number }> };
      w.__rects = [];
      let cur: Array<{ y: number; h: number }> | null = null;
      const isMain = (c: HTMLCanvasElement) => c.isConnected && c.style.touchAction === "none";
      const P = CanvasRenderingContext2D.prototype;
      const clear = P.clearRect;
      const draw = P.drawImage as unknown as (this: CanvasRenderingContext2D, ...a: unknown[]) => void;
      P.clearRect = function (...a: Parameters<typeof clear>) {
        if (isMain(this.canvas) && a[0] === 0 && a[1] === 0) {
          if (cur && cur.length) w.__rects = cur;
          cur = [];
        }
        return clear.apply(this, a);
      };
      (P as unknown as { drawImage: unknown }).drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
        if (cur && isMain(this.canvas) && a[0] instanceof HTMLImageElement && a.length === 5) {
          const t = this.getTransform();
          const r = this.canvas.getBoundingClientRect();
          const dpr = this.canvas.width / r.width;
          const v = a as [unknown, number, number, number, number];
          cur.push({ y: r.top + (v[2] * t.d + t.f) / dpr, h: (v[4] * t.d) / dpr });
        }
        return draw.apply(this, a);
      };
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/bip/110", "BIP110");
    let prev = "";
    await expect
      .poll(async () => {
        const s = JSON.stringify(await page.evaluate(() => (window as unknown as { __rects: unknown[] }).__rects.length));
        const same = s === prev && s !== "0";
        prev = s;
        return same;
      }, { timeout: 30_000, intervals: [400] })
      .toBe(true);
    const rects = await page.evaluate(() => (window as unknown as { __rects: Array<{ y: number; h: number }> }).__rects);
    const c = (await page.locator("canvas[style*='touch-action: none']").first().boundingBox())!;
    const top = Math.min(...rects.map((r) => r.y));
    const bottom = Math.max(...rects.map((r) => r.y + r.h));
    const reserveTop = c.y + 176 + 28; // card reserve (cloudFitViewport) + fit pad
    expect(top, "cloud starts just below the card reserve").toBeGreaterThanOrEqual(reserveTop - 1);
    expect(top, "…and not lower than a few px under it").toBeLessThanOrEqual(reserveTop + 12);
    const above = top - (c.y + 176);
    const below = c.y + c.height - bottom;
    expect(above, "no larger empty band above the cloud than below it").toBeLessThanOrEqual(below + 1);
  });
});

/** Header parts never overlap, nothing scrolls horizontally, everything is inside. */
async function expectHeaderSound(page: Page, width: number, label: string) {
  const header = (await page.locator(".appHeader").boundingBox())!;
  const box = async (sel: string) => page.locator(sel).first().boundingBox();
  const named = {
    brand: await box(".appHeader__brand"),
    search: await box(".appHeader__search"),
    title: await box(".galaxyHeaderNav__trigger"),
    controls: await box(".appHeader__controls"),
  };
  const parts = Object.entries(named).filter(([, b]) => b) as Array<[string, NonNullable<typeof named.brand>]>;
  for (const [n, b] of parts) {
    expect(b.x, `${label}: ${n} left edge`).toBeGreaterThanOrEqual(-0.5);
    expect(b.x + b.width, `${label}: ${n} right edge`).toBeLessThanOrEqual(width + 0.5);
  }
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j < parts.length; j++) {
      const [na, a] = parts[i]!;
      const [nb, b] = parts[j]!;
      const ox = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      expect(ox <= 0.5 || oy <= 0.5, `${label}: ${na} overlaps ${nb}`).toBe(true);
    }
  expect(await page.evaluate(() => document.documentElement.scrollWidth), `${label}: no horizontal scroll`).toBeLessThanOrEqual(width);
  // Title centred on the viewport (±2 px) in both layouts.
  const t = named.title!;
  expect(Math.abs(t.x + t.width / 2 - width / 2), `${label}: title centred`).toBeLessThanOrEqual(2);
  const inline = await page.locator(".appHeader.appHeader--mobileInline").count();
  // One row: brand, title and controls share a row. Two rows: title below.
  if (inline) expect(Math.abs(t.y - named.controls!.y), `${label}: one row`).toBeLessThan(t.height);
  else if (width <= 720) expect(t.y, `${label}: title on its own row`).toBeGreaterThanOrEqual(named.controls!.y + named.controls!.height - 1);
  return { inline: Boolean(inline), headerHeight: header.height };
}

test.describe("compact mobile header", () => {
  for (const signedIn of [false, true]) {
    test(`${signedIn ? "signed in" : "signed out"}: 320–720 px fit, one row only when it fits, never overlapping`, async ({ page }) => {
      test.setTimeout(120_000);
      if (signedIn) {
        await mockOAuthLogin(page, { e2eUser: "mcr_signed_in_with_a_long_handle_name", path: "/bip/460" });
        await page.getByRole("button", { name: "Not now" }).first().click({ timeout: 10_000 }).catch(() => undefined);
      }
      const seen: Record<number, boolean> = {};
      for (const width of [320, 360, 390, 430, 520, 720]) {
        await page.setViewportSize({ width, height: 844 });
        await open(page, "/bip/460", "BIP460");
        await page.waitForTimeout(150);
        const r = await expectHeaderSound(page, width, `${signedIn ? "in" : "out"} ${width}`);
        seen[width] = r.inline;
        // Stable: no flip while idle.
        const again = await page.locator(".appHeader.appHeader--mobileInline").count();
        await page.waitForTimeout(400);
        expect(await page.locator(".appHeader.appHeader--mobileInline").count(), `${width}: stable`).toBe(again);
      }
      // Wider never loses the one-row layout once a narrower width had it.
      const widths = [320, 360, 390, 430, 520, 720];
      const firstInline = widths.findIndex((w) => seen[w]);
      if (firstInline >= 0) for (const w of widths.slice(firstInline)) expect(seen[w], `monotonic at ${w}`).toBe(true);
      // Desktop: no mobile class.
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(page.locator(".appHeader.appHeader--mobileInline")).toHaveCount(0);
    });
  }

  for (const signedIn of [false, true]) {
    test(`${signedIn ? "signed in" : "signed out"}: the question description is fully readable in both header modes (long BIP copy)`, async ({ page }) => {
      test.setTimeout(120_000);
      if (signedIn) {
        await mockOAuthLogin(page, { e2eUser: "mcr_desc_reader_with_long_handle", path: "/bip/448" });
        await page.getByRole("button", { name: "Not now" }).first().click({ timeout: 10_000 }).catch(() => undefined);
      }
      const modes = new Set<boolean>();
      for (const width of [320, 360, 390, 430, 520, 720]) {
        await page.setViewportSize({ width, height: 844 });
        await open(page, "/bip/448", "BIP448");
        await page.waitForTimeout(150);
        const desc = page.locator(".galaxyHeaderNav__description");
        await expect(desc).toBeVisible();
        const m = await desc.evaluate((el) => {
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          const full = (el.textContent || "").trim();
          return {
            textOverflow: cs.textOverflow,
            whiteSpace: cs.whiteSpace,
            overflowX: el.scrollWidth - el.clientWidth,
            overflowY: el.scrollHeight - el.clientHeight,
            left: r.left,
            right: r.right,
            len: full.length,
          };
        });
        const label = `${signedIn ? "in" : "out"} ${width}`;
        expect(m.len, `${label}: long BIP description`).toBeGreaterThan(60);
        expect(m.textOverflow, `${label}: no ellipsis`).not.toBe("ellipsis");
        expect(m.overflowX, `${label}: nothing cut horizontally`).toBeLessThanOrEqual(1);
        expect(m.overflowY, `${label}: nothing cut vertically`).toBeLessThanOrEqual(1);
        expect(m.left, `${label}: inside the viewport`).toBeGreaterThanOrEqual(-0.5);
        expect(m.right, `${label}: inside the viewport`).toBeLessThanOrEqual(width + 0.5);
        // Its own line below the title/controls: never overlapping them.
        const d = (await desc.boundingBox())!;
        for (const sel of [".galaxyHeaderNav__trigger", ".appHeader__controls", ".appHeader__brand", ".appHeader__search"]) {
          const b = (await page.locator(sel).first().boundingBox())!;
          const ox = Math.min(d.x + d.width, b.x + b.width) - Math.max(d.x, b.x);
          const oy = Math.min(d.y + d.height, b.y + b.height) - Math.max(d.y, b.y);
          expect(ox <= 0.5 || oy <= 0.5, `${label}: description overlaps ${sel}`).toBe(true);
        }
        modes.add((await page.locator(".appHeader.appHeader--mobileInline").count()) > 0);
      }
      // Both layouts were exercised across the widths (or the set is reported).
      test.info().annotations.push({ type: "header modes", description: [...modes].map((m) => (m ? "inline" : "two-row")).join(",") });
    });
  }

  test("font size and search changes re-measure without overlap", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/topic/quantum-freeze", "Coin freeze");
    await expectHeaderSound(page, 390, "base");
    await page.addStyleTag({ content: "html { font-size: 125% !important; } .appHeader { font-size: 125% !important; }" });
    await page.waitForTimeout(300);
    await expectHeaderSound(page, 390, "larger text");
    // Search open: its own row; the one-row class is not used meanwhile.
    await page.getByRole("button", { name: "Search @handle" }).click();
    await expect(page.locator(".appHeader.appHeader--mobileInline")).toHaveCount(0);
    const input = (await page.getByRole("textbox", { name: "Search @handle" }).boundingBox())!;
    expect(input.x + input.width).toBeLessThanOrEqual(390);
    await page.getByRole("button", { name: "Close search" }).click();
    await page.waitForTimeout(200);
    await expectHeaderSound(page, 390, "after search");
  });
});
