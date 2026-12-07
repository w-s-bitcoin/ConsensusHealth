import test from "node:test";
import assert from "node:assert/strict";
import { headerSpare, nextInline } from "./headerFit.js";

const base = { contentWidth: 390 - 20, leftWidth: 62, rightWidth: 132, titleWidth: 96 };

test("fits on one row only when the centred title has equal room on both sides", () => {
  // 2·132 + 96 + 16 = 376 > 370 → two rows.
  assert.equal(headerSpare(base), -6);
  assert.equal(nextInline(false, base), false);
  // Wider phone: 430 - 20 = 410 → spare 34 → one row.
  assert.equal(nextInline(false, { ...base, contentWidth: 410 }), true);
  // The narrower side never matters: only the wider side sets the clearance.
  assert.equal(headerSpare({ ...base, leftWidth: 10 }), headerSpare(base));
});

test("hysteresis: enter needs spare room, leave only when it no longer fits", () => {
  const at = (contentWidth: number) => ({ ...base, contentWidth });
  // 376 needed. Enter at ≥ 388 (12 spare); stay down to 376; leave below.
  assert.equal(nextInline(false, at(380)), false, "not enough spare to enter");
  assert.equal(nextInline(false, at(388)), true);
  assert.equal(nextInline(true, at(380)), true, "stays inline while it still fits");
  assert.equal(nextInline(true, at(376)), true);
  assert.equal(nextInline(true, at(375)), false, "leaves once it no longer fits");
  // A sequence of small oscillating widths does not flip-flop.
  let inline = false;
  const seen: boolean[] = [];
  for (const w of [386, 389, 387, 389, 386, 384]) {
    inline = nextInline(inline, at(w));
    seen.push(inline);
  }
  assert.deepEqual(seen, [false, true, true, true, true, true]);
});

test("invalid measurements never claim a fit", () => {
  assert.equal(nextInline(true, { ...base, titleWidth: Number.NaN }), false);
  assert.equal(nextInline(true, { ...base, contentWidth: 0 }), false);
  assert.equal(nextInline(true, { ...base, rightWidth: -1 }), false);
});
