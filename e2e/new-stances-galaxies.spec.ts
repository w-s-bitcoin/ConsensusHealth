/**
 * "New since your last visit" on every galaxy, each with its own fetch, last-seen
 * marker and session state. Real API + built dist + disposable Postgres.
 * Fixture accounts are test-owned (fns_*) and removed afterwards, so the Coin
 * freeze topic is empty again for later specs.
 */
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { mockOAuthLogin } from "./helpers";

const QF = "quantum-freeze";
const QF_PATH = "/topic/quantum-freeze";
const B460_PATH = "/bip/460";
const MARKER = (p: string) => `consensus_health_last_seen_stance_event_v3:${p}`;
const LEGACY_MARKER = "consensus_health_last_seen_stance_event_v2";
const SESSION = (p: string) => `consensus_health_new_stances_playing_v3:${p}`;
const dbUrl = () =>
  String(process.env.E2E_DATABASE_URL || process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "");

type Seed = { h: string; f: number; st: "against" | "neutral" | "approve"; p: string; ageSec: number };
// Coin freeze: two influencers (newest) and two plebs (older); BIP460: three accounts.
const SEEDS: Seed[] = [
  { h: "fns_qinf1", f: 90000, st: "against", p: QF, ageSec: 10 },
  { h: "fns_qinf2", f: 40000, st: "approve", p: QF, ageSec: 20 },
  { h: "fns_qpleb1", f: 800, st: "neutral", p: QF, ageSec: 30 },
  { h: "fns_qpleb2", f: 300, st: "against", p: QF, ageSec: 40 },
  { h: "fns_b1", f: 70000, st: "approve", p: "bip460", ageSec: 15 },
  { h: "fns_b2", f: 5000, st: "against", p: "bip460", ageSec: 25 },
  { h: "fns_b3", f: 1200, st: "neutral", p: "bip460", ageSec: 35 },
];
const QF_HANDLES = SEEDS.filter((s) => s.p === QF).map((s) => s.h);
const B_HANDLES = SEEDS.filter((s) => s.p === "bip460").map((s) => s.h);
const xid = (i: number) => `885000000000${String(i).padStart(4, "0")}`;

let pool: pg.Pool;
const eventIds = new Map<string, number>();

test.beforeEach(() => {
  test.skip(process.env.E2E_REAL_BACKEND !== "1", "Requires disposable Postgres");
});

test.beforeAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  pool = new pg.Pool({ connectionString: dbUrl(), max: 2 });
  for (const [i, s] of SEEDS.entries()) {
    await pool.query(
      `INSERT INTO community_users (x_user_id, handle, name, followers_count) VALUES ($1, $2, $2, $3) ON CONFLICT (x_user_id) DO NOTHING`,
      [xid(i), s.h, s.f]
    );
    await pool.query(
      `INSERT INTO user_proposal_stances (x_user_id, proposal_id, stance) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [xid(i), s.p, s.st]
    );
    const r = await pool.query(
      `INSERT INTO user_proposal_stance_history (x_user_id, proposal_id, previous_stance, new_stance, changed_by, changed_at)
       VALUES ($1, $2, NULL, $3, 'user', now() - make_interval(secs => $4)) RETURNING id`,
      [xid(i), s.p, s.st, s.ageSec]
    );
    eventIds.set(s.h, Number(r.rows[0].id));
  }
  // One Coin freeze account explains its stance (for the "With explanations" case).
  const qi = SEEDS.findIndex((s) => s.h === "fns_qinf1");
  await pool.query(
    `INSERT INTO user_proposal_stance_explanations
       (x_user_id, proposal_id, tweet_id, canonical_url, tweet_text, author_handle, stance_at_verification)
     VALUES ($1, $2, '8850001', 'https://x.com/fns_qinf1/status/8850001', 'Because.', 'fns_qinf1', 'against')
     ON CONFLICT DO NOTHING`,
    [xid(qi), QF]
  );
});

test.afterAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  const own = `SELECT x_user_id FROM community_users WHERE handle LIKE 'fns\\_%'`;
  await pool.query(`DELETE FROM user_proposal_stance_explanations WHERE x_user_id IN (${own})`);
  await pool.query(`DELETE FROM user_proposal_stance_history WHERE x_user_id IN (${own})`);
  await pool.query(`DELETE FROM user_proposal_stances WHERE x_user_id IN (${own})`);
  await pool.query(`DELETE FROM community_users WHERE handle LIKE 'fns\\_%'`);
  await pool.end();
});

const heading = (page: Page) => page.locator(".newStancesHeading");
/** Wait for the hold phase (heading fully faded in), for a readable screenshot. */
async function waitForHold(page: Page) {
  await expect
    .poll(async () => Number(await heading(page).evaluate((el) => getComputedStyle(el).opacity)), { timeout: 10_000 })
    .toBeGreaterThanOrEqual(0.95);
}
const labelsLive = (page: Page) => page.locator(".sr-only", { hasText: ", stance " });
const store = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
const marker = async (page: Page, p: string) => {
  const raw = await store(page, MARKER(p));
  return raw ? (JSON.parse(raw) as { eventId: number; createdAt: string }) : null;
};

/** Wait for an intro to start; return the animated handles. Then wait for it to finish. */
async function playedIntro(page: Page, { finish = true } = {}): Promise<string[]> {
  await expect(heading(page)).toBeVisible({ timeout: 20_000 });
  await expect(heading(page)).toHaveText("New since your last visit");
  const text = await labelsLive(page).innerText();
  const handles = [...text.matchAll(/@([a-z0-9_]+), stance/g)].map((m) => m[1]!);
  if (finish) await expect(heading(page)).toHaveCount(0, { timeout: 20_000 });
  return handles;
}

/** The galaxy's intro fetch answered with no events and nothing animated. */
async function expectNoIntro(page: Page, proposal: string, load: () => Promise<unknown>) {
  const resp = page.waitForResponse((r) => r.url().includes(`/api/stances/new?proposal=${proposal}`), { timeout: 20_000 });
  await load();
  const body = await (await resp).json();
  expect(body.items, `${proposal}: no unseen events`).toEqual([]);
  await page.waitForTimeout(800);
  await expect(heading(page)).toHaveCount(0);
}

async function switchQuestion(page: Page, path: string, title: string) {
  await page.evaluate((p) => {
    history.pushState({}, "", p);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
  await expect(page.locator(".galaxyHeaderNav__current")).toHaveText(title, { timeout: 20_000 });
}

/** Block another galaxy's intro without touching it (a marker past every event). */
async function markSeenFar(page: Page, proposal: string) {
  await page.evaluate(
    ([k]) => localStorage.setItem(k, JSON.stringify({ eventId: 2_000_000_000, createdAt: "2099-01-01T00:00:00.000Z" })),
    [MARKER(proposal)]
  );
}

test.describe("new stances on every galaxy (desktop)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("first visit, no-new return, independent markers per galaxy, later event", async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    // Overview never fetches or animates.
    const overviewFetches: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/stances/new")) overviewFetches.push(r.url());
    });
    await page.goto("/overview");
    await page.waitForTimeout(1500);
    expect(overviewFetches).toEqual([]);
    page.removeAllListeners("request");

    const fetched: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/stances/new")) fetched.push(new URL(r.url()).searchParams.get("proposal") || "");
    });
    await page.goto(QF_PATH);
    const shown = await playedIntro(page, { finish: false });
    expect(shown.sort()).toEqual([...QF_HANDLES].sort());
    await waitForHold(page);
    await page.screenshot({ path: testInfo.outputPath("intro-coin-freeze-desktop.png") });
    await expect(heading(page)).toHaveCount(0, { timeout: 20_000 });
    expect(fetched.every((p) => p === QF)).toBe(true);
    expect((await marker(page, QF))?.eventId).toBe(eventIds.get("fns_qinf1")); // newest displayed
    expect(await marker(page, "bip460")).toBeNull();
    expect(await store(page, LEGACY_MARKER)).toBeNull();
    expect(await page.evaluate((k) => sessionStorage.getItem(k), SESSION(QF))).toBeNull();

    // Another galaxy animates its OWN activity, independently.
    await switchQuestion(page, B460_PATH, "BIP460");
    const shownB = await playedIntro(page);
    for (const h of B_HANDLES) expect(shownB).toContain(h);
    expect(shownB.some((h) => h.startsWith("fns_q"))).toBe(false);
    expect((await marker(page, "bip460"))?.eventId).toBe(eventIds.get("fns_b1"));
    expect((await marker(page, QF))?.eventId).toBe(eventIds.get("fns_qinf1"));

    // Back to Coin freeze in the same page: completed activity never replays.
    await switchQuestion(page, QF_PATH, "Coin freeze");
    await page.waitForTimeout(2500);
    await expect(heading(page)).toHaveCount(0);

    // Returning visit with nothing new: fetch after the marker, no animation.
    await expectNoIntro(page, QF, () => page.reload());

    // A later event: only that one animates on the next visit.
    await pool.query(`UPDATE user_proposal_stances SET stance = 'approve' WHERE x_user_id = $1 AND proposal_id = $2`, [xid(3), QF]);
    const r = await pool.query(
      `INSERT INTO user_proposal_stance_history (x_user_id, proposal_id, previous_stance, new_stance, changed_by, changed_at)
       VALUES ($1, $2, 'against', 'approve', 'user', now()) RETURNING id`,
      [xid(3), QF]
    );
    await page.reload();
    expect(await playedIntro(page)).toEqual(["fns_qpleb2"]);
    expect((await marker(page, QF))?.eventId).toBe(Number(r.rows[0].id));
    expect((await marker(page, "bip460"))?.eventId).toBe(eventIds.get("fns_b1")); // untouched
  });

  test("navigation during a delayed fetch and mid-animation never marks a galaxy seen; it replays on return", async ({ page }) => {
    test.setTimeout(150_000);
    let delayQf = true;
    await page.route(/\/api\/stances\/new\?proposal=quantum-freeze/, async (route) => {
      if (delayQf) await new Promise((r) => setTimeout(r, 2500));
      await route.continue();
    });
    await page.goto(QF_PATH);
    await page.waitForRequest((r) => r.url().includes(`/api/stances/new?proposal=${QF}`));
    // Leave while Coin freeze's fetch is still pending.
    await switchQuestion(page, B460_PATH, "BIP460");
    const shownB = await playedIntro(page);
    expect(shownB.some((h) => h.startsWith("fns_q")), "no Coin freeze events in BIP460").toBe(false);
    await page.waitForTimeout(3000); // the stale Coin freeze response has long arrived
    await expect(heading(page)).toHaveCount(0);
    expect(await marker(page, QF)).toBeNull();

    // Return (A→B→A): the aborted request did not keep or steal the lock.
    delayQf = false;
    await switchQuestion(page, QF_PATH, "Coin freeze");
    await expect(heading(page)).toBeVisible({ timeout: 20_000 });
    // Leave mid-animation: overlays clean up immediately, nothing is marked seen.
    await switchQuestion(page, B460_PATH, "BIP460");
    await expect(heading(page)).toHaveCount(0, { timeout: 5_000 });
    await expect(page.locator(".newStancesFlightLayer > *")).toHaveCount(0);
    expect(await page.locator(".newStancesPanel").evaluate((el) => getComputedStyle(el).display)).toBe("none");
    expect(await marker(page, QF)).toBeNull();
    expect(await page.evaluate((k) => sessionStorage.getItem(k), SESSION(QF))).toBeNull();
    await page.waitForTimeout(1500);
    await expect(heading(page)).toHaveCount(0); // BIP460 already seen: no replay there either

    // Coming back plays the interrupted activity in full, then marks it seen.
    await switchQuestion(page, QF_PATH, "Coin freeze");
    expect((await playedIntro(page)).sort()).toEqual([...QF_HANDLES].sort());
    expect(await marker(page, QF)).not.toBeNull();
  });

  test("refresh mid-intro defers (no marker), then a stale session replays once", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(QF_PATH);
    await expect(heading(page)).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate((k) => sessionStorage.getItem(k), SESSION(QF))).not.toBeNull();
    await page.reload();
    await page.waitForTimeout(3500);
    await expect(heading(page)).toHaveCount(0);
    expect(await marker(page, QF)).toBeNull();
    // Age the session past 60 s: the same unseen batch replays once and completes.
    await page.evaluate((k) => {
      const s = JSON.parse(sessionStorage.getItem(k)!);
      s.startedAt = new Date(Date.now() - 120_000).toISOString();
      sessionStorage.setItem(k, JSON.stringify(s));
    }, SESSION(QF));
    await page.reload();
    await playedIntro(page);
    expect(await marker(page, QF)).not.toBeNull();
  });

  test("display filters: only drawn avatars animate; filter-hidden activity stays unseen", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/bip/54");
    await markSeenFar(page, "bip54");
    await page.reload();
    await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("BIP54", { timeout: 20_000 });
    await page.getByRole("button", { name: "Options" }).click();
    await page.getByRole("checkbox", { name: /^Influencers/ }).check();
    await page.getByRole("button", { name: "Options" }).click();
    await switchQuestion(page, QF_PATH, "Coin freeze");
    const shown = await playedIntro(page);
    expect(shown.filter((h) => h.startsWith("fns_q")).sort()).toEqual(["fns_qinf1", "fns_qinf2"]);
    // Both shown influencer events are newer than the oldest hidden pleb event, so the
    // marker cannot advance at all (it never passes filter-hidden activity).
    expect(await marker(page, QF)).toBeNull();
    // Options persist between visits: once the filter is cleared, the next visit
    // animates the plebs that were hidden.
    await page.evaluate(() => localStorage.removeItem("consensushealth:options:v1"));
    await page.reload();
    const next = await playedIntro(page);
    for (const h of ["fns_qpleb1", "fns_qpleb2"]) expect(next).toContain(h);
  });
});

test.describe("new stances: failed fetch retry and the explanations filter (desktop)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const setExplanations = async (page: Page, on: boolean) => {
    await page.getByRole("button", { name: "Options" }).click();
    const box = page.getByRole("checkbox", { name: "With explanations" });
    if ((await box.isChecked()) !== on) await box.click();
    await page.getByRole("button", { name: "Options" }).click();
  };

  test("a failed fetch shows nothing, marks nothing, and is retried on the same page", async ({ page }) => {
    test.setTimeout(120_000);
    let fail = true;
    await page.route(/\/api\/stances\/new\?proposal=quantum-freeze/, (route) =>
      fail ? route.fulfill({ status: 500, json: { error: "internal" } }) : route.continue()
    );
    await page.goto(B460_PATH);
    await markSeenFar(page, "bip460");
    const failed = page.waitForResponse((r) => r.url().includes(`/api/stances/new?proposal=${QF}`));
    await switchQuestion(page, QF_PATH, "Coin freeze");
    expect((await failed).status()).toBe(500);
    await page.waitForTimeout(1500);
    await expect(heading(page)).toHaveCount(0);
    expect(await marker(page, QF)).toBeNull();
    // Same page, no reload: leaving and returning retries (the lock was released).
    fail = false;
    await switchQuestion(page, B460_PATH, "BIP460");
    await switchQuestion(page, QF_PATH, "Coin freeze");
    expect((await playedIntro(page)).sort()).toEqual([...QF_HANDLES].sort());
    expect(await marker(page, QF)).not.toBeNull();
  });

  test("With explanations while the intro is pending and while it is active", async ({ page }) => {
    test.setTimeout(150_000);
    // Pending: the filter changes before the delayed fetch answers.
    let delay = true;
    await page.route(/\/api\/stances\/new\?proposal=quantum-freeze/, async (route) => {
      if (delay) await new Promise((r) => setTimeout(r, 2500));
      await route.continue();
    });
    await page.goto(B460_PATH);
    await markSeenFar(page, "bip460");
    const asked = page.waitForRequest((r) => r.url().includes(`/api/stances/new?proposal=${QF}`));
    await switchQuestion(page, QF_PATH, "Coin freeze");
    await asked;
    await setExplanations(page, true);
    const shown = await playedIntro(page);
    expect(shown.filter((h) => h.startsWith("fns_q")), "only the drawn (explained) avatar animates").toEqual(["fns_qinf1"]);
    expect(await marker(page, QF), "hidden accounts' older activity is not marked seen").toBeNull();

    // Active: turning the filter on mid-intro interrupts it; nothing hidden becomes seen.
    delay = false;
    // Options persist between visits; start this visit without the filter.
    await page.evaluate(() => localStorage.removeItem("consensushealth:options:v1"));
    await page.reload();
    await expect(heading(page)).toBeVisible({ timeout: 20_000 });
    expect(await labelsLive(page).innerText()).toContain("fns_qpleb1");
    await setExplanations(page, true);
    // The interrupted intro is replaced by one for the filtered roster only.
    await expect
      .poll(async () => ((await labelsLive(page).count()) ? await labelsLive(page).innerText() : ""), { timeout: 20_000 })
      .toMatch(/^@fns_qinf1, stance Against$/);
    await expect(heading(page)).toHaveCount(0, { timeout: 20_000 });
    expect(await marker(page, QF)).toBeNull();
    await expect(page.locator(".newStancesFlightLayer > *")).toHaveCount(0);

    // Without the filter, the next visit still animates everyone (options persist,
    // so the next visit starts with the filter cleared).
    await page.evaluate(() => localStorage.removeItem("consensushealth:options:v1"));
    await page.reload();
    expect((await playedIntro(page)).filter((h) => h.startsWith("fns_q")).sort()).toEqual([...QF_HANDLES].sort());
  });
});

test.describe("new stances debug mode (desktop)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("debug intro never persists, even when navigation drops the debug flag mid-flight", async ({ page }) => {
    test.setTimeout(120_000);
    // A public playing session for Coin freeze already exists in this tab.
    const publicSession = { batchId: "public-batch", eventIds: [1], startedAt: new Date().toISOString() };
    await page.addInitScript(
      ([k, v]) => {
        if (!sessionStorage.getItem(k)) sessionStorage.setItem(k, v);
      },
      [SESSION(QF), JSON.stringify(publicSession)]
    );
    await page.goto(B460_PATH);
    await markSeenFar(page, "bip460");
    await page.goto(`${QF_PATH}?debugNewStances=1`);
    await expect(page.locator(".newStancesDebugLabel")).toBeVisible({ timeout: 20_000 });
    await expect(heading(page)).toBeVisible();
    // Into the flight phase (first avatars land ~6.4 s after start), then leave
    // in-app to a URL without the debug flag.
    await page.waitForTimeout(6_550);
    await switchQuestion(page, B460_PATH, "BIP460");
    await expect(heading(page)).toHaveCount(0, { timeout: 10_000 });
    await page.waitForTimeout(1_000);
    expect(await marker(page, QF), "debug activity is never marked seen").toBeNull();
    expect(await page.evaluate((k) => sessionStorage.getItem(k), SESSION(QF)), "public session untouched").toBe(
      JSON.stringify(publicSession)
    );
    expect(await marker(page, "bip460")).toEqual({ eventId: 2_000_000_000, createdAt: "2099-01-01T00:00:00.000Z" });
  });
});

test.describe("new stances on mobile, signed in, reduced motion", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("signed-in visitor sees the same intro; reduced motion completes and marks seen", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockOAuthLogin(page, { e2eUser: "fns_viewer", path: "/overview" });
    await page.evaluate(() => localStorage.clear());
    await page.goto(QF_PATH);
    // The own-stance prompt may open for a signed-in visitor; the intro still runs beneath it.
    const shown = await playedIntro(page, { finish: false });
    expect(shown.filter((h) => h.startsWith("fns_q")).length).toBeGreaterThan(0);
    await waitForHold(page);
    await page.screenshot({ path: testInfo.outputPath("intro-mobile-reduced.png") });
    await expect(heading(page)).toHaveCount(0, { timeout: 20_000 });
    expect(await marker(page, QF)).not.toBeNull();
  });
});
