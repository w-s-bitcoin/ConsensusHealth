import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isNameTheForkPath } from "./nameTheFork.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const app = readFileSync(join(root, "src", "App.jsx"), "utf8");

test("retired fork-name page: no page, discovery star or travel overlay is mounted", () => {
  assert.doesNotMatch(app, /NameTheForkGalaxy/);
  assert.doesNotMatch(app, /HiddenGalaxyStar/);
  assert.doesNotMatch(app, /showNameTheFork|nameTheForkTravel|travelToNameTheFork|returnFromNameTheFork/);
  assert.doesNotMatch(app, /Hidden galaxy/);
  assert.doesNotMatch(app, /NAME_THE_FORK_(TITLE|THEME|PATH)/);
});

test("old URL is retired to / before login-return or route state is read, and on back/forward", () => {
  const retire = app.indexOf("retireNameTheForkLocation();\n    clearPendingNameTheForkVote();");
  const bootReturn = app.indexOf("const [bootLoginReturn] = useState(");
  const routeState = app.indexOf("const [showOverview, setShowOverview] = useState(");
  assert.ok(retire > 0, "boot retirement + stale pending-vote clear present");
  assert.ok(retire < bootReturn && retire < routeState, "retirement runs first");
  assert.match(app, /window\.history\.replaceState\(null, "", `\/\$\{window\.location\.search\}\$\{window\.location\.hash\}`\)/);
  const popstate = app.slice(app.indexOf("function onPopState()"), app.indexOf("window.addEventListener(\"popstate\""));
  assert.match(popstate, /retireNameTheForkLocation\(\);/);
});

test("path helper recognises the old URL variants (retirement relies on it)", () => {
  for (const p of ["/name-the-fork", "/name-the-fork/", "/name-the-fork?x=1", "/name-the-fork#y"]) {
    assert.equal(isNameTheForkPath(p), true, p);
  }
  assert.equal(isNameTheForkPath("/NAME-THE-FORK".toLowerCase()), true);
  assert.equal(isNameTheForkPath("/"), false);
  assert.equal(isNameTheForkPath("/name-the-fork-x"), false);
});
