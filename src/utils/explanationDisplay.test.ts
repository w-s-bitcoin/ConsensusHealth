import test from "node:test";
import assert from "node:assert/strict";
import { explanationForDisplay } from "./explanationDisplay";

const URL_OK = "https://x.com/alice/status/123";
const base = { proposal_id: "bip54", stance_at_verification: "against" };

test("no explanation, empty, or whitespace-only payloads are not eligible", () => {
  for (const e of [null, undefined, "x", {}, { ...base }, { ...base, tweet_text: "   ", canonical_url: "" }]) {
    assert.equal(explanationForDisplay(e, "against", "bip54"), null);
  }
});

test("text-only, link-only and both are eligible; either suffices", () => {
  assert.deepEqual(explanationForDisplay({ ...base, tweet_text: " Because. " }, "against", "bip54"), {
    text: "Because.",
    url: null,
  });
  assert.deepEqual(explanationForDisplay({ ...base, tweet_text: "", canonical_url: URL_OK }, "against", "bip54"), {
    text: "",
    url: URL_OK,
  });
  assert.deepEqual(explanationForDisplay({ ...base, tweet_text: "Both", canonical_url: URL_OK }, "against", "bip54"), {
    text: "Both",
    url: URL_OK,
  });
});

test("explanations known to mismatch the current stance or question are excluded", () => {
  const e = { ...base, tweet_text: "t", canonical_url: URL_OK };
  assert.equal(explanationForDisplay(e, "approve", "bip54"), null);
  assert.equal(explanationForDisplay(e, "", "bip54"), null);
  assert.equal(explanationForDisplay(e, "against", "bip110"), null);
  assert.ok(explanationForDisplay(e, "against", "bip54"));
  // "support" is the legacy spelling of approve.
  assert.ok(explanationForDisplay({ ...e, stance_at_verification: "approve" }, "support", "bip54"));
  // Unknown question/stance metadata is not a known mismatch.
  assert.ok(explanationForDisplay({ tweet_text: "t" }, "neutral", "bip54"));
  assert.ok(explanationForDisplay({ ...e, proposal_id: undefined }, "against", "bip54"));
});

test("unsafe links are never exposed; text survives an unsafe link", () => {
  for (const bad of ["javascript:alert(1)", "http://x.com/a/status/1", "https://evil.example/a/status/1", "https://x.com/a"]) {
    assert.equal(explanationForDisplay({ ...base, canonical_url: bad }, "against", "bip54"), null);
    assert.deepEqual(explanationForDisplay({ ...base, tweet_text: "kept", canonical_url: bad }, "against", "bip54"), {
      text: "kept",
      url: null,
    });
  }
});

test("non-string text is ignored rather than coerced into markup", () => {
  assert.equal(explanationForDisplay({ ...base, tweet_text: { html: "<b>x</b>" } }, "against", "bip54"), null);
});
