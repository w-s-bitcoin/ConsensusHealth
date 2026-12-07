import { expect, test } from "./fixtures";
import { skipNewStancesIntro } from "./helpers";

// The stance legend ("● NEVER FREEZE · 8  ● UNDECIDED · 1  ● FREEZE COINS · 2")
// is painted on its own overlay canvas, centred just under the header, on every
// question. Record the text the label overlay canvas paints in its latest frame.
type LegendItem = { text: string; x: number; y: number; width: number; font: string; color: string };

const avatar = (i: number) => `/avatars/${["matteopelleg", "owenkemeys", "elinagar"][i % 3]}.jpg`;

for (const width of [320, 390, 1280]) {
  test(`stance legend under the header at ${width}px: Coin freeze and BIP110 show their own stances`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await skipNewStancesIntro(page);
    await page.addInitScript(() => {
      const w = window as unknown as { __legend: LegendItem[] };
      w.__legend = [];
      const p = CanvasRenderingContext2D.prototype;
      const clear = p.clearRect;
      const fill = p.fillText;
      // The label overlay: a connected, pointer-transparent canvas above the graph.
      const overlay = (c: HTMLCanvasElement) =>
        Boolean(c) && c.isConnected && c.style.pointerEvents === "none" && c.style.zIndex === "14";
      p.clearRect = function (...args) {
        if (overlay(this.canvas)) w.__legend = [];
        return clear.apply(this, args);
      };
      p.fillText = function (text, x, y, maxWidth) {
        if (overlay(this.canvas)) w.__legend.push({
          text, x, y, width: this.measureText(text).width, font: this.font, color: String(this.fillStyle),
        });
        if (maxWidth === undefined) return fill.call(this, text, x, y);
        return fill.call(this, text, x, y, maxWidth);
      };
    });
    let empty = false;
    const freezeRoster = Array.from({ length: 11 }, (_, i) => ({
      x_user_id: `cloud_labels_${i}`, handle: `cloud_labels_${i}`, name: `Cloud label ${i}`,
      followers_count: i < 8 ? 1000 + i * 13000 : 1500,
      stance: i < 8 ? "against" : i === 8 ? "neutral" : "approve",
      avatar_path: avatar(i),
    }));
    const bip110Roster = Array.from({ length: 6 }, (_, i) => ({
      x_user_id: `legend_bip110_${i}`, handle: `legend_bip110_${i}`, name: `Legend BIP110 ${i}`,
      followers_count: 2000 + i * 7000,
      stance: i < 2 ? "against" : i < 5 ? "neutral" : "approve",
      avatar_path: avatar(i),
    }));
    await page.route(/\/api\/community\?proposal=quantum-freeze(&|$)/, (r) => r.fulfill({ json: empty ? [] : freezeRoster }));
    await page.route(/\/api\/community\?proposal=bip110(&|$)/, (r) => r.fulfill({ json: bip110Roster }));
    const legend = () => page.evaluate(() => (window as unknown as { __legend: LegendItem[] }).__legend);
    const texts = async () => (await legend()).map((c) => c.text);
    const overlayCanvas = page.locator('canvas[aria-hidden="true"][style*="z-index: 14"]');

    const expectReadableUnderHeader = async () => {
      const headerBox = (await page.locator(".appHeader").boundingBox())!;
      const canvasBox = (await overlayCanvas.boundingBox())!;
      for (const c of await legend()) {
        expect(c.font).toContain("11px");
        // Inside the viewport horizontally.
        expect(canvasBox.x + c.x).toBeGreaterThanOrEqual(0);
        expect(canvasBox.x + c.x + c.width).toBeLessThanOrEqual(width);
        // Baseline y in CSS px; the 11px glyphs sit above it. Never under the header.
        expect(canvasBox.y + c.y - 11).toBeGreaterThanOrEqual(headerBox.y + headerBox.height);
        expect(canvasBox.y + c.y).toBeLessThanOrEqual(844);
      }
    };

    await page.goto("/topic/quantum-freeze");
    await expect.poll(texts).toEqual(["NEVER FREEZE · 8", "UNDECIDED · 1", "FREEZE COINS · 2"]);
    await expectReadableUnderHeader();
    expect((await legend()).map((c) => c.color)).toEqual(["#ef4444", "#ffffff", "#22c55e"]);
    await expect(page.locator(".galaxyHeaderNav__description")).toHaveText("Freeze coins to prevent quantum theft?");
    await expect(page.locator(".appHeader")).not.toContainText("Never freeze");
    await page.screenshot({ path: testInfo.outputPath(`stance-legend-${width}.png`) });

    // Zooming the graph leaves the legend where it is.
    const canvas = page.locator('canvas[style*="touch-action: none"]');
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -180);
    await page.waitForTimeout(500);
    await expect.poll(texts).toEqual(["NEVER FREEZE · 8", "UNDECIDED · 1", "FREEZE COINS · 2"]);
    await expectReadableUnderHeader();

    // Another question shows its own stance names.
    await page.goto("/bip/110");
    await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("BIP110");
    await expect.poll(texts).toEqual(["AGAINST · 2", "NEUTRAL · 3", "APPROVE · 1"]);
    await expectReadableUnderHeader();

    // No responses, no legend.
    empty = true;
    await page.goto("/topic/quantum-freeze");
    await expect(page.locator(".galaxyHeaderNav__current")).toHaveText("Coin freeze");
    await page.waitForTimeout(500);
    expect(await legend()).toEqual([]);
  });
}
