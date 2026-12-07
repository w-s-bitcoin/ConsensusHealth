import test from "node:test";
import assert from "node:assert/strict";
import { clampIntoViewportDx, escapeMayDeselect, isTextControl, pickSearchEnterResult } from "./headerMenus.js";

test("viewport clamp: left overflow on a phone, right overflow, already inside, too wide", () => {
  // Measured before this change: Options menu at x=-83 on a 390 px phone.
  assert.equal(clampIntoViewportDx(-83, 157, 390, 8), 91);
  assert.equal(clampIntoViewportDx(300, 420, 390, 8), -38);
  assert.equal(clampIntoViewportDx(20, 260, 390, 8), 0);
  assert.equal(clampIntoViewportDx(-10, 500, 390, 8), 18, "wider than the room: align to the left margin");
  assert.equal(clampIntoViewportDx(Number.NaN, 10, 390), 0);
});

test("Enter picks only a current result", () => {
  assert.equal(pickSearchEnterResult("bob", ["alice", "bob"]), "bob");
  assert.equal(pickSearchEnterResult("stale", ["alice", "bob"]), "alice", "stale hover ignored");
  assert.equal(pickSearchEnterResult(null, ["alice"]), "alice");
  assert.equal(pickSearchEnterResult("alice", []), null, "no results: nothing selected");
});

test("Escape deselects only when no owner is open and the key was not consumed", () => {
  const base = { defaultPrevented: false, targetIsTextControl: false, ownersOpen: [false, false] };
  assert.equal(escapeMayDeselect(base), true);
  assert.equal(escapeMayDeselect({ ...base, defaultPrevented: true }), false);
  assert.equal(escapeMayDeselect({ ...base, targetIsTextControl: true }), false);
  assert.equal(escapeMayDeselect({ ...base, ownersOpen: [false, true] }), false);
});

test("text controls are recognised", () => {
  assert.equal(isTextControl({ tagName: "INPUT" }), true);
  assert.equal(isTextControl({ tagName: "textarea" }), true);
  assert.equal(isTextControl({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isTextControl({ tagName: "BUTTON" }), false);
  assert.equal(isTextControl(null), false);
});
