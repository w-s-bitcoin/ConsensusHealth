import test from "node:test";
import assert from "node:assert/strict";
import { drawExplanationBadge } from "./explanationBadge";

function context() {
  const calls: Array<[string, ...number[]]> = [];
  const record = (name: string) => (...args: number[]) => calls.push([name, ...args]);
  const ctx = Object.fromEntries(
    ["save", "restore", "translate", "scale", "beginPath", "arc", "fill", "moveTo", "lineTo", "closePath"]
      .map((name) => [name, record(name)]),
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

test("only avatars with a linked explanation receive a badge", () => {
  const { ctx, calls } = context();
  for (const explanation of [null, undefined, {}, { canonical_url: "" }]) {
    assert.equal(drawExplanationBadge(ctx, explanation, 10, 20, 50), false);
  }
  assert.equal(calls.length, 0);
  assert.equal(drawExplanationBadge(ctx, { canonical_url: "https://x.com/a/status/1" }, 10, 20, 50), true);
  assert.equal(calls[0][0], "save");
  assert.equal(calls.at(-1)?.[0], "restore");
});

test("badge stays inside tiny and enlarged avatars across zoom scales", () => {
  const explanation = Object.freeze({ canonical_url: "https://x.com/a/status/1" });
  for (const side of [2, 6, 20, 80, 220]) {
    for (const scale of [0.2, 1, 4]) {
      const { ctx, calls } = context();
      drawExplanationBadge(ctx, explanation, 10, 20, side, scale);
      const [, x, y] = calls.find(([name]) => name === "translate")!;
      const [, size] = calls.find(([name]) => name === "scale")!;
      assert.ok(x >= 10 && y >= 20);
      assert.ok(x + size <= 10 + side && y + size <= 20 + side);
      assert.ok(size * scale <= 16);
      assert.ok(size <= side * 0.38);
    }
  }
});

test("invalid geometry does not mutate the drawing context", () => {
  const { ctx, calls } = context();
  for (const side of [0, -1, NaN, Infinity]) {
    assert.equal(drawExplanationBadge(ctx, { canonical_url: "link" }, 0, 0, side), false);
  }
  assert.equal(calls.length, 0);
});
