import { expect, test } from "./fixtures";
import { e2eHandleForUser, ensureStanceChoiceDialogOpen, mockOAuthLogin } from "./helpers";

for (const viewport of [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 900, height: 900 },
  { width: 1280, height: 800 },
]) {
  test(`selected explanation reserves space above avatars at ${viewport.width}px`, async ({ page }, testInfo) => {
    test.skip(process.env.E2E_REAL_BACKEND !== "1", "Requires disposable Postgres");
    await page.setViewportSize(viewport);
    const user = `card_layout_${viewport.width}`;
    const handle = e2eHandleForUser(user);
    await mockOAuthLogin(page, { e2eUser: user, path: "/bip/54" });
    const chooser = await ensureStanceChoiceDialogOpen(page);
    await chooser.getByRole("button", { name: "Against", exact: true }).click();
    await chooser.getByLabel(/Explain your stance on X/i).fill(`https://x.com/${handle}/status/1987654321098765432`);
    await chooser.getByRole("button", { name: "Save", exact: true }).click();
    await expect(chooser).toHaveCount(0);
    await page.getByRole("button", { name: "Search @handle", exact: true }).click();
    await page.getByRole("textbox", { name: "Search @handle", exact: true }).fill(handle);
    await page.getByRole("button", { name: `@${handle}`, exact: true }).click();
    const card = page.locator(".selectedUserCard");
    await expect(card).toContainText("E2E mock explanation");
    const measure = () => card.evaluate((el) => {
      const cardRect = el.getBoundingClientRect();
      const main = el.nextElementSibling!;
      const mainRect = main.getBoundingClientRect();
      const canvas = main.querySelector("canvas")!.getBoundingClientRect();
      return {
        gap: canvas.top - cardRect.bottom,
        height: mainRect.height,
        left: cardRect.left,
        right: cardRect.right,
        headerBottom: document.querySelector(".appHeader")!.getBoundingClientRect().bottom,
        top: cardRect.top,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    const assertLayout = async () => {
      await expect.poll(async () => (await measure()).gap).toBeGreaterThanOrEqual(8);
      const box = await measure();
      expect(box.height).toBeGreaterThan(viewport.height * 0.25);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(viewport.width);
      expect(box.top).toBeGreaterThanOrEqual(box.headerBottom);
      expect(box.overflow).toBeLessThanOrEqual(0);
    };
    await assertLayout();
    await page.screenshot({ path: testInfo.outputPath("selected-explanation.png") });
    // Stress only the rendered text, without changing any stored stance data.
    await card.locator(".selectedUserCard__explanationText").evaluate((el) => {
      el.textContent = "A longer explanation that must scroll while keeping the galaxy visible. ".repeat(150);
    });
    await assertLayout();
    await card.getByRole("link", { name: "View post on X" }).scrollIntoViewIfNeeded();
    await expect(card.getByRole("link", { name: "View post on X" })).toBeVisible();
    await assertLayout();
    await page.screenshot({ path: testInfo.outputPath("long-explanation.png") });
    // Navigation clears selection and returns the reserved space to the galaxy.
    const selectedHeight = (await measure()).height;
    await page.locator(".galaxyHeaderNav__trigger").click();
    await page.getByRole("option", { name: /BIP448/ }).click();
    await expect(card).toHaveCount(0);
    await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("BIP448");
    await expect.poll(() => page.locator("canvas").last().evaluate((el) => el.getBoundingClientRect().height))
      .toBeGreaterThan(selectedHeight);
  });
}
