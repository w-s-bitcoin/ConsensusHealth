import test from "node:test";
import assert from "node:assert/strict";
import { layoutEqualSizeGrid, STANCE, type EqualSizeGridNode } from "./equalSizeGrid.js";

type GN = EqualSizeGridNode & { handle: string };

function makeNodes(handles: string[], followers: number[]): EqualSizeGridNode[] {
  return handles.map((handle, i) => ({
    handle,
    seedStance: STANCE.AGAINST,
    followers: followers[i] ?? 0,
    x: 0,
    y: 0,
  }));
}

test("row fill is the default sort direction", () => {
  const nodes = makeNodes(["a", "b", "c", "d", "e", "f"], [600, 500, 400, 300, 200, 100]);
  const labels = Object.fromEntries(nodes.map((n) => [n.handle!, STANCE.AGAINST]));
  layoutEqualSizeGrid(nodes, labels, 400, 200);
  const byHandle = Object.fromEntries(nodes.map((n) => [n.handle!, n]));
  assert.ok(byHandle.a!.x < byHandle.b!.x);
  assert.ok(Math.abs(byHandle.a!.y - byHandle.b!.y) < 0.01);
});

test("column fill places highest followers down the first column", () => {
  const nodes = makeNodes(["a", "b", "c", "d", "e", "f"], [600, 500, 400, 300, 200, 100]);
  const labels = Object.fromEntries(nodes.map((n) => [n.handle!, STANCE.AGAINST]));
  layoutEqualSizeGrid(nodes, labels, 400, 200, "column");
  const byHandle = Object.fromEntries(nodes.map((n) => [n.handle!, n]));
  assert.ok(byHandle.a!.y < byHandle.b!.y);
  assert.ok(Math.abs(byHandle.a!.x - byHandle.b!.x) < 0.01);
  assert.ok(byHandle.c!.x > byHandle.a!.x);
});

test("row fill places highest followers left-to-right on the first row", () => {
  const nodes = makeNodes(["a", "b", "c", "d", "e", "f"], [600, 500, 400, 300, 200, 100]);
  const labels = Object.fromEntries(nodes.map((n) => [n.handle!, STANCE.AGAINST]));
  layoutEqualSizeGrid(nodes, labels, 400, 200, "row");
  const byHandle = Object.fromEntries(nodes.map((n) => [n.handle!, n]));
  assert.ok(byHandle.a!.x < byHandle.b!.x);
  assert.ok(Math.abs(byHandle.a!.y - byHandle.b!.y) < 0.01);
  assert.ok(byHandle.d!.y > byHandle.a!.y);
});

test("narrow screens: stance bands stacked against → neutral → approve, equal sides, row-major by followers, no overlaps", () => {
  const nodes: GN[] = [
    ...Array.from({ length: 23 }, (_, i) => ({ handle: `a${i}`, seedStance: "against", followers: 1000 - i, x: 0, y: 0 })),
    ...Array.from({ length: 5 }, (_, i) => ({ handle: `n${i}`, seedStance: "neutral", followers: 500 - i, x: 0, y: 0 })),
    ...Array.from({ length: 9 }, (_, i) => ({ handle: `p${i}`, seedStance: "approve", followers: 800 - i, x: 0, y: 0 })),
  ];
  const region = layoutEqualSizeGrid(nodes, {}, 390, 700, "row", "column")!;
  assert.equal(region.orientation, "column");
  const sides = new Set(nodes.map((n) => n.side));
  assert.equal(sides.size, 1, "equal avatar size");
  const side = nodes[0]!.side!;
  const band = (p: string) => nodes.filter((n) => n.handle.startsWith(p));
  const bottom = (p: string) => Math.max(...band(p).map((n) => n.y + side / 2));
  const top = (p: string) => Math.min(...band(p).map((n) => n.y - side / 2));
  assert.ok(top("n") >= bottom("a"), "neutral band below against");
  assert.ok(top("p") >= bottom("n"), "approve band below neutral");
  for (const p of ["a", "n", "p"]) {
    const b = band(p);
    // Highest followers first, left to right then down (row-major within the band).
    for (let i = 1; i < b.length; i++) {
      const prev = b[i - 1]!, cur = b[i]!;
      assert.ok(cur.y > prev.y + 1e-9 || (Math.abs(cur.y - prev.y) < 1e-9 && cur.x > prev.x), `${p} order at ${i}`);
    }
    const cx = (Math.min(...b.map((n) => n.x)) + Math.max(...b.map((n) => n.x))) / 2;
    assert.ok(Math.abs(cx - 195) < side, `${p} band centred`);
  }
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]!, b = nodes[j]!;
      assert.ok(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) >= side - 1e-9, "no overlaps");
    }
  assert.ok(Math.max(...nodes.map((n) => n.x + side / 2)) <= 390 && Math.max(...nodes.map((n) => n.y + side / 2)) <= 700);
});

test("narrow screens: an empty stance band collapses (no gap, nothing fabricated)", () => {
  const nodes: GN[] = [
    ...Array.from({ length: 6 }, (_, i) => ({ handle: `a${i}`, seedStance: "against", followers: 10 - i, x: 0, y: 0 })),
    ...Array.from({ length: 4 }, (_, i) => ({ handle: `p${i}`, seedStance: "approve", followers: 10 - i, x: 0, y: 0 })),
  ];
  const region = layoutEqualSizeGrid(nodes, {}, 390, 700, "row", "column")!;
  const side = nodes[0]!.side!;
  const aBottom = Math.max(...nodes.filter((n) => n.handle.startsWith("a")).map((n) => n.y + side / 2));
  const pTop = Math.min(...nodes.filter((n) => n.handle.startsWith("p")).map((n) => n.y - side / 2));
  // One band gutter (plus the 10% cell margin around equal-size avatars), not two.
  const cellMargin = side / 0.9 - side;
  // A second (empty-band) gutter would add another gapPx and fail this bound.
  assert.ok(pTop - aBottom <= region.gapPx + cellMargin + 1e-9, "a single gap between the two real bands");
  assert.equal(nodes.length, 10);
});

test("wide screens keep the side-by-side bands (default orientation unchanged)", () => {
  const nodes: GN[] = [
    { handle: "a", seedStance: "against", followers: 3, x: 0, y: 0 },
    { handle: "p", seedStance: "approve", followers: 2, x: 0, y: 0 },
  ];
  const region = layoutEqualSizeGrid(nodes, {}, 1280, 800)!;
  assert.equal(region.orientation, undefined);
  assert.ok(nodes[0]!.x < nodes[1]!.x);
});
