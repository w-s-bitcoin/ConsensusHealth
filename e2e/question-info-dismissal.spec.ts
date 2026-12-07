import { expect, test } from "./fixtures";
import { skipNewStancesIntro } from "./helpers";
import type { Locator } from "@playwright/test";

for (const input of ["mouse", "touch", "keyboard"] as const) {
  test.describe(`question info dismissal (${input})`, () => {
    test.use({ viewport: { width: input === "touch" ? 390 : 1280, height: 844 }, hasTouch: input === "touch" });

    test("panels are exclusive in both directions; outside dismisses, inside stays usable", async ({ page, context }) => {
      await skipNewStancesIntro(page);
      await page.goto("/topic/quantum-freeze");
      const menuTrigger = page.locator(".galaxyHeaderNav__trigger");
      const info = page.locator(".galaxyHeaderNav__topicInfoToggle");
      const panel = page.locator(".galaxyHeaderNav__topicInfoPanel");
      const menu = page.getByRole("listbox", { name: "Proposals and questions" });
      const activate = async (el: Locator) => {
        if (input === "keyboard") {
          await el.focus();
          await page.keyboard.press("Enter");
        } else if (input === "touch") await el.tap();
        else await el.click();
      };

      // Original direction, then the previously missed reverse direction.
      await activate(menuTrigger);
      await expect(menu).toBeVisible();
      await activate(info);
      await expect(panel).toBeVisible();
      await expect(menu).toHaveCount(0);
      await activate(menuTrigger);
      await expect(menu).toBeVisible();
      await expect(panel).toBeHidden();
      await activate(info);
      await expect(panel).toBeVisible();
      await expect(menu).toHaveCount(0);

      if (input !== "keyboard") {
        await activate(panel.getByRole("heading", { name: "About this question", exact: true }));
        await expect(panel).toBeVisible();
      }
      // Exercise a real source link without making a third-party request.
      const link = panel.getByRole("link").first();
      const href = (await link.getAttribute("href"))!;
      await context.route(href, (route) => route.fulfill({ body: "Source link opened" }));
      const popupPromise = page.waitForEvent("popup");
      await activate(link);
      const popup = await popupPromise;
      await expect(popup).toHaveURL(href);
      await popup.close();
      await expect(panel).toBeVisible();

      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect(info).toBeFocused();
      await activate(menuTrigger);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(menuTrigger).toBeFocused();

      if (input !== "keyboard") {
        const canvas = page.locator('canvas[style*="touch-action: none"]');
        const box = (await canvas.boundingBox())!;
        // Below the mobile panel, above the footer: genuinely outside both panels.
        const outside = { x: 10, y: box.height - 100 };
        for (const trigger of [info, menuTrigger]) {
          await activate(trigger);
          if (input === "touch") await canvas.tap({ position: outside });
          else await canvas.click({ position: outside });
          await expect(panel).toBeHidden();
          await expect(menu).toHaveCount(0);
        }
        // Outside the disclosure but still inside the shared header root.
        await activate(info);
        await activate(page.locator(".galaxyHeaderNav__description"));
        await expect(panel).toBeHidden();
      }
      await activate(info);
      await expect(panel).toBeVisible();
      await activate(info);
      await expect(panel).toBeHidden();
    });
  });
}
