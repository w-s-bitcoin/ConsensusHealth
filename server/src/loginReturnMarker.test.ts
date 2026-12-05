import test from "node:test";
import assert from "node:assert/strict";
import {
  LOGIN_ATTEMPT_COOKIE,
  LOGIN_RETURN_MARKER_COOKIE,
  LOGIN_RETURN_MARKER_MAX_AGE_MS,
  loginAttemptToRemember,
  parseLoginAttemptId,
} from "./loginReturnMarker.js";

const ID = "3f2b8c1e-9a4d-4e2b-8f1a-0c9d8e7f6a5b";

test("parseLoginAttemptId accepts only a lowercase-normalized UUID", () => {
  assert.equal(parseLoginAttemptId(ID), ID);
  assert.equal(parseLoginAttemptId(ID.toUpperCase()), ID);
  for (const bad of [
    "",
    "abc",
    `${ID}x`,
    `${ID}/../`,
    "https://evil.example/",
    "00000000000000000000000000000000",
    ["a"],
    42,
    null,
    undefined,
  ]) {
    assert.equal(parseLoginAttemptId(bad), null, String(bad));
  }
});

test("attempt is remembered only for the redirect flow", () => {
  assert.equal(loginAttemptToRemember({ isPopup: false, rawAttempt: ID }), ID);
  assert.equal(loginAttemptToRemember({ isPopup: true, rawAttempt: ID }), null);
  assert.equal(loginAttemptToRemember({ isPopup: false, rawAttempt: "nope" }), null);
  assert.equal(loginAttemptToRemember({ isPopup: false, rawAttempt: undefined }), null);
});

test("cookie names and marker lifetime are fixed", () => {
  assert.equal(LOGIN_ATTEMPT_COOKIE, "consensushealth_oauth_attempt");
  assert.equal(LOGIN_RETURN_MARKER_COOKIE, "consensushealth_login_return");
  assert.equal(LOGIN_RETURN_MARKER_MAX_AGE_MS, 60_000);
});
