/**
 * Privileged "Set user position" picker: account-menu entry, Existing users in this
 * galaxy (full current-question roster) and Add user (existing site user or new
 * manual handle), plus the server guard against privacy-deleted / removed identities.
 * Real API + built dist + disposable Postgres; admin via the strict-test-only
 * reserved mock identity.
 */
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { e2eHandleForUser, ensureStanceChoiceDialogOpen, mockOAuthLogin, stanceChoiceDialog } from "./helpers";

const ADMIN_KEY = "privileged_admin";
const dbUrl = () =>
  String(process.env.E2E_DATABASE_URL || process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "");
const xid = (i: number) => `884000000000${String(i).padStart(4, "0")}`;

type Seed = { h: string; name: string; f: number; stances: Record<string, string> };
const SEEDS: Seed[] = [
  { h: "fadm_big", name: "Big Influencer", f: 50000, stances: { bip460: "against" } },
  { h: "fadm_pleb", name: "Small Pleb", f: 500, stances: { bip460: "neutral" } },
  { h: "fadm_mid", name: "Middle Person", f: 9000, stances: { bip460: "approve" } },
  { h: "fadm_other", name: "Other Galaxy Person", f: 12345, stances: { bip54: "approve" } },
  { h: "fadm_b110", name: "Legacy Only", f: 7000, stances: { bip110: "against" } },
];

test.beforeEach(() => {
  test.skip(process.env.E2E_REAL_BACKEND !== "1", "Requires disposable Postgres");
});

let pool: pg.Pool;
test.beforeAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  pool = new pg.Pool({ connectionString: dbUrl(), max: 2 });
  for (const [i, s] of SEEDS.entries()) {
    await pool.query(
      `INSERT INTO community_users (x_user_id, handle, name, followers_count) VALUES ($1, $2, $3, $4) ON CONFLICT (x_user_id) DO NOTHING`,
      [xid(i), s.h, s.name, s.f]
    );
    for (const [p, st] of Object.entries(s.stances)) {
      await pool.query(
        `INSERT INTO user_proposal_stances (x_user_id, proposal_id, stance) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [xid(i), p, st]
      );
    }
  }
});

test.afterAll(async () => {
  if (process.env.E2E_REAL_BACKEND !== "1") return;
  const own = `SELECT x_user_id FROM community_users WHERE handle LIKE 'fadm\\_%'`;
  await pool.query(`DELETE FROM user_proposal_stance_history WHERE x_user_id IN (${own})`);
  await pool.query(`DELETE FROM user_proposal_stances WHERE x_user_id IN (${own})`);
  await pool.query(`DELETE FROM community_users WHERE handle LIKE 'fadm\\_%'`);
  await pool.end();
});

const q = (sql: string, params: unknown[] = []) => pool.query(sql, params).then((r) => r.rows);
const stanceOf = async (handle: string, proposal: string) =>
  (
    await q(
      `SELECT ups.stance FROM user_proposal_stances ups JOIN community_users cu USING (x_user_id)
       WHERE lower(cu.handle) = $1 AND ups.proposal_id = $2`,
      [handle, proposal]
    )
  )[0]?.stance ?? null;
const adminHistory = (handle: string) =>
  q(
    `SELECT h.proposal_id, h.previous_stance, h.new_stance, h.changed_by FROM user_proposal_stance_history h
     JOIN community_users cu USING (x_user_id) WHERE lower(cu.handle) = $1 ORDER BY h.id`,
    [handle]
  );

/** A signed-in account without a stance gets the own-stance prompt; dismiss it (no write). */
async function dismissOwnStancePrompt(page: Page) {
  const dialog = stanceChoiceDialog(page);
  try {
    await dialog.waitFor({ state: "visible", timeout: 4_000 });
  } catch {
    return; // no prompt for this account/question
  }
  await dialog.getByRole("button", { name: "Not now" }).click();
  await expect(dialog).toHaveCount(0);
}

/** In-app question switch (keeps the session; same path the app's back/forward uses). */
async function switchQuestion(page: Page, path: string) {
  await page.evaluate((p) => {
    history.pushState({}, "", p);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
  await expect(page.locator(".galaxyHeaderNav__current")).toHaveText(path === "/bip/54" ? "BIP54" : "BIP460");
  await dismissOwnStancePrompt(page);
}

async function loginAdmin(page: Page, path = "/bip/460") {
  await mockOAuthLogin(page, { e2eUser: ADMIN_KEY, path });
  await dismissOwnStancePrompt(page);
  await expect(page.getByRole("button", { name: "Account menu for @zndtoshi" })).toBeVisible({ timeout: 30_000 });
}

async function openPicker(page: Page) {
  await page.getByRole("button", { name: "Account menu for @zndtoshi" }).click();
  const item = page.getByRole("menuitem", { name: "Set user position…" });
  await expect(item).toBeVisible();
  await item.click();
  await expect(page.getByRole("menu", { name: "Account" })).toHaveCount(0); // menu closed
  const picker = page.getByTestId("manual-user-picker");
  await expect(picker).toBeVisible();
  return picker;
}

const editor = (page: Page) => page.getByTestId("manual-edit-dialog");

function countAdminPosts(page: Page) {
  const seen = { n: 0 };
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/admin/stance")) seen.n += 1;
  });
  return seen;
}

test.describe("admin galaxy picker", () => {
  // Fail fast on a blocked control instead of waiting out the whole test.
  test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 10_000 });

  test("not available to anonymous or ordinary users; API still rejects them", async ({ page }) => {
    await page.goto("/bip/460");
    await expect(page.locator(".galaxyHeaderNav__current")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Options" }).click();
    await expect(page.getByText("Set user position…")).toHaveCount(0);
    const post = (body: unknown) =>
      page.evaluate(async (b) => {
        const r = await fetch("/api/admin/stance", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(b),
        });
        return r.status;
      }, body);
    expect(await post({ handle: "fadm_pleb", stance: "approve", proposal: "bip460" })).toBe(403);
    await mockOAuthLogin(page, { e2eUser: "adm_plain", path: "/bip/460" });
    await dismissOwnStancePrompt(page);
    await page.getByRole("button", { name: `Account menu for @${e2eHandleForUser("adm_plain")}` }).click();
    await expect(page.getByRole("menuitem", { name: "Set user position…" })).toHaveCount(0);
    expect(await post({ handle: "fadm_pleb", stance: "approve", proposal: "bip460" })).toBe(403);
    expect(await stanceOf("fadm_pleb", "bip460")).toBe("neutral");
  });

  test("menu location, current-galaxy roster, existing edit is question-scoped", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await loginAdmin(page);
    // Not in Options anymore; the explanations filter is.
    await page.getByRole("button", { name: "Options" }).click();
    await expect(page.getByRole("checkbox", { name: "With explanations" })).toBeVisible();
    await expect(page.getByText("Set user position…")).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: /Edit positions on graph/ })).toHaveCount(0);
    // Display filter hides the pleb from the graph; the picker still lists them.
    await page.getByRole("checkbox", { name: /^Influencers/ }).check();
    await page.getByRole("button", { name: "Options" }).click();

    const picker = await openPicker(page);
    await expect(picker.getByRole("tab", { name: "Existing users in this galaxy" })).toHaveAttribute("aria-selected", "true");
    const rows = picker.locator("button.optionsMenuAction");
    await expect(rows.filter({ hasText: "@fadm_pleb" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "@fadm_big" })).toContainText("Big Influencer");
    // Other questions' / legacy-only users are not in this galaxy's list.
    await expect(rows.filter({ hasText: "@fadm_other" })).toHaveCount(0);
    await expect(rows.filter({ hasText: "@fadm_b110" })).toHaveCount(0);
    await picker.getByRole("textbox", { name: "Search users in this galaxy" }).fill("middle");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("@fadm_mid");
    await picker.getByRole("textbox", { name: "Search users in this galaxy" }).fill("zz_nobody");
    await expect(picker).toContainText("No one in this galaxy matches");
    await picker.getByRole("textbox", { name: "Search users in this galaxy" }).fill("@FADM_BIG");
    await page.screenshot({ path: testInfo.outputPath("picker-existing.png") });
    await rows.filter({ hasText: "@fadm_big" }).click();

    const ed = editor(page);
    await expect(ed).toContainText("@fadm_big");
    await expect(ed).toContainText("Current: Against");
    await expect(ed.getByRole("button", { name: "Against" })).toHaveAttribute("aria-pressed", "true");
    await ed.getByRole("button", { name: "Neutral" }).click();
    await ed.getByRole("button", { name: "Save" }).click();
    await expect(ed).toHaveCount(0);
    expect(await stanceOf("fadm_big", "bip460")).toBe("neutral");
    expect(await adminHistory("fadm_big")).toEqual([
      { proposal_id: "bip460", previous_stance: "against", new_stance: "neutral", changed_by: "admin" },
    ]);
    // Roster updated in place (accessible avatar list reflects the new stance).
    await expect(page.getByRole("option", { name: /^@fadm_big, Neutral/ })).toHaveCount(1);
  });

  test("add user: existing site user, new manual handle, re-add, validation and no-write dismissals", async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await loginAdmin(page);
    const posts = countAdminPosts(page);
    let picker = await openPicker(page);
    await picker.getByRole("tab", { name: "Add user" }).click();
    const input = picker.getByRole("textbox", { name: "X handle" });
    const go = picker.getByRole("button", { name: "Choose position…" });
    await go.click();
    await expect(picker.getByRole("alert")).toHaveText("Enter an X handle.");
    await input.fill("bad handle!");
    await go.click();
    await expect(picker.getByRole("alert")).toContainText("valid X handle");
    await input.fill("@zndtoshi");
    await go.click();
    await expect(picker.getByRole("alert")).toContainText("your own account");
    expect(posts.n).toBe(0);

    // Existing site user from another galaxy (profile kept, same identity).
    await input.fill("  @FADM_Other ");
    await go.click();
    let ed = editor(page);
    await expect(ed).toContainText("@fadm_other");
    await expect(ed).toContainText("Current: Not set for this question");
    await expect(ed.getByTestId("manual-add-note")).toContainText("not a self-reported answer");
    await expect(ed.getByRole("button", { name: "Save" })).toBeDisabled(); // explicit choice required
    // Escape, backdrop and Cancel never write.
    await ed.getByRole("button", { name: "Against" }).click();
    await page.keyboard.press("Escape");
    await expect(ed).toHaveCount(0);
    expect(posts.n).toBe(0);
    picker = await openPicker(page);
    await picker.getByRole("tab", { name: "Add user" }).click();
    await picker.getByRole("textbox", { name: "X handle" }).fill("fadm_other");
    await picker.getByRole("button", { name: "Choose position…" }).click();
    ed = editor(page);
    await ed.getByRole("button", { name: "Against" }).click();
    await page.mouse.click(5, 450); // backdrop
    await expect(ed).toHaveCount(0);
    picker = await openPicker(page);
    await picker.getByRole("tab", { name: "Add user" }).click();
    await picker.getByRole("textbox", { name: "X handle" }).fill("fadm_other");
    await picker.getByRole("button", { name: "Choose position…" }).click();
    ed = editor(page);
    await ed.getByRole("button", { name: "Cancel" }).click();
    expect(posts.n).toBe(0);

    picker = await openPicker(page);
    await picker.getByRole("tab", { name: "Add user" }).click();
    await picker.getByRole("textbox", { name: "X handle" }).fill("fadm_other");
    await picker.getByRole("button", { name: "Choose position…" }).click();
    ed = editor(page);
    await ed.getByRole("button", { name: "Against" }).click();
    await page.screenshot({ path: testInfo.outputPath("picker-add-editor.png") });
    await ed.getByRole("button", { name: "Save" }).click();
    await expect(ed).toHaveCount(0);
    expect(posts.n).toBe(1);
    const otherRows = await q(`SELECT x_user_id, name, followers_count FROM community_users WHERE lower(handle) = 'fadm_other'`);
    expect(otherRows).toEqual([{ x_user_id: xid(3), name: "Other Galaxy Person", followers_count: 12345 }]);
    expect(await stanceOf("fadm_other", "bip460")).toBe("against");
    expect(await stanceOf("fadm_other", "bip54")).toBe("approve"); // other question untouched
    await expect(page.getByRole("option", { name: /^@fadm_other, Against/ })).toHaveCount(1);

    // Genuinely new manual handle: no fabricated id/profile.
    picker = await openPicker(page);
    await picker.getByRole("tab", { name: "Add user" }).click();
    await picker.getByRole("textbox", { name: "X handle" }).fill("@FADM_NewMan");
    await picker.getByRole("button", { name: "Choose position…" }).click();
    ed = editor(page);
    await expect(ed).toContainText("Followers: unknown");
    await expect(ed.getByRole("button", { name: "Remove from website" })).toHaveCount(0);
    await ed.getByRole("button", { name: "Neutral" }).click();
    await ed.getByRole("button", { name: "Save" }).click();
    await expect(ed).toHaveCount(0);
    expect(await q(`SELECT x_user_id, name, followers_count, avatar_url FROM community_users WHERE lower(handle) = 'fadm_newman'`)).toEqual([
      { x_user_id: "manual:fadm_newman", name: null, followers_count: null, avatar_url: null },
    ]);
    expect(await adminHistory("fadm_newman")).toEqual([
      { proposal_id: "bip460", previous_stance: null, new_stance: "neutral", changed_by: "admin" },
    ]);
    await expect(page.getByRole("option", { name: /^@fadm_newman, Neutral/ })).toHaveCount(1);

    // Re-add an already-present handle: reuses the identity, explicit choice again.
    picker = await openPicker(page);
    await picker.getByRole("tab", { name: "Add user" }).click();
    await picker.getByRole("textbox", { name: "X handle" }).fill("fadm_newman");
    await picker.getByRole("button", { name: "Choose position…" }).click();
    ed = editor(page);
    await expect(ed).toContainText("Current: Neutral");
    await expect(ed.getByRole("button", { name: "Save" })).toBeDisabled();
    await ed.getByRole("button", { name: "Approve" }).click();
    await ed.getByRole("button", { name: "Save" }).click();
    await expect(ed).toHaveCount(0);
    expect((await q(`SELECT count(*)::int AS n FROM community_users WHERE lower(handle) = 'fadm_newman'`))[0].n).toBe(1);
    expect(await stanceOf("fadm_newman", "bip460")).toBe("approve");
  });

  test("errors are visible with retry, double-save sends once, and privacy/removal guards hold", async ({ page }) => {
    test.setTimeout(150_000);
    // A real account deletion first (privacy tombstone).
    const goneUser = "adm_gone";
    const gone = e2eHandleForUser(goneUser);
    await mockOAuthLogin(page, { e2eUser: goneUser, path: "/bip/54" });
    const chooser = await ensureStanceChoiceDialogOpen(page);
    await chooser.getByRole("button", { name: "Against", exact: true }).click();
    await chooser.getByRole("button", { name: "Save", exact: true }).click();
    await expect(chooser).toHaveCount(0);
    const del = await page.evaluate(async (h) => {
      const r = await fetch("/api/me/delete", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm_handle: h }),
      });
      return r.status;
    }, gone);
    expect(del).toBe(200);
    await page.context().clearCookies();

    await loginAdmin(page);
    const posts = countAdminPosts(page);
    // Transient server failure → visible error, then retry succeeds; slow save → one request.
    let calls = 0;
    await page.route("**/api/admin/stance", async (route) => {
      calls += 1;
      if (calls === 1) return route.fulfill({ status: 500, json: { error: "internal" } });
      await new Promise((r) => setTimeout(r, 700));
      return route.continue();
    });
    let picker = await openPicker(page);
    await picker.locator("button.optionsMenuAction", { hasText: "@fadm_mid" }).click();
    let ed = editor(page);
    await ed.getByRole("button", { name: "Against" }).click();
    await ed.getByRole("button", { name: "Save" }).click();
    await expect(ed.getByRole("alert")).toContainText("Could not save");
    expect(await stanceOf("fadm_mid", "bip460")).toBe("approve");
    const retry = ed.getByRole("button", { name: "Try again" });
    await retry.dblclick();
    await expect(ed).toHaveCount(0);
    expect(calls).toBe(2);
    expect(posts.n).toBe(2);
    expect(await stanceOf("fadm_mid", "bip460")).toBe("against");
    await page.unroute("**/api/admin/stance");

    // Privacy-deleted identity: refused with a truthful message; nothing written.
    picker = await openPicker(page);
    await picker.getByRole("tab", { name: "Add user" }).click();
    await picker.getByRole("textbox", { name: "X handle" }).fill(`@${gone}`);
    await picker.getByRole("button", { name: "Choose position…" }).click();
    ed = editor(page);
    await ed.getByRole("button", { name: "Approve" }).click();
    await ed.getByRole("button", { name: "Save" }).click();
    await expect(ed.getByRole("alert")).toContainText("deleted for privacy");
    expect(await q(`SELECT 1 FROM community_users WHERE lower(handle) = $1`, [gone])).toEqual([]);
    expect(await q(`SELECT 1 FROM user_proposal_stance_history WHERE x_user_id = $1`, [`manual:${gone}`])).toEqual([]);
    await ed.getByRole("button", { name: "Cancel" }).click();

    // Moderation-removed identity: refused, no silent hidden write.
    const removed = await page.evaluate(async () => {
      const r = await fetch("/api/admin/remove-user", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "fadm_pleb" }),
      });
      return r.status;
    });
    expect(removed).toBe(200);
    const histBefore = (await adminHistory("fadm_pleb")).length;
    const stanceBefore = await stanceOf("fadm_pleb", "bip460");
    const status = await page.evaluate(async () => {
      const r = await fetch("/api/admin/stance", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "fadm_pleb", stance: "approve", proposal: "bip460" }),
      });
      return { s: r.status, b: await r.json() };
    });
    expect(status).toEqual({ s: 409, b: expect.objectContaining({ error: "identity_removed" }) });
    expect(await stanceOf("fadm_pleb", "bip460")).toBe(stanceBefore);
    expect((await adminHistory("fadm_pleb")).length).toBe(histBefore);
  });

  test("question changes close stale picker/editor so they cannot write to another galaxy", async ({ page }) => {
    test.setTimeout(90_000);
    await loginAdmin(page);
    const posts = countAdminPosts(page);
    await openPicker(page);
    await switchQuestion(page, "/bip/54");
    await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("BIP54");
    await expect(page.getByTestId("manual-user-picker")).toHaveCount(0);
    await switchQuestion(page, "/bip/460");
    await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("BIP460");
    await expect(page.getByTestId("manual-user-picker")).toHaveCount(0); // not resurrected
    const picker = await openPicker(page);
    const before460 = await stanceOf("fadm_big", "bip460");
    await picker.locator("button.optionsMenuAction", { hasText: "@fadm_big" }).click();
    await editor(page).getByRole("button", { name: before460 === "approve" ? "Neutral" : "Approve" }).click();
    await switchQuestion(page, "/bip/54");
    await expect(editor(page)).toHaveCount(0);
    await switchQuestion(page, "/bip/460");
    await expect(editor(page)).toHaveCount(0);
    expect(posts.n).toBe(0);
    expect(await stanceOf("fadm_big", "bip54")).toBe(null);
    expect(await stanceOf("fadm_big", "bip460")).toBe(before460);
  });
});

test.describe("admin picker on mobile", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, actionTimeout: 10_000 });

  test("account-menu entry, picker usable, 20px logo", async ({ page }, testInfo) => {
    await loginAdmin(page);
    const logo = (await page.locator(".appHeader__brand img").boundingBox())!;
    expect([Math.round(logo.width), Math.round(logo.height)]).toEqual([20, 20]);
    const picker = await openPicker(page);
    const box = (await picker.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await page.screenshot({ path: testInfo.outputPath("picker-mobile.png") });
  });
});
