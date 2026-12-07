import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

test("admin galaxy UI is lazy-loaded behind privileged multi-proposal catalog", () => {
  const appSrc = fs.readFileSync(path.join(here, "..", "App.jsx"), "utf8");
  assert.match(appSrc, /adminGalaxiesEnabled/);
  assert.match(appSrc, /ConsensusUniverseChrome/);
  assert.match(appSrc, /lazy\(\(\) =>\s*\n\s*import\("\.\/features\/consensusUniverse\/ConsensusUniverseChrome"\)/);
  assert.match(appSrc, /travelToGalaxy/);
  assert.match(appSrc, /galaxyEmptyState/);
  assert.match(appSrc, /isPrivilegedManualEditor\(me\?\.handle\)/);
  assert.match(appSrc, /proposalAccessReady/);
  assert.doesNotMatch(appSrc, /from "\.\/components\/GalaxyHeaderNav"/);
  assert.doesNotMatch(appSrc, /ArrowLeft/);
  assert.doesNotMatch(appSrc, /ArrowRight/);
  assert.doesNotMatch(appSrc, /getAdjacent/);
  assert.match(appSrc, /proposalCatalogReady && proposalCatalog\.filter/);
  assert.match(appSrc, /:\s*700/);
});

test("brand area no longer keeps a legacy BIP-110 badge link", () => {
  const appSrc = fs.readFileSync(path.join(here, "..", "App.jsx"), "utf8");
  assert.doesNotMatch(appSrc, /className="bipTagLink"/);
  assert.doesNotMatch(appSrc, /title="View the official BIP-110 proposal on GitHub"/);
});

test("selected avatar card has no close X button and can show full explanation", () => {
  const appSrc = fs.readFileSync(path.join(here, "..", "App.jsx"), "utf8");
  const cssSrc = fs.readFileSync(path.join(here, "..", "index.css"), "utf8");
  assert.match(appSrc, /selectedUserCard/);
  assert.match(appSrc, /selectedUserCard__avatar/);
  assert.match(appSrc, /selectedUserCard__handle/);
  assert.match(appSrc, /selectedUserCard__stance/);
  assert.match(appSrc, /selectedUserCard__explanation/);
  assert.match(appSrc, /selectedHeaderExplanation/);
  assert.doesNotMatch(appSrc, /selectedUserCard__close/);
  assert.doesNotMatch(appSrc, /Clear selected user/);
  assert.doesNotMatch(cssSrc, /\.selectedUserCard__close\b/);
  assert.match(cssSrc, /selectedUserCard__explanationText/);
});

test("mobile header stacks brand, galaxy title, and search without absolute overlap", () => {
  const appSrc = fs.readFileSync(path.join(here, "..", "App.jsx"), "utf8");
  const cssSrc = fs.readFileSync(path.join(here, "..", "index.css"), "utf8");
  assert.match(appSrc, /className="appHeader"/);
  assert.match(appSrc, /appHeader__brand/);
  assert.match(appSrc, /appHeader__search/);
  assert.match(appSrc, /appHeader__center/);
  assert.match(appSrc, /appHeader__controls/);
  assert.match(appSrc, /searchToggleBtn/);
  assert.match(appSrc, /selectedUserCard/);
  assert.match(appSrc, /searchOpen/);
  assert.match(cssSrc, /@media \(max-width: 720px\)/);
  assert.match(cssSrc, /grid-template-areas:/);
  assert.match(cssSrc, /"brand search controls"/);
  assert.match(cssSrc, /\.selectedUserCard\s*\{/);
  assert.match(cssSrc, /\.searchToggleBtn\s*\{/);
  assert.doesNotMatch(cssSrc, /\.galaxyHeaderNav__tooltip\b/);
  assert.match(cssSrc, /\.galaxyHeaderNav__description\s*\{[\s\S]*display:\s*block/);
});

test("header BIP nav is a centered dropdown without prev/next controls", () => {
  const headerSrc = fs.readFileSync(path.join(here, "GalaxyHeaderNav.jsx"), "utf8");
  const cssSrc = fs.readFileSync(path.join(here, "..", "index.css"), "utf8");
  assert.match(headerSrc, /role="listbox"/);
  assert.match(headerSrc, /aria-haspopup="listbox"/);
  assert.match(headerSrc, /galaxyHeaderNav__trigger/);
  assert.match(headerSrc, /galaxyHeaderNav__chevron/);
  assert.match(headerSrc, /galaxyHeaderNav__option/);
  assert.match(headerSrc, /galaxyHeaderNav__descRow/);
  assert.match(headerSrc, /visualTheme\?\.accent/);
  assert.doesNotMatch(headerSrc, /p\.id === "bip110"/);
  assert.match(headerSrc, /FINAL SNAPSHOT/);
  assert.match(headerSrc, /ONGOING/);
  assert.match(headerSrc, /All proposals/);
  assert.match(headerSrc, /onOverview/);
  assert.match(headerSrc, /galaxyHeaderNav__optionStatus/);
  assert.doesNotMatch(headerSrc, /galaxyHeaderNav__tooltip/);
  assert.doesNotMatch(headerSrc, /role="tooltip"/);
  assert.doesNotMatch(cssSrc, /\.galaxyHeaderNav__tooltip\b/);
  assert.doesNotMatch(cssSrc, /galaxyHeaderNav:hover\s*>\s*\.galaxyHeaderNav__tooltip/);
  assert.match(cssSrc, /\.galaxyHeaderNav__optionTitle\s*\{[\s\S]*flex-wrap:\s*wrap/);
  assert.match(cssSrc, /\.galaxyHeaderNav__optionStatus\s*\{[\s\S]*font-size:\s*9px/);
  assert.match(headerSrc, /Escape/);
  assert.match(headerSrc, /triggerRef/);
  assert.match(headerSrc, /restoreFocusAfterTravelRef/);
  assert.match(headerSrc, /Do not intercept Tab/);
  assert.doesNotMatch(headerSrc, /galaxyHeaderNav__side/);
  assert.doesNotMatch(headerSrc, /getAdjacent/);
  assert.doesNotMatch(headerSrc, /\bPrev\b|\bNext\b/);
  assert.doesNotMatch(headerSrc, /e\.key === "Tab"[\s\S]{0,80}preventDefault/);
  assert.doesNotMatch(headerSrc, /position:\s*absolute/);
});

test("background galaxy shortcuts are removed; dropdown and overview navigation stay", () => {
  // Owner decision 2026-12-07: no floating background shortcuts on any viewport.
  assert.equal(fs.existsSync(path.join(here, "DistantGalaxies.jsx")), false);
  assert.equal(fs.existsSync(path.join(here, "..", "utils", "distantGalaxyLayout.ts")), false);
  const headerSrc = fs.readFileSync(path.join(here, "GalaxyHeaderNav.jsx"), "utf8");
  const chromeSrc = fs.readFileSync(
    path.join(here, "..", "features", "consensusUniverse", "ConsensusUniverseChrome.jsx"),
    "utf8"
  );
  const appSrc = fs.readFileSync(path.join(here, "..", "App.jsx"), "utf8");
  const cssSrc = fs.readFileSync(path.join(here, "..", "index.css"), "utf8");
  const proposalsSrc = fs.readFileSync(path.join(here, "..", "config", "proposals.ts"), "utf8");
  for (const src of [appSrc, chromeSrc]) {
    assert.doesNotMatch(src, /DistantGalaxies|showDistantGalaxies|distantGalaxy/);
  }
  assert.doesNotMatch(cssSrc, /\.distantGalax/);
  assert.doesNotMatch(cssSrc + appSrc, /--gx-par-f[xy]/);
  assert.doesNotMatch(proposalsSrc, /selectDistantProposals|DISTANT_GALAXIES_VISIBLE_LIMIT/);
  // The near parallax star layer and travel overlay remain.
  assert.match(chromeSrc, /galaxyParallaxLayer/);
  assert.match(chromeSrc, /GalaxyTravelOverlay/);
  assert.match(appSrc, /equalAvatarSizeEnabled/);
  assert.match(appSrc, /onOverview=\{goToOverview\}/);
  assert.match(appSrc, /statsActionLabel/);
  assert.match(appSrc, /statsModalCopy/);
  assert.match(appSrc, /statsForProposalId/);
  assert.match(chromeSrc, /onNavigate=\{onNavigate\}/);
  assert.match(headerSrc, /galaxyHeaderNav__github/);
  assert.match(headerSrc, /galaxyHeaderNav__descRow/);
});
