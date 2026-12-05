import { expect, test } from "./fixtures";
import { e2eHandleForUser, ensureStanceChoiceDialogOpen, mockOAuthLogin } from "./helpers";

for (const width of [390, 900]) {
  test(`cloud camera stays fixed with and without an explanation at ${width}px`, async ({ page }, testInfo) => {
    test.skip(process.env.E2E_REAL_BACKEND !== "1", "Requires disposable Postgres");
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      const original = CanvasRenderingContext2D.prototype.drawImage;
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        if (this.canvas.isConnected && this.canvas.style.touchAction === "none") {
          (window as unknown as { __cloudAvatars: { x: number; y: number }[] }).__cloudAvatars = [];
        }
        return clear.apply(this, args);
      };
      CanvasRenderingContext2D.prototype.drawImage = function (...args: Parameters<typeof original>) {
        if (this.canvas.isConnected && this.canvas.style.touchAction === "none" && args[0] instanceof HTMLImageElement) {
          const t = this.getTransform();
          (window as unknown as { __cloudCamera: number[] }).__cloudCamera = [t.a, t.d, t.e, t.f];
          if (args.length === 5) {
            const values = args as unknown as [unknown, number, number, number, number];
            const rect = this.canvas.getBoundingClientRect();
            const dpr = this.canvas.width / rect.width;
            (window as unknown as { __cloudAvatars: { x: number; y: number }[] }).__cloudAvatars.push({
              x: rect.left + ((values[1] + values[3] / 2) * t.a + t.e) / dpr,
              y: rect.top + ((values[2] + values[4] / 2) * t.d + t.f) / dpr,
            });
          }
        }
        return original.apply(this, args);
      };
    });
    const plainUser = `stable_plain_${width}`;
    const explainedUser = `stable_expl_${width}`;
    for (const user of [plainUser, explainedUser]) {
      await page.context().clearCookies();
      await mockOAuthLogin(page, { e2eUser: user, path: "/bip/54" });
      const chooser = await ensureStanceChoiceDialogOpen(page);
      await chooser.getByRole("button", { name: "Against", exact: true }).click();
      if (user === explainedUser) {
        await chooser.getByLabel(/Explain your stance on X/i)
          .fill(`https://x.com/${e2eHandleForUser(user)}/status/1987654321098765432`);
      }
      await chooser.getByRole("button", { name: "Save", exact: true }).click();
      await expect(chooser).toHaveCount(0);
    }
    await page.reload();
    const camera = () => page.evaluate(() => (window as unknown as { __cloudCamera: number[] }).__cloudCamera);
    const avatars = () => page.evaluate(() => (window as unknown as { __cloudAvatars: { x: number; y: number }[] }).__cloudAvatars || []);
    await expect.poll(camera).toHaveLength(4);
    await expect.poll(async () => (await avatars()).length).toBeGreaterThanOrEqual(2);
    // Startup (catalog, session, initial layout/fit) can still adjust the camera for a
    // few hundred ms on a slow runner — before any click. Take the baseline only once
    // the camera has been unchanged for 600 ms; every check below stays EXACT.
    let settledCam = JSON.stringify(await camera());
    let settledSince = Date.now();
    await expect
      .poll(
        async () => {
          const now = JSON.stringify(await camera());
          if (now !== settledCam) {
            settledCam = now;
            settledSince = Date.now();
          }
          return Date.now() - settledSince;
        },
        { timeout: 15_000, intervals: [50] }
      )
      .toBeGreaterThanOrEqual(600);
    const baseline = await camera();
    const canvas = page.locator('canvas[style*="touch-action: none"]');
    const canvasBox = await canvas.boundingBox();
    const explanationCounts = new Set<number>();
    for (let selection = 0; selection < 3; selection++) {
      // Click a real rendered avatar, not Search (which changes the mobile header height).
      // The selected avatar draws last, so the first draw is another account next time.
      const point = (await avatars())[0];
      await page.mouse.click(point.x, point.y);
      const card = page.locator(".selectedUserCard");
      await expect(card).toBeVisible();
      explanationCounts.add(await card.locator(".selectedUserCard__explanation").count());
      if (await card.locator(".selectedUserCard__explanation").count()) {
        const identity = (await card.locator(".selectedUserCard__identity").boundingBox())!;
        const explanation = (await card.locator(".selectedUserCard__explanation").boundingBox())!;
        const group = (await card.boundingBox())!;
        expect(Math.abs(identity.x + identity.width / 2 - width / 2)).toBeLessThan(2);
        expect(Math.abs(group.x + group.width / 2 - width / 2)).toBeLessThan(2);
        expect(group.x).toBeGreaterThanOrEqual(0);
        expect(group.x + group.width).toBeLessThanOrEqual(width);
        expect(explanation.x + explanation.width).toBeLessThanOrEqual(width);
        if (width > 700) {
          expect(explanation.x).toBeGreaterThan(identity.x + identity.width);
          expect(Math.abs(explanation.y - identity.y)).toBeLessThan(1);
        } else {
          expect(explanation.y).toBeGreaterThan(identity.y + identity.height);
        }
        await page.screenshot({ path: testInfo.outputPath("explanation-cards.png") });
      }
      // Check during and after selection animation, not only the first paint.
      for (let frame = 0; frame < 12; frame++) {
        await page.waitForTimeout(50);
        expect(await camera()).toEqual(baseline);
        expect(await canvas.boundingBox()).toEqual(canvasBox);
      }
    }
    expect([...explanationCounts].sort()).toEqual([0, 1]);
    await page.screenshot({ path: testInfo.outputPath("stable-cloud.png") });
  });
}
