import { expect, test } from "./fixtures";
import { skipNewStancesIntro } from "./helpers";

const names = ["Never freeze", "Undecided", "Freeze coins"];
type Caption = { text: string; x: number; y: number; width: number; font: string; color: string };

for (const width of [320, 390, 1280]) {
  test(`Coin freeze captions above clouds at ${width}px, readable on zoom; header unchanged`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await skipNewStancesIntro(page);
    await page.addInitScript(() => {
      const w = window as unknown as { __cloudCaptions: Caption[] };
      w.__cloudCaptions = [];
      const p = CanvasRenderingContext2D.prototype;
      const clear = p.clearRect;
      const fill = p.fillText;
      const main = (c: HTMLCanvasElement) => c.isConnected && c.style.touchAction === "none";
      p.clearRect = function (...args) {
        if (main(this.canvas)) w.__cloudCaptions = [];
        return clear.apply(this, args);
      };
      p.fillText = function (text, x, y, maxWidth) {
        if (main(this.canvas)) w.__cloudCaptions.push({
          text, x, y, width: this.measureText(text).width, font: this.font, color: String(this.fillStyle),
        });
        if (maxWidth === undefined) return fill.call(this, text, x, y);
        return fill.call(this, text, x, y, maxWidth);
      };
    });
    let empty = false;
    const roster = Array.from({ length: 11 }, (_, i) => ({
      x_user_id: `cloud_labels_${i}`, handle: `cloud_labels_${i}`, name: `Cloud label ${i}`,
      followers_count: i < 8 ? 1000 + i * 13000 : 1500,
      stance: i < 8 ? "against" : i === 8 ? "neutral" : "approve",
      avatar_path: `/avatars/${["matteopelleg", "owenkemeys", "elinagar"][i % 3]}.jpg`,
    }));
    await page.route(/\/api\/community\?proposal=quantum-freeze(&|$)/, (r) => r.fulfill({ json: empty ? [] : roster }));
    const captions = () => page.evaluate(() => (window as unknown as { __cloudCaptions: Caption[] }).__cloudCaptions);
    await page.goto("/topic/quantum-freeze");
    await expect.poll(async () => (await captions()).map((c) => c.text)).toEqual(names);
    for (const c of await captions()) {
      expect(c.font).toContain("12px");
      expect(c.x).toBeGreaterThanOrEqual(8);
      expect(c.x + c.width).toBeLessThanOrEqual(width - 8);
      expect(c.y).toBeGreaterThanOrEqual(8);
    }
    expect((await captions()).map((c) => c.color)).toEqual(["#ef4444", "#ffffff", "#22c55e"]);
    await expect(page.locator(".galaxyHeaderNav__description")).toHaveText("Freeze coins to prevent quantum theft?");
    await expect(page.locator(".appHeader")).not.toContainText("Never freeze");
    await page.screenshot({ path: testInfo.outputPath(`cloud-labels-${width}.png`) });
    const canvas = page.locator('canvas[style*="touch-action: none"]');
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -180);
    await expect.poll(async () => (await captions()).length).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    for (const c of await captions()) expect(c.font).toContain("12px");

    await page.goto("/bip/110");
    await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("BIP110");
    await page.waitForTimeout(500);
    expect(await captions()).toEqual([]);
    empty = true;
    await page.goto("/topic/quantum-freeze");
    await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("Coin freeze");
    await page.waitForTimeout(500);
    expect(await captions()).toEqual([]);
  });
}
