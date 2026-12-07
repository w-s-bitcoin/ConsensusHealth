/**
 * Stance-explanation discovery: badge, "With explanations" filter, keyboard avatar
 * access and the detail card. Real API + built dist + disposable Postgres.
 * Text-only explanations cannot come from the real API today (public DTOs require a
 * link), so that one case uses a narrowly mocked community response.
 */
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { ensureStanceChoiceDialogOpen, mockOAuthLogin } from "./helpers";

type Rect = { x: number; y: number; w: number; h: number };
type Circle = { cx: number; cy: number; r: number };
const PATH = "/bip/460";
const PROPOSAL = "bip460";
const MAIN = 'canvas[style*="touch-action: none"]';
const dbUrl = () =>
  String(process.env.E2E_DATABASE_URL || process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "");

type Seed = { k: string; f: number; st: "against" | "neutral" | "approve"; text?: string; link?: boolean; joined?: string };
const SEEDS: Seed[] = [
  { k: "both", f: 250000, st: "against", text: "Freezing coins is theft, full stop.", link: true },
  { k: "link", f: 90000, st: "approve", text: "", link: true },
  { k: "mid", f: 40000, st: "neutral", text: "Still weighing the trade-offs.", link: true },
  { k: "textmock", f: 60000, st: "approve" },
  { k: "otherq", f: 30000, st: "against" },
  { k: "y2006", f: 800, st: "neutral", joined: "2006-05-01T00:00:00Z" },
  ...Array.from({ length: 18 }, (_, i): Seed => ({
    k: `plain${i}`,
    f: [120000, 15000, 5000, 2000, 700, 45000, 9000, 300, 1500, 26000, 3500, 80000, 600, 11000, 4200, 900, 33000, 2600][i]!,
    st: (["against", "neutral", "approve"] as const)[i % 3]!,
  })),
];
const xid = (i: number) => `883000000000${String(i).padStart(4, "0")}`;
const EXPLAINED = ["fexp_both", "fexp_link", "fexp_mid"];

test.beforeEach(() => {
  test.skip(process.env.E2E_REAL_BACKEND !== "1", "Requires disposable Postgres");
});

test.beforeAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  const pool = new pg.Pool({ connectionString: dbUrl(), max: 1 });
  try {
    for (const [i, s] of SEEDS.entries()) {
      const handle = `fexp_${s.k}`;
      await pool.query(
        `INSERT INTO community_users (x_user_id, handle, name, followers_count, account_created_at)
         VALUES ($1, $2, $2, $3, $4) ON CONFLICT (x_user_id) DO NOTHING`,
        [xid(i), handle, s.f, s.joined ?? null]
      );
      await pool.query(
        `INSERT INTO user_proposal_stances (x_user_id, proposal_id, stance) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [xid(i), PROPOSAL, s.st]
      );
      const addExplanation = async (proposal: string, text: string) =>
        pool.query(
          `INSERT INTO user_proposal_stance_explanations
             (x_user_id, proposal_id, tweet_id, canonical_url, tweet_text, author_handle, stance_at_verification)
           VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
          [xid(i), proposal, `9${i}00${proposal.length}`, `https://x.com/${handle}/status/9${i}00${proposal.length}`, text, handle, s.st]
        );
      if (s.link) await addExplanation(PROPOSAL, s.text ?? "");
      if (s.k === "otherq") {
        // Explained on a DIFFERENT question only.
        await pool.query(
          `INSERT INTO user_proposal_stances (x_user_id, proposal_id, stance) VALUES ($1, 'bip448', $2) ON CONFLICT DO NOTHING`,
          [xid(i), s.st]
        );
        await addExplanation("bip448", "My reason for the other question.");
      }
    }
  } finally {
    await pool.end();
  }
});

test.afterAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  const pool = new pg.Pool({ connectionString: dbUrl(), max: 1 });
  try {
    const own = `SELECT x_user_id FROM community_users WHERE handle LIKE 'fexp\\_%'`;
    await pool.query(`DELETE FROM user_proposal_stance_explanations WHERE x_user_id IN (${own})`);
    await pool.query(`DELETE FROM user_proposal_stance_history WHERE x_user_id IN (${own})`);
    await pool.query(`DELETE FROM user_proposal_stances WHERE x_user_id IN (${own})`);
    await pool.query(`DELETE FROM community_users WHERE handle LIKE 'fexp\\_%'`);
  } finally {
    await pool.end();
  }
});

async function instrument(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __av: Rect[]; __bd: Circle[]; __cam: number[] };
    w.__av = [];
    w.__bd = [];
    w.__cam = [];
    const isMain = (c: HTMLCanvasElement) => c.isConnected && c.style.touchAction === "none";
    const proto = CanvasRenderingContext2D.prototype;
    const clear = proto.clearRect;
    const draw = proto.drawImage;
    const arc = proto.arc;
    proto.clearRect = function (...a) {
      if (isMain(this.canvas)) {
        w.__av = [];
        w.__bd = [];
      }
      return clear.apply(this, a);
    };
    proto.drawImage = function (...a: Parameters<typeof draw>) {
      if (isMain(this.canvas) && a[0] instanceof HTMLImageElement && a.length === 5) {
        const t = this.getTransform();
        const v = a as unknown as [unknown, number, number, number, number];
        const dpr = this.canvas.width / this.canvas.getBoundingClientRect().width;
        w.__cam = [t.a, t.d, t.e, t.f];
        w.__av.push({ x: (v[1] * t.a + t.e) / dpr, y: (v[2] * t.d + t.f) / dpr, w: (v[3] * t.a) / dpr, h: (v[4] * t.d) / dpr });
      }
      return draw.apply(this, a);
    };
    proto.arc = function (...a: Parameters<typeof arc>) {
      if (isMain(this.canvas) && this.fillStyle === "#0b1220") {
        const t = this.getTransform();
        const dpr = this.canvas.width / this.canvas.getBoundingClientRect().width;
        w.__bd.push({ cx: (a[0] * t.a + t.e) / dpr, cy: (a[1] * t.d + t.f) / dpr, r: (a[2] * t.a) / dpr });
      }
      return arc.apply(this, a);
    };
  });
}

const snapshot = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __av: Rect[]; __bd: Circle[]; __cam: number[] };
    return { av: w.__av.map((r) => ({ ...r })), bd: w.__bd.map((c) => ({ ...c })), cam: [...w.__cam] };
  });

async function settled(page: Page) {
  await page.waitForTimeout(500);
  let prev = JSON.stringify(await snapshot(page));
  for (let k = 0; k < 40; k++) {
    await page.waitForTimeout(150);
    const next = JSON.stringify(await snapshot(page));
    if (next === prev) return JSON.parse(next) as Awaited<ReturnType<typeof snapshot>>;
    prev = next;
  }
  return JSON.parse(prev) as Awaited<ReturnType<typeof snapshot>>;
}

/** Every painted badge: 14–17 px, overlaps its own avatar's corner, touches no other avatar or badge. */
function expectBadgeGeometry(s: { av: Rect[]; bd: Circle[] }, label: string) {
  for (const c of s.bd) {
    const d = c.r * 2;
    expect(d, `${label}: badge diameter`).toBeGreaterThanOrEqual(13.9);
    expect(d, `${label}: badge diameter`).toBeLessThanOrEqual(17.1);
    const own = s.av.filter((r) => Math.abs(r.x + r.w - (c.cx + 0.3 * d)) < 0.75 && Math.abs(r.y + r.h - (c.cy + 0.3 * d)) < 0.75);
    expect(own.length, `${label}: badge sits on its avatar's bottom-right corner`).toBeGreaterThan(0);
    for (const r of s.av) {
      if (own.includes(r)) continue;
      const nx = Math.max(r.x, Math.min(c.cx, r.x + r.w));
      const ny = Math.max(r.y, Math.min(c.cy, r.y + r.h));
      expect(Math.hypot(c.cx - nx, c.cy - ny), `${label}: badge clear of neighbouring avatar`).toBeGreaterThanOrEqual(c.r - 0.25);
    }
  }
  for (let i = 0; i < s.bd.length; i++)
    for (let j = i + 1; j < s.bd.length; j++) {
      const a = s.bd[i]!, b = s.bd[j]!;
      expect(Math.hypot(a.cx - b.cx, a.cy - b.cy), `${label}: badges apart`).toBeGreaterThanOrEqual(a.r + b.r - 0.25);
    }
}

/** Point on a badge that lies OUTSIDE every avatar (its protruding part). */
function protrusionPoint(c: Circle, av: Rect[]) {
  for (const [dx, dy] of [[0.6, 0.6], [0.75, 0.3], [0.3, 0.75], [0, 0.8], [0.8, 0]]) {
    const p = { x: c.cx + dx! * c.r, y: c.cy + dy! * c.r };
    if (!av.some((r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h)) return p;
  }
  return null;
}

/** "With explanations" is a checkbox inside Options (opened on demand). */
const explCheckbox = (page: Page) => page.getByRole("checkbox", { name: "With explanations" });
async function setExplanations(page: Page, on: boolean) {
  const opts = page.getByRole("button", { name: "Options" });
  if (!(await explCheckbox(page).isVisible())) await opts.click();
  if ((await explCheckbox(page).isChecked()) !== on) await explCheckbox(page).click();
  await expect(explCheckbox(page)).toBeChecked({ checked: on });
  await expect(explCheckbox(page).locator("xpath=..")).toContainText(on ? "ON" : "OFF");
  await opts.click();
  await expect(explCheckbox(page)).toBeHidden();
}
async function flipExplanationsRapidly(page: Page, times: number) {
  const opts = page.getByRole("button", { name: "Options" });
  await opts.click();
  for (let i = 0; i < times; i++) await explCheckbox(page).click();
  const on = await explCheckbox(page).isChecked();
  await opts.click();
  return on;
}
const avatarList = (page: Page) => page.getByRole("listbox", { name: /^Avatars in / });
const optionNames = async (page: Page) =>
  (await avatarList(page).getByRole("option").allTextContents()).map((t) => t.trim());
const fixtureNames = async (page: Page) => (await optionNames(page)).filter((n) => n.startsWith("@fexp_"));
const handleOf = (name: string) => name.split(",")[0]!.slice(1);

async function openGalaxy(page: Page, path = PATH) {
  await page.goto(path);
  await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await fixtureNames(page)).length, { timeout: 15_000 }).toBeGreaterThan(5);
}

async function tabTo(page: Page, isTarget: () => Promise<boolean>, what: string) {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Tab");
    if (await isTarget()) return;
  }
  throw new Error(`Tab never reached ${what}`);
}

async function statsText(page: Page) {
  await page.getByRole("button", { name: "Statistics" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toBeVisible();
  await expect(dlg).not.toContainText(/Loading/i, { timeout: 15_000 });
  const text = (await dlg.innerText()).replace(/\s+/g, " ");
  await page.keyboard.press("Escape");
  await expect(dlg).toBeHidden();
  return text;
}

for (const vp of [
  { name: "desktop", width: 1440, height: 900, touch: false },
  { name: "mobile", width: 390, height: 844, touch: true },
]) {
  test.describe(`explanation discovery (${vp.name})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.touch });

    test("filter on/off, scope, totals, labels, badge geometry and badge/avatar activation", async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      await instrument(page);
      await openGalaxy(page);

      // Default off; full roster with accurate accessible names.
      await expect(page.locator(".explanationToggle")).toHaveCount(0); // no standalone header chip
      await page.getByRole("button", { name: "Options" }).click();
      await expect(explCheckbox(page)).not.toBeChecked();
      await page.getByRole("button", { name: "Options" }).click();
      const fullAll = await optionNames(page);
      const full = fullAll.filter((n) => n.startsWith("@fexp_"));
      expect(full.length).toBe(SEEDS.length);
      for (const h of EXPLAINED) {
        expect(full.find((n) => handleOf(n) === h), `${h} label`).toMatch(new RegExp(`^@${h}, .+, Has stance explanation$`));
      }
      for (const n of full.filter((n) => !EXPLAINED.includes(handleOf(n)))) {
        expect(n, "unexplained / other-question label").not.toContain("Has stance explanation");
      }
      const totalsOff = await statsText(page);

      // Default view: badges present and geometrically clean.
      let s = await settled(page);
      expect(s.bd.length, "badges painted at default zoom").toBeGreaterThan(0);
      expectBadgeGeometry(s, "default");
      await page.screenshot({ path: testInfo.outputPath(`badges-default-${vp.name}.png`) });

      // On: only accounts explained for THIS question (other-question explanation excluded).
      await setExplanations(page, true);
      await expect.poll(async () => (await fixtureNames(page)).map(handleOf).sort()).toEqual([...EXPLAINED].sort());
      for (const n of await optionNames(page)) expect(n).toContain("Has stance explanation");
      expect(await statsText(page), "stance totals use every response, not the explanation subset").toBe(totalsOff);
      s = await settled(page);
      expectBadgeGeometry(s, "filtered");

      // Pointer/touch on the protruding badge opens details with explanation visible; camera unchanged.
      const camBefore = s.cam;
      const canvasBox = (await page.locator(MAIN).boundingBox())!;
      const target = s.bd.map((c) => ({ c, p: protrusionPoint(c, s.av) })).find((t) => t.p);
      expect(target, "a badge with an exposed protrusion").toBeTruthy();
      const px = canvasBox.x + target!.p!.x;
      const py = canvasBox.y + target!.p!.y;
      if (vp.touch) await page.touchscreen.tap(px, py);
      else await page.mouse.click(px, py);
      const card = page.locator(".selectedUserCard");
      await expect(card).toBeVisible();
      await expect(card.locator(".selectedUserCard__explanation")).toBeVisible();
      const handle = (await card.locator(".selectedUserCard__handle").innerText()).replace(/^@/, "");
      expect(EXPLAINED).toContain(handle);
      const sel = await settled(page);
      expect(sel.cam, "badge activation does not move the cloud").toEqual(camBefore);
      expectBadgeGeometry(sel, "selected enlarged");
      await page.screenshot({ path: testInfo.outputPath(`badges-selected-${vp.name}.png`) });

      // Pointer/touch on a marked avatar body opens the same details.
      const body = sel.av.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));
      const bx = canvasBox.x + body.x + body.w * 0.35;
      const by = canvasBox.y + body.y + body.h * 0.35;
      if (vp.touch) await page.touchscreen.tap(bx, by);
      else await page.mouse.click(bx, by);
      await expect(card.locator(".selectedUserCard__explanation")).toBeVisible();

      // Off restores the full roster; quick toggles end consistent.
      await setExplanations(page, false);
      await expect.poll(async () => (await optionNames(page)).length).toBe(fullAll.length);
      expect(await flipExplanationsRapidly(page, 5), "odd number of rapid flips ends ON").toBe(true);
      await expect.poll(async () => (await fixtureNames(page)).map(handleOf).sort()).toEqual([...EXPLAINED].sort());
      await setExplanations(page, false);
      await expect.poll(async () => (await optionNames(page)).length).toBe(fullAll.length);

      // Zoomed out (dense): badges may hide but never collide; filter still finds them all.
      const c = (await page.locator(MAIN).boundingBox())!;
      await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
      for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 300);
      s = await settled(page);
      expectBadgeGeometry(s, "zoomed out");
      await page.screenshot({ path: testInfo.outputPath(`badges-zoomed-out-${vp.name}.png`) });
      await setExplanations(page, true);
      await expect.poll(async () => (await fixtureNames(page)).map(handleOf).sort()).toEqual([...EXPLAINED].sort());
      await setExplanations(page, false);

      // Zoomed in: badges stay 14–17 px (screen space), still clean.
      await openGalaxy(page);
      const c2 = (await page.locator(MAIN).boundingBox())!;
      await page.mouse.move(c2.x + c2.width / 2, c2.y + c2.height / 2);
      for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -300);
      s = await settled(page);
      expectBadgeGeometry(s, "zoomed in");
      await page.screenshot({ path: testInfo.outputPath(`badges-zoomed-in-${vp.name}.png`) });
    });

    test("filtered emptiness is explained truthfully and other questions keep their own scope", async ({ page }) => {
      test.setTimeout(120_000);
      await openGalaxy(page);
      // X join year 2006 → only fexp_y2006 (unexplained). No repo fixture uses 2006.
      await page.getByRole("button", { name: "Options" }).click();
      await page.getByRole("checkbox", { name: /^X join date/ }).check();
      const maxYear = page.getByLabel("Maximum X join year");
      await maxYear.focus();
      await maxYear.press("Home");
      await page.getByRole("button", { name: "Options" }).click();
      await expect.poll(async () => (await fixtureNames(page)).map(handleOf)).toEqual(["fexp_y2006"]);
      await setExplanations(page, true);
      const empty = page.getByTestId("explanations-empty");
      await expect(empty).toBeVisible();
      await expect(empty).toContainText("1 response is hidden");
      await expect(page.locator(".galaxyEmptyState__msg", { hasText: "Be the first" })).toHaveCount(0);
      await setExplanations(page, false);
      await expect(empty).toBeHidden();
      await expect.poll(async () => (await fixtureNames(page)).map(handleOf)).toEqual(["fexp_y2006"]);

      // Options persist between visits now: turn the join-year filter back off so the
      // other question is judged on its explanations scope alone.
      await page.getByRole("button", { name: "Options" }).click();
      await page.getByRole("checkbox", { name: /^X join date/ }).uncheck();
      await page.getByRole("button", { name: "Options" }).click();

      // On the other question, fexp_otherq IS explained.
      await openGalaxy(page, "/bip/448").catch(() => undefined);
      await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible();
      await setExplanations(page, true);
      await expect
        .poll(async () => (await fixtureNames(page)).map(handleOf))
        .toEqual(["fexp_otherq"]);
    });
  });
}

test.describe("keyboard and partial explanations (desktop)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("real keyboard: toggle, avatar navigation with visible focus, link-only and text-only details", async ({ page }) => {
    test.setTimeout(150_000);
    await instrument(page);
    // Narrow contract mock: the real API cannot yet return a text-only explanation.
    await page.route(/\/api\/community\?proposal=bip460(&|$)/, async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      const list = Array.isArray(json) ? json : json.accounts;
      for (const a of list) {
        if (String(a.handle).toLowerCase() === "fexp_textmock") {
          a.stance_explanation = {
            proposal_id: PROPOSAL,
            stance_at_verification: "approve",
            tweet_text: "Text-only reason, no post link.",
            canonical_url: "",
          };
        }
      }
      await route.fulfill({ response: res, json });
    });
    await openGalaxy(page);

    // Toggle by keyboard.
    await page.locator("body").click({ position: { x: 5, y: 5 } }).catch(() => undefined);
    const optionsBtn = page.getByRole("button", { name: "Options" });
    await tabTo(page, () => optionsBtn.evaluate((el) => el === document.activeElement), "Options");
    await page.keyboard.press("Enter");
    await tabTo(page, () => explCheckbox(page).evaluate((el) => el === document.activeElement), "the checkbox");
    await page.keyboard.press("Space");
    await expect(explCheckbox(page)).toBeChecked();
    await expect
      .poll(async () => (await fixtureNames(page)).map(handleOf).sort())
      .toEqual([...EXPLAINED, "fexp_textmock"].sort());
    await page.keyboard.press("Space");
    await expect(explCheckbox(page)).not.toBeChecked();
    await optionsBtn.focus();
    await page.keyboard.press("Enter"); // close Options by keyboard
    await expect(explCheckbox(page)).toBeHidden();

    // Reach the avatar list by Tab; focus is visible (hint chip + canvas ring).
    await tabTo(page, () => avatarList(page).evaluate((el) => el === document.activeElement), "the avatar list");
    const hint = page.locator(".avatarKeyboardNav__hint");
    await expect(hint).toBeVisible();
    await expect(avatarList(page)).toHaveAttribute("aria-activedescendant", /.+/);

    const focusOn = async (h: string) => {
      await page.keyboard.press("Home");
      for (let i = 0; i < 200; i++) {
        if ((await hint.locator(".avatarKeyboardNav__hintLabel").innerText()).startsWith(`@${h},`)) return;
        await page.keyboard.press("ArrowRight");
      }
      throw new Error(`never focused @${h}`);
    };

    // Link-only explanation: link shown, no text block.
    await focusOn("fexp_link");
    await expect(hint).toContainText("Has stance explanation");
    // Baseline after the filter on/off (a deliberate membership change may refit).
    const camStart = (await settled(page)).cam;
    await page.keyboard.press("Enter");
    const card = page.locator(".selectedUserCard");
    await expect(card.locator(".selectedUserCard__handle")).toHaveText("@fexp_link");
    await expect(card.locator(".selectedUserCard__explanationLink")).toHaveAttribute("href", /^https:\/\/x\.com\/fexp_link\/status\//);
    await expect(card.locator(".selectedUserCard__explanationLink")).toHaveAttribute("target", "_blank");
    await expect(card.locator(".selectedUserCard__explanationText")).toHaveCount(0);
    expect((await settled(page)).cam, "keyboard activation does not move the cloud").toEqual(camStart);
    // Focus stayed on the list (not stolen by the card).
    expect(await avatarList(page).evaluate((el) => el === document.activeElement)).toBe(true);

    // Text-only explanation (mocked DTO): text shown, no link.
    await focusOn("fexp_textmock");
    await page.keyboard.press(" ");
    await expect(card.locator(".selectedUserCard__handle")).toHaveText("@fexp_textmock");
    await expect(card.locator(".selectedUserCard__explanationText")).toHaveText("Text-only reason, no post link.");
    await expect(card.locator(".selectedUserCard__explanationLink")).toHaveCount(0);

    // Both: text and link.
    await focusOn("fexp_both");
    await page.keyboard.press("Enter");
    await expect(card.locator(".selectedUserCard__explanationText")).toHaveText("Freezing coins is theft, full stop.");
    await expect(card.locator(".selectedUserCard__explanationLink")).toBeVisible();
    // The explanation link is reachable by Tab from the card's profile link.
    await card.locator(".selectedUserCard__handle").focus();
    await page.keyboard.press("Tab");
    expect(await card.locator(".selectedUserCard__explanationLink").evaluate((el) => el === document.activeElement)).toBe(true);
    await avatarList(page).focus();

    // Unexplained avatar: details without an explanation block.
    await focusOn("fexp_plain0");
    await expect(hint).not.toContainText("Has stance explanation");
    await page.keyboard.press("Enter");
    await expect(card.locator(".selectedUserCard__handle")).toHaveText("@fexp_plain0");
    await expect(card.locator(".selectedUserCard__explanation")).toHaveCount(0);

    // Focus that lands on an off-screen avatar is announced visibly, not hidden.
    const box = (await page.locator(MAIN).boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + box.height - 20);
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -300);
    await page.mouse.move(box.x + box.width - 5, 5);
    await avatarList(page).focus();
    let sawOffscreen = false;
    await page.keyboard.press("Home");
    for (let i = 0; i < 200 && !sawOffscreen; i++) {
      await page.waitForTimeout(30);
      if ((await hint.getAttribute("data-offscreen")) === "1") sawOffscreen = true;
      else await page.keyboard.press("ArrowRight");
    }
    expect(sawOffscreen, "an off-screen avatar was focused").toBe(true);
    await expect(hint.locator(".avatarKeyboardNav__hintOff")).toBeVisible();
    // Leaving the list removes the hint; nothing traps focus.
    await page.keyboard.press("Tab");
    await expect(hint).toHaveCount(0);
  });
});

/** Header parts never overlap each other and stay on screen. */
async function expectHeaderClear(page: Page, label: string) {
  const boxes = await page.evaluate(() => {
    const pick = (name: string, sel: string) => {
      const el = document.querySelector(sel);
      const r = el?.getBoundingClientRect();
      return r && r.width > 0 && r.height > 0 ? { name, l: r.left, r: r.right, t: r.top, b: r.bottom } : null;
    };
    return [
      pick("brand", ".appHeader__brand"),
      pick("search", ".appHeader__search"),
      pick("title", ".galaxyHeaderNav__titleRow"),
      pick("description", ".galaxyHeaderNav__description"),
      pick("account", ".appHeader__controls > div:last-child"),
    ].filter(Boolean) as { name: string; l: number; r: number; t: number; b: number }[];
  });
  const width = page.viewportSize()!.width;
  expect(boxes.map((b) => b.name), `${label}: header parts present`).toEqual(
    expect.arrayContaining(["brand", "title", "description", "account"])
  );
  for (const b of boxes) {
    expect(b.l, `${label}: ${b.name} on screen`).toBeGreaterThanOrEqual(-0.5);
    expect(b.r, `${label}: ${b.name} on screen`).toBeLessThanOrEqual(width + 0.5);
  }
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!;
      if (a.name === "title" && b.name === "description") continue;
      const overlap = a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
      expect(overlap, `${label}: ${a.name} overlaps ${b.name}`).toBe(false);
    }
}

test.describe("header layout", () => {
  const WIDTHS = [320, 390, 600, 721, 800, 900, 1000, 1100, 1299, 1300, 1440, 1906];

  test("no overlaps at any width, signed out", async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    for (const path of ["/bip/54", "/"]) {
      await page.goto(path);
      await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible({ timeout: 30_000 });
      for (const w of WIDTHS) {
        await page.setViewportSize({ width: w, height: 900 });
        await expectHeaderClear(page, `signed out ${path} @${w}`);
      }
    }
    await page.goto("/bip/54");
    for (const w of [1440, 390]) {
      await page.setViewportSize({ width: w, height: 900 });
      const logo = (await page.locator(".appHeader__brand img").boundingBox())!;
      expect([Math.round(logo.width), Math.round(logo.height)], `logo @${w}`).toEqual([20, 20]);
    }
    await page.setViewportSize({ width: 900, height: 900 });
    await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("header-900-signed-out.png") });
  });

  test("no overlaps at any width, signed in with a stance", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 900, height: 900 });
    await mockOAuthLogin(page, { e2eUser: "hdr_signed_in", path: "/bip/54" });
    const chooser = await ensureStanceChoiceDialogOpen(page);
    await chooser.getByRole("button", { name: "Against", exact: true }).click();
    await chooser.getByRole("button", { name: "Save", exact: true }).click();
    await expect(chooser).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible({ timeout: 30_000 });
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: 900 });
      await expectHeaderClear(page, `signed in @${w}`);
    }
    await page.setViewportSize({ width: 900, height: 900 });
    await page.screenshot({ path: testInfo.outputPath("header-900-signed-in.png") });
  });
});
