/**
 * Quantum coin-freeze landing topic: real API + built dist + Postgres (mock OAuth).
 * Runs after launch-backend.spec.ts (alphabetical), which never answers the topic,
 * so the topic galaxy starts empty here on a fresh CI database.
 */
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  attachE2ELoginRoute,
  e2eHandleForUser,
  ensureStanceChoiceDialogOpen,
  expectMeStance,
  fetchMe,
  fetchStanceHistoryItems,
  mockOAuthLogin,
  saveStanceViaUi,
  stanceChoiceDialog,
} from "./helpers";

const REAL = process.env.E2E_REAL_BACKEND === "1";
const TOPIC = "quantum-freeze";
const V2_KEY = "consensushealth:loginReturn:v2";
const V1_KEY = "consensushealth:loginReturn:v1";
const MARKER = "consensushealth_login_return";
const ATTEMPT_A = "3f2b8c1e-9a4d-4e2b-8f1a-0c9d8e7f6a5b";
const ATTEMPT_B = "11111111-2222-4333-8444-555555555555";
const WHITE = "rgb(255, 255, 255)";
const BIP_NEUTRAL_GREY = "rgb(156, 163, 175)";

const VIEWPORTS = [
  { name: "phone", width: 390, height: 844 },
  { name: "narrow", width: 320, height: 640 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "1280", width: 1280, height: 800 },
  { name: "1920", width: 1920, height: 1080 },
] as const;

test.beforeEach(() => {
  test.skip(!REAL, "Requires TEST_DATABASE_URL / E2E_DATABASE_URL (always set in CI)");
});

function dbUrl(): string {
  return String(process.env.E2E_DATABASE_URL || process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "").trim();
}

/** Record every galaxy header title and whether the overview ever attached, from first paint. */
async function installViewRecorder(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __chSeen: { headers: string[]; overview: boolean; stancePosts: number } };
    w.__chSeen = { headers: [], overview: false, stancePosts: 0 };
    const check = () => {
      if (document.querySelector(".consensusOverview")) w.__chSeen.overview = true;
      const h = document.querySelector(".galaxyHeaderNav__current");
      const t = h?.textContent?.trim();
      if (t && !w.__chSeen.headers.includes(t)) w.__chSeen.headers.push(t);
    };
    new MutationObserver(check).observe(document, { subtree: true, childList: true, characterData: true });
    const origFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (/\/api\/stance(\?|$)/.test(url) && String(init?.method || "GET").toUpperCase() === "POST") {
        w.__chSeen.stancePosts += 1;
      }
      return origFetch(input, init);
    };
  });
}

async function seen(page: Page) {
  return page.evaluate(
    () => (window as unknown as { __chSeen: { headers: string[]; overview: boolean; stancePosts: number } }).__chSeen
  );
}

async function headerTitle(page: Page) {
  return page.locator(".galaxyHeaderNav__current");
}

async function expectLanding(page: Page) {
  await expect(await headerTitle(page)).toHaveText("Coin freeze", { timeout: 30_000 });
  expect(new URL(page.url()).pathname).toBe("/");
}

async function seedSnapshot(page: Page, snap: unknown, key = V2_KEY) {
  await page.evaluate(
    ({ k, v }) => sessionStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)),
    { k: key, v: snap }
  );
}

function snapshotFor(path: string, routeKind: string, proposalId: string | null, attemptId = ATTEMPT_A, ts?: number) {
  return { v: 2, ts: ts ?? Date.now(), attemptId, returnPath: path, routeKind, proposalId, accounts: [], selectedHandle: null };
}

async function storageKey(page: Page, key = V2_KEY) {
  return page.evaluate((k) => sessionStorage.getItem(k), key);
}

async function markerCookie(page: Page) {
  return (await page.context().cookies()).find((c) => c.name === MARKER) || null;
}

/** Popup-blocked fallback login started from `path`. Returns after the browser lands back. */
async function fallbackLogin(page: Page, opts: { path: string; e2eUser?: string; e2eFail?: "deny" | "token" | "expired" }) {
  await page.addInitScript(() => {
    window.open = () => null;
  });
  const detach = await attachE2ELoginRoute(page, { e2eUser: opts.e2eUser, e2eFail: opts.e2eFail });
  try {
    await page.goto(opts.path);
    await expect(page.getByText("Consensus Health").first()).toBeVisible({ timeout: 30_000 });
    // /auth/x/login and a successful /auth/x/callback are redirect-only (no document
    // load), so observe the requests instead of waiting for a load at those URLs.
    const loginReq = page.waitForRequest(
      (r) => r.isNavigationRequest() && new URL(r.url()).pathname === "/auth/x/login",
      { timeout: 30_000 }
    );
    const callbackRes = page.waitForResponse((r) => new URL(r.url()).pathname === "/auth/x/callback", {
      timeout: 30_000,
    });
    await page.getByRole("button", { name: /Login with/i }).click();
    const attempt = new URL((await loginReq).url()).searchParams.get("attempt");
    const callback = await callbackRes;
    if (opts.e2eFail) {
      expect(callback.status()).toBeGreaterThanOrEqual(400);
      expect(await callback.headerValue("location")).toBeNull();
    } else {
      expect(callback.status()).toBe(302);
      const location = (await callback.headerValue("location")) || "";
      expect(new URL(location, page.url()).pathname).toBe("/");
      await page.waitForURL((u) => !u.pathname.startsWith("/auth/"), { timeout: 30_000 });
    }
    return { attempt };
  } finally {
    await detach();
  }
}

test.describe("Q1 — landing on / (signed out)", () => {
  for (const width of [390, 1280]) {
    for (const activation of ["click", "Enter", "Space"]) {
      test(`opening question info closes the proposals dropdown (${width}px, ${activation})`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await page.goto("/");
        await expectLanding(page);
        const trigger = page.locator(".galaxyHeaderNav__trigger");
        await trigger.click();
        const menu = page.getByRole("listbox", { name: "Proposals and questions" });
        await expect(menu).toBeVisible();
        const info = page.locator(".galaxyHeaderNav__topicInfoToggle");
        if (activation === "click") await info.click();
        else {
          await info.focus();
          await page.keyboard.press(activation);
        }
        await expect(menu).toHaveCount(0);
        await expect(trigger).toHaveAttribute("aria-expanded", "false");
        const panel = page.locator(".galaxyHeaderNav__topicInfoPanel");
        await expect(panel).toBeVisible();
        await expect(panel.getByRole("heading", { name: "About this question" })).toBeVisible();
        await expect(info).toBeFocused();
        await expectLanding(page);
        await info.click();
        await expect(panel).toBeHidden();
        await trigger.click();
        await expect(menu).toBeVisible();
        await menu.getByRole("option", { name: /BIP54/ }).click();
        await expect(await headerTitle(page)).toHaveText("BIP54");
      });
    }
  }

  for (const vp of VIEWPORTS) {
    test(`/ opens the freeze question without overview/BIP110 flash at ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await installViewRecorder(page);
      await page.goto("/");
      await expectLanding(page);
      await expect(page.locator(".galaxyHeaderNav__description")).toHaveText("Freeze coins to prevent quantum theft?");
      await expect(page).toHaveTitle("Consensus Health · Coin freeze");
      const s = await seen(page);
      expect(s.overview).toBe(false);
      expect(s.headers).toEqual(["Coin freeze"]);
      expect(s.stancePosts).toBe(0);
      expect((await fetchMe(page)).body).toBeNull();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  for (const vp of [
    { width: 320, height: 640 },
    { width: 390, height: 844 },
  ]) {
    test(`About-this-question disclosure stays inside a ${vp.width}px viewport`, async ({ page }) => {
      await page.setViewportSize(vp);
      await page.goto("/");
      await expectLanding(page);
      const toggle = page.locator(".galaxyHeaderNav__topicInfoToggle");
      await expect(toggle).toHaveAttribute("aria-label", "About this question: Coin freeze");
      await toggle.focus();
      await page.keyboard.press("Enter");
      const panel = page.locator(".galaxyHeaderNav__topicInfoPanel");
      await expect(panel).toBeVisible();
      await expect(panel.getByRole("heading", { name: "About this question" })).toBeVisible();
      await expect(panel.getByText("Why some say no")).toBeVisible();
      await expect(panel.getByRole("link", { name: /BIP-360/ })).toHaveAttribute("href", /bip-0360\.mediawiki$/);
      const box = await panel.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await page.keyboard.press("Enter");
      await expect(panel).toBeHidden();
    });
  }
});

test.describe("Q2 — popup-blocked login return (real callback marker)", () => {
  test("empty topic galaxy: returns to /topic/quantum-freeze and shows its real empty state", async ({ page }) => {
    await installViewRecorder(page);
    const { attempt } = await fallbackLogin(page, { path: `/topic/${TOPIC}`, e2eUser: "qf_ret_empty" });
    expect(attempt).toMatch(/^[0-9a-f-]{36}$/);
    await page.waitForURL((u) => u.pathname === `/topic/${TOPIC}`, { timeout: 30_000 });
    await expect(await headerTitle(page)).toHaveText("Coin freeze");
    await expect(page.getByText("No answers yet. Be the first to answer this question.")).toBeAttached({
      timeout: 30_000,
    });
    expect((await seen(page)).headers).toEqual(["Coin freeze"]);
    expect(await markerCookie(page)).toBeNull();
    expect(await storageKey(page)).toBeNull();
    const me = await fetchMe(page);
    expect((me.body as { handle?: string }).handle).toBe(e2eHandleForUser("qf_ret_empty"));
  });

  test("started on /bip/54: lands back on /bip/54 with no foreign galaxy painted", async ({ page }) => {
    await installViewRecorder(page);
    await fallbackLogin(page, { path: "/bip/54", e2eUser: "qf_ret_bip54" });
    await page.waitForURL((u) => u.pathname === "/bip/54", { timeout: 30_000 });
    await expect(await headerTitle(page)).toHaveText("BIP54", { timeout: 30_000 });
    const s = await seen(page);
    expect(s.headers).toEqual(["BIP54"]);
    expect(s.overview).toBe(false);
    expect(await markerCookie(page)).toBeNull();
    expect(await storageKey(page)).toBeNull();
  });

  test("started on /: lands on / (landing topic)", async ({ page }) => {
    await fallbackLogin(page, { path: "/", e2eUser: "qf_ret_root" });
    await expectLanding(page);
    expect(await markerCookie(page)).toBeNull();
  });

  test("started on /overview: returns to the overview", async ({ page }) => {
    await fallbackLogin(page, { path: "/overview", e2eUser: "qf_ret_overview" });
    await page.waitForURL((u) => u.pathname === "/overview", { timeout: 30_000 });
    await expect(page.getByRole("region", { name: "Consensus Overview" })).toBeVisible({ timeout: 30_000 });
  });

  for (const e2eFail of ["deny", "token", "expired"] as const) {
    test(`failed fallback login (${e2eFail}) never sets the completion marker`, async ({ page }) => {
      await fallbackLogin(page, { path: "/bip/54", e2eFail });
      expect(await markerCookie(page)).toBeNull();
      expect((await page.context().cookies()).find((c) => c.name === "consensushealth_oauth_attempt")).toBeFalsy();
      await page.goto("/");
      await expectLanding(page);
      expect(await storageKey(page)).toBeNull();
      expect((await fetchMe(page)).body).toBeNull();
    });
  }
});

test.describe("Q3 — abandoned, stale, legacy, malformed and cross-tab snapshots", () => {
  test("abandoned attempt (no marker): ordinary visit to / stays on landing and destroys the snapshot", async ({ page }) => {
    await page.goto("/");
    await expectLanding(page);
    await seedSnapshot(page, snapshotFor("/bip/54", "proposal", "bip54"));
    await page.goto("/");
    await expectLanding(page);
    expect(await storageKey(page)).toBeNull();
    await page.reload();
    await expectLanding(page);
  });

  test("already authenticated + abandoned snapshot: / stays on landing", async ({ page }) => {
    await mockOAuthLogin(page, { e2eUser: "qf_auth_abandon", path: "/" });
    await seedSnapshot(page, snapshotFor("/bip/54", "proposal", "bip54"));
    await page.goto("/");
    await expectLanding(page);
    expect(await storageKey(page)).toBeNull();
    expect((await fetchMe(page)).body).not.toBeNull();
  });

  test("another tab's marker is ignored and left in place", async ({ page, context }) => {
    await page.goto("/");
    await expectLanding(page);
    await context.addCookies([{ name: MARKER, value: ATTEMPT_B, url: new URL(page.url()).origin }]);
    await seedSnapshot(page, snapshotFor("/bip/54", "proposal", "bip54", ATTEMPT_A));
    await page.goto("/");
    await expectLanding(page);
    expect((await markerCookie(page))?.value).toBe(ATTEMPT_B);
    expect(await storageKey(page)).toBeNull();
  });

  test("two tabs: B completes a fallback login, abandoned tab A still opens landing", async ({ page, context }) => {
    await page.goto("/");
    await expectLanding(page);
    await seedSnapshot(page, snapshotFor("/bip/460", "proposal", "bip460", ATTEMPT_A));
    const tabB = await context.newPage();
    await fallbackLogin(tabB, { path: "/bip/448", e2eUser: "qf_tab_b" });
    await tabB.waitForURL((u) => u.pathname === "/bip/448", { timeout: 30_000 });
    await expect(await headerTitle(tabB)).toHaveText("BIP448", { timeout: 30_000 });
    await page.goto("/");
    await expectLanding(page);
    await tabB.close();
  });

  const invalid: Array<[string, (now: number) => unknown, string?]> = [
    ["stale", (now) => snapshotFor("/bip/54", "proposal", "bip54", ATTEMPT_A, now - 11 * 60 * 1000)],
    ["future", (now) => snapshotFor("/bip/54", "proposal", "bip54", ATTEMPT_A, now + 60 * 60 * 1000)],
    ["mismatched proposal", () => snapshotFor("/bip/54", "proposal", "bip110")],
    ["protocol-relative path", () => snapshotFor("//evil.example", "proposal", "bip54")],
    ["absolute URL", () => snapshotFor("https://evil.example/", "landing", TOPIC)],
    ["unknown route", () => snapshotFor("/bip/999", "proposal", "bip999")],
    ["malformed JSON", () => "{not json"],
    ["legacy v1 under v1 key", (now) => ({ ts: now, accounts: [{ handle: "x" }], selectedHandle: null }), V1_KEY],
  ];
  for (const [name, make, key] of invalid) {
    test(`${name} snapshot with a matching marker is rejected`, async ({ page, context }) => {
      await page.goto("/");
      await expectLanding(page);
      const origin = new URL(page.url()).origin;
      await context.addCookies([{ name: MARKER, value: ATTEMPT_A, url: origin }]);
      await seedSnapshot(page, make(Date.now()), key);
      await page.goto("/");
      await expectLanding(page);
      expect(new URL(page.url()).origin).toBe(origin);
      expect(await storageKey(page, key || V2_KEY)).toBeNull();
    });
  }
});

test.describe("Q4 — answering the question", () => {
  for (const width of [320, 390]) {
    test(`answer labels fit a ${width}px phone without the legal notice`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 844 });
      await mockOAuthLogin(page, { e2eUser: `qf_labels_${width}`, path: "/" });
      const dialog = await ensureStanceChoiceDialogOpen(page);
      await expect(dialog.getByRole("button", { name: "Got it", exact: true })).toHaveCount(0);
      for (const name of ["Never freeze", "Undecided", "Freeze vulnerable coins"]) {
        const button = dialog.getByRole("button", { name, exact: true });
        await expect(button).toBeVisible();
        const box = await button.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        expect(await button.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      }
      await page.screenshot({ path: testInfo.outputPath("answer-labels.png") });
    });
  }

  test("no answer is recorded without an explicit Save; card opens with nothing selected", async ({ page }) => {
    await installViewRecorder(page);
    await mockOAuthLogin(page, { e2eUser: "qf_nosave", path: "/" });
    const dialog = await ensureStanceChoiceDialogOpen(page);
    await expect(dialog.getByRole("group", { name: "Answer options" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Got it", exact: true })).toHaveCount(0);
    await expect(dialog.getByText("Stances are public. See", { exact: false })).toHaveCount(0);
    await expect(dialog.getByText("Freeze coins to prevent quantum theft?")).toBeVisible();
    for (const name of ["Never freeze", "Undecided", "Freeze vulnerable coins"]) {
      await expect(dialog.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "false");
    }
    await expect(dialog.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await dialog.getByRole("button", { name: "Not now" }).click();
    await expect(stanceChoiceDialog(page)).toHaveCount(0);
    expect((await seen(page)).stancePosts).toBe(0);
    const me = await fetchMe(page);
    expect((me.body as { proposal_stances: Record<string, string | null> }).proposal_stances[TOPIC]).toBeNull();
  });

  test("first-time Undecided is saved for the topic only, renders white, and never touches BIP110 mirrors", async ({
    page,
  }) => {
    await mockOAuthLogin(page, { e2eUser: "qf_dontknow", path: "/" });
    const dialog = await ensureStanceChoiceDialogOpen(page);
    const colors = await dialog.evaluate((el) => {
      const out: Record<string, string> = {};
      for (const b of el.querySelectorAll<HTMLButtonElement>("button[data-stance]")) {
        out[b.dataset.stance!] = getComputedStyle(b).color;
      }
      return out;
    });
    expect(colors).toEqual({ against: "rgb(239, 68, 68)", neutral: WHITE, approve: "rgb(34, 197, 94)" });

    await saveStanceViaUi(page, "Undecided");
    await expectMeStance(page, TOPIC, "neutral");
    const chip = page.locator(".stanceSeg--white.is-active");
    await expect(chip).toHaveText("Undecided");
    // .stanceSeg transitions border-color; assert the settled rendered colour.
    await expect.poll(() => chip.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(WHITE);

    // Statistics donut uses white for the middle answer.
    await page.getByRole("button", { name: /^Statistics$/ }).first().click();
    const stats = page.getByRole("dialog").filter({ hasText: "Coin freeze Statistics" });
    await expect(stats).toBeVisible({ timeout: 30_000 });
    await expect(stats.getByRole("button", { name: "Privacy", exact: true })).toBeVisible();
    await expect(stats.getByRole("button", { name: "Terms", exact: true })).toBeVisible();
    await expect(stats.getByText("Current answers · open question")).toBeVisible();
    await expect
      .poll(async () => stats.evaluate((el) => [...el.querySelectorAll("svg circle")].map((c) => c.getAttribute("stroke"))))
      .toContain("#ffffff");
    await expect(stats.getByText("Undecided", { exact: true }).first()).toBeVisible();

    await page.reload();
    await expect(page.locator(".stanceSeg--white.is-active")).toHaveText("Undecided", { timeout: 30_000 });

    const me = (await fetchMe(page)).body as { x_user_id: string; proposal_stances: Record<string, string | null> };
    expect(me.proposal_stances).toMatchObject({ [TOPIC]: "neutral", bip110: null, bip54: null });
    const pool = new pg.Pool({ connectionString: dbUrl(), max: 1 });
    try {
      const { rows } = await pool.query(
        `SELECT
           (SELECT stance FROM community_users WHERE x_user_id = $1) AS legacy_stance,
           (SELECT COUNT(*)::int FROM stance_history WHERE x_user_id = $1) AS legacy_history,
           (SELECT COUNT(*)::int FROM stance_events WHERE x_user_id = $1) AS legacy_events,
           (SELECT array_agg(proposal_id ORDER BY proposal_id) FROM user_proposal_stances WHERE x_user_id = $1) AS canon,
           (SELECT COUNT(*)::int FROM user_proposal_stance_history WHERE x_user_id = $1 AND proposal_id = $2) AS topic_history`,
        [me.x_user_id, TOPIC]
      );
      expect(rows[0]).toEqual({
        legacy_stance: null,
        legacy_history: 0,
        legacy_events: 0,
        canon: [TOPIC],
        topic_history: 1,
      });
    } finally {
      await pool.end();
    }
  });

  for (const [user, label, api, chipLabel] of [
    ["qf_no", "Never freeze", "against", "Never freeze"],
    ["qf_yes", "Freeze vulnerable coins", "approve", "Freeze coins"],
  ] as const) {
    test(`${label} persists under the topic only`, async ({ page }) => {
      await mockOAuthLogin(page, { e2eUser: user, path: `/topic/${TOPIC}` });
      await saveStanceViaUi(page, label);
      await expectMeStance(page, TOPIC, api);
      await page.reload();
      await expect(page.locator(".stanceSeg.is-active")).toHaveText(chipLabel, { timeout: 30_000 });
      const me = (await fetchMe(page)).body as { proposal_stances: Record<string, string | null> };
      expect(me.proposal_stances.bip54).toBeNull();
      expect(me.proposal_stances.bip110).toBeNull();
    });
  }

  test("topic answer change + explanation: scoped history and explanation persist; BIP data untouched", async ({
    page,
  }) => {
    const user = "qf_change";
    const handle = e2eHandleForUser(user);
    await mockOAuthLogin(page, { e2eUser: user, path: "/" });
    const bip54Before = await page.evaluate(async () => (await fetch("/api/stance-history?proposal=bip54&limit=50")).json());

    await saveStanceViaUi(page, "Never freeze");
    await expectMeStance(page, TOPIC, "against");

    // Change the answer and attach a verified own-post explanation in one Save (E2E oEmbed stub).
    const dialog = await ensureStanceChoiceDialogOpen(page);
    await dialog.getByRole("button", { name: "Freeze vulnerable coins", exact: true }).click();
    await dialog.getByLabel(/Explain your stance on X/i).fill(`https://x.com/${handle}/status/4444444444444444444`);
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(stanceChoiceDialog(page)).toHaveCount(0, { timeout: 30_000 });
    await expectMeStance(page, TOPIC, "approve");

    await page.reload();
    await expect(page.locator(".stanceSeg.is-active")).toHaveText("Freeze coins", { timeout: 30_000 });
    const me = (await fetchMe(page)).body as {
      proposal_stances: Record<string, string | null>;
      proposal_explanations: Record<string, { canonical_url?: string } | null | undefined>;
    };
    expect(me.proposal_stances[TOPIC]).toBe("approve");
    expect(me.proposal_explanations[TOPIC]?.canonical_url).toMatch(/4444444444444444444/);
    for (const bip of ["bip110", "bip54", "bip448", "bip460"]) {
      expect(me.proposal_stances[bip], bip).toBeNull();
      expect(me.proposal_explanations[bip] ?? null, bip).toBeNull();
    }

    // Topic history for this user (per-user form, oldest first): exactly the two transitions.
    const hist = await fetchStanceHistoryItems(page, TOPIC, handle);
    expect(hist.status).toBe(200);
    const mine = (hist.items as Array<{ previous_stance: string | null; new_stance: string }>).map((i) => [
      i.previous_stance ?? null,
      i.new_stance,
    ]);
    expect(mine).toEqual([
      [null, "against"],
      ["against", "approve"],
    ]);

    // Public topic surface shows the explanation; BIP54 history is unchanged.
    const community = await page.evaluate(
      async ({ t }) => (await fetch(`/api/community?proposal=${t}`)).json(),
      { t: TOPIC }
    );
    const row = (community.accounts as Array<{ handle: string; stance: string; stance_explanation?: { canonical_url?: string } | null }>).find(
      (a) => a.handle === handle
    );
    expect(row?.stance).toBe("approve");
    expect(row?.stance_explanation?.canonical_url).toMatch(/4444444444444444444/);
    const bip54After = await page.evaluate(async () => (await fetch("/api/stance-history?proposal=bip54&limit=50")).json());
    expect(bip54After.items).toEqual(bip54Before.items);
    expect((await fetchStanceHistoryItems(page, "bip54", handle)).items).toEqual([]);
  });

  test("BIP-54 keeps Against / Neutral / Approve and its grey Neutral", async ({ page }) => {
    await mockOAuthLogin(page, { e2eUser: "qf_bip_unchanged", path: "/bip/54" });
    const dialog = await ensureStanceChoiceDialogOpen(page);
    await expect(dialog.getByRole("group", { name: "Stance options" })).toBeVisible();
    for (const name of ["Against", "Neutral", "Approve"]) {
      await expect(dialog.getByRole("button", { name, exact: true })).toBeVisible();
    }
    const neutral = dialog.locator('button[data-stance="neutral"]');
    expect(await neutral.evaluate((el) => getComputedStyle(el).color)).toBe(BIP_NEUTRAL_GREY);
    await expect(dialog.getByText(/Undecided|freeze/)).toHaveCount(0);
  });

  test("topic community / stats contain only topic answers (no seed or BIP voters)", async ({ page }) => {
    await page.goto("/");
    const body = await page.evaluate(async (t) => (await fetch(`/api/community?proposal=${t}`)).json(), TOPIC);
    expect(body.proposal_id).toBe(TOPIC);
    const handles = (body.accounts as Array<{ handle: string }>).map((a) => a.handle).sort();
    // Exactly the users who answered in Q4 — no seeds, no BIP-only voters, no non-answering logins.
    expect(handles).toEqual(["qf_change", "qf_dontknow", "qf_no", "qf_yes"].map((k) => e2eHandleForUser(k)).sort());
    const bip110 = await page.evaluate(async () => (await fetch(`/api/community?proposal=bip110`)).json());
    expect(Array.isArray(bip110)).toBe(true);
  });
});

test.describe("Q5 — navigation", () => {
  test.use({ reducedMotion: "reduce" });

  test("dropdown lists the topic, all four BIPs and the overview, and reaches every question", async ({ page }) => {
    await page.goto("/");
    await expectLanding(page);
    // Background galaxy shortcuts were removed (owner, 2026-12-07): the dropdown
    // is the in-galaxy route to every question.
    await expect(page.locator(".distantGalaxy, .distantGalaxies")).toHaveCount(0);

    await page.locator(".galaxyHeaderNav__trigger").click();
    const options = page.getByRole("listbox", { name: "Proposals and questions" }).getByRole("option");
    await expect(options).toHaveCount(6);
    const texts = await options.evaluateAll((els) => els.map((e) => e.querySelector("strong")?.textContent));
    expect(texts).toEqual(["All proposals", "Coin freeze", "BIP110", "BIP54", "BIP448", "BIP460"]);
    await options.filter({ hasText: "BIP110" }).click();
    await page.waitForURL((u) => u.pathname === "/bip/110");
    await expect(await headerTitle(page)).toHaveText("BIP110");
    await expect(page.getByLabel("Final locked snapshot")).toBeVisible();

    await page.locator(".galaxyHeaderNav__trigger").click();
    await page
      .getByRole("listbox", { name: "Proposals and questions" })
      .getByRole("option")
      .filter({ hasText: "Coin freeze" })
      .click();
    await page.waitForURL((u) => u.pathname === `/topic/${TOPIC}`);
    await expect(await headerTitle(page)).toHaveText("Coin freeze");
  });

  test("overview, deep link, back/forward and unknown paths", async ({ page }) => {
    await page.goto("/overview");
    const overview = page.getByRole("region", { name: "Consensus Overview" });
    await expect(overview).toBeVisible({ timeout: 30_000 });
    const firstCard = overview.locator(".consensusOverviewCard").first();
    await expect(firstCard).toContainText("Coin freeze");
    await expect(firstCard).toContainText("Undecided");
    await firstCard.click();
    await page.waitForURL((u) => u.pathname === `/topic/${TOPIC}`);

    await page.goto("/bip/54");
    await expect(await headerTitle(page)).toHaveText("BIP54", { timeout: 30_000 });
    await page.goto("/");
    await expectLanding(page);
    await page.goBack();
    await page.waitForURL((u) => u.pathname === "/bip/54");
    await expect(await headerTitle(page)).toHaveText("BIP54");
    await page.goForward();
    await expectLanding(page);

    for (const p of ["/foo", "/bip/999", "/topic/nope"]) {
      await page.goto(p);
      await expect(await headerTitle(page)).toHaveText("Coin freeze", { timeout: 30_000 });
    }
  });

  test("info panel opened from / and directly from /privacy returns to the landing galaxy", async ({ page }) => {
    await page.goto("/");
    await expectLanding(page);
    await page.getByRole("button", { name: /^Statistics$/ }).first().click();
    const privacyBtn = page.getByRole("button", { name: "Privacy", exact: true }).first();
    await privacyBtn.click();
    const privacy = page.getByRole("dialog", { name: "Privacy" });
    await expect(privacy).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(privacy).toHaveCount(0);
    await expect(privacyBtn).toBeFocused();
    expect(new URL(page.url()).pathname).toBe("/");

    await page.goto("/privacy");
    await expect(page.getByRole("dialog", { name: "Privacy" })).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Escape");
    await expectLanding(page);
  });
});
