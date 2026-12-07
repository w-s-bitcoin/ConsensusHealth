import React, { lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { forceCollide, forceManyBody, forceCenter, forceSimulation, forceX, forceY } from "d3-force";
import {
  avatarLoadFailed,
  canonicalAvatarSrc,
  getAvatar,
  getAvatarPrioritized,
  isAvatarSentinel,
  preloadAvatarUrls,
  setAvatarLoadConcurrency,
} from "./utils/avatarCache";
import {
  initPerfDebug,
  isPerfDebugEnabled,
  perfInc,
  perfMark,
  perfNowSinceNav,
  perfRecordDragFrame,
  perfSetMs,
  updatePerfOverlay,
} from "./utils/perfDebug";
import { isChromium, isFirefox } from "./utils/browser";
import { clearCanvasBitmap } from "./utils/canvasClear";
import {
  badgeContains,
  paintExplanationBadge,
  placeExplanationBadges,
} from "./utils/explanationBadge";
import { explanationForDisplay, HAS_EXPLANATION_LABEL } from "./utils/explanationDisplay";
import {
  adminStanceErrorMessage,
  findRosterAccount,
  knownFollowers,
  parseXHandleInput,
  searchGalaxyRoster,
} from "./utils/adminGalaxyPicker";
import AvatarKeyboardNav from "./components/AvatarKeyboardNav";
import { resolveCanvasDpr, syncWrapperCanvas } from "./utils/canvasDpr";
import { createGraphIdleScheduler } from "./utils/graphIdleScheduler";
import { parseDebugGlowParams, resolveGlowProfile, scaleRgbaAlpha } from "./utils/glowRendering";
import { fetchCommunityUsersResult } from "./api/community";
import {
  applyManualStanceUpdate,
  isPrivilegedManualEditor,
  publicExplanationForStance,
  removeAccountFromList,
} from "./utils/manualEditState";
import {
  friendlyStanceExplanationError,
  PARTIAL_STANCE_EXPLANATION_STATUS,
} from "./utils/stanceExplanationErrors";
import {
  applySparseFitCap,
  sparseGlowFootprintMultiplier,
  sparseSelectedTargetSide,
} from "./utils/sparseFitCap";
import {
  filterSeedOnlyAccounts,
  filterSelfReportedAccounts,
  isStanceAnalyst,
} from "./utils/stanceAnalyst";
import { assertHaloAvatarAdmin, isHaloAvatarAdmin } from "./utils/haloAvatarAdmin";
import { HaloAvatarModal } from "./components/HaloAvatarModal";
import { StanceChoiceCard } from "./components/StanceChoiceCard";
import { buildProposalAbout } from "./utils/proposalAbout";
import { InfoPages } from "./components/InfoPages";
import { DeleteAccountDialog } from "./components/DeleteAccountDialog";
import { parseInfoPagePath } from "./utils/infoPagePath";
import { snippetStanceExplanation } from "./utils/stanceExplanationSnippet";
import {
  DEFAULT_PROPOSAL_ID,
  FALLBACK_PROPOSALS,
  getProposalById,
  isFinalProposal,
  isOngoingProposal,
  listEnabledProposals,
  proposalGithubUrl,
  resolveLandingProposalId,
  statisticsActionLabel,
  statisticsModalCopy,
} from "./config/proposals";
import { computeSelectionDisplacement as computeLocalSelectionDisplacement } from "./utils/selectionDisplacement";
import { SelectionTransitions } from "./utils/selectionTransitions";
import { CLOUD_LABEL_FONT, placeCloudLabels } from "./utils/cloudLabels";
import {
  stanceColor as presentationStanceColor,
  stanceLabel,
  stanceLabels,
  stanceShortLabels,
} from "./config/proposalPresentation";
import {
  buildLoginReturnSnapshot,
  clearLoginReturnSnapshot,
  newLoginAttemptId,
  resolveBootLoginReturn,
  reusableLoginReturnAccounts,
  writeLoginReturnSnapshot,
} from "./utils/loginReturn";
import {
  normalizeIncomingProposalId,
  readProposalIdFromLocation,
  readShowOverviewFromLocation,
  writeOverviewToLocation,
  writeProposalIdToLocation,
} from "./utils/proposalNavigation";
import { createNavEpoch } from "./utils/navIntent";
import { nextInline } from "./utils/headerFit";
import { createRosterPrefetch, loadRosterWithPrefetch } from "./utils/rosterPrefetch";
import { clampIntoViewportDx, escapeMayDeselect, isTextControl, pickSearchEnterResult } from "./utils/headerMenus";
import { easeOutCubic, interpolateCamera, isAtCamera, isBackgroundDoubleGesture, VIEW_RESET_MS } from "./utils/viewReset";
import {
  listOverviewOngoingProposals,
  overviewHeading,
} from "./utils/consensusOverview";
import {
  clearPendingNameTheForkVote,
  isNameTheForkPath,
} from "./utils/nameTheFork";
import { scheduleFocusRestore } from "./utils/scheduleFocusRestore";
import { fetchAccessibleProposals } from "./api/proposals";
import { ConsensusOverview } from "./components/ConsensusOverview";
import { usePrefersReducedMotion } from "./hooks/usePrefersReducedMotion";
import { layoutEqualSizeGrid, layoutEqualSizeGridStacked } from "./utils/equalSizeGrid";
import { followersForAvatarSize } from "./utils/avatarSize";
import { formatXJoinDate } from "./utils/xJoinDate";
import {
  defaultJoinDateRange,
  filterAccountsByJoinDate,
  normalizeJoinYearRange,
  summarizeJoinDateYears,
} from "./utils/xJoinDateFilter";

// Retain the reviewed implementation, but keep self-service deletion out of
// the product UI until explicitly enabled again.
export const SELF_SERVICE_ACCOUNT_DELETION_ENABLED = false;
import {
  accountStableKey,
  computeStanceClusterBounds,
  diffAccountKeySets,
  enterStagingPosition,
  exitDriftDelta,
  filterTransitionAnnouncement,
  formatFilterTransitionDebug,
  isEnterHoverable,
  membershipSignatureFromKeys,
  nodeStableKey,
  parseDebugFilterTransitions,
  prefersFilterReducedMotion,
  sampleEnterMotion,
  sampleExitMotion,
  selectFilterTransitionTier,
  staggerDelayMs,
  transitionTotalDurationMs,
} from "./utils/filterAvatarTransitions";
import {
  coerceXUserIdKey,
  coerceXUserIdToDigitString,
  parseJsonPreservingSnowflakeIds,
} from "./utils/xUserId";
import { XJoinDateRangeSlider } from "./components/XJoinDateRangeSlider";
import { CuratedStanceInfo } from "./components/CuratedStanceInfo";
import { fetchAvatarStanceHistory } from "./api/avatarStanceHistory";
import {
  buildHistoryPanelView,
  historyCacheKey,
} from "./utils/avatarStanceHistoryPanel";
import {
  isPersistedStanceUnchanged,
  shouldAutoOpenStanceChoice,
  toolbarStanceMeta,
  userHasChosenStance,
} from "./utils/stanceChoice";
import {
  defaultUserCamera,
  fitTranslationForBounds,
  cloudFitViewport,
  narrowFitTy,
  phonePortraitFitViewport,
  observeContainerSize,
  sizeFromContainerRect,
} from "./utils/galaxyViewport";
import {
  AUTH_CHANNEL_NAME,
  buildPopupFeatures,
  isAuthResultMessage,
  isAuthSuccessMessage,
} from "./utils/authPopup";
import { fetchNewStanceEvents } from "./api/newStances";
import { NEW_STANCES_HEADING, NEW_STANCES_PUBLIC_ENABLED } from "./config/newStances";
import { ENABLE_CLUSTER_HALO } from "./config/clusterHalo";
import { ENABLE_INFLUENCE_LAYOUT } from "./config/influenceLayout";
import {
  drawClusterHalos,
  shouldShowClusterHalo,
  snapClusterHaloState,
} from "./utils/clusterHalo";
import {
  INFLUENCE_LAYOUT_STANCE_ANCHOR_MUL,
  breathingHaloAlpha,
  breathingHaloPhaseOffsetMs,
  collisionRadiusMultiplier,
  computeFollowerInfluenceBounds,
  createForceInfluenceCenterBias,
  followerInfluence,
  seedInfluenceLayoutPosition,
  selectTopBreathingHaloHandles,
} from "./utils/influenceLayout";
import {
  introAvatarAriaLabel,
  introAvatarEntrance,
  introCountdownDotOpacity,
  introStanceAura,
  lockIntroSession,
  releaseIntroSessionLock,
  resolveIntroMarker,
  deferredIntroEvents,
  clearPlayingSession,
  computeFlightScreenPos,
  computeStagingLayouts,
  computeStagingPanelBounds,
  getIntroPhase,
  refreshIntroLandingTargets,
  headingOpacityForPhase,
  panelFlightExitDurationMs,
  stagingPanelOpacityForPhase,
  isIntroNodeHidden,
  matchEventsToIntroItems,
  normalizeIntroEvents,
  parseDebugNewStancesParams,
  prefersReducedMotion,
  readLastSeenMarker,
  readPlayingSession,
  resolveFetchAfterEventId,
  resolveShowIntroDecision,
  scheduleFlightTimes,
  shouldDeferIntroForPlayingSession,
  shouldPersistMarker,
  markerEventsFromIntroItems,
  writeLastSeenMarker,
  writePlayingSession,
  INTRO_TIMING,
} from "./utils/newStancesIntro";
import {
  IntroFlightMotionProfiler,
  INTRO_FLIGHT_PERF_SAMPLE_MS,
  cancelWaapiFlight,
  flightDurationMs,
  parseDebugNewStancesMotionParams,
  readReducedMotionPreference,
  startWaapiFlightAnimation,
} from "./utils/newStancesFlight";

// Reachable debug helpers (App source contract + optional filter-transition tooling).
void parseDebugFilterTransitions;
void prefersFilterReducedMotion;

// Lazily loaded so the Statistics UI (StatisticsCards, CSV export) and the QR
// library (qrcode.react) are split into separate chunks fetched only on demand.
const StatisticsModal = lazy(() =>
  import("./components/StatisticsModal").then((m) => ({ default: m.StatisticsModal }))
);
const BitcoinQr = lazy(() =>
  import("./components/BitcoinQr").then((m) => ({ default: m.BitcoinQr }))
);
const ConsensusUniverseChrome = lazy(() =>
  import("./features/consensusUniverse/ConsensusUniverseChrome")
);

function toInt(v) {
  const n = Number(String(v ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
}
function clamp(n, a, b) {
  return Math.max(a, Math.min(b, n));
}
function formatNum(n) {
  if (!Number.isFinite(n)) return "";
  return n.toLocaleString();
}
function safeLower(s) {
  return (s ?? "").toString().toLowerCase();
}

function normalizeAccountCreatedAt(value) {
  if (!value) return null;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  return d.toISOString();
}

function normalizeHandleToken(s) {
  return safeLower(s).trim().replace(/^@+/, "");
}

function normalizeHandle(handle) {
  return String(handle ?? "").trim().toLowerCase().replace(/^@+/, "");
}

function toFiniteNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function getFollowersFromUser(user) {
  const fromProfile = toFiniteNumber(user?.profile?.followers_count);
  if (fromProfile != null) return { followers: Math.max(0, fromProfile), source: "profile" };
  const fromTwitterProfile = toFiniteNumber(user?.twitterProfile?.followers_count);
  if (fromTwitterProfile != null) return { followers: Math.max(0, fromTwitterProfile), source: "twitterProfile" };
  const fromStored = toFiniteNumber(user?.followers_count);
  if (fromStored != null) return { followers: Math.max(0, fromStored), source: "followers_count" };
  return { followers: 0, source: "none" };
}

function normalizeTwitterAvatarUrl(url) {
  const u = String(url ?? "").trim();
  if (!u) return "";
  return u.includes("_normal") ? u.replace("_normal", "") : u;
}

function isTwitterAvatarHost(hostname) {
  const h = String(hostname ?? "").toLowerCase();
  return h === "pbs.twimg.com" || h.endsWith(".twimg.com");
}

function maybeProxyAvatarUrl(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (!isTwitterAvatarHost(parsed.hostname)) return raw;
    const apiBase = (API_BASE || "").replace(/\/$/, "");
    return `${apiBase}/api/avatar-proxy?url=${encodeURIComponent(raw)}`;
  } catch {
    return raw;
  }
}

function firstNonEmptyAvatarField(obj) {
  if (!obj || typeof obj !== "object") return "";
  const candidates = [
    obj.profile_image_url,
    obj.profileImageUrl,
    obj.avatar_url,
    obj.avatarUrl,
    obj.image,
    obj.photo_url,
  ];
  for (const c of candidates) {
    const s = String(c ?? "").trim();
    if (s) return normalizeTwitterAvatarUrl(s);
  }
  return "";
}

function collectAvatarFieldValues(obj) {
  return {
    profile_image_url: String(obj?.profile_image_url ?? "").trim(),
    profileImageUrl: String(obj?.profileImageUrl ?? "").trim(),
    avatar_url: String(obj?.avatar_url ?? "").trim(),
    avatarUrl: String(obj?.avatarUrl ?? "").trim(),
    image: String(obj?.image ?? "").trim(),
    photo_url: String(obj?.photo_url ?? "").trim(),
    avatar_path: String(obj?.avatar_path ?? "").trim(),
  };
}

function resolveAvatarUrlForAccount(a, baseNoSlash, missingSrc) {
  // Prefer locally hosted avatar files (fast, static, cached).
  const path = String(a?.avatar_path ?? "").trim();
  if (path) {
    const rel = path.startsWith("/") ? path : `/${path}`;
    return canonicalAvatarSrc(`${baseNoSlash}${rel}?v=${AVATAR_REV}`);
  }
  const remote = firstNonEmptyAvatarField(a);
  if (remote) return canonicalAvatarSrc(maybeProxyAvatarUrl(remote));
  return canonicalAvatarSrc(missingSrc);
}

/** Stable empty option list for the avatar keyboard listbox while a question loads. */
const EMPTY_AVATAR_OPTIONS = [];

const STANCE = {
  AGAINST: "against",
  NEUTRAL: "neutral",
  APPROVE: "approve",
};

/**
 * Canvas ring colour for the active proposal (BIP: red / grey / green;
 * topic: red / white / green). Unknown stances draw no ring.
 */
function stanceColor(stance, proposal = null) {
  if (stance !== STANCE.AGAINST && stance !== STANCE.APPROVE && stance !== STANCE.NEUTRAL) return null;
  return presentationStanceColor(proposal, stance, "ring");
}

function stanceHeaderColor(stance, proposal = null) {
  if (stance !== STANCE.AGAINST && stance !== STANCE.APPROVE && stance !== STANCE.NEUTRAL) return "#cbd5e1";
  return presentationStanceColor(proposal, stance, "header");
}

/**
 * The hidden "Name the PoW change fork" page is retired. Its old URL (with or
 * without a trailing slash, any case) is replaced in place by `/` — keeping the
 * query and hash — so load, reload and back/forward all land on the main
 * galaxy. Stored poll data and the backend API are untouched.
 */
function retireNameTheForkLocation() {
  if (typeof window === "undefined") return false;
  if (!isNameTheForkPath(String(window.location.pathname || "").toLowerCase())) return false;
  window.history.replaceState(null, "", `/${window.location.search}${window.location.hash}`);
  return true;
}

function safeSessionStorage() {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function getStanceForHandle(map, handle) {
  const h = String(handle ?? "").trim();
  if (!h || !map) return undefined;
  return map[h] ?? map[h.toLowerCase()];
}

function normalizedStance(value) {
  const v = String(value ?? "").trim().toLowerCase();
  if (v === STANCE.AGAINST) return STANCE.AGAINST;
  if (v === STANCE.NEUTRAL) return STANCE.NEUTRAL;
  if (v === "support" || v === STANCE.APPROVE) return STANCE.APPROVE;
  return STANCE.NEUTRAL;
}

function getNodeStance(node, labelsMap) {
  return normalizedStance(getStanceForHandle(labelsMap, node.handle) || node.seedStance);
}

function getAccountStanceValue(account, labelsMap) {
  const handle = normalizeHandle(account?.handle ?? account?.username ?? account?.screen_name);
  const override = getStanceForHandle(labelsMap, handle);
  return normalizedStance(override || account?.stance || account?.position || "neutral");
}

const LABELS_STORAGE_KEY = "consensushealth:bip110:labels:v1";
const GLOW_CACHE_VERSION = 4;
const AVATAR_REV = "20260305d";
const DATA_REV = "20260305d";
const EQUAL_AVATAR_SIDE = 26;
const API_BASE = ((import.meta.env && import.meta.env.VITE_API_BASE) || "").replace(/\/$/, "");

function createStanceZoneSprite(color, radius, alpha) {
  const r = Math.max(12, Math.round(radius));
  const size = r * 2;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d");
  if (!g) return canvas;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`);
  grad.addColorStop(0.45, `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha * 0.4})`);
  grad.addColorStop(1, `rgba(${color[0]}, ${color[1]}, ${color[2]}, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return canvas;
}

/**
 * Region layout for the three stance clusters.
 *
 * Each cluster's half-width is estimated from the ACTUAL total avatar area it
 * holds (not a fraction of the screen width), because avatars are sized in
 * absolute pixels — on a narrow screen a fraction-of-width region is far smaller
 * than the cluster it must hold, so the large "against" cluster used to overflow
 * into the neutral zone.
 *
 * The three clusters are then placed left→right with EQUAL gaps between adjacent
 * edges and the whole group is centered. This keeps the neutral cluster in the
 * middle of the empty space between "against" and "approve" regardless of how
 * lopsided the counts are, and is screen-width independent (the fit step scales
 * it to the viewport), so phone and desktop stay consistent.
 */
/**
 * The graph's force layout (regions + forces), shared by the live layout and
 * the background precompute of the other phone orientation. `regionRef` is the
 * simulation-space region ref the forces read; it is set here. The simulation
 * is returned stopped; callers tick it themselves.
 */
function buildLayoutSimulation(
  nodes,
  { lw, lh, regionRef, labelsRef, plebsMode, useInfluenceLayout, isFirefox, transposed, wide, regionOpts }
) {
  const regions = computeStanceRegions(nodes, labelsRef.current, lw, regionOpts);
  regionRef.current = regions;
  const stanceCenterX = regions
    ? (d) => regions.stanceCenterX[getNodeStance(d, labelsRef.current)] ?? lw / 2
    : () => lw / 2;

  const influenceBounds = useInfluenceLayout ? computeFollowerInfluenceBounds(nodes) : null;
  const getNodeInfluence = (d) =>
    influenceBounds ? followerInfluence(d.followers ?? 0, influenceBounds.minLog, influenceBounds.maxLog) : 0;
  const baseAnchorStrength = plebsMode ? (isFirefox ? 0.01 : 0.013) : isFirefox ? 0.012 : 0.016;
  const anchorStrength = useInfluenceLayout
    ? baseAnchorStrength * INFLUENCE_LAYOUT_STANCE_ANCHOR_MUL
    : baseAnchorStrength;

  const sim = forceSimulation(nodes)
    .alpha(1)
    .alphaDecay(0.08)
    .velocityDecay(0.4)
    .force("center", forceCenter(lw / 2, lh / 2))
    // Plebs mode uses denser per-stance blobs by relaxing hard X bounds and using slightly stronger packing.
    .force("stanceX", forceX(stanceCenterX).strength(plebsMode ? 0.075 : 0.11))
    .force("stanceAnchor", forceStanceAnchor(regionRef, labelsRef, anchorStrength))
    .force("stanceBounds", plebsMode ? null : forceStanceBounds(regionRef, labelsRef, 0.07))
    // Transposed: pullY sets each band's on-screen width. Pull about twice as
    // hard as landscape so the stacked bands come out a little wider than
    // tall — matching a phone's aspect so the column fills width and height.
    .force("pullY", forceY(lh / 2).strength(transposed ? 0.065 : wide ? 0.36 : plebsMode ? 0.06 : 0.03))
    .force("charge", forceManyBody().strength(plebsMode ? -6 : -4))
    .force(
      "collide",
      forceCollide((d) => {
        const base = Math.sqrt(2) * d.half + 0.6;
        if (!useInfluenceLayout || !influenceBounds) return base;
        return base * collisionRadiusMultiplier(getNodeInfluence(d));
      }).iterations(plebsMode ? 3 : 2)
    );

  sim.force(
    "influenceCenter",
    useInfluenceLayout
      ? createForceInfluenceCenterBias(
          () => regionRef.current,
          () => labelsRef.current,
          (node, labelsMap) => getNodeStance(node, labelsMap),
          getNodeInfluence,
          lh
        )
      : null
  );
  sim.stop();
  return { sim, regions, stanceCenterX };
}

/**
 * `packing` is the assumed blob density and `gapMul` scales the gap between
 * clusters. The stacked portrait layout passes a looser packing (the collision
 * radii need more room than 0.62) so a cluster fits its region along the
 * stacking axis instead of spilling sideways into a wide strip.
 */
function computeStanceRegions(nodes, labels, width, { packing = 0.62, gapMul = 0.5, minGap = 12 } = {}) {
  if (!nodes || nodes.length === 0) return null;
  let redArea = 0, greyArea = 0, greenArea = 0;
  for (const d of nodes) {
    const stance = getNodeStance(d, labels);
    const side = Math.max(6, Number(d.side) || 12);
    const area = side * side;
    if (stance === STANCE.AGAINST) redArea += area;
    else if (stance === STANCE.APPROVE) greenArea += area;
    else greyArea += area; // neutral + unlabeled
  }

  const mid = width / 2;
  // Radius of a loosely packed blob whose members total `area` px² (random
  // circle packing ~0.62 density), i.e. cluster half-width in world px.
  const radiusOf = (area) => (area > 0 ? Math.sqrt(area / packing / Math.PI) : 0);
  const rRed = radiusOf(redArea);
  const rGrey = radiusOf(greyArea);
  const rGreen = radiusOf(greenArea);

  const activeCount = Math.max(1, [rRed, rGrey, rGreen].filter((r) => r > 0).length);
  const avgRadius = (rRed + rGrey + rGreen) / activeCount;
  // Visible separation between adjacent clusters, scaled to cluster size.
  const gap = Math.max(Math.max(minGap, width * 0.012), avgRadius * gapMul);

  // Equal-gap, group-centered placement (derivation keeps both gaps == `gap`):
  //   against | gap | neutral | gap | approve
  const greyCx = mid + (rRed - rGreen);
  const redCx = greyCx - (rRed + gap + rGrey);
  const greenCx = greyCx + (rGrey + gap + rGreen);

  return {
    stanceCenterX: {
      [STANCE.AGAINST]: redCx,
      [STANCE.NEUTRAL]: greyCx,
      [STANCE.APPROVE]: greenCx,
    },
    redEnd: redCx + rRed,
    greyStart: greyCx - rGrey,
    greyEnd: greyCx + rGrey,
    greenStart: greenCx - rGreen,
    gapPx: gap,
    width,
  };
}

/** Soft bounds force: nudge vx so nodes stay in their stance region (k ~ 0.06). */
function forceStanceBounds(regionRef, labelsRef, k = 0.06) {
  let nodes;
  function force() {
    const r = regionRef.current;
    if (!r) return;
    for (const node of nodes) {
      const stance = getNodeStance(node, labelsRef.current);
      if (stance === STANCE.AGAINST && node.x > r.redEnd) {
        node.vx -= k * (node.x - r.redEnd);
      } else if (stance === STANCE.NEUTRAL) {
        if (node.x < r.greyStart) node.vx += k * (r.greyStart - node.x);
        else if (node.x > r.greyEnd) node.vx -= k * (node.x - r.greyEnd);
      } else if (stance === STANCE.APPROVE && node.x < r.greenStart) {
        node.vx += k * (r.greenStart - node.x);
      }
    }
  }
  force.initialize = (n) => { nodes = n; };
  return force;
}

/** Weak stance-center anchor: gently stabilizes each cluster's visual center without rigidizing packing. */
function forceStanceAnchor(regionRef, labelsRef, strength = 0.016) {
  let nodes;
  function force(alpha) {
    const r = regionRef.current;
    if (!r || !nodes) return;
    const k = Math.max(0, strength) * (alpha || 1);
    for (const node of nodes) {
      const stance = getNodeStance(node, labelsRef.current);
      const cx = r.stanceCenterX[stance] ?? (r.width || 0) / 2;
      node.vx += (cx - node.x) * k;
    }
  }
  force.initialize = (n) => { nodes = n; };
  return force;
}

function normalizeIslandEdgeGaps(nodes, labelsMap, minGap = 18, blend = 0.45) {
  if (!Array.isArray(nodes) || nodes.length === 0) return;
  const bounds = {
    [STANCE.AGAINST]: { min: Infinity, max: -Infinity, count: 0 },
    [STANCE.NEUTRAL]: { min: Infinity, max: -Infinity, count: 0 },
    [STANCE.APPROVE]: { min: Infinity, max: -Infinity, count: 0 },
  };
  for (const n of nodes) {
    const stance = getNodeStance(n, labelsMap);
    const b = bounds[stance];
    if (!b) continue;
    const half = Number.isFinite(n?.half) ? n.half : Math.max(1, Number(n?.side || 0) / 2);
    const left = n.x - half;
    const right = n.x + half;
    if (left < b.min) b.min = left;
    if (right > b.max) b.max = right;
    b.count += 1;
  }
  if (!bounds.against.count || !bounds.neutral.count || !bounds.approve.count) return;

  const gapLeft = bounds.neutral.min - bounds.against.max;
  const gapRight = bounds.approve.min - bounds.neutral.max;
  const target = Math.max(minGap, (gapLeft + gapRight) / 2);
  let shiftAgainst = (gapLeft - target) * blend;
  let shiftApprove = (target - gapRight) * blend;
  const maxShift = Math.max(6, minGap * 0.85);
  shiftAgainst = clamp(shiftAgainst, -maxShift, maxShift);
  shiftApprove = clamp(shiftApprove, -maxShift, maxShift);

  if (Math.abs(shiftAgainst) < 0.05 && Math.abs(shiftApprove) < 0.05) return;

  for (const n of nodes) {
    const stance = getNodeStance(n, labelsMap);
    if (stance === STANCE.AGAINST) n.x += shiftAgainst;
    else if (stance === STANCE.APPROVE) n.x += shiftApprove;
  }
}

// Persisted graph layout so a reload shows the settled positions instantly
// (no recompute, no fly-in animation). Keyed by a signature that captures
// everything the layout depends on: the exact node set + each node's stance and
// size, the viewport, and the layout-affecting modes.
// Bumped to v3 with the follower-influence layout rollout so previously cached
// production/experimental positions are recomputed with the refined layout.
// One definition of the phone layouts, shared with index.css: the stacked
// layout and the phone UI (galaxy banner, compact header, info-button
// disclaimer) always switch together — including narrow upright desktop
// windows, which behave like a phone held upright.
const PHONE_PORTRAIT_MQ = "(max-width: 600px) and (max-aspect-ratio: 3/4)";
const PHONE_LANDSCAPE_MQ = "(max-height: 500px) and (orientation: landscape)";
function mediaMatches(query) {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
  } catch {
    return false;
  }
}
// minGap leaves room between stacked bands.
const PORTRAIT_REGION_OPTS = { packing: 0.42, gapMul: 0.28, minGap: 40 };
// Short landscape (phone on its side): same looser packing so clusters spread
// across the width instead of standing as narrow columns.
const WIDE_REGION_OPTS = { packing: 0.16, gapMul: 0.3, minGap: 36 };

// v4: portrait phones stack the stance clusters vertically (transposed layout).
const LAYOUT_CACHE_KEY = "consensushealth:layout:v7";
// Several layouts are kept (most recent first) so switching back to a galaxy or
// rotating a phone back to an orientation reuses its settled positions.
const LAYOUT_CACHE_MAX_ENTRIES = 8;

/**
 * Portrait phones stack the stance clusters top-to-bottom instead of squeezing
 * three tall columns side by side. Rather than teaching every force an axis, the
 * force layout runs unchanged in a virtual space with width/height swapped, and
 * node coordinates are transposed into that space for the run and back after.
 */
function transposeNodePositions(nodes) {
  for (const n of nodes) {
    const x = n.x;
    n.x = n.y;
    n.y = x;
    const vx = n.vx;
    n.vx = n.vy;
    n.vy = vx;
  }
}

/** Screen-space regions for a transposed layout: clusters share x, differ in y. */
function transposedDisplayRegions(simRegions, w) {
  if (!simRegions) return null;
  return {
    ...simRegions,
    transposed: true,
    stanceCenterY: { ...simRegions.stanceCenterX },
    stanceCenterX: {
      [STANCE.AGAINST]: w / 2,
      [STANCE.NEUTRAL]: w / 2,
      [STANCE.APPROVE]: w / 2,
    },
  };
}

function computeLayoutSignature(nodes, labelsMap, w, h, plebsMode, equalAvatarSizeEnabled, layoutMode = "") {
  const parts = nodes
    .map((n) => `${normalizeHandle(n.handle)}:${getNodeStance(n, labelsMap)}:${Math.round(n.side)}`)
    .sort();
  const str = parts.join("|");
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) | 0;
  // Phone layouts (stacked portrait / wide landscape) are keyed by orientation,
  // not exact pixels: the fit rescales them, and a phone's canvas height moves
  // with the URL bar, which would otherwise miss the cache on every rotation.
  const dims =
    layoutMode === "portrait" || layoutMode === "wide" ? layoutMode : `${Math.round(w)}x${Math.round(h)}`;
  return `${hash}|${nodes.length}|${dims}|${plebsMode ? 1 : 0}|${equalAvatarSizeEnabled ? 1 : 0}`;
}

function readLayoutCacheEntries() {
  try {
    const raw = localStorage.getItem(LAYOUT_CACHE_KEY);
    if (!raw) return [];
    const obj = JSON.parse(raw);
    return Array.isArray(obj?.entries) ? obj.entries.filter((e) => e && e.sig && e.pos) : [];
  } catch {
    return [];
  }
}

function loadLayoutPositions(signature) {
  const hit = readLayoutCacheEntries().find((e) => e.sig === signature);
  return hit ? hit.pos : null;
}

function saveLayoutPositions(signature, nodes) {
  try {
    const pos = {};
    for (const n of nodes) {
      const h = normalizeHandle(n.handle);
      if (h && Number.isFinite(n.x) && Number.isFinite(n.y)) {
        pos[h] = [Math.round(n.x * 100) / 100, Math.round(n.y * 100) / 100];
      }
    }
    // One-time cleanup of superseded cache formats (v3 is what production wrote).
    for (const old of ["v3", "v4", "v5", "v6"]) localStorage.removeItem(`consensushealth:layout:${old}`);
    const entries = readLayoutCacheEntries().filter((e) => e.sig !== signature);
    entries.unshift({ sig: signature, pos, ts: Date.now() });
    let keep = entries.slice(0, LAYOUT_CACHE_MAX_ENTRIES);
    // Storage full: drop the oldest layouts until it fits (or give up quietly).
    while (keep.length) {
      try {
        localStorage.setItem(LAYOUT_CACHE_KEY, JSON.stringify({ entries: keep }));
        break;
      } catch {
        keep = keep.slice(0, -1);
      }
    }
  } catch {
    // storage full/unavailable: skip caching, layout still works
  }
}

function applyLayoutPositions(nodes, pos) {
  let applied = 0;
  for (const n of nodes) {
    const p = pos[normalizeHandle(n.handle)];
    if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      n.x = p[0];
      n.y = p[1];
      n.vx = 0;
      n.vy = 0;
      applied += 1;
    }
  }
  return applied;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function createGlowSprite(aura, side, emphasize, quality = 1, glowOpts = {}) {
  const blurMul = glowOpts.blurMultiplier ?? 1;
  const opacityMul = glowOpts.opacityMultiplier ?? 1;
  const padMul = glowOpts.padMultiplier ?? 1;
  const glowAura = opacityMul === 1 ? aura : scaleRgbaAlpha(aura, opacityMul);
  const fullLayers = emphasize
    ? [
        { blur: clamp(side * 1.9, 30, 220), alpha: 0.72, line: 2.8 },
        { blur: clamp(side * 3.8, 56, 420), alpha: 0.44, line: 3.8 },
        { blur: clamp(side * 5.9, 86, 620), alpha: 0.24, line: 4.8 },
        { blur: clamp(side * 8.4, 120, 900), alpha: 0.12, line: 5.8 },
      ]
    : [
        { blur: clamp(side * 1.6, 24, 180), alpha: 0.64, line: 2.4 },
        { blur: clamp(side * 3.2, 46, 360), alpha: 0.36, line: 3.4 },
        { blur: clamp(side * 5.2, 74, 560), alpha: 0.18, line: 4.4 },
        { blur: clamp(side * 7.4, 104, 820), alpha: 0.09, line: 5.4 },
      ];
  const layers = quality < 0.55 ? fullLayers.slice(0, 2) : fullLayers;
  // Prevent clipping: pad must account for the largest blur radius.
  const maxBlur = layers.reduce((m, l) => Math.max(m, l.blur * quality * blurMul), 0);
  const padScale = (0.58 + quality * 0.42) * Math.max(0.2, padMul);
  const padBase = clamp(side * (emphasize ? 5.2 : 4.6) * padScale, 20, emphasize ? 360 : 300);
  const pad = Math.ceil(Math.max(padBase, maxBlur * 1.2));
  const size = Math.ceil(side + pad * 2);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d");
  if (!g) return { canvas, pad };

  const x = pad;
  const y = pad;
  const r = Math.min(14, side * 0.22);

  g.save();
  g.globalCompositeOperation = "source-over";
  for (const layer of layers) {
    g.shadowColor = glowAura;
    g.shadowBlur = layer.blur * quality * blurMul;
    g.strokeStyle = glowAura.replace(/[\d.]+\)$/, `${layer.alpha * opacityMul})`);
    g.lineWidth = layer.line;
    g.beginPath();
    drawRoundedRectPath(g, x, y, side, side, r);
    g.stroke();
  }
  g.shadowBlur = 0;
  g.shadowColor = "transparent";
  g.restore();
  return { canvas, pad };
}

// Followers -> square side. 2k tiny, 50k medium, 500k+ big.
function sideFromFollowers(followers, minSide = 6, maxSide = 70) {
  const f = Math.max(0, followers);
  const x = Math.log10(f + 1);           // ~3 = 1k, ~4.7 = 50k, ~5.7 = 500k
  const t = (x - 3) / 3;                // 0 at ~1k, 1 at ~1M
  const tt = clamp(t, 0, 1);
  return minSide + tt * (maxSide - minSide);
}

// Selection highlight: the selected avatar grows to roughly a top-follower
// account's size and nudges nearby avatars outward to open a ring of space,
// reverting fully on deselect. Matches `sideFromFollowers` max (70).
const SELECTED_TARGET_SIDE = 70;
const SELECTED_GAP_PX = 8;
/** Clearance between displaced neighbours (and anything they are pushed onto). */
const SELECTION_NEIGHBOR_GAP_PX = 2;
const SELECTED_FX_GROW_MS = 280;
const SELECTED_FX_SHRINK_MS = 240;

function getBase() {
  const raw = typeof import.meta !== "undefined" && import.meta.env && import.meta.env.BASE_URL;
  const base = (raw ?? "/").replace(/\/$/, "") || "";
  return base;
}

function missingAvatarSrcUrl() {
  const baseNoSlash = getBase().replace(/\/$/, "");
  return canonicalAvatarSrc(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);
}


/** Load canonical seeded accounts + community accounts and merge by handle. */
async function loadAccounts(proposalId = DEFAULT_PROPOSAL_ID, signal) {
  const base = getBase();
  const isBip110 = proposalId === DEFAULT_PROPOSAL_ID;
  const seededPromise = isBip110
    ? fetch(`${base}/data/accounts_stanced.json?v=${DATA_REV}`, { signal }).then(async (r) => {
        if (!r.ok) return [];
        const text = await r.text();
        try {
          const data = parseJsonPreservingSnowflakeIds(text);
          return Array.isArray(data) ? data : [];
        } catch {
          return [];
        }
      })
    : Promise.resolve([]);
  const communityPromise = fetchCommunityUsersResult({ proposal: proposalId, signal }).catch(() => ({
    ok: false,
    users: [],
  }));

  // Wait for both sources before first paint so the graph does not briefly show
  // seed-only (~150) accounts and then jump to the full live community set.
  const [seeded, communityResult] = await Promise.all([seededPromise, communityPromise]);
  const communityOk = Boolean(communityResult?.ok);
  const community = Array.isArray(communityResult?.users) ? communityResult.users : [];
  const isDevRuntime =
    typeof import.meta !== "undefined" && import.meta.env && !import.meta.env.PROD;
  const merged = [];
  const byHandle = new Map();
  const byXid = new Map();
  const richestByHandle = new Map();

  const upsert = (raw, source) => {
    const handleNorm = normalizeHandle(raw?.handle ?? raw?.username ?? raw?.screen_name);
    const xId =
      coerceXUserIdToDigitString(raw?.x_user_id ?? raw?.xUserId ?? raw?.id) ??
      coerceXUserIdKey(raw?.x_user_id ?? raw?.xUserId) ??
      "";
    if (!handleNorm && !xId) return;

    const matchedBy = xId && byXid.get(xId) ? "x_user_id" : (handleNorm && byHandle.get(handleNorm) ? "handle" : "new");
    let rec = (xId && byXid.get(xId)) || (handleNorm && byHandle.get(handleNorm)) || null;
    if (!rec) {
      rec = { ...raw };
      merged.push(rec);
    }

    if (handleNorm) rec.handle = handleNorm;
    if (xId) rec.x_user_id = xId;

    const incomingName = String(raw?.name ?? "").trim();
    if (incomingName) {
      if (!rec.name || source === "seeded") rec.name = incomingName;
    }
    const incomingBio = String(raw?.bio ?? "").trim();
    if (incomingBio) {
      const currentBio = String(rec?.bio ?? "").trim();
      if (!currentBio || source === "community") rec.bio = incomingBio;
    }
    const incomingAccountCreatedAt = normalizeAccountCreatedAt(
      raw?.accountCreatedAt ?? raw?.account_created_at
    );
    if (incomingAccountCreatedAt) {
      const currentAccountCreatedAt = normalizeAccountCreatedAt(
        rec?.accountCreatedAt ?? rec?.account_created_at
      );
      if (!currentAccountCreatedAt || source === "community") {
        rec.accountCreatedAt = incomingAccountCreatedAt;
      }
    }

    // Prefer any non-empty avatar value across known profile fields.
    const avatarCandidate = firstNonEmptyAvatarField(raw);
    if (avatarCandidate) {
      rec.avatar_url = avatarCandidate;
    } else if (!rec.avatar_url) {
      const existingCandidate = firstNonEmptyAvatarField(rec);
      if (existingCandidate) rec.avatar_url = existingCandidate;
    }

    const incomingPath = String(raw?.avatar_path ?? "").trim();
    if (incomingPath) {
      const currentPath = String(rec?.avatar_path ?? "").trim();
      if (!currentPath || source === "community") rec.avatar_path = incomingPath;
    }

    const followers = toFiniteNumber(raw?.followers_count);
    const currentFollowers = toFiniteNumber(rec?.followers_count);
    if (followers != null) {
      const safeFollowers = Math.max(0, followers);
      if (source === "seeded") {
        rec.followers_count = safeFollowers;
      } else if (safeFollowers > 0 || currentFollowers == null || currentFollowers <= 0) {
        // Avoid letting minimal stance rows (0/null followers) clobber richer profile records.
        rec.followers_count = safeFollowers;
      }
    }
    if (source === "community") rec.stance = normalizedStance(raw?.stance ?? rec?.stance);
    else if (rec.stance) rec.stance = normalizedStance(rec.stance);
    if (source === "community") {
      const hasUserStanceChange = Boolean(raw?.hasUserStanceChange ?? raw?.has_user_stance_change);
      if (hasUserStanceChange) rec.hasUserStanceChange = true;
      else if (typeof rec.hasUserStanceChange !== "boolean") rec.hasUserStanceChange = false;
    }

    if (handleNorm) {
      const prevRich = richestByHandle.get(handleNorm);
      const recFollowers = toFiniteNumber(rec?.followers_count) ?? 0;
      const prevFollowers = toFiniteNumber(prevRich?.followers_count) ?? 0;
      if (!prevRich || recFollowers > prevFollowers) {
        richestByHandle.set(handleNorm, {
          followers_count: recFollowers,
          avatar_url: firstNonEmptyAvatarField(rec) || rec.avatar_url || null,
          name: String(rec?.name ?? "").trim() || null,
        });
      }
    }

    if (isDevRuntime && source === "community") {
      const avatarFields = collectAvatarFieldValues(raw);
      const resolvedAvatar = firstNonEmptyAvatarField(raw) || firstNonEmptyAvatarField(rec) || "";
      console.log("[auth-merge]", {
        x_user_id: xId || null,
        handle: handleNorm || null,
        matchedBy,
        stance: rec.stance || null,
        avatarFieldsReceived: avatarFields,
        avatarPersistedForMerge: rec.avatar_url || null,
        resolvedAvatar,
      });
    }

    if (xId) byXid.set(xId, rec);
    if (handleNorm) byHandle.set(handleNorm, rec);
  };

  const finalizeMerged = () => {
    for (const rec of merged) {
      if (!rec.handle) continue;
      const handleNorm = normalizeHandle(rec.handle);
      const rich = richestByHandle.get(handleNorm);
      const currentFollowers = toFiniteNumber(rec.followers_count);
      if ((currentFollowers == null || currentFollowers <= 0) && rich?.followers_count > 0) {
        rec.followers_count = rich.followers_count;
        if (!rec.avatar_url && rich.avatar_url) rec.avatar_url = rich.avatar_url;
        if (!rec.name && rich.name) rec.name = rich.name;
        if (isDevRuntime && rec.stance) {
          console.log("[auth-merge][repair-backfill]", {
            handle: handleNorm,
            restoredFollowers: rich.followers_count,
            restoredAvatar: Boolean(rich.avatar_url),
            restoredName: Boolean(rich.name),
            reason: "Community stance row had missing/zero profile fields",
          });
        }
      }
      if (rec.followers_count == null || !Number.isFinite(Number(rec.followers_count))) {
        rec.followers_count = 0;
      } else {
        rec.followers_count = Math.max(0, toInt(rec.followers_count));
      }
      rec.avatar_url = firstNonEmptyAvatarField(rec) || rec.avatar_url || null;
      rec.bio = String(rec.bio ?? "").trim() || null;
      rec.accountCreatedAt = normalizeAccountCreatedAt(
        rec.accountCreatedAt ?? rec.account_created_at
      );
      rec.hasUserStanceChange = Boolean(rec.hasUserStanceChange);
      if (isDevRuntime && rec.stance && !rec.avatar_path && !rec.avatar_url) {
        console.log("[auth-merge][missing-avatar-after-merge]", {
          handle: normalizeHandle(rec.handle),
          x_user_id: String(rec.x_user_id ?? ""),
          stance: rec.stance,
          reason: "No avatar field available after merge",
        });
      }
    }
  };

  // When /api/community succeeds it already merges seed+DB and applies admin removals.
  // Only use seed rows to enrich existing community records — do not re-add removed users.
  if (communityOk) {
    for (const c of Array.isArray(community) ? community : []) upsert(c, "community");
    for (const a of Array.isArray(seeded) ? seeded : []) {
      const handleNorm = normalizeHandle(a?.handle ?? a?.username ?? a?.screen_name);
      const xId =
        coerceXUserIdToDigitString(a?.x_user_id ?? a?.xUserId ?? a?.id) ??
        coerceXUserIdKey(a?.x_user_id ?? a?.xUserId) ??
        "";
      if ((handleNorm && byHandle.has(handleNorm)) || (xId && byXid.has(xId))) {
        upsert(a, "seeded");
      }
    }
  } else if (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.PROD) {
    // Production must not fall back to static seed (bypasses privacy suppressions).
    const maintenance = new Error("community_unavailable");
    maintenance.code = "community_unavailable";
    maintenance.requestId = communityResult?.requestId || null;
    throw maintenance;
  } else {
    // Dev-only fixture fallback when /api/community is unreachable.
    for (const a of Array.isArray(seeded) ? seeded : []) upsert(a, "seeded");
    for (const c of Array.isArray(community) ? community : []) upsert(c, "community");
  }
  finalizeMerged();

  console.log(
    "[ConsensusHealth] loaded seeded:",
    Array.isArray(seeded) ? seeded.length : 0,
    "community:",
    Array.isArray(community) ? community.length : 0,
    "communityOk:",
    communityOk ? 1 : 0,
    "merged:",
    merged.length
  );
  return merged;
}

/**
 * Mount-aware container size: observe the live DOM node in state so when the
 * loading screen unmounts and the graph wrapper mounts, ResizeObserver rebinds.
 * Window fallback is only the initial placeholder and never overwrites a real measure.
 */
/**
 * Intrinsic width of the header's title row (title + chevron/lock) plus the
 * trigger's horizontal padding/border — independent of how the current header
 * layout constrains it (scrollWidth and the content range both report the full
 * content even when the box is clipped). Overview: its title block.
 */
function measureHeaderTitleWidth(header) {
  const contentWidth = (el) => {
    let w = el.scrollWidth || 0;
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      w = Math.max(w, range.getBoundingClientRect().width || 0);
    } catch {
      /* range measurement unavailable */
    }
    return w;
  };
  const row = header.querySelector(".galaxyHeaderNav__titleRow");
  if (row) {
    const trigger = row.closest(".galaxyHeaderNav__trigger");
    const cs = trigger ? getComputedStyle(trigger) : null;
    const pad = cs
      ? (parseFloat(cs.paddingLeft) || 0) +
        (parseFloat(cs.paddingRight) || 0) +
        (parseFloat(cs.borderLeftWidth) || 0) +
        (parseFloat(cs.borderRightWidth) || 0)
      : 0;
    return contentWidth(row) + pad;
  }
  const overview = header.querySelector(".consensusOverviewHeader");
  return overview ? contentWidth(overview) : 0;
}

/** Live `matchMedia` result (false where unsupported). */
function useMediaQuery(query) {
  const read = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(read);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener?.("change", onChange);
    return () => mql.removeEventListener?.("change", onChange);
  }, [query]);
  return matches;
}

function useContainerSize() {
  const [containerEl, setContainerElState] = useState(null);
  // Window is only a pre-mount placeholder. Once the graph wrapper exists,
  // measured container size always wins and must never be overwritten by it.
  const [size, setSize] = useState(() => {
    if (typeof window === "undefined") return { w: 800, h: 600 };
    return { w: Math.max(1, window.innerWidth), h: Math.max(1, window.innerHeight) };
  });
  const applyMeasured = useCallback((next) => {
    if (!next) return;
    setSize((prev) => (prev.w !== next.w || prev.h !== next.h ? next : prev));
  }, []);
  const setContainerEl = useCallback(
    (node) => {
      setContainerElState((prev) => (prev === node ? prev : node));
      // Measure synchronously on mount so the first draw after loading→graph
      // does not paint with the stale full-window fallback.
      if (node) applyMeasured(sizeFromContainerRect(node.getBoundingClientRect()));
    },
    [applyMeasured]
  );

  useEffect(() => {
    if (!containerEl) return undefined;
    return observeContainerSize(containerEl, applyMeasured);
  }, [containerEl, applyMeasured]);

  return { w: size.w, h: size.h, setContainerEl, containerEl, applyMeasured };
}

export default function App() {
  const canvasRef = useRef(null);
  const introCanvasRef = useRef(null);
  const introFlightLayerRef = useRef(null);
  const introHeadingRef = useRef(null);
  const introMotionDebugRef = useRef(null);
  const introGraphSnapshotRef = useRef({
    canvas: null,
    cw: 0,
    ch: 0,
    dpr: 0,
    active: false,
  });
  const { w, h, setContainerEl, applyMeasured } = useContainerSize();
  const applyMeasuredRef = useRef(applyMeasured);
  applyMeasuredRef.current = applyMeasured;
  const isFirefoxBrowser = useMemo(() => isFirefox(), []);
  const isChromiumBrowser = useMemo(() => isChromium(), []);
  const glowProfile = useMemo(() => {
    const search = typeof window !== "undefined" ? window.location.search : "";
    return resolveGlowProfile({
      isFirefox: isFirefoxBrowser,
      isChromium: isChromiumBrowser,
      debugGlow: parseDebugGlowParams(search),
    });
  }, [isFirefoxBrowser, isChromiumBrowser]);

  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  // The question a load error belongs to: an error is only ever shown for the
  // question that failed, never under another title after a switch.
  const [errProposalId, setErrProposalId] = useState(null);
  const [errRequestId, setErrRequestId] = useState("");
  // True once any question (or the Overview) has rendered. After that, question
  // switches keep the page shell (header, dropdown, Options, bottom controls)
  // mounted and show loading / error / Retry inside the galaxy area instead of
  // replacing the whole page.
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  // Optional roster prefetch on navigation intent (utils/rosterPrefetch): session-
  // and write-generation owned, abortable, single use, bounded.
  const rosterPrefetchRef = useRef(null);
  if (!rosterPrefetchRef.current) {
    rosterPrefetchRef.current = createRosterPrefetch({ loader: (id, signal) => loadAccounts(id, signal) });
  }
  /** A local roster write or forced reload: no older prefetched roster may be applied. */
  function noteLocalRosterWrite() {
    rosterPrefetchRef.current.bumpWrite();
  }
  const [accounts, setAccounts] = useState([]);
  /** Question the loaded `accounts` belong to (set together with them). */
  const [accountsProposalId, setAccountsProposalId] = useState(""); // [{handle, followers_count, seed_follow_count, ...}]
  const [mentions, setMentions] = useState([]); // tweet rows
  const [selectedHandle, setSelectedHandle] = useState(null);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchWrapRef = useRef(null);
  const searchInputRef = useRef(null);
  const searchToggleRef = useRef(null);
  const optionsMenuRef = useRef(null);
  // The footer disclaimer keeps clear of the Statistics/Donate bar: its measured
  // width is published as --ch-bottom-bar-w for the CSS (see .footerNote).
  const bottomControlsRef = useRef(null);
  // Mobile (≤720 px): the footer explanation lives behind a bottom-left circled-i
  // button instead of always-visible text. Desktop keeps the inline footer.
  const compactFooter = useMediaQuery("(max-width: 720px)");
  const [footerInfoOpen, setFooterInfoOpen] = useState(false);
  const footerInfoButtonRef = useRef(null);
  const footerInfoPanelId = useId();
  useEffect(() => {
    const el = bottomControlsRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const publish = () => {
      const width = Math.ceil(el.getBoundingClientRect().width);
      document.documentElement.style.setProperty("--ch-bottom-bar-w", `${width}px`);
    };
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => ro.disconnect();
    // Re-bind when the shell (and so the bar) mounts after the first load.
  }, [hasLoadedOnce]);
  const [me, setMe] = useState(null);
  // Retired fork-name page: rewrite its URL to `/` and drop any stale browser-local
  // pending vote BEFORE any route state (or login return) is read.
  useState(() => {
    retireNameTheForkLocation();
    clearPendingNameTheForkVote();
    return null;
  });
  // Popup-blocked OAuth fallback: consume + decide once per page load, BEFORE the
  // initial route state is read, so a genuine return paints its own route first.
  const [bootLoginReturn] = useState(() => {
    const decision =
      typeof window === "undefined"
        ? { route: null, applied: null, expireMarker: false }
        : resolveBootLoginReturn({
            storage: safeSessionStorage(),
            doc: typeof document !== "undefined" ? document : null,
            pathname: window.location.pathname,
            now: Date.now(),
            catalog: FALLBACK_PROPOSALS,
            secure: window.location.protocol === "https:",
          });
    if (decision.route && typeof window !== "undefined") {
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const target = `${decision.route.path}${window.location.search}${window.location.hash}`;
      if (current !== target) window.history.replaceState(window.history.state, "", target);
    }
    return decision;
  });
  const loginReturnAppliedRef = useRef(bootLoginReturn.applied);
  const [showOverview, setShowOverview] = useState(() => readShowOverviewFromLocation());
  const [activeProposalId, setActiveProposalId] = useState(() => readProposalIdFromLocation());

  // Footer info panel: never stale — closes on any question/Overview change and
  // when the viewport leaves the compact (mobile) width.
  useEffect(() => {
    setFooterInfoOpen(false);
  }, [activeProposalId, showOverview, compactFooter]);
  // Escape closes it first (consumed, so it never also deselects an avatar) and
  // returns focus to the info button. A pointer/touch on the header or bottom bar
  // (outside the panel, button and graph backdrop) closes it and still acts.
  useEffect(() => {
    if (!footerInfoOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      setFooterInfoOpen(false);
      footerInfoButtonRef.current?.focus?.();
    };
    const onPointerDown = (e) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      if (t.closest(".footerInfoPanel, .footerInfoButton, .footerInfoBackdrop")) return;
      setFooterInfoOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [footerInfoOpen]);
  // Where closing an info page returns to. Default (info page opened directly by URL): the landing galaxy on `/`.
  const resumeAfterInfoRef = useRef(
    /** @type {{ kind: "overview" } | { kind: "landing" } | { kind: "proposal"; id: string }} */ ({ kind: "landing" })
  );
  const infoPageReturnFocusRef = useRef(/** @type {Element | null} */ (null));
  const [galaxyTravel, setGalaxyTravel] = useState(null); // { from, to, progress } | null
  const galaxyTravelLockRef = useRef(false);
  const proposalReloadAbortRef = useRef(null);
  const parallaxLayerRef = useRef(null);
  const parallaxRafRef = useRef(0);
  const parallaxNearRef = useRef({ x: 0, y: 0 });
  const travelCleanupRef = useRef(null);
  // One owner of "where are we going": every navigation intent takes a new epoch
  // (utils/navIntent). A travel's queued frames and mid-travel route swap only
  // act while their epoch is current, so back/forward, Overview, information
  // pages and a newer pick always win over an in-flight travel.
  const navEpochRef = useRef(null);
  if (!navEpochRef.current) navEpochRef.current = createNavEpoch();
  /** Stop an in-flight galaxy travel without letting it swap routes later. */
  function cancelGalaxyTravel() {
    const cleanup = travelCleanupRef.current;
    travelCleanupRef.current = null;
    if (cleanup) cleanup();
  }
  /** Begin a navigation intent that supersedes any travel in flight. */
  function beginNavigationIntent() {
    cancelGalaxyTravel();
    // A view reset belongs to the scene we are leaving (galaxy, Overview or an
    // information page opening/closing): stop it at the intent, not at the swap.
    cancelViewReset();
    lastPointerTapRef.current = null;
    return navEpochRef.current.begin();
  }
  const prefersGalaxyReducedMotion = usePrefersReducedMotion();
  const [proposalCatalog, setProposalCatalog] = useState(FALLBACK_PROPOSALS);
  const [proposalCatalogReady, setProposalCatalogReady] = useState(false);
  const showClusterHalo = useMemo(
    () =>
      shouldShowClusterHalo({
        enabled: ENABLE_CLUSTER_HALO,
        authenticatedHandle: me?.authenticated ? me?.handle : null,
      }),
    [me?.authenticated, me?.handle]
  );
  // Follower-influence layout is the default for all visitors; the breathing
  // halo rides along with it (its motion is disabled under reduced motion at
  // draw time, so it can stay enabled here).
  const useInfluenceLayout = ENABLE_INFLUENCE_LAYOUT;
  const useBreathingHalo = ENABLE_INFLUENCE_LAYOUT;
  const [authBusy, setAuthBusy] = useState(false);
  // OAuth popup bookkeeping. beginLogin opens a popup and we complete login by
  // re-reading /api/me (no full-page reload / graph refetch). Refs avoid stale
  // closures inside the message/poll handlers.
  const authPopupRef = useRef(null);
  const authPollRef = useRef(0);
  const authInFlightRef = useRef(false);
  const [showStatsModal, setShowStatsModal] = useState(false);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState("");
  const [statsData, setStatsData] = useState(null);
  const [statsForProposalId, setStatsForProposalId] = useState(null);
  const statsDataRef = useRef(null);
  const statsFetchStartedAtRef = useRef(0);
  const [showDonateModal, setShowDonateModal] = useState(false);
  const [adminOptionsOpen, setAdminOptionsOpen] = useState(false);
  // Avatar profile dropdown (holds Log out), toggled by clicking the avatar.
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [haloAvatarOpen, setHaloAvatarOpen] = useState(false);
  /** Three scrollable stance columns (avatars + names) instead of force graph; mutually exclusive with Plebs / equal size / manual edit. */
  const [stanceListsViewEnabled, setStanceListsViewEnabled] = useState(false);
  const [plebsMode, setPlebsMode] = useState(false);
  const [seedOnlyMode, setSeedOnlyMode] = useState(false);
  const [selfReportedMode, setSelfReportedMode] = useState(false);
  const [influencersMode, setInfluencersMode] = useState(false);
  /** "With explanations" roster filter (session-only, default off). */
  const [explanationsOnly, setExplanationsOnly] = useState(false);
  const [joinDateFilterEnabled, setJoinDateFilterEnabled] = useState(false);
  // Draft years drive slider UI during drag; committed years drive graph membership.
  const [joinDateMinYear, setJoinDateMinYear] = useState(null);
  const [joinDateMaxYear, setJoinDateMaxYear] = useState(null);
  const [joinDateCommittedMin, setJoinDateCommittedMin] = useState(null);
  const [joinDateCommittedMax, setJoinDateCommittedMax] = useState(null);
  const [joinDateBoundMin, setJoinDateBoundMin] = useState(2006);
  const [joinDateBoundMax, setJoinDateBoundMax] = useState(() => new Date().getUTCFullYear());
  const joinDateRangeInitializedRef = useRef(false);
  const canvasWrapPulseRef = useRef(null);
  const setCanvasWrapRef = useCallback(
    (el) => {
      setContainerEl(el);
      canvasWrapPulseRef.current = el;
    },
    [setContainerEl]
  );
  const [filterAriaStatus, setFilterAriaStatus] = useState("");
  const [equalAvatarSizeEnabled, setEqualAvatarSizeEnabled] = useState(false);
  // Portrait phones: stack the against / neutral / approve clusters vertically
  // (see transposeNodePositions). The equal-size grid and stance lists keep
  // their own column layouts.
  // Re-evaluated on every render; a resize always re-renders (w/h state).
  const layoutTransposed =
    !equalAvatarSizeEnabled && !stanceListsViewEnabled && w > 0 && mediaMatches(PHONE_PORTRAIT_MQ);
  // Phones on their side: a short, wide canvas. Flatten the clusters so they
  // fill the width rather than being limited by the height.
  const layoutWide =
    !layoutTransposed && !equalAvatarSizeEnabled && !stanceListsViewEnabled && h > 0 && mediaMatches(PHONE_LANDSCAPE_MQ);
  const layoutRegionOpts = layoutTransposed ? PORTRAIT_REGION_OPTS : layoutWide ? WIDE_REGION_OPTS : undefined;
  // Equal-size grid on a narrow upright screen: stack the stance bands
  // vertically instead of squeezing three column blocks side by side.
  const equalGridStacked = equalAvatarSizeEnabled && !stanceListsViewEnabled && w > 0 && mediaMatches(PHONE_PORTRAIT_MQ);
  const layoutEqualGrid = (list, labelsMap) =>
    equalGridStacked
      ? // Lay out for the phone fit area (see cloudViewport in draw) so the
        // fit doesn't shrink it and squeeze the label gutters between bands.
        layoutEqualSizeGridStacked(list, labelsMap, w, Math.max(10, phonePortraitFitViewport(h).height))
      : layoutEqualSizeGrid(list, labelsMap, w, h);
  const [dimOthersEnabled] = useState(false);
  const [historyPlaybackPlaying, setHistoryPlaybackPlaying] = useState(false);
  const [historyPlaybackHasFinishedOnce, setHistoryPlaybackHasFinishedOnce] = useState(false);
  /** Server-reported stance playback rows; null = not loaded (non-admin or not fetched). */
  const [stancePlaybackSequenceCount, setStancePlaybackSequenceCount] = useState(null);
  const [pulseSelectedEnabled] = useState(false);
  const [manualEditMode, setManualEditMode] = useState(false);
  const [manualEditTarget, setManualEditTarget] = useState(null);
  const [stanceChoiceOpen, setStanceChoiceOpen] = useState(false);
  const [stanceChoiceSession, setStanceChoiceSession] = useState(0);
  const [stanceChoiceBusy, setStanceChoiceBusy] = useState(false);
  const [stanceVerifyBusy, setStanceVerifyBusy] = useState(false);
  const [stanceChoiceStatus, setStanceChoiceStatus] = useState("");
  const [stanceChoiceError, setStanceChoiceError] = useState("");
  /** One auto-prompt per visit to a stance-less ongoing galaxy; dismiss sticks for the visit. */
  const stancePromptVisitRef = useRef({ proposalId: null, prompted: false, dismissed: false });
  const [manualEditChoice, setManualEditChoice] = useState("neutral");
  const [manualEditBusy, setManualEditBusy] = useState(false);
  const [manualEditError, setManualEditError] = useState("");
  /** Question id the picker was opened for (null = closed); stale ids never render. */
  const [manualUserPickerFor, setManualUserPickerFor] = useState(null);
  const [manualUserQuery, setManualUserQuery] = useState("");
  /** "existing" = users already in this galaxy; "add" = add by @handle. */
  const [manualPickerMode, setManualPickerMode] = useState("existing");
  const [manualAddInput, setManualAddInput] = useState("");
  const [manualAddError, setManualAddError] = useState("");
  const [labels, setLabels] = useState(() => ({}));
  const [dropdownHoverHandle, setDropdownHoverHandle] = useState(null);
  const adminOptionsRef = useRef(null);
  const profileMenuRef = useRef(null);
  const profileMenuButtonRef = useRef(null);
  const stancePlaybackItemsRef = useRef(null);
  const mentionsRequestedRef = useRef(false);
  const historyPlaybackRef = useRef({
    active: false,
    sequence: [],
    played: new Set(),
    index: 0,
    phase: "idle",
    phaseStart: 0,
    holdMs: 100,
    moveMs: 280,
    gapMs: 20,
    rafId: 0,
    currentHandle: null,
  });
  const newStancesIntroRef = useRef({
    active: false,
    startedAt: 0,
    items: [],
    hiddenIds: new Set(),
    hiddenHandles: new Set(),
    landedIds: new Set(),
    landedHandles: new Set(),
    reducedMotion: false,
    rafId: 0,
    batchId: "",
    markerEvents: [],
    phase: "idle",
    lastPhase: "idle",
    flightDomActive: false,
    graphFrozen: false,
    captureSnapshotPending: false,
    simplifiedEffects: false,
    motionDebug: false,
    motionProfiler: null,
    waapiHandles: [],
    headingOpacityCached: -1,
    panelExiting: false,
    /** Galaxy this intro belongs to; its marker/session are written only for it. */
    proposalId: "",
    /** Fetched events for roster accounts hidden by display filters (stay unseen). */
    deferredEvents: [],
    /** Owner token of this galaxy's intro lock. */
    lockToken: null,
    /** Bound at start: public (non-debug) intros persist markers; debug never does. */
    persistMarker: false,
    /** Bound at start: this intro wrote (and so may clear) its galaxy's playing session. */
    ownsPlayingSession: false,
  });
  /** Galaxy whose accounts are loaded, and whose nodes are currently laid out. */
  const accountsProposalRef = useRef("");
  const nodesProposalRef = useRef("");
  /** Question whose scene state (selection/hover/layers) is current; reset on change. */
  const lastSceneQuestionRef = useRef(null);
  const activeProposalIdRef = useRef("");
  const showOverviewRef = useRef(false);
  /** Current question's full roster (before display filters). */
  const accountsRef = useRef([]);
  /** In-flight new-stances fetch for a galaxy (aborted on navigation). */
  const introFetchRef = useRef({ proposalId: "", controller: null, lockToken: null });
  const meRef = useRef(null);
  const [newStancesUi, setNewStancesUi] = useState({
    headingOpacity: 0,
    debug: false,
    debugMotion: false,
    bandActive: false,
    ariaLabels: [],
  });
  const introPanelRef = useRef(null);
  const introCountdownRef = useRef(null);
  const headerRef = useRef(null);
  const [headerHeightPx, setHeaderHeightPx] = useState(56);

  // Mobile header one-row fit (CSS contract: `.appHeader--mobileInline` and
  // `--ch-header-title-w`, both only at ≤720 px; desktop untouched). Intrinsic
  // widths are measured independently of the active class (utils/headerFit), with
  // hysteresis; re-measured on size, content, font and state changes, coalesced
  // to one measurement per frame. Applied via classList, so React re-renders
  // (className is the constant "appHeader") never reset or re-trigger it.
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return undefined;
    let inline = false;
    let raf = 0;
    // Set at cleanup: an obsolete observer callback, font promise or queued frame
    // from this run must never touch the (possibly reused) header afterwards.
    let disposed = false;
    const clear = () => {
      inline = false;
      header.classList.remove("appHeader--mobileInline");
      header.style.removeProperty("--ch-header-title-w");
    };
    const measure = () => {
      raf = 0;
      if (disposed) return;
      if (!compactFooter || searchOpen) {
        clear();
        if (compactFooter) {
          // Keep the title width var current even while search has its own row.
          const w = measureHeaderTitleWidth(header);
          if (w > 0) header.style.setProperty("--ch-header-title-w", `${Math.ceil(w)}px`);
        }
        return;
      }
      const cs = getComputedStyle(header);
      const contentWidth = header.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      const brand = header.querySelector(".appHeader__brand");
      const search = header.querySelector(".appHeader__search");
      const controls = header.querySelector(".appHeader__controls");
      const leftWidth = (brand?.getBoundingClientRect().width || 0) + (search?.getBoundingClientRect().width || 0) + 6;
      const rightWidth = controls?.getBoundingClientRect().width || 0;
      const titleWidth = measureHeaderTitleWidth(header);
      if (titleWidth > 0) header.style.setProperty("--ch-header-title-w", `${Math.ceil(titleWidth)}px`);
      const next = nextInline(inline, { contentWidth, leftWidth, rightWidth, titleWidth });
      if (next !== inline) {
        inline = next;
        header.classList.toggle("appHeader--mobileInline", inline);
      }
    };
    const schedule = () => {
      if (disposed || raf) return;
      raf = requestAnimationFrame(measure);
    };
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    const observeParts = () => {
      if (!ro) return;
      ro.disconnect();
      ro.observe(header);
      for (const sel of [".appHeader__brand", ".appHeader__search", ".appHeader__controls", ".galaxyHeaderNav__titleRow", ".consensusOverviewHeader"]) {
        const el = header.querySelector(sel);
        if (el) ro.observe(el);
      }
    };
    observeParts();
    // Labels / lazily loaded title / signed-in controls change content without
    // necessarily changing an observed box: watch the header subtree too.
    const mo = typeof MutationObserver !== "undefined"
      ? new MutationObserver(() => {
          if (disposed) return;
          observeParts();
          schedule();
        })
      : null;
    mo?.observe(header, { subtree: true, childList: true, characterData: true });
    window.addEventListener("resize", schedule);
    document.fonts?.ready?.then(schedule).catch(() => undefined);
    schedule();
    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener("resize", schedule);
      // The next run (if any) re-measures from scratch; leave no stale state.
      clear();
    };
  }, [compactFooter, searchOpen, activeProposalId, showOverview, me, hasLoadedOnce]);

  useEffect(() => {
    meRef.current = me;
  }, [me]);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.max(1, Math.round(el.getBoundingClientRect().height));
      setHeaderHeightPx((prev) => (prev === next ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [loading, err]);

  useEffect(() => {
    try {
      localStorage.removeItem(LABELS_STORAGE_KEY);
    } catch {
      // ignore storage failures
    }
  }, []);

  async function loadMe() {
    try {
      const res = await fetch(`${API_BASE}/api/me`, { credentials: "include" });
      if (!res.ok) {
        setMe({ authenticated: false });
        return false;
      }
      const data = await res.json();
      const authenticated = Boolean(data && data.x_user_id);
      setMe(authenticated ? { authenticated: true, ...data } : { authenticated: false });
      setEqualAvatarSizeEnabled(authenticated ? Boolean(data?.equal_avatar_size) : false);
      if (authenticated && data?.handle) {
        const stanceForActive =
          data?.proposal_stances?.[activeProposalId] ??
          (activeProposalId === DEFAULT_PROPOSAL_ID ? data?.stance : null);
        if (stanceForActive) {
          setLabels((prev) => ({
            ...prev,
            [String(data.handle).toLowerCase()]: normalizedStance(stanceForActive),
          }));
        }
      }
      return authenticated;
    } catch {
      setMe({ authenticated: false });
      return false;
    }
  }

  // Persist a lightweight snapshot so the popup-blocked redirect fallback can
  // restore the graph after the callback WITHOUT refetching the dataset.
  // Popup-blocked fallback: bind a snapshot of the current view to a fresh
  // attempt id. Written for every restorable view, including empty galaxies.
  // Returns the attempt id to send with the login, or null (no return routing).
  function saveLoginReturnSnapshot() {
    const storage = safeSessionStorage();
    clearLoginReturnSnapshot(storage);
    const attemptId = newLoginAttemptId();
    if (!attemptId || typeof window === "undefined") return null;
    const snap = buildLoginReturnSnapshot({
      now: Date.now(),
      attemptId,
      pathname: window.location.pathname,
      catalog: proposalCatalog,
      accounts: showOverview ? [] : accounts,
      selectedHandle: selectedHandle ?? null,
    });
    if (!snap) return null;
    return writeLoginReturnSnapshot(storage, snap) ? attemptId : null;
  }

  function stopAuthPopupWatch() {
    if (authPollRef.current) {
      clearInterval(authPollRef.current);
      authPollRef.current = 0;
    }
  }

  // Finish a popup login: refresh ONLY the session/user, never the graph.
  async function completeLogin() {
    if (!authInFlightRef.current) return;
    authInFlightRef.current = false;
    stopAuthPopupWatch();
    try {
      const popup = authPopupRef.current;
      if (popup && !popup.closed) popup.close();
    } catch {
      // ignore cross-origin close errors
    }
    authPopupRef.current = null;
    const authenticated = await loadMe();
    setAuthBusy(false);
    // Cancelled/closed popup or failed session: drop one-click vote intent.
    if (!authenticated) clearPendingNameTheForkVote();
  }

  function beginLogin() {
    if (authInFlightRef.current) return;
    let popup = null;
    try {
      popup = window.open("/auth/x/login?mode=popup", "consensushealth_oauth", buildPopupFeatures(window));
    } catch {
      popup = null;
    }
    if (!popup) {
      // Popup blocked: preserve state and fall back to a normal full-page redirect.
      const attemptId = saveLoginReturnSnapshot();
      window.location.assign(
        attemptId ? `/auth/x/login?attempt=${encodeURIComponent(attemptId)}` : "/auth/x/login"
      );
      return;
    }
    // Popup login never navigates; drop any pending fallback snapshot.
    clearLoginReturnSnapshot(safeSessionStorage());
    authInFlightRef.current = true;
    authPopupRef.current = popup;
    setAuthBusy(true);
    // Robust completion signal: the popup self-closes when auth finishes, at which
    // point we re-read the session. Works even if postMessage is missed.
    stopAuthPopupWatch();
    const startedAt = Date.now();
    authPollRef.current = window.setInterval(() => {
      let closed = false;
      try {
        closed = !authPopupRef.current || authPopupRef.current.closed;
      } catch {
        closed = false;
      }
      if (closed) {
        void completeLogin();
        return;
      }
      // Safety valve: stop watching after 5 minutes if nothing happened.
      if (Date.now() - startedAt > 5 * 60 * 1000) {
        stopAuthPopupWatch();
        authInFlightRef.current = false;
        authPopupRef.current = null;
        setAuthBusy(false);
        clearPendingNameTheForkVote();
      }
    }, 500);
  }

  async function logout() {
    // Identity is changing: no roster prefetched under this session may be used.
    rosterPrefetchRef.current.bumpSession();
    try {
      await fetch(`${API_BASE}/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
    } finally {
      clearPendingNameTheForkVote();
      setMe(null);
      setEqualAvatarSizeEnabled(false);
      // Settle to a known session state (normally signed out) instead of leaving
      // `me` unknown: with the shell kept, an unknown session would hold every
      // later question in "loading" because access is never ready again.
      void loadMe();
    }
  }

  async function setEqualAvatarSizePreference(nextValue) {
    setEqualAvatarSizeEnabled(Boolean(nextValue));
    if (!me?.authenticated) return;
    try {
      await fetch(`${API_BASE}/api/me/preferences`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ equal_avatar_size: Boolean(nextValue) }),
      });
    } catch {
      // ignore transient preference save failures; UI remains responsive
    }
  }

  useEffect(() => {
    statsDataRef.current = statsData;
  }, [statsData]);

  async function fetchStats({ forceLoading = false, cancelled } = {}) {
    const isCancelled = () => (typeof cancelled === "function" ? cancelled() : false);
    const mountToStartMs = statsFetchStartedAtRef.current
      ? Math.round(performance.now() - statsFetchStartedAtRef.current)
      : null;
    const requestStarted = performance.now();
    try {
      if (forceLoading || !statsDataRef.current) setStatsLoading(true);
      setStatsError("");
      const res = await fetch(
        `${API_BASE}/api/stats?proposal=${encodeURIComponent(activeProposalId)}`,
        { credentials: "include" }
      );
      if (!res.ok) throw new Error(`Failed to load stats (${res.status})`);
      const data = await res.json();
      if (isCancelled()) return;
      setStatsData(data);
      setStatsForProposalId(activeProposalId);
      if (!(typeof import.meta !== "undefined" && import.meta.env && import.meta.env.PROD)) {
        console.log("[stats] timing", {
          mount_to_request_start_ms: mountToStartMs,
          frontend_request_ms: Math.round(performance.now() - requestStarted),
          server_timing_ms: data?._timing?.total_ms ?? null,
          server_db_ms: data?._timing?.db_ms ?? null,
          server_cache_hit: Boolean(data?._timing?.cache_hit),
        });
      }
    } catch (e) {
      if (isCancelled()) return;
      setStatsError(String(e?.message || e));
    } finally {
      if (!isCancelled()) setStatsLoading(false);
    }
  }

  useEffect(() => {
    if (!showStatsModal) return;
    let dead = false;
    fetchStats({
      forceLoading: true,
      cancelled: () => dead,
    });
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showStatsModal, activeProposalId]);

  useEffect(() => {
    // Drop stale stats when switching galaxies so the modal never shows wrong BIP.
    setStatsData(null);
    setStatsForProposalId(null);
    // Close + remount the stance card so draft/errors cannot leak across galaxies.
    setStanceChoiceOpen(false);
    setStanceChoiceError("");
    setStanceChoiceStatus("");
    setStanceChoiceSession((n) => n + 1);
    stancePromptVisitRef.current = {
      proposalId: activeProposalId,
      prompted: false,
      dismissed: false,
    };
  }, [activeProposalId]);

  function openStatsModal() {
    statsFetchStartedAtRef.current = performance.now();
    setStatsError("");
    // Set loading before paint so Stance history never flashes fake zeros.
    if (!statsDataRef.current) setStatsLoading(true);
    setShowStatsModal(true);
  }

  useEffect(() => {
    loadMe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fast path for popup login completion: the popup notifies us via postMessage
  // and BroadcastChannel. Either one triggers a session-only refresh (no reload).
  useEffect(() => {
    const onMessage = (event) => {
      if (event.origin !== window.location.origin) return;
      if (!isAuthResultMessage(event.data)) return;
      if (isAuthSuccessMessage(event.data)) void completeLogin();
      else {
        // Auth failed in the popup: stop the spinner without touching the graph.
        clearPendingNameTheForkVote();
        stopAuthPopupWatch();
        authInFlightRef.current = false;
        authPopupRef.current = null;
        setAuthBusy(false);
      }
    };
    let channel = null;
    try {
      channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (isAuthSuccessMessage(event.data)) void completeLogin();
      };
    } catch {
      channel = null;
    }
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      stopAuthPopupWatch();
      try {
        if (channel) channel.close();
      } catch {
        // ignore
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const meForActiveProposal = useMemo(() => {
    if (!me?.authenticated) return me;
    const fromMap = me?.proposal_stances?.[activeProposalId];
    const stance = fromMap != null && fromMap !== "" ? fromMap : null;
    return { ...me, stance };
  }, [me, activeProposalId]);
  const meStance = meForActiveProposal?.stance ? normalizedStance(meForActiveProposal.stance) : "";
  const meHasStance = userHasChosenStance(meForActiveProposal);
  const meHandleLower = safeLower(me?.handle);
  const isPrivilegedEditor = useMemo(() => isPrivilegedManualEditor(me?.handle), [me?.handle]);
  const isStanceAnalystUser = useMemo(
    () => me?.authenticated === true && isStanceAnalyst(me?.handle),
    [me?.authenticated, me?.handle]
  );
  const adminGalaxiesEnabled = useMemo(
    () => proposalCatalogReady && proposalCatalog.filter((p) => p.enabled).length > 1,
    [proposalCatalog, proposalCatalogReady]
  );
  const proposalAccessReady = me !== null && proposalCatalogReady;
  const activeProposal = useMemo(
    () => getProposalById(activeProposalId, proposalCatalog),
    [activeProposalId, proposalCatalog]
  );
  // Long-lived canvas/hover closures read the active proposal's presentation through this ref.
  const activeProposalRef = useRef(activeProposal);
  activeProposalRef.current = activeProposal;
  activeProposalIdRef.current = activeProposalId;
  showOverviewRef.current = showOverview;
  accountsRef.current = accounts;

  // Trusted identity changed (sign-in, sign-out, another account): every
  // prefetched roster belongs to the previous session and is discarded.
  const sessionIdentityKey = me === null ? null : me?.authenticated ? `u:${me?.x_user_id || ""}` : "anon";
  useEffect(() => {
    rosterPrefetchRef.current.bumpSession();
  }, [sessionIdentityKey]);
  // Unmount: abort and drop every prefetch this App owns (stored or consumed).
  useEffect(() => () => rosterPrefetchRef.current?.dispose(), []);

  /**
   * Navigation intent (dropdown hover/focus, travel start): optionally prefetch
   * that question's roster. Only enabled catalog questions (the server-scoped
   * catalog for this session), never the active one, never on Save-Data.
   */
  function requestRosterPrefetch(id) {
    const target = String(id || "").trim();
    if (!target || !proposalAccessReady) return;
    if (!showOverviewRef.current && target === activeProposalIdRef.current) return;
    if (!listEnabledProposals(proposalCatalog).some((p) => p.id === target)) return;
    if (typeof navigator !== "undefined" && navigator.connection?.saveData) return;
    rosterPrefetchRef.current.prefetch(target);
  }
  const meStanceToolbar = toolbarStanceMeta(meStance, activeProposal);
  const canChooseOwnStance =
    !showOverview &&
    me?.authenticated === true &&
    isOngoingProposal(activeProposal);
  const canManageOwnExplanation =
    me?.authenticated === true &&
    (canChooseOwnStance || (isFinalProposal(activeProposal) && meHasStance));
  const activeProposalGithubUrl = useMemo(
    () => proposalGithubUrl(activeProposal?.id || activeProposalId),
    [activeProposal?.id, activeProposalId]
  );
  const activeProposalAbout = useMemo(() => buildProposalAbout(activeProposal), [activeProposal]);
  const [infoPagePath, setInfoPagePath] = useState(() =>
    typeof window !== "undefined" ? parseInfoPagePath(window.location.pathname) : null
  );
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState("");
  const deleteAccountInvokerRef = useRef(null);
  const [dataReloadToken, setDataReloadToken] = useState(0);
  const stanceSuspendedForInfoRef = useRef(false);
  const contactEmailRaw = String((import.meta.env && import.meta.env.VITE_CONTACT_EMAIL) || "").trim();
  const [contactEmail, setContactEmail] = useState(
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmailRaw) ? contactEmailRaw : ""
  );
  const [sessionTtlDays, setSessionTtlDays] = useState(30);
  const [backupRetentionDays, setBackupRetentionDays] = useState(7);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/public-config`, { credentials: "same-origin" });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled || !data || typeof data !== "object") return;
        const email = String(data.contact_email || "").trim();
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) setContactEmail(email);
        const ttl = Number(data.session_ttl_days);
        if (Number.isFinite(ttl) && ttl > 0) setSessionTtlDays(Math.floor(ttl));
        const backupDays = Number(data.backup_retention_days);
        if (Number.isFinite(backupDays) && backupDays > 0) {
          setBackupRetentionDays(Math.floor(backupDays));
        }
      } catch {
        /* keep build-time / defaults */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const openInfoPage = useCallback((page) => {
    const next = parseInfoPagePath(`/${page}`) || page;
    if (!next) return;
    // An information page supersedes any travel in flight (resume = where we are).
    beginNavigationIntent();
    const onLandingAlias =
      typeof window !== "undefined" && (window.location.pathname.replace(/\/+$/, "") || "/") === "/";
    resumeAfterInfoRef.current = showOverview
      ? { kind: "overview" }
      : onLandingAlias
        ? { kind: "landing" }
        : { kind: "proposal", id: activeProposalId };
    // Capture invoker before React re-renders; restore after inert clears on close.
    if (typeof document !== "undefined") {
      infoPageReturnFocusRef.current = document.activeElement;
    }
    // Avoid two aria-modal dialogs: suspend stance choice while legal pages are open.
    setStanceChoiceOpen((wasOpen) => {
      if (wasOpen) stanceSuspendedForInfoRef.current = true;
      return false;
    });
    if (typeof window !== "undefined") {
      const target = `/${next}`;
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (current !== `${target}${window.location.search}${window.location.hash}`) {
        window.history.pushState({ infoPage: next }, "", target);
      }
    }
    setInfoPagePath(next);
    setProfileMenuOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- beginNavigationIntent only touches refs
  }, [activeProposalId, showOverview]);

  const closeInfoPage = useCallback(() => {
    beginNavigationIntent();
    if (typeof window !== "undefined") {
      const resume = resumeAfterInfoRef.current;
      if (resume?.kind === "overview") {
        writeOverviewToLocation(false);
        setShowOverview(true);
      } else if (resume?.kind === "landing") {
        const target = `/${window.location.search}${window.location.hash}`;
        const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (current !== target) window.history.pushState({ landing: true }, "", target);
        setShowOverview(false);
        setActiveProposalId(resolveLandingProposalId(proposalCatalog));
      } else {
        const id = resume?.id || activeProposalId;
        writeProposalIdToLocation(id, false, proposalCatalog);
        setShowOverview(false);
        setActiveProposalId(id);
      }
    }
    const restoreEl = infoPageReturnFocusRef.current;
    infoPageReturnFocusRef.current = null;
    setInfoPagePath(null);
    // Wait until Statistics is no longer inert before focusing the invoker.
    scheduleFocusRestore(restoreEl);
    if (stanceSuspendedForInfoRef.current) {
      stanceSuspendedForInfoRef.current = false;
      setStanceChoiceOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- beginNavigationIntent only touches refs
  }, [activeProposalId, proposalCatalog]);

  const confirmDeleteAccount = useCallback(
    async ({ confirmHandle }) => {
      setDeleteAccountBusy(true);
      setDeleteAccountError("");
      const handleNorm = normalizeHandle(confirmHandle);
      const deletedXId = String(me?.x_user_id || "").trim();
      try {
        const res = await fetch(`${API_BASE}/api/me/delete`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirm_handle: confirmHandle }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setDeleteAccountError(
            String(data?.message || data?.error || `Delete failed (${res.status})`)
          );
          return;
        }
        setMe({ authenticated: false });
        noteLocalRosterWrite();
        setAccounts((prev) =>
          (Array.isArray(prev) ? prev : []).filter((row) => {
            const h = normalizeHandle(row?.handle);
            const id = String(row?.x_user_id ?? "").trim();
            if (handleNorm && h === handleNorm) return false;
            if (deletedXId && id === deletedXId) return false;
            return true;
          })
        );
        setLabels((prev) => {
          if (!handleNorm || !prev || typeof prev !== "object") return {};
          if (!(handleNorm in prev)) return prev;
          const next = { ...prev };
          delete next[handleNorm];
          return next;
        });
        setSelectedHandle(null);
        setHistoryPanel(null);
        setStatsData(null);
        setStatsForProposalId(null);
        setStatsError("");
        setShowStatsModal(false);
        setDeleteAccountOpen(false);
        setProfileMenuOpen(false);
        setHaloAvatarOpen(false);
        try {
          forceClearHoverUi();
        } catch {
          /* hover helpers may not be ready on first paint */
        }
        noteLocalRosterWrite();
        setDataReloadToken((n) => n + 1);
      } catch (e) {
        console.error("[ConsensusHealth] account deletion failed", {
          message: String(e?.message || e || "delete_failed").slice(0, 200),
        });
        setDeleteAccountError("Could not delete your account. Please try again.");
      } finally {
        setDeleteAccountBusy(false);
      }
    },
    // forceClearHoverUi is declared later in this component; capture by binding.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hover clear is best-effort
    [me?.x_user_id]
  );
  const meExplanation = me?.authenticated
    ? me?.proposal_explanations?.[activeProposalId] || null
    : null;

  // Auto-prompt once per visit to an ongoing galaxy with no persisted stance.
  // Declared after the close-on-proposal-change effect so open wins in the same commit.
  useEffect(() => {
    if (showOverview) return;
    if (loading) return;
    if (galaxyTravel) return;
    if (!proposalAccessReady) return;
    if (!canChooseOwnStance) return;
    if (!shouldAutoOpenStanceChoice(meForActiveProposal)) return;
    const visit = stancePromptVisitRef.current;
    if (visit.proposalId !== activeProposalId) {
      stancePromptVisitRef.current = {
        proposalId: activeProposalId,
        prompted: false,
        dismissed: false,
      };
    }
    if (stancePromptVisitRef.current.prompted || stancePromptVisitRef.current.dismissed) return;
    stancePromptVisitRef.current.prompted = true;
    setStanceChoiceError("");
    setStanceChoiceStatus("");
    setStanceChoiceSession((n) => n + 1);
    setStanceChoiceOpen(true);
  }, [
    showOverview,
    loading,
    galaxyTravel,
    proposalAccessReady,
    canChooseOwnStance,
    meForActiveProposal,
    activeProposalId,
  ]);

  const statsActionLabel = statisticsActionLabel(activeProposal);
  const statsModalCopy = statisticsModalCopy(activeProposal);
  const manualEditTargetIsSelf =
    Boolean(manualEditTarget) &&
    ((String(manualEditTarget?.x_user_id ?? "").trim() &&
      String(manualEditTarget?.x_user_id ?? "").trim() === String(me?.x_user_id ?? "").trim()) ||
      normalizeHandle(manualEditTarget?.handle) === normalizeHandle(me?.handle));
  // The CURRENT question's full roster (before display filters such as Plebs or
  // "With explanations"), never a cross-question directory.
  const manualUserPickerResults = useMemo(
    () => searchGalaxyRoster(accounts, manualUserQuery, { excludeHandle: me?.handle, limit: 50 }),
    [accounts, manualUserQuery, me?.handle]
  );

  useEffect(() => {
    let cancelled = false;
    setProposalCatalogReady(false);
    (async () => {
      try {
        const { items } = await fetchAccessibleProposals({ apiBase: API_BASE });
        if (cancelled) return;
        const next = items.length ? items : FALLBACK_PROPOSALS;
        setProposalCatalog(next);
        setProposalCatalogReady(true);
      } catch {
        if (!cancelled) {
          // Every enabled proposal in the fallback catalog is public. Authentication
          // is required only when a user saves a stance on an ongoing proposal.
          setProposalCatalog(FALLBACK_PROPOSALS);
          setProposalCatalogReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const theme = activeProposal?.visualTheme;
    if (!showOverview && adminGalaxiesEnabled && theme) {
      document.documentElement.style.setProperty("--galaxy-nebula-from", theme.nebulaFrom);
      document.documentElement.style.setProperty("--galaxy-nebula-to", theme.nebulaTo);
      document.documentElement.style.setProperty("--galaxy-accent", theme.accent);
      document.title = `Consensus Health · ${activeProposal.shortName}`;
    } else {
      document.documentElement.style.removeProperty("--galaxy-nebula-from");
      document.documentElement.style.removeProperty("--galaxy-nebula-to");
      document.documentElement.style.removeProperty("--galaxy-accent");
      document.title = showOverview ? "Consensus Health · Overview" : "Consensus Health";
    }
  }, [adminGalaxiesEnabled, activeProposal, showOverview]);

  useEffect(() => {
    historyCacheRef.current?.clear?.();
  }, [activeProposalId]);

  // Delayed avatar stance-history panel: stance analysts (zndtoshi, tonevays).
  const canViewAvatarStanceHistory = isStanceAnalystUser;
  const canViewAvatarStanceHistoryRef = useRef(false);
  canViewAvatarStanceHistoryRef.current = canViewAvatarStanceHistory;

  useEffect(() => {
    if (!API_BASE) {
      stancePlaybackItemsRef.current = [];
      setStancePlaybackSequenceCount(0);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/stance-playback-sequence`, { credentials: "include" });
        if (cancelled) return;
        if (!res.ok) {
          stancePlaybackItemsRef.current = [];
          setStancePlaybackSequenceCount(0);
          return;
        }
        const data = await res.json();
        const items = Array.isArray(data.items) ? data.items : [];
        stancePlaybackItemsRef.current = items;
        setStancePlaybackSequenceCount(items.length);
      } catch {
        if (!cancelled) {
          stancePlaybackItemsRef.current = [];
          setStancePlaybackSequenceCount(0);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () => () => {
      const pb = historyPlaybackRef.current;
      if (pb.rafId) cancelAnimationFrame(pb.rafId);
      pb.rafId = 0;
      pb.active = false;
    },
    []
  );

  const followerFilteredAccounts = useMemo(() => {
    if (plebsMode) {
      return accounts.filter((a) => {
        const info = getFollowersFromUser(a);
        return info.source !== "none" && info.followers < 3000;
      });
    }
    if (influencersMode) {
      return accounts.filter((a) => {
        const info = getFollowersFromUser(a);
        return info.source !== "none" && info.followers >= 3000;
      });
    }
    return accounts;
  }, [accounts, plebsMode, influencersMode]);

  const provenanceFilteredAccounts = useMemo(() => {
    if (!isStanceAnalystUser) return followerFilteredAccounts;
    if (seedOnlyMode) return filterSeedOnlyAccounts(followerFilteredAccounts);
    if (selfReportedMode) return filterSelfReportedAccounts(followerFilteredAccounts);
    return followerFilteredAccounts;
  }, [followerFilteredAccounts, isStanceAnalystUser, seedOnlyMode, selfReportedMode]);

  const joinDateFilterActive =
    joinDateFilterEnabled && joinDateCommittedMin != null && joinDateCommittedMax != null;

  // Roster after every intentional filter EXCEPT "With explanations". Stance totals
  // and filter-emptiness messages use this full set of responses.
  const filterBaseAccounts = useMemo(() => {
    if (!joinDateFilterActive) return provenanceFilteredAccounts;
    return filterAccountsByJoinDate(
      provenanceFilteredAccounts,
      true,
      joinDateCommittedMin,
      joinDateCommittedMax
    );
  }, [
    provenanceFilteredAccounts,
    joinDateFilterActive,
    joinDateCommittedMin,
    joinDateCommittedMax,
  ]);

  const explanationEligibleKeys = useMemo(() => {
    const keys = new Set();
    for (const a of filterBaseAccounts) {
      if (explanationForDisplay(a?.stance_explanation, getAccountStanceValue(a, labels), activeProposalId)) {
        keys.add(normalizeHandle(a?.handle));
      }
    }
    return keys;
  }, [filterBaseAccounts, labels, activeProposalId]);

  const visibleAccounts = useMemo(() => {
    if (!explanationsOnly) return filterBaseAccounts;
    return filterBaseAccounts.filter((a) => explanationEligibleKeys.has(normalizeHandle(a?.handle)));
  }, [filterBaseAccounts, explanationsOnly, explanationEligibleKeys]);

  const joinDateFilterStats = useMemo(() => {
    // Preview count follows draft slider years while dragging; graph uses committed.
    if (!joinDateFilterEnabled || joinDateMinYear == null || joinDateMaxYear == null) {
      return { unknownHiddenCount: 0, showingCount: filterBaseAccounts.length, totalCount: accounts.length };
    }
    const summary = summarizeJoinDateYears(provenanceFilteredAccounts);
    const preview = filterAccountsByJoinDate(
      provenanceFilteredAccounts,
      true,
      joinDateMinYear,
      joinDateMaxYear
    );
    return {
      unknownHiddenCount: summary.unknownCount,
      showingCount: preview.length,
      totalCount: provenanceFilteredAccounts.length,
    };
  }, [
    joinDateFilterEnabled,
    joinDateMinYear,
    joinDateMaxYear,
    provenanceFilteredAccounts,
    filterBaseAccounts.length,
    accounts.length,
  ]);

  const visibleMembershipKey = useMemo(() => {
    const keys = [];
    for (const a of visibleAccounts) {
      const k = accountStableKey(a);
      if (k) keys.push(k);
    }
    return membershipSignatureFromKeys(keys);
  }, [visibleAccounts]);

  // Membership-filter identity (Options filters). A change of this signature means
  // the visitor asked for a different group, so stale pan/zoom must not carry over.
  const membershipFilterSignature = `${plebsMode ? 1 : 0}|${influencersMode ? 1 : 0}|${seedOnlyMode ? 1 : 0}|${
    selfReportedMode ? 1 : 0
  }|${joinDateFilterActive ? `${joinDateCommittedMin}-${joinDateCommittedMax}` : "off"}|${explanationsOnly ? 1 : 0}`;
  const membershipFilterSignatureRef = useRef(membershipFilterSignature);
  membershipFilterSignatureRef.current = membershipFilterSignature;
  const appliedFilterSignatureRef = useRef(null);

  // A filtered subset is active; dataset-wide change stats don't match it.
  const followerFilterActive =
    plebsMode || influencersMode || joinDateFilterActive || seedOnlyMode || selfReportedMode;

  const accountByHandle = useMemo(() => {
    const m = new Map();
    for (const a of visibleAccounts) {
      const h = normalizeHandle(a?.handle);
      if (!h) continue;
      m.set(h, a);
    }
    return m;
  }, [visibleAccounts]);
  const accountByHandleRef = useRef(new Map());
  accountByHandleRef.current = accountByHandle;
  const pillActiveStyle = (stance) => {
    if (stance === "against") {
      return {
        borderColor: "rgba(220,38,38,0.9)",
        opacity: 1,
        background: "rgba(220,38,38,0.18)",
        boxShadow: "0 0 0 1px rgba(220,38,38,0.34), 0 0 16px rgba(220,38,38,0.52), 0 0 26px rgba(220,38,38,0.34)",
      };
    }
    if (stance === "neutral") {
      return {
        borderColor: "rgba(156,163,175,0.9)",
        opacity: 1,
        background: "rgba(156,163,175,0.18)",
        boxShadow: "0 0 0 1px rgba(156,163,175,0.32), 0 0 16px rgba(156,163,175,0.44), 0 0 24px rgba(156,163,175,0.28)",
      };
    }
    return {
      borderColor: "rgba(34,197,94,0.9)",
      opacity: 1,
      background: "rgba(34,197,94,0.18)",
      boxShadow: "0 0 0 1px rgba(34,197,94,0.34), 0 0 16px rgba(34,197,94,0.52), 0 0 26px rgba(34,197,94,0.34)",
    };
  };
  const donateAvatarSrc = useMemo(() => {
    const baseNoSlash = getBase().replace(/\/$/, "");
    const account = accounts.find((a) => safeLower(a.handle) === "zndtoshi");
    if (account?.avatar_path) return canonicalAvatarSrc(`${baseNoSlash}${account.avatar_path}?v=${AVATAR_REV}`);
    if (account?.avatar_url) {
      return canonicalAvatarSrc(maybeProxyAvatarUrl(normalizeTwitterAvatarUrl(account.avatar_url)));
    }
    return canonicalAvatarSrc(`${baseNoSlash}/avatars/zndtoshi.jpg?v=${AVATAR_REV}`);
  }, [accounts]);
  const meChipAvatarSrc = useMemo(() => {
    const baseNoSlash = getBase().replace(/\/$/, "");
    const missing = canonicalAvatarSrc(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);
    const raw = String(me?.avatar_url ?? "").trim();
    if (!raw) return missing;
    return canonicalAvatarSrc(maybeProxyAvatarUrl(normalizeTwitterAvatarUrl(raw))) || missing;
  }, [me?.avatar_url]);
  const meHaloAvatarSrc = useMemo(() => {
    if (!me?.authenticated) return "";
    const baseNoSlash = getBase().replace(/\/$/, "");
    const missing = canonicalAvatarSrc(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);
    const key = normalizeHandle(me.handle);
    const account = (key && accountByHandle.get(key)) || me;
    return resolveAvatarUrlForAccount(account, baseNoSlash, missing);
  }, [me, accountByHandle]);
  const canDownloadHaloAvatar = useMemo(() => isHaloAvatarAdmin(me), [me]);
  const selectedHeaderAvatarSrc = useMemo(() => {
    if (!selectedHandle) return "";
    const key = normalizeHandle(selectedHandle);
    const account = accountByHandle.get(key) || null;
    const baseNoSlash = getBase().replace(/\/$/, "");
    const missingSrc = canonicalAvatarSrc(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);
    return resolveAvatarUrlForAccount(account || { handle: key }, baseNoSlash, missingSrc);
  }, [selectedHandle, accountByHandle]);
  const selectedHeaderStance = useMemo(() => {
    if (!selectedHandle) return "";
    const key = normalizeHandle(selectedHandle);
    const account = accountByHandle.get(key) || null;
    return getAccountStanceValue(account || { handle: key }, labels);
  }, [selectedHandle, accountByHandle, labels]);
  const selectedHeaderExplanation = useMemo(() => {
    if (!selectedHandle) return null;
    const key = normalizeHandle(selectedHandle);
    const account = accountByHandle.get(key) || null;
    const stance = getAccountStanceValue(account || { handle: key }, labels);
    return explanationForDisplay(account?.stance_explanation, stance, activeProposalId);
  }, [selectedHandle, accountByHandle, labels, activeProposalId]);

  // Keyboard order follows the cloud's columns (against | neutral | approve), then size.
  const avatarKeyboardOptions = useMemo(() => {
    const column = { against: 0, neutral: 1, approve: 2 };
    const rows = [];
    for (const a of visibleAccounts) {
      const key = normalizeHandle(a?.handle);
      if (!key) continue;
      const stance = getAccountStanceValue(a, labels);
      const stanceText = stanceLabel(activeProposal, stance) || stance || "unlabeled";
      const parts = [`@${key}`, stanceText];
      if (explanationEligibleKeys.has(key)) parts.push(HAS_EXPLANATION_LABEL);
      rows.push({
        key,
        label: parts.join(", "),
        col: column[stance] ?? 1,
        followers: getFollowersFromUser(a).followers,
      });
    }
    rows.sort((p, q) => p.col - q.col || q.followers - p.followers || (p.key < q.key ? -1 : p.key > q.key ? 1 : 0));
    return rows;
  }, [visibleAccounts, labels, activeProposal, explanationEligibleKeys]);
  const onAvatarKeyboardActiveChange = useCallback((key) => {
    kbFocusHandleRef.current = key || null;
    drawRef.current?.();
  }, []);
  const donationAddress = String(me?.donation_btc_address || "bc1qxum7h6z90ynk889j0vr9j7pasqxj9f7qgeqxq7").trim();
  const statisticsData = useMemo(() => {
    const num = (v) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    };
    const flowNorm = (s) => {
      const v = String(s ?? "").toLowerCase();
      if (v === "against" || v === "neutral" || v === "approve") return v;
      if (v === "support") return "approve";
      return null;
    };

    const canonicalById = new Map();
    const canonicalByHandle = new Map();

    for (const a of filterBaseAccounts) {
      const handle =
        normalizeHandle(a?.handle) ||
        normalizeHandle(a?.username) ||
        normalizeHandle(a?.screen_name);
      const xId = String(a?.x_user_id ?? a?.xUserId ?? "").trim();
      const stance = getAccountStanceValue(a, labels);
      const followersInfo = getFollowersFromUser(a);
      const candidate = {
        raw: a,
        handle,
        xId: xId || null,
        stance,
        followers: followersInfo.followers,
        followersSource: followersInfo.source,
      };

      let existing = null;
      if (candidate.xId && canonicalById.has(candidate.xId)) existing = canonicalById.get(candidate.xId);
      else if (candidate.handle && canonicalByHandle.has(candidate.handle)) existing = canonicalByHandle.get(candidate.handle);

      if (existing) {
        const sourceRank = (src) => (src === "profile" || src === "twitterProfile" ? 3 : src === "followers_count" ? 2 : 0);
        const shouldReplaceFollowers =
          sourceRank(candidate.followersSource) > sourceRank(existing.followersSource) ||
          (sourceRank(candidate.followersSource) === sourceRank(existing.followersSource) && candidate.followers > existing.followers);

        if (shouldReplaceFollowers) {
          existing.followers = candidate.followers;
          existing.followersSource = candidate.followersSource;
          existing.raw = candidate.raw;
        }
        if (candidate.stance) existing.stance = candidate.stance;
        if (!existing.handle && candidate.handle) existing.handle = candidate.handle;
        if (!existing.xId && candidate.xId) existing.xId = candidate.xId;
      } else {
        existing = candidate;
      }

      if (existing.xId) canonicalById.set(existing.xId, existing);
      if (existing.handle) canonicalByHandle.set(existing.handle, existing);
    }

    const uniqueUsers = new Set([...canonicalById.values(), ...canonicalByHandle.values()]);
    const rows = [...uniqueUsers];

    const counts = { against: 0, neutral: 0, approve: 0 };
    const followersTotal = { against: 0, neutral: 0, approve: 0 };
    const topAccountByFollowers = { against: null, neutral: null, approve: null };
    for (const u of rows) {
      const stance = u.stance;
      if (!(stance === "against" || stance === "neutral" || stance === "approve")) continue;
      counts[stance] += 1;
      followersTotal[stance] += u.followers;
      const prevTop = topAccountByFollowers[stance];
      if (!prevTop || u.followers > prevTop.followers) {
        topAccountByFollowers[stance] = {
          handle: u.handle || "(unknown)",
          followers: u.followers,
        };
      }
    }
    const totalUsersWithStance = counts.against + counts.neutral + counts.approve;
    const denom = totalUsersWithStance || 1;
    const percentages = {
      against: Math.round((counts.against / denom) * 1000) / 10,
      neutral: Math.round((counts.neutral / denom) * 1000) / 10,
      approve: Math.round((counts.approve / denom) * 1000) / 10,
    };
    const avgFollowersByStance = {
      against: counts.against ? Math.round(followersTotal.against / counts.against) : 0,
      neutral: counts.neutral ? Math.round(followersTotal.neutral / counts.neutral) : 0,
      approve: counts.approve ? Math.round(followersTotal.approve / counts.approve) : 0,
    };

    const adam = rows.find((u) => normalizeHandle(u.handle) === "adam3us");
    const isProd =
      typeof import.meta !== "undefined" && import.meta.env && import.meta.env.PROD;
    if (!isProd && adam) {
      console.log("[stats] adam3us", { stance: adam.stance, followers: adam.followers, raw: adam.raw });
    }

    return {
      totalUsersWithStance,
      counts,
      percentages,
      totalFollowersByStance: followersTotal,
      avgFollowersByStance,
      topAccountByFollowers,
      usersChangedStanceAtLeastOnce: followerFilterActive ? 0 : num(statsData?.changed_ever),
      totalStanceChangesLast7Days: followerFilterActive ? 0 : num(statsData?.changes_last_7d),
      totalStanceChanges: followerFilterActive ? 0 : num(statsData?.total_changes),
      transitionCounts: !followerFilterActive && Array.isArray(statsData?.transition_counts)
        ? statsData.transition_counts
            .map((f) => ({
              from: flowNorm(f.from),
              to: flowNorm(f.to),
              count: num(f.count),
            }))
            .filter((f) => (f.from === null || f.from) && (f.to === "against" || f.to === "neutral" || f.to === "approve"))
        : [],
      recentChanges: !followerFilterActive && Array.isArray(statsData?.recent_changes)
        ? statsData.recent_changes
            .map((r) => ({
              id: Number(r.id) || 0,
              handle: String(r.handle ?? "").trim().replace(/^@+/, "") || "(unknown)",
              display_name: r.display_name != null && String(r.display_name).trim() ? String(r.display_name) : null,
              followers_count:
                r.followers_count == null || r.followers_count === ""
                  ? null
                  : Number.isFinite(Number(r.followers_count))
                    ? Math.trunc(Number(r.followers_count))
                    : null,
              from: flowNorm(r.from ?? r.previous_stance),
              to: flowNorm(r.to ?? r.new_stance) || "neutral",
              changed_at: String(r.changed_at || ""),
              changed_by: String(r.changed_by || "").trim() || null,
            }))
            .filter((r) => r.to === "against" || r.to === "neutral" || r.to === "approve")
        : [],
      recentChangesNextCursor: !followerFilterActive && statsData?.recent_changes_next_cursor
        ? String(statsData.recent_changes_next_cursor)
        : null,
      recentChangesHasMore: !followerFilterActive && Boolean(statsData?.recent_changes_has_more),
      historyStatus: followerFilterActive
        ? "loaded"
        : statsData
          ? "loaded"
          : statsError
            ? "error"
            : "loading",
      historyError: statsError ? String(statsError) : null,
      topFlowsLast7Days: !followerFilterActive && Array.isArray(statsData?.flows_last_7d)
        ? statsData.flows_last_7d
            .map((f) => ({
              from: flowNorm(f.from),
              to: flowNorm(f.to),
              count: num(f.count),
            }))
            .filter((f) => (f.from === null || f.from) && (f.to === "against" || f.to === "neutral" || f.to === "approve"))
        : [],
      generatedAtISO: String(statsData?.generated_at || new Date().toISOString()),
    };
  }, [statsData, filterBaseAccounts, labels, followerFilterActive, statsError]);

  async function refreshStatsNow() {
    await fetchStats({ forceLoading: false });
  }

  function openManualUserPicker() {
    if (!isPrivilegedEditor || showOverview) return;
    setAdminOptionsOpen(false);
    setProfileMenuOpen(false);
    setManualPickerMode("existing");
    setManualUserQuery("");
    setManualAddInput("");
    setManualAddError("");
    setManualUserPickerFor(activeProposalId);
  }

  function closeManualUserPicker() {
    setManualUserPickerFor(null);
    setManualAddError("");
  }

  // A question switch, overview, sign-out or privilege change discards any open
  // picker/editor state, so it can neither reappear later nor write to another galaxy.
  const manualEditScope = `${activeProposalId}|${showOverview ? 1 : 0}|${isPrivilegedEditor ? 1 : 0}|${normalizeHandle(me?.handle)}`;
  const [manualEditScopeSeen, setManualEditScopeSeen] = useState(manualEditScope);
  if (manualEditScopeSeen !== manualEditScope) {
    setManualEditScopeSeen(manualEditScope);
    setManualUserPickerFor(null);
    setManualAddError("");
    if (!manualEditBusy) setManualEditTarget(null);
  }

  const manualUserPickerOpen =
    isPrivilegedEditor && !showOverview && manualUserPickerFor != null && manualUserPickerFor === activeProposalId;
  const manualEditOpen =
    isPrivilegedEditor &&
    !showOverview &&
    Boolean(manualEditTarget) &&
    (!manualEditTarget.proposalId || manualEditTarget.proposalId === activeProposalId);

  /** Existing user in THIS galaxy: their current stance for this question. */
  function selectManualUser(row, { explicitChoice = false } = {}) {
    const handle = normalizeHandle(row?.handle);
    if (!handle) return;
    const currentStance = getAccountStanceValue(row, labels);
    const baseNoSlash = getBase().replace(/\/$/, "");
    setManualEditTarget({
      ...row,
      handle,
      x_user_id: String(row?.x_user_id ?? "").trim() || null,
      currentStance,
      avatarSrc: resolveAvatarUrlForAccount(row, baseNoSlash, missingAvatarSrcUrl()),
      allowAbsentFromGalaxy: true,
      proposalId: activeProposalId,
    });
    setManualEditChoice(explicitChoice ? null : currentStance);
    setManualEditError("");
    closeManualUserPicker();
  }

  /** Add by @handle: reuse this galaxy's identity if present, else the server resolves/creates it. */
  function continueManualAdd(e) {
    e?.preventDefault?.();
    const parsed = parseXHandleInput(manualAddInput);
    if (!parsed.ok) {
      setManualAddError(
        parsed.reason === "blank" ? "Enter an X handle." : "Enter a valid X handle: 1–15 letters, numbers or _."
      );
      return;
    }
    if (normalizeHandle(me?.handle) === parsed.handle) {
      setManualAddError("Use “Choose your position” for your own account.");
      return;
    }
    const inGalaxy = findRosterAccount(accounts, parsed.handle);
    if (inGalaxy) {
      selectManualUser(inGalaxy, { explicitChoice: true });
      return;
    }
    setManualEditTarget({
      handle: parsed.handle,
      x_user_id: null,
      currentStance: "",
      followers_count: null,
      avatarSrc: missingAvatarSrcUrl(),
      allowAbsentFromGalaxy: true,
      isManualAdd: true,
      proposalId: activeProposalId,
    });
    setManualEditChoice(null);
    setManualEditError("");
    closeManualUserPicker();
  }

  useEffect(() => {
    if (!manualUserPickerOpen && !manualEditOpen) return undefined;
    function onKeyDown(e) {
      if (e.key !== "Escape" || manualEditBusy) return;
      setManualUserPickerFor(null);
      setManualEditTarget(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [manualUserPickerOpen, manualEditOpen, manualEditBusy]);

  function openOwnStanceChoice() {
    if (!canManageOwnExplanation) return;
    setStanceChoiceError("");
    setStanceChoiceStatus("");
    setStanceChoiceSession((n) => n + 1);
    setStanceChoiceOpen(true);
  }

  function patchOwnExplanationState(explanation) {
    const handleNorm = normalizeHandle(me?.handle);
    setMe((prev) => ({
      ...prev,
      proposal_explanations: {
        ...(prev?.proposal_explanations || {}),
        [activeProposalId]: explanation
          ? {
              ...explanation,
              matches_current_stance:
                explanation.matches_current_stance ??
                Boolean(
                  explanation.stance_at_verification &&
                    normalizedStance(prev?.proposal_stances?.[activeProposalId] || prev?.stance) ===
                      explanation.stance_at_verification
                ),
            }
          : null,
      },
    }));
    noteLocalRosterWrite();
    setAccounts((prev) =>
      prev.map((account) => {
        if (normalizeHandle(account?.handle) !== handleNorm) return account;
        const publicExp =
          explanation &&
          explanation.stance_at_verification &&
          normalizedStance(account?.stance || account?.position) === explanation.stance_at_verification
            ? explanation
            : null;
        return { ...account, stance_explanation: publicExp };
      })
    );
  }

  async function removeOwnExplanation() {
    if (!me?.authenticated || stanceChoiceBusy || stanceVerifyBusy) return false;
    setStanceVerifyBusy(true);
    setStanceChoiceError("");
    setStanceChoiceStatus("");
    try {
      const res = await fetch(`${API_BASE}/api/stance-explanation`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ proposal: activeProposalId }),
      });
      if (!res.ok) {
        let msg = "We could not remove this explanation right now.";
        try {
          const errData = await res.json();
          msg = friendlyStanceExplanationError({
            error: errData?.error,
            message: errData?.message,
            fallback: msg,
          });
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      patchOwnExplanationState(null);
      setStanceChoiceStatus("Explanation removed.");
      return true;
    } catch (e) {
      setStanceChoiceError(String(e?.message || e));
      return false;
    } finally {
      setStanceVerifyBusy(false);
    }
  }

  async function saveOwnStanceChoice(payload) {
    if (!canManageOwnExplanation || stanceChoiceBusy || stanceVerifyBusy) return;
    const {
      uiStance,
      apiStance,
      tweetUrl = "",
      explanationAction = "none",
      stanceFrozen = false,
    } = payload || {};

    setStanceChoiceError("");
    setStanceChoiceStatus("");

    // Missing stance must stay distinct from Neutral — first Neutral still POSTs.
    const stanceUnchanged = isPersistedStanceUnchanged(meForActiveProposal?.stance, uiStance);
    let stanceOk = true;

    if (!stanceFrozen && !stanceUnchanged) {
      setStanceChoiceBusy(true);
      try {
        const res = await fetch(`${API_BASE}/api/stance`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            stance: apiStance,
            proposal: activeProposalId,
          }),
        });
        if (!res.ok) {
          let msg = `Failed (${res.status})`;
          try {
            const errData = await res.json();
            if (errData?.error) msg = String(errData.error);
          } catch {
            // ignore
          }
          throw new Error(msg);
        }
        const data = await res.json();
        const targetHandleNorm = normalizeHandle(data?.handle || me?.handle);
        const next = normalizedStance(data?.stance || uiStance);
        setLabels((prev) => ({ ...prev, [targetHandleNorm]: next }));
        noteLocalRosterWrite();
        setAccounts((prev) => {
          const exists = prev.some((account) => normalizeHandle(account?.handle) === targetHandleNorm);
          const updated = applyManualStanceUpdate(prev, targetHandleNorm, next);
          suppressNodePublicExplanation(targetHandleNorm, next);
          if (exists) return updated;
          return [
            ...updated,
            {
              ...data,
              handle: targetHandleNorm,
              stance: next,
              position: next,
              stance_explanation: null,
            },
          ];
        });
        setMe((prev) => {
          const prevExp = prev?.proposal_explanations?.[activeProposalId] || null;
          return {
            ...prev,
            proposal_stances: {
              ...(prev?.proposal_stances || {}),
              [activeProposalId]: next,
            },
            proposal_explanations: {
              ...(prev?.proposal_explanations || {}),
              [activeProposalId]: prevExp
                ? {
                    ...prevExp,
                    matches_current_stance: prevExp.stance_at_verification === next,
                  }
                : null,
            },
          };
        });
        await refreshStatsNow();
      } catch (e) {
        stanceOk = false;
        setStanceChoiceError(String(e?.message || e));
        if (!import.meta.env.PROD) {
          console.warn("[own-stance] failed", String(e?.message || e));
        }
      } finally {
        setStanceChoiceBusy(false);
      }
      if (!stanceOk) return;
    }

    const wantsUrl =
      (explanationAction === "attach" || explanationAction === "replace") && String(tweetUrl).trim();
    if (explanationAction === "remove") {
      const removed = await removeOwnExplanation();
      if (removed) setStanceChoiceOpen(false);
      return;
    }
    if (explanationAction === "confirm") {
      setStanceVerifyBusy(true);
      try {
        const res = await fetch(`${API_BASE}/api/stance-explanation`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ proposal: activeProposalId, confirm_existing: true }),
        });
        if (!res.ok) {
          let msg = "We could not update your explanation right now.";
          try {
            const errData = await res.json();
            msg = friendlyStanceExplanationError({
              error: errData?.error,
              message: errData?.message,
              fallback: msg,
            });
          } catch {
            // ignore
          }
          throw new Error(msg);
        }
        const data = await res.json();
        patchOwnExplanationState({
          ...(data?.explanation || {}),
          matches_current_stance: true,
        });
        setStanceChoiceOpen(false);
      } catch (e) {
        setStanceChoiceError(String(e?.message || e));
      } finally {
        setStanceVerifyBusy(false);
      }
      return;
    }
    if (wantsUrl) {
      setStanceVerifyBusy(true);
      try {
        const res = await fetch(`${API_BASE}/api/stance-explanation`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            proposal: activeProposalId,
            tweet_url: String(tweetUrl).trim(),
          }),
        });
        if (!res.ok) {
          let msg = "We could not verify this X post right now. Please try again shortly.";
          try {
            const errData = await res.json();
            msg = friendlyStanceExplanationError({
              error: errData?.error,
              message: errData?.message,
              fallback: msg,
            });
          } catch {
            // ignore
          }
          throw new Error(msg);
        }
        const data = await res.json();
        patchOwnExplanationState({
          ...(data?.explanation || {}),
          matches_current_stance: true,
        });
        setStanceChoiceOpen(false);
      } catch (e) {
        const msg = String(e?.message || e);
        if (stanceOk && !stanceFrozen && !stanceUnchanged) {
          setStanceChoiceStatus(PARTIAL_STANCE_EXPLANATION_STATUS);
        }
        setStanceChoiceError(msg);
      } finally {
        setStanceVerifyBusy(false);
      }
      return;
    }

    setStanceChoiceOpen(false);
  }

  function suppressNodePublicExplanation(handleNorm, nextStance) {
    const target = normalizeHandle(handleNorm);
    if (!target) return;
    const nodes = nodesRef.current || [];
    let changed = false;
    for (const n of nodes) {
      if (normalizeHandle(n.handle) !== target) continue;
      const nextExp = publicExplanationForStance(n.stanceExplanation, nextStance);
      if (n.stanceExplanation !== nextExp) {
        n.stanceExplanation = nextExp;
        changed = true;
      }
    }
    const hover = hoverRef.current;
    if (hover && normalizeHandle(hover.handle) === target) {
      hover.stanceExplanation = publicExplanationForStance(hover.stanceExplanation, nextStance);
      updateHoverOverlay(hover);
    }
    if (changed) scheduleDraw();
  }

  async function saveManualStanceEdit() {
    if (!isPrivilegedEditor || !manualEditTarget || manualEditBusy) return;
    if (!manualEditChoice) {
      setManualEditError("Choose a position first.");
      return;
    }
    const proposalAtSubmit = manualEditTarget.proposalId || activeProposalId;
    if (proposalAtSubmit !== activeProposalId) {
      setManualEditTarget(null);
      return;
    }
    setManualEditBusy(true);
    setManualEditError("");
    try {
      const res = await fetch(`${API_BASE}/api/admin/stance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          handle: manualEditTarget.handle,
          x_user_id: manualEditTarget.x_user_id || null,
          stance: manualEditChoice,
          proposal: proposalAtSubmit,
        }),
      });
      if (!res.ok) {
        let code = "";
        try {
          const errData = await res.json();
          code = errData?.error || "";
        } catch {
          // ignore parse errors
        }
        throw new Error(adminStanceErrorMessage(res.status, code));
      }
      const data = await res.json();
      // Saved for proposalAtSubmit. If the visitor switched question meanwhile, do
      // not apply it to the galaxy now on screen.
      if (activeProposalRef.current?.id && activeProposalRef.current.id !== proposalAtSubmit) {
        setManualEditTarget(null);
        return;
      }
      const targetHandleNorm = normalizeHandle(data?.handle || manualEditTarget.handle);
      // The server stores exactly the requested stance for proposalAtSubmit (and echoes it).
      const next = normalizedStance(data?.stance || manualEditChoice);
      setLabels((prev) => ({ ...prev, [targetHandleNorm]: next }));
      noteLocalRosterWrite();
      setAccounts((prev) => {
        const exists = prev.some((account) => {
          const accountId = String(account?.x_user_id ?? "").trim();
          const targetId = String(data?.x_user_id ?? manualEditTarget.x_user_id ?? "").trim();
          return (targetId && accountId === targetId) || normalizeHandle(account?.handle) === targetHandleNorm;
        });
        const updated = applyManualStanceUpdate(prev, targetHandleNorm, next);
        suppressNodePublicExplanation(targetHandleNorm, next);
        if (exists) return updated;
        return [
          ...updated,
          {
            ...data,
            handle: targetHandleNorm,
            stance: next,
            position: next,
            stance_explanation: null,
          },
        ];
      });
      if (manualEditTargetIsSelf) {
        setMe((prev) => {
          const prevExp = prev?.proposal_explanations?.[activeProposalId] || null;
          return {
            ...prev,
            proposal_stances: {
              ...(prev?.proposal_stances || {}),
              [activeProposalId]: next,
            },
            proposal_explanations: {
              ...(prev?.proposal_explanations || {}),
              [activeProposalId]: prevExp
                ? {
                    ...prevExp,
                    matches_current_stance: prevExp.stance_at_verification === next,
                  }
                : null,
            },
          };
        });
      }
      await refreshStatsNow();
      setManualEditTarget(null);
      if (!import.meta.env.PROD) {
        console.log("[manual-edit] saved", {
          target: targetHandleNorm,
          nextStance: next,
        });
      }
    } catch (e) {
      const msg = String(e?.message || e);
      setManualEditError(msg);
      if (!import.meta.env.PROD) {
        console.warn("[manual-edit] failed", {
          target: manualEditTarget?.handle || null,
          stance: manualEditChoice,
          error: msg,
        });
      }
    } finally {
      setManualEditBusy(false);
    }
  }

  async function removeManualEditUser() {
    if (!isPrivilegedEditor || !manualEditTarget || manualEditBusy) return;
    const handle = normalizeHandle(manualEditTarget.handle);
    if (!handle) return;
    const confirmed =
      typeof window === "undefined" ||
      window.confirm(`Remove @${handle} from the website?\n\nThey will no longer appear on the graph.`);
    if (!confirmed) return;
    setManualEditBusy(true);
    setManualEditError("");
    try {
      const res = await fetch(`${API_BASE}/api/admin/remove-user`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          handle: manualEditTarget.handle,
          x_user_id: manualEditTarget.x_user_id || null,
        }),
      });
      if (!res.ok) {
        let msg = `Failed (${res.status})`;
        try {
          const errData = await res.json();
          if (errData?.error) msg = String(errData.error);
        } catch {
          // ignore parse errors
        }
        throw new Error(msg);
      }
      const data = await res.json();
      const targetHandleNorm = normalizeHandle(data?.handle || manualEditTarget.handle);
      const targetXUserId = String(data?.x_user_id || manualEditTarget.x_user_id || "").trim();
      noteLocalRosterWrite();
      setAccounts((prev) =>
        removeAccountFromList(prev, { handle: targetHandleNorm, x_user_id: targetXUserId })
      );
      setLabels((prev) => {
        if (!targetHandleNorm || !(targetHandleNorm in prev)) return prev;
        const next = { ...prev };
        delete next[targetHandleNorm];
        return next;
      });
      if (normalizeHandle(selectedHandle) === targetHandleNorm) setSelectedHandle(null);
      await refreshStatsNow();
      setManualEditTarget(null);
      if (!import.meta.env.PROD) {
        console.log("[manual-edit] removed", {
          target: targetHandleNorm,
          x_user_id: targetXUserId || null,
        });
      }
    } catch (e) {
      const msg = String(e?.message || e);
      setManualEditError(msg);
      if (!import.meta.env.PROD) {
        console.warn("[manual-edit] remove failed", {
          target: manualEditTarget?.handle || null,
          error: msg,
        });
      }
    } finally {
      setManualEditBusy(false);
    }
  }

  useEffect(() => {
    if (isPrivilegedEditor) return;
    setManualEditMode(false);
    setManualEditTarget(null);
    setManualEditChoice("neutral");
    setManualEditError("");
  }, [isPrivilegedEditor]);

  useEffect(() => {
    if (isStanceAnalystUser) return;
    setSeedOnlyMode(false);
    setSelfReportedMode(false);
    setHistoryPanel(null);
  }, [isStanceAnalystUser]);

  useEffect(() => {
    if (manualEditMode) return;
    setManualEditTarget(null);
    setManualEditChoice("neutral");
    setManualEditError("");
  }, [manualEditMode]);

  // Header menus (Options, search, profile): a pointer/touch outside closes them
  // (pointerdown in capture also sees taps on the canvas, whose touch handlers
  // cancel the compatibility mousedown); Escape closes the open one, returns focus
  // to its own button and consumes the key (preventDefault), so it never also
  // deselects an avatar.
  useEffect(() => {
    if (!adminOptionsOpen) return undefined;
    const onDocPointerDown = (e) => {
      const root = adminOptionsRef.current;
      if (!root) return;
      if (root.contains(e.target)) return;
      setAdminOptionsOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      setAdminOptionsOpen(false);
      adminOptionsRef.current?.querySelector("button")?.focus?.();
    };
    document.addEventListener("pointerdown", onDocPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onDocPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [adminOptionsOpen]);

  // Keep the Options menu fully inside the viewport (it hangs from the Options
  // button's right edge, which on phones can sit mid-screen): measure before
  // paint and on resize, nudge horizontally, cap height. Adapted from contributor
  // PR #3 (w-s-bitcoin).
  useLayoutEffect(() => {
    if (!adminOptionsOpen) return undefined;
    const fit = () => {
      const el = optionsMenuRef.current;
      if (!el) return;
      el.style.transform = "";
      el.style.maxHeight = "";
      const r = el.getBoundingClientRect();
      const margin = 8;
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const vh = document.documentElement.clientHeight || window.innerHeight;
      const dx = clampIntoViewportDx(r.left, r.right, vw, margin);
      if (dx) el.style.transform = `translateX(${Math.round(dx)}px)`;
      // Short landscape phones: never run past the bottom edge; scroll instead.
      if (r.bottom > vh - margin) el.style.maxHeight = `${Math.max(120, Math.floor(vh - margin - r.top))}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", fit);
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("orientationchange", fit);
    };
  }, [adminOptionsOpen]);

  function closeSearch({ restoreFocus = false } = {}) {
    setSearchOpen(false);
    setSearch("");
    setDropdownHoverHandle(null);
    if (restoreFocus) queueMicrotask(() => searchToggleRef.current?.focus?.());
  }

  useEffect(() => {
    if (!searchOpen) return undefined;
    const id = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    const onDocPointerDown = (e) => {
      const root = searchWrapRef.current;
      if (!root || root.contains(e.target)) return;
      closeSearch({ restoreFocus: false });
    };
    const onKeyDown = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      closeSearch({ restoreFocus: true });
    };
    document.addEventListener("pointerdown", onDocPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(id);
      document.removeEventListener("pointerdown", onDocPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [searchOpen]);

  // (Escape-to-deselect is registered below, after the hover/history state it consults.)

  useEffect(() => {
    if (!joinDateFilterActive) return;
    const el = canvasWrapPulseRef.current;
    if (!el) return;
    el.classList.add("canvasWrap--joinDatePulse", "is-fading");
    const t = window.setTimeout(() => {
      el.classList.remove("is-fading");
    }, 180);
    return () => window.clearTimeout(t);
  }, [joinDateFilterActive, joinDateCommittedMin, joinDateCommittedMax, visibleAccounts.length]);

  function enableJoinDateFilter(nextEnabled) {
    if (nextEnabled) {
      stopHistoryPlayback();
      if (!joinDateRangeInitializedRef.current || joinDateMinYear == null || joinDateMaxYear == null) {
        const range = defaultJoinDateRange(accounts);
        setJoinDateBoundMin(range.boundMin);
        setJoinDateBoundMax(range.boundMax);
        setJoinDateMinYear(range.minYear);
        setJoinDateMaxYear(range.maxYear);
        setJoinDateCommittedMin(range.minYear);
        setJoinDateCommittedMax(range.maxYear);
        joinDateRangeInitializedRef.current = true;
      } else if (joinDateCommittedMin == null || joinDateCommittedMax == null) {
        setJoinDateCommittedMin(joinDateMinYear);
        setJoinDateCommittedMax(joinDateMaxYear);
      }
      setJoinDateFilterEnabled(true);
      return;
    }
    setJoinDateFilterEnabled(false);
  }

  function onJoinDateRangeChange({ minYear, maxYear }) {
    const next = normalizeJoinYearRange(
      minYear,
      maxYear,
      joinDateBoundMin,
      joinDateBoundMax
    );
    setJoinDateMinYear(next.minYear);
    setJoinDateMaxYear(next.maxYear);
  }

  function onJoinDateRangeCommit({ minYear, maxYear }) {
    const next = normalizeJoinYearRange(
      minYear,
      maxYear,
      joinDateBoundMin,
      joinDateBoundMax
    );
    setJoinDateMinYear(next.minYear);
    setJoinDateMaxYear(next.maxYear);
    if (next.minYear === joinDateCommittedMin && next.maxYear === joinDateCommittedMax) return;
    setJoinDateCommittedMin(next.minYear);
    setJoinDateCommittedMax(next.maxYear);
  }

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onDocPointerDown = (e) => {
      const root = profileMenuRef.current;
      if (!root) return;
      if (root.contains(e.target)) return;
      setProfileMenuOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      setProfileMenuOpen(false);
      profileMenuButtonRef.current?.focus?.();
    };
    document.addEventListener("pointerdown", onDocPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onDocPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!selectedHandle) return;
    const selectedNorm = normalizeHandle(selectedHandle);
    const visible = visibleAccounts.some((a) => normalizeHandle(a.handle) === selectedNorm);
    if (!visible) setSelectedHandle(null);
  }, [visibleAccounts, selectedHandle]);

  useEffect(() => {
    if (!manualEditTarget) return;
    if (manualEditTarget.allowAbsentFromGalaxy) return;
    const targetNorm = normalizeHandle(manualEditTarget.handle);
    const visible = visibleAccounts.some((a) => normalizeHandle(a.handle) === targetNorm);
    if (!visible) setManualEditTarget(null);
  }, [visibleAccounts, manualEditTarget]);

  useEffect(() => {
    if (!pulseSelectedEnabled || !selectedHandle) return;
    let raf = 0;
    const tick = () => {
      drawRef.current();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }, [pulseSelectedEnabled, selectedHandle]);

  // Gentle cluster / breathing halo idle redraws — single throttled scheduler.
  // Interaction (drag/pan/zoom/hover) continues to use scheduleDraw at full rate.
  useEffect(() => {
    const needsIdleHalo =
      !stanceListsViewEnabled &&
      (showClusterHalo || (useBreathingHalo && !readReducedMotionPreference()));
    if (!needsIdleHalo) return undefined;

    const scheduler = createGraphIdleScheduler({
      shouldAnimate: () =>
        !stanceListsViewEnabled &&
        (showClusterHalo || (useBreathingHalo && !readReducedMotionPreference())),
      isCameraInteracting: () => cameraInteractingRef.current,
      // Also paused while a rotation holds/animates: the tween drives its own
      // frames, and idle redraws during the hold starved the layout compute.
      isIntroFrozen: () =>
        Boolean(newStancesIntroRef.current.graphFrozen) || relayoutTweenRef.current.phase !== "idle",
      scheduleDraw: () => cameraInteractApiRef.current.scheduleDraw(),
    });
    scheduler.start();
    return () => scheduler.stop();
  }, [showClusterHalo, useBreathingHalo, stanceListsViewEnabled]);

  // Opt-in performance overlay (?debugPerformance=1).
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!initPerfDebug(window.location.search)) return;
    setAvatarLoadConcurrency(12);
    let raf = 0;
    const tick = () => {
      updatePerfOverlay([
        `settling=${layoutSettlingRef.current ? 1 : 0} camDrag=${cameraInteractingRef.current ? 1 : 0}`,
        `panLayer=${panLayerRef.current.valid ? 1 : 0} dpr=${resolveCanvasDpr(window.devicePixelRatio || 1)}`,
      ]);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // Load canonical accounts from public/data + /api/community at mount.
  // Both sources are awaited before the first paint so the graph does not
  // briefly show seed-only accounts and then expand to the full live set.
  useEffect(() => {
    if (!proposalAccessReady) return undefined;
    if (showOverview) {
      setLoading(false);
      setErr("");
      setErrProposalId(null);
      setHasLoadedOnce(true);
      return undefined;
    }
    let dead = false;
    const proposalId = normalizeIncomingProposalId(activeProposalId, adminGalaxiesEnabled, proposalCatalog);
    if (proposalId !== activeProposalId) {
      setActiveProposalId(proposalId);
      writeProposalIdToLocation(proposalId, true, proposalCatalog);
      return undefined;
    }
    if (proposalReloadAbortRef.current) proposalReloadAbortRef.current.abort();
    const controller = new AbortController();
    proposalReloadAbortRef.current = controller;
    // Switching questions with the shell kept: drop the source question's roster
    // and scene now. The render guards (awaitingQuestionData) already keep it off
    // screen in the switch commit; this makes sure nothing of it is left to paint
    // or select once they lift. Same-question reloads keep the current roster.
    if (accountsProposalRef.current && accountsProposalRef.current !== proposalId) {
      accountsProposalRef.current = "";
      setAccounts([]);
      setLabels({});
      setSelectedHandle(null);
      setHistoryPanel(null);
      interruptFilterTransition();
      if (simRef.current) {
        simRef.current.stop();
        simRef.current = null;
      }
      nodesRef.current = [];
      prevFilterMembershipKeyRef.current = null;
      forceClearHoverUi();
      onNodeRosterRebuilt();
      clearCanvasNow();
      // A pending rotation hold/tween or background other-orientation
      // precompute belongs to the previous question's roster.
      cancelRelayoutTween();
      cancelOrientationPrecompute();
      lastLayoutRef.current.complete = false;
    }
    (async () => {
      try {
        setLoading(true);
        setErr("");
        setErrProposalId(null);
        setErrRequestId("");
        // Popup-blocked login fallback: on the FIRST load only, reuse the dataset
        // saved before a verified OAuth return — and only for this exact proposal
        // and only when non-empty. Cleared regardless, so it can never paint later.
        const restored = reusableLoginReturnAccounts(loginReturnAppliedRef.current, proposalId);
        loginReturnAppliedRef.current = null;
        if (restored) {
          if (dead) return;
          accountsProposalRef.current = proposalId;
          setAccountsProposalId(proposalId);
          setAccounts(restored.accounts.filter((r) => (r?.handle ?? "").toString().trim().length > 0));
          if (restored.selectedHandle) setSelectedHandle(restored.selectedHandle);
          // A restored roster is a completed first load: keep the shell from now on.
          setHasLoadedOnce(true);
          return;
        }
        const apiStarted = performance.now();
        perfMark("accounts-load-start");
        // Prefer a valid prefetched roster; otherwise load fresh. A payload that a
        // local write or session change made obsolete is never applied: it is
        // refetched, and if that keeps happening the load fails into the normal
        // error + Retry rather than showing stale data (loadRosterWithPrefetch).
        // `apply` runs synchronously in the same continuation as the generation
        // check, so nothing can interleave between validation and setAccounts.
        await loadRosterWithPrefetch(
          rosterPrefetchRef.current,
          proposalId,
          loadAccounts,
          controller.signal,
          (cleanedAccounts) => {
            if (dead || controller.signal.aborted) return;
            const accountsFiltered = cleanedAccounts.filter((r) => (r.handle ?? "").toString().trim().length > 0);
            perfSetMs("lastApiMs", performance.now() - apiStarted);
            accountsProposalRef.current = proposalId;
            setAccountsProposalId(proposalId);
            setAccounts(accountsFiltered);
            setLabels({});
            setHasLoadedOnce(true);
          }
        );
      } catch (e) {
        if (!dead && !controller.signal.aborted) {
          console.error("[ConsensusHealth] accounts load failed", {
            code: e?.code || null,
            message: String(e?.message || e || "load_failed").slice(0, 160),
            requestId: e?.requestId || null,
          });
          setErr("unavailable");
          setErrProposalId(proposalId);
          setErrRequestId(String(e?.requestId || "").trim());
        }
      } finally {
        if (!dead && !controller.signal.aborted) setLoading(false);
      }
    })();
    return () => {
      dead = true;
      controller.abort();
    };
    // Scene helpers (interruptFilterTransition, forceClearHoverUi, onNodeRosterRebuilt,
    // clearCanvasNow) only touch refs; re-running the load to track them would refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProposalId, adminGalaxiesEnabled, proposalAccessReady, proposalCatalog, dataReloadToken, showOverview]);

  useEffect(() => {
    function onPopState() {
      // Back/forward always wins over an in-flight travel, whichever kind of page
      // it lands on (information page, Overview or a galaxy): the travel's queued
      // frames stop and its mid-travel swap can no longer push or switch routes.
      beginNavigationIntent();
      const info = parseInfoPagePath(window.location.pathname);
      setInfoPagePath(info);
      if (info) return;
      // Back/forward onto an old fork-name history entry: rewrite it to `/` and
      // show the landing galaxy (the page itself no longer exists).
      retireNameTheForkLocation();
      if (readShowOverviewFromLocation()) {
        setShowOverview(true);
        setStanceChoiceOpen(false);
        return;
      }
      setShowOverview(false);
      const fromPath = readProposalIdFromLocation(proposalCatalog);
      const next = normalizeIncomingProposalId(fromPath, adminGalaxiesEnabled, proposalCatalog);
      // Mirror travelToGalaxy: never carry an avatar selection across questions.
      if (next !== activeProposalIdRef.current) setSelectedHandle(null);
      setActiveProposalId(next);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
    // beginNavigationIntent only touches refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminGalaxiesEnabled, proposalCatalog]);

  const goToOverview = useCallback(() => {
    // A pick made during a travel wins: cancel the travel, then go.
    beginNavigationIntent();
    if (showOverview) return;
    setStanceChoiceOpen(false);
    setShowStatsModal(false);
    setSelectedHandle(null);
    setShowOverview(true);
    writeOverviewToLocation(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- beginNavigationIntent only touches refs
  }, [showOverview]);

  const travelToGalaxy = useCallback((nextId) => {
    if (!adminGalaxiesEnabled && !showOverview) return;
    const target = normalizeIncomingProposalId(nextId, true, proposalCatalog);
    // Latest pick wins: a travel already in flight is cancelled (before its
    // mid-travel swap it has written nothing), then we go to the new target. A
    // pick of the question already shown just ends the travel there.
    const epoch = beginNavigationIntent();
    if (!showOverview && target === activeProposalId) return;
    galaxyTravelLockRef.current = true;
    // Start the destination's roster now rather than at the mid-travel swap.
    requestRosterPrefetch(target);
    const from = showOverview ? null : activeProposalId;
    const duration = prefersGalaxyReducedMotion ? 280 : 700;
    const t0 = performance.now();
    setGalaxyTravel({ from, to: target, progress: 0 });
    let midSwapped = false;
    let rafId = 0;
    const tick = (now) => {
      rafId = 0;
      // A newer intent (back/forward, Overview, info page, another pick) owns the
      // route now: a frame that was already queued must not act.
      if (!navEpochRef.current.isCurrent(epoch)) return;
      const p = Math.min(1, (now - t0) / duration);
      setGalaxyTravel({ from, to: target, progress: p });
      if (!midSwapped && p >= 0.45) {
        midSwapped = true;
        setShowOverview(false);
        writeProposalIdToLocation(target, false, proposalCatalog);
        setActiveProposalId(target);
        setSelectedHandle(null);
      }
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        travelCleanupRef.current = null;
        setGalaxyTravel(null);
        galaxyTravelLockRef.current = false;
      }
    };
    rafId = requestAnimationFrame(tick);
    // Cancellation (newer intent or unmount): stop frames and release the lock.
    travelCleanupRef.current = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      galaxyTravelLockRef.current = false;
      setGalaxyTravel(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- beginNavigationIntent only touches refs
  }, [activeProposalId, adminGalaxiesEnabled, prefersGalaxyReducedMotion, proposalCatalog, showOverview]);

  useEffect(() => () => cancelGalaxyTravel(), []);

  // Defer the mentions CSV (462 KB) + PapaParse: it is only needed to show a
  // selected user's tweets, not for first paint. Dynamically import PapaParse so
  // it stays out of the initial bundle, and fetch/parse on idle (or immediately
  // once a handle is selected). Runs at most once.
  useEffect(() => {
    if (mentionsRequestedRef.current) return;
    if (!accounts.length && !selectedHandle) return;
    let cancelled = false;

    const run = async () => {
      if (mentionsRequestedRef.current || cancelled) return;
      mentionsRequestedRef.current = true;
      try {
        const base = getBase();
        const text = await fetch(`${base}/data/mentions_bip110.csv?v=${DATA_REV}`).then((r) =>
          r.ok ? r.text() : ""
        );
        if (cancelled) return;
        if (!text) {
          mentionsRequestedRef.current = false;
          return;
        }
        const { default: Papa } = await import("papaparse");
        const parsed = await new Promise((resolve, reject) => {
          Papa.parse(text, {
            header: true,
            skipEmptyLines: true,
            complete: (res) => resolve(res.data || []),
            error: (err) => reject(err),
          });
        });
        if (cancelled) return;
        const cleanedMentions = parsed
          .map((r) => ({
            handle: (r.handle ?? "").trim().toLowerCase(),
            tweet_id: (r.tweet_id ?? "").trim(),
            created_at: (r.created_at ?? "").trim(),
            tweet_url: (r.tweet_url ?? "").trim(),
            text_snippet: (r.text_snippet ?? "").trim(),
          }))
          .filter((r) => r.handle.length > 0 && (r.tweet_url.length > 0 || r.tweet_id.length > 0));
        setMentions(cleanedMentions);
      } catch {
        // Allow a later retry (e.g. on selection) if the deferred load failed.
        mentionsRequestedRef.current = false;
      }
    };

    let idleId = 0;
    let timeoutId = 0;
    const hasIdle = typeof window !== "undefined" && "requestIdleCallback" in window;
    if (selectedHandle) {
      run();
    } else if (hasIdle) {
      idleId = window.requestIdleCallback(run, { timeout: 3000 });
    } else {
      timeoutId = window.setTimeout(run, 1200);
    }

    return () => {
      cancelled = true;
      if (idleId && "cancelIdleCallback" in window) window.cancelIdleCallback(idleId);
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [accounts.length, selectedHandle]);

  // Index mentions by handle, plus counts
  const mentionsByHandle = useMemo(() => {
    const map = new Map();
    for (const t of mentions) {
      const key = t.handle;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(t);
    }
    // sort per handle by created_at desc when possible (string sort ok for ISO-ish)
    for (const [, arr] of map.entries()) {
      arr.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    }
    return map;
  }, [mentions]);

  const tweetCountByHandle = useMemo(() => {
    const map = new Map();
    for (const a of visibleAccounts) map.set(a.handle, 0);
    for (const [h, arr] of mentionsByHandle.entries()) map.set(h, arr.length);
    return map;
  }, [visibleAccounts, mentionsByHandle]);

  const stanceListRowsByStance = useMemo(() => {
    const baseNoSlash = getBase().replace(/\/$/, "");
    const missingSrc = canonicalAvatarSrc(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);
    const included = visibleAccounts.filter((a) => {
      const tweetCount = tweetCountByHandle.get(a.handle) || 0;
      const seedStance = String(a.stance ?? a.position ?? "").trim()
        ? normalizedStance(a.stance ?? a.position)
        : "";
      const hasManualStance = Boolean(getStanceForHandle(labels, a.handle) || seedStance);
      return tweetCount > 0 || hasManualStance;
    });
    const mkRow = (a) => {
      const info = getFollowersFromUser(a);
      return {
        handle: a.handle,
        normHandle: normalizeHandle(a.handle) || String(a.handle ?? "").replace(/^@+/, ""),
        name: String(a.name ?? "").trim(),
        followers: info.followers,
        avatarSrc: resolveAvatarUrlForAccount(a, baseNoSlash, missingSrc),
      };
    };
    const out = {
      [STANCE.AGAINST]: [],
      [STANCE.NEUTRAL]: [],
      [STANCE.APPROVE]: [],
    };
    for (const a of included) {
      const stance = getAccountStanceValue(a, labels);
      const row = mkRow(a);
      if (stance === STANCE.AGAINST) out[STANCE.AGAINST].push(row);
      else if (stance === STANCE.APPROVE) out[STANCE.APPROVE].push(row);
      else out[STANCE.NEUTRAL].push(row);
    }
    const sortDesc = (x, y) => y.followers - x.followers;
    out[STANCE.AGAINST].sort(sortDesc);
    out[STANCE.NEUTRAL].sort(sortDesc);
    out[STANCE.APPROVE].sort(sortDesc);
    return out;
  }, [visibleAccounts, tweetCountByHandle, labels]);

  /**
   * Multi-column grid per stance: small avatar + @handle; min row height for legibility.
   * Adds columns until rows fit; if still too tight, min row + scroll. Three stance panels stay equal width/height.
   */
  const stanceListLayout = useMemo(() => {
    if (!stanceListsViewEnabled) return null;
    const na = stanceListRowsByStance[STANCE.AGAINST].length;
    const nn = stanceListRowsByStance[STANCE.NEUTRAL].length;
    const nap = stanceListRowsByStance[STANCE.APPROVE].length;
    const maxN = Math.max(na, nn, nap);
    const isNarrow = w < 720;

    const listRootPad = Math.min(36, Math.max(14, Math.min(h, w) * 0.022)) * 2;
    const innerH = Math.max(80, h - listRootPad);
    const innerW = Math.max(100, w - listRootPad);
    const flexGap = Math.min(14, Math.max(8, innerW * 0.012));
    const gap = Math.min(12, Math.max(6, innerH * 0.012));

    const colHeader = Math.max(26, Math.min(44, innerH * (isNarrow ? 0.062 : 0.072)));
    const scrollPad = Math.max(4, Math.min(10, innerH * 0.012));

    let bodyH;
    if (isNarrow) {
      const bandH = (innerH - gap * 2) / 3;
      bodyH = Math.max(48, bandH - colHeader - scrollPad);
    } else {
      bodyH = Math.max(60, innerH - colHeader - scrollPad);
    }

    const panelW = isNarrow ? innerW - scrollPad : Math.max(70, (innerW - flexGap * 2) / 3 - scrollPad);

    const MIN_ROW = 30;
    const MIN_CELL_W = 104;
    const maxColsByWidth = Math.max(1, Math.min(24, Math.floor(panelW / MIN_CELL_W)));

    let gridCols = 1;
    let rowsNeeded = maxN <= 0 ? 1 : Math.ceil(maxN / gridCols);
    let rowH = bodyH / Math.max(1, rowsNeeded);

    while (rowH < MIN_ROW && gridCols < maxColsByWidth && maxN > 0) {
      gridCols += 1;
      rowsNeeded = Math.ceil(maxN / gridCols);
      rowH = bodyH / Math.max(1, rowsNeeded);
    }

    let scrollOverflow = "hidden";
    if (maxN > 0 && rowH < MIN_ROW) {
      rowH = MIN_ROW;
      scrollOverflow = "auto";
    }

    const cellGap = Math.max(4, Math.min(10, rowH * 0.22));
    const fontSize = Math.max(11, Math.min(14, rowH * 0.48));
    const avatarPx = Math.max(16, Math.min(34, Math.floor(rowH - 8)));
    const headerFont = Math.max(11, Math.min(22, colHeader * 0.46));

    return {
      gridCols,
      rowH,
      cellGap,
      fontSize,
      avatarPx,
      colHeader,
      headerFont,
      isNarrow,
      scrollOverflow,
      bodyH,
      scrollPad,
    };
  }, [stanceListsViewEnabled, stanceListRowsByStance, h, w]);

  const filteredHandlesSet = useMemo(() => {
    const q = normalizeHandleToken(search);
    if (!q) return null;
    const s = new Set();
    for (const a of visibleAccounts) {
      if (normalizeHandleToken(a.handle).includes(q)) s.add(a.handle);
    }
    return s;
  }, [visibleAccounts, search]);

  const searchDropdownResults = useMemo(() => {
    const q = normalizeHandleToken(search);
    if (!q) return [];
    // Results only ever come from the active question's own roster.
    if (accountsProposalId !== activeProposalId) return [];
    const out = [];
    for (const a of visibleAccounts) {
      const hasMatch = normalizeHandleToken(a.handle).includes(q);
      const inBlob =
        (tweetCountByHandle.get(a.handle) || 0) > 0 ||
        Boolean(getStanceForHandle(labels, a.handle)) ||
        Boolean(String(a.stance ?? a.position ?? "").trim());
      if (hasMatch && inBlob) {
        out.push(a.handle);
        if (out.length >= 12) break;
      }
    }
    return out;
  }, [visibleAccounts, search, tweetCountByHandle, labels, accountsProposalId, activeProposalId]);

  // Preload avatars once accounts are available. Priority 1: missing placeholder +
  // largest accounts (likely initially visible). Priority 2: the rest. Bounded
  // concurrency lives in avatarCache — never await the full set before painting.
  useEffect(() => {
    if (!visibleAccounts.length) return;
    const baseNoSlash = getBase().replace(/\/$/, "");
    const missingSrc = canonicalAvatarSrc(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);
    preloadAvatarUrls([missingSrc], { priority: 0 });
    const ranked = [...visibleAccounts].sort(
      (a, b) => (Number(b.followers_count) || 0) - (Number(a.followers_count) || 0)
    );
    const priority1 = ranked.slice(0, 24).map((a) => resolveAvatarUrlForAccount(a, baseNoSlash, missingSrc));
    const priority2 = ranked.slice(24).map((a) => resolveAvatarUrlForAccount(a, baseNoSlash, missingSrc));
    preloadAvatarUrls(priority1, { priority: 10 });
    preloadAvatarUrls(priority2, { priority: 60 });
  }, [visibleAccounts]);

  // Build nodes for simulation
  const nodesRef = useRef([]);
  const simRef = useRef(null);
  const avatarCacheRef = useRef(new Map());
  const glowCacheRef = useRef(new Map());
  const drawRef = useRef(() => {});
  // Coalesces bursty redraws (e.g. hundreds of cached avatar `load` events firing
  // in the same frame) into a single repaint per animation frame.
  const drawRafRef = useRef(0);
  // Avatar-load dirty flag: many images may finish in one frame; coalesce to one redraw.
  const avatarGraphDirtyRef = useRef(false);
  const avatarRedrawScheduledRef = useRef(false);
  // True while the user is actively panning/pinching — skips continuous halo RAF,
  // freezes fit, and enables the fast pan-layer blit path.
  const cameraInteractingRef = useRef(false);
  // Screen-space snapshot of the graph (no starfield) captured at interaction start.
  const panLayerRef = useRef({
    canvas: null,
    valid: false,
    panX: 0,
    panY: 0,
    scaleMul: 1,
    dpr: 1,
    cw: 0,
    ch: 0,
  });
  const suppressStarfieldRef = useRef(false);
  /** Badges painted in the last full frame: [{ node, circle }] in canvas CSS px. */
  const badgeHitsRef = useRef([]);
  /** Normalized handle of the keyboard-focused avatar (drawn focus ring), or null. */
  const kbFocusHandleRef = useRef(null);
  /** Visible keyboard-focus hint chip; draw() flags when the avatar is off screen. */
  const kbHintRef = useRef(null);
  const canvasRectRef = useRef(null);
  const worldLayerVersionRef = useRef(0);
  const cameraInteractApiRef = useRef({
    begin: () => {},
    end: () => {},
    scheduleDraw: () => {},
    invalidatePanLayer: () => {},
  });

  const camRef = useRef({ scaleMul: 1, panX: 0, panY: 0 });
  const fitRef = useRef({ scale: 1, tx: 0, ty: 0 });
  const viewRef = useRef({ scale: 1, tx: 0, ty: 0 });
  const isPanningRef = useRef(false);
  const zoomCuePlayedRef = useRef(false);
  const zoomCueRafRef = useRef(0);
  // Async layout settle bookkeeping. While `layoutSettlingRef` is true the graph
  // computes its final positions across animation frames (so the main thread
  // stays responsive and the Stats button opens instantly). Drawing is suppressed
  // during this window so avatars do NOT visibly fly in — they appear once, settled.
  const layoutSettlingRef = useRef(false);
  const settleRafRef = useRef(0);
  /** Filter enter/exit transition engine (imperative; no per-avatar React state). */
  const filterTransitionRef = useRef({
    active: false,
    rafId: 0,
    startedAt: 0,
    entersStartedAt: 0,
    durationMs: 0,
    tierId: "full",
    reducedMotion: false,
    simplifyGlow: false,
    frameCount: 0,
    interrupted: false,
    canceled: false,
    debug: false,
    allowDrawDuringSettle: false,
    haloFrozen: false,
    prevCount: 0,
    nextCount: 0,
    enteringCount: 0,
    exitingCount: 0,
    retainedCount: 0,
    exiting: [],
    entering: new Map(),
  });
  const prevFilterMembershipKeyRef = useRef(null);
  const filterMembershipPrevNodesRef = useRef([]);
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  // Touch gesture state (mobile). Integrates with the same camRef transform used
  // by desktop mouse/wheel — no separate camera system.
  const touchStateRef = useRef({
    mode: "none", // "pan" | "pinch"
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    startDist: 0,
    startScaleMul: 1,
    midWorldX: 0,
    midWorldY: 0,
    moved: false,
  });
  // Always-latest tap handler so once-mounted native touch listeners can open the
  // correct popup (and honor manual-edit mode) without stale closures.
  const selectAtPointRef = useRef(null);
  // View reset (double-click / double-tap on empty background). One owned
  // animation: every start or cancel takes a new epoch, so a frame queued before
  // a cancel can never move the camera afterwards.
  const viewResetRef = useRef({ rafId: 0, epoch: 0 });
  const lastPointerTapRef = useRef(null);
  const mouseDraggedRef = useRef(false);
  const tapAtPointRef = useRef(null);
  // Admin-only selection highlight FX state (enlarge selected + push neighbors).
  const selectionFxRef = useRef({
    handle: null,
    node: null,
    targetScale: 1,
    scale: 1,
    u: 0,
    fromU: 0,
    toU: 0,
    dur: 0,
    startAt: 0,
    rafId: 0,
    displaced: [],
  });
  // Cached fit transform, frozen while the selection FX runs so the whole graph
  // does not visibly rescale as neighbors are nudged.
  const frozenFitRef = useRef(null);

  // Fresh camera for each proposal — never inherit pan/zoom that would shove a
  // sparse galaxy into the bottom-right of the next viewport.
  useEffect(() => {
    camRef.current = defaultUserCamera();
    frozenFitRef.current = null;
  }, [activeProposalId]);
  const labelsRef = useRef({});
  const selectedHandleRef = useRef(null);
  const hoverRef = useRef(null);
  const regionRef = useRef(null);
  // Regions in the force simulation's own space (differs from regionRef only for
  // the transposed portrait layout). Forces read this one.
  const simRegionRef = useRef(null);
  // True while nodes hold transposed (simulation-space) coordinates.
  const nodesInSimSpaceRef = useRef(false);
  // Rotation relayout animation. "hold": the new layout is computing; keep
  // painting every avatar at its last on-screen spot (`from`: key -> screen
  // box). "tween": ease each avatar from there to its new spot (`nodeFrom`:
  // node -> world start + size ratio) under a frozen fit.
  const relayoutTweenRef = useRef({ phase: "idle", from: null, nodeFrom: null, startAt: 0, dur: 0, t: 0, raf: 0 });
  const layoutModeRef = useRef("");
  // Last completed full layout: lets small canvas resizes (phone URL bar,
  // header reflow) refit instead of re-running the force layout, which also
  // interrupted a running "New since your last visit" flight mid-air.
  const lastLayoutRef = useRef({ key: "", w: 0, h: 0, complete: false });
  // Background layout of the *other* phone orientation, so rotating is instant.
  const precomputeRef = useRef({ token: 0, timer: 0, idle: 0 });
  // Set while beginRelayoutTween only needs the final fit, not a paint.
  const fitOnlyDrawRef = useRef(false);
  const hoverRafScheduledRef = useRef(false);
  const hoverDrawHandleRef = useRef(null);
  const tooltipRef = useRef(null);
  const tooltipHandleRef = useRef(null);
  const tooltipFollowersRef = useRef(null);
  const tooltipAgeRef = useRef(null);
  const tooltipBioRef = useRef(null);
  const tooltipExplanationRef = useRef(null);
  const tooltipExplanationLabelRef = useRef(null);
  const tooltipSelfRef = useRef(null);
  const historyCacheRef = useRef(new Map());
  const historyDelayTimerRef = useRef(0);
  const historyHideTimerRef = useRef(0);
  const historyAbortRef = useRef(null);
  const historyTargetKeyRef = useRef(null);
  const historyPanelHoveredRef = useRef(false);
  const [historyPanel, setHistoryPanel] = useState(null);

  // Escape deselects the selected avatar only when nothing else owns the key:
  // dialogs, menus, the question info / dropdown, search, the hover/history card
  // and text controls handle (and consume) Escape first. Registered on window
  // (after document-level owners) AND checked against open state, so the outcome
  // never depends on listener order.
  useEffect(() => {
    if (!selectedHandle) return undefined;
    const onKeyDown = (e) => {
      if (e.key !== "Escape") return;
      const domOwner =
        typeof document !== "undefined" &&
        Boolean(
          document.querySelector(
            'details.galaxyHeaderNav__topicInfo[open], .galaxyHeaderNav__trigger[aria-expanded="true"], [role="dialog"], [aria-modal="true"]'
          )
        );
      const mayDeselect = escapeMayDeselect({
        defaultPrevented: e.defaultPrevented,
        targetIsTextControl: isTextControl(e.target),
        ownersOpen: [
          domOwner,
          searchOpen,
          adminOptionsOpen,
          profileMenuOpen,
          stanceChoiceOpen,
          showStatsModal,
          showDonateModal,
          haloAvatarOpen,
          deleteAccountOpen,
          Boolean(infoPagePath),
          Boolean(manualUserPickerFor),
          Boolean(historyPanel),
          Boolean(hoverRef.current),
          footerInfoOpen,
        ],
      });
      if (!mayDeselect) return;
      e.preventDefault();
      setSelectedHandle(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    selectedHandle,
    searchOpen,
    adminOptionsOpen,
    profileMenuOpen,
    stanceChoiceOpen,
    showStatsModal,
    showDonateModal,
    haloAvatarOpen,
    deleteAccountOpen,
    infoPagePath,
    manualUserPickerFor,
    historyPanel,
    footerInfoOpen,
  ]);
  const avatarWarnedHandlesRef = useRef(new Set());
  const avatarHookedRef = useRef(new WeakSet());
  const stanceZoneCacheRef = useRef(new Map());
  const clusterHaloCacheRef = useRef(new Map());
  const clusterHaloSmoothRef = useRef({});
  const clusterHaloBreathEpochRef = useRef(null);
  const clusterHaloResumeSnapRef = useRef(false);
  const breathingHaloHandlesRef = useRef(new Set());
  const introBandLiftReleasePendingRef = useRef(false);
  labelsRef.current = labels;
  selectedHandleRef.current = selectedHandle;

  // --- Selection highlight FX (enlarge selected + push neighbors into orbit) ---
  // A SelectionTransitions controller owns one incoming layer (the selection) and
  // any outgoing layers (previous selections still shrinking), so switching is
  // smooth in both directions. `fx.handle/node/scale/u/targetScale/displaced`
  // mirror the incoming layer for the draw pass and fit freeze.
  function selectionTransitions() {
    const fx = selectionFxRef.current;
    if (!fx.tr) fx.tr = new SelectionTransitions();
    // Untouched avatars are fixed obstacles for in-flight separation.
    fx.tr.population = nodesRef.current || null;
    return fx.tr;
  }

  function syncSelectionFxMirror() {
    const fx = selectionFxRef.current;
    const tr = selectionTransitions();
    const inc = tr.incoming;
    fx.handle = inc ? inc.node.handle : null;
    fx.node = inc ? inc.node : null;
    fx.u = inc ? inc.u : 0;
    fx.targetScale = inc ? inc.targetScale : 1;
    fx.scale = inc ? tr.scaleOf(inc.node) : 1;
    fx.displaced = inc ? inc.displaced : [];
  }

  function cancelSelectionFxFrame() {
    const fx = selectionFxRef.current;
    if (fx.rafId) {
      cancelAnimationFrame(fx.rafId);
      fx.rafId = 0;
    }
  }

  // Selected avatar grows to `targetSide`; nearby avatars ease outward to leave a
  // round orbit of empty space around it (as the original selection did), with no
  // rendered overlaps and neighbour order kept. Deterministic and pure: offsets
  // are relative to base positions (no drift).
  function computeSelectionDisplacement(node, targetSide = SELECTED_TARGET_SIDE) {
    return computeLocalSelectionDisplacement(nodesRef.current || [], node, {
      selectedSide: Math.max(1, targetSide),
      selectedGap: SELECTED_GAP_PX,
      neighborGap: SELECTION_NEIGHBOR_GAP_PX,
      // Round breathing space: the force-sim collision radius, as the original orbit.
      orbitMultiplier: collisionRadiusMultiplier(1),
    });
  }

  /** Target scale + displacement for `node` (called with base positions in place). */
  function selectionLayerBuilder(node) {
    return () => {
      const nodes = nodesRef.current || [];
      const fit = fitRef.current?.scale || 1;
      const shortSide = Math.min(w || 800, h || 600);
      const selectedTarget = Math.max(node.side || 1, sparseSelectedTargetSide(
        nodes.length, shortSide, fit, SELECTED_TARGET_SIDE, node.side || 1
      ));
      return {
        targetScale: Math.max(1, selectedTarget / Math.max(1, node.side || 1)),
        displaced: computeSelectionDisplacement(node, selectedTarget),
      };
    };
  }

  function selectionTiming() {
    // Size-aware durations (selectionMotion) use on-screen px, so pass the view scale.
    return {
      growMs: SELECTED_FX_GROW_MS,
      shrinkMs: SELECTED_FX_SHRINK_MS,
      worldToScreen: viewRef.current?.scale || 1,
    };
  }

  function selectionFxTick() {
    const fx = selectionFxRef.current;
    fx.rafId = 0;
    const tr = selectionTransitions();
    tr.tick(performance.now());
    syncSelectionFxMirror();
    drawRef.current();
    // Stop scheduling as soon as every layer has settled (no idle animation work).
    if (tr.animating) fx.rafId = requestAnimationFrame(selectionFxTick);
  }

  function ensureSelectionFxRunning() {
    const fx = selectionFxRef.current;
    if (!fx.rafId && selectionTransitions().animating) {
      fx.rafId = requestAnimationFrame(selectionFxTick);
    }
  }

  function beginSelectionGrow(node) {
    // Switching keeps the previous avatar as a shrinking layer (no snap); clicking
    // an avatar that is still shrinking promotes it from its current size. New
    // offsets are always computed from base positions (no drift).
    selectionTransitions().select(node, performance.now(), selectionTiming(), selectionLayerBuilder(node));
    syncSelectionFxMirror();
    ensureSelectionFxRunning();
  }

  // Re-apply the highlight after the layout rebuilds or resizes (common on mobile
  // where the viewport/address bar changes `w`/`h`, which rebuilds the node array
  // and would otherwise drop the enlarge + neighbor orbit). Idempotent: restores
  // any prior displacement first, then recomputes against the current nodes and
  // snaps straight to the grown state (no re-pop). Outgoing layers belong to the
  // old node objects and are dropped here.
  function reapplySelectionFxAfterLayout() {
    cancelSelectionFxFrame();
    const tr = selectionTransitions();
    tr.clear();
    syncSelectionFxMirror();
    const handle = selectedHandleRef.current;
    if (!handle) return;
    if (layoutSettlingRef.current || historyPlaybackRef.current?.active) {
      // Keep `selectedHandle`; the next layout-complete/resize pass re-applies.
      return;
    }
    const nodes = nodesRef.current || [];
    const node = nodes.find((n) => normalizeHandle(n.handle) === normalizeHandle(handle));
    if (!node) return;
    tr.select(node, performance.now(), selectionTiming(), selectionLayerBuilder(node));
    tr.settleIncoming();
    syncSelectionFxMirror();
    drawRef.current();
  }

  function beginSelectionShrink() {
    const tr = selectionTransitions();
    if (!tr.incoming) return;
    tr.deselect(performance.now(), selectionTiming());
    syncSelectionFxMirror();
    ensureSelectionFxRunning();
  }

  function clearSelectionFxImmediate() {
    cancelSelectionFxFrame();
    const tr = selectionTransitions();
    if (tr.active) {
      tr.clear();
      syncSelectionFxMirror();
      drawRef.current();
    }
  }

  // Never leave a selection animation frame scheduled after unmount.
  useEffect(() => () => cancelSelectionFxFrame(), []);

  // A view reset never outlives what it was resetting: selection changes
  // (mouse, touch or keyboard), question/Overview changes, resizes and unmount
  // cancel it (the camera stays where the last applied frame left it).
  useEffect(() => {
    cancelViewReset();
  }, [selectedHandle, activeProposalId, showOverview, w, h]);
  useEffect(() => () => cancelViewReset(), []);

  useEffect(() => {
    // Avoid fighting the playback/settle animations for node positions.
    if (layoutSettlingRef.current || historyPlaybackRef.current?.active) {
      return;
    }
    const norm = (h) => normalizeHandle(h);
    if (selectedHandle) {
      const nodes = nodesRef.current || [];
      const target = norm(selectedHandle);
      const node = nodes.find((n) => norm(n.handle) === target);
      if (node) beginSelectionGrow(node);
      else clearSelectionFxImmediate();
    } else {
      beginSelectionShrink();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedHandle]);

  // (Re)create simulation when size/data/shake changes
  useEffect(() => {
    if (loading || err) return;
    if (stanceListsViewEnabled) {
      if (simRef.current) {
        simRef.current.stop();
        simRef.current = null;
      }
      nodesRef.current = [];
      interruptFilterTransition();
      prevFilterMembershipKeyRef.current = null;
      return;
    }
    if (!visibleAccounts.length) {
      // Empty filter range: drop nodes immediately (no Options filter exit animation).
      interruptFilterTransition();
      if (simRef.current) {
        simRef.current.stop();
        simRef.current = null;
      }
      nodesRef.current = [];
      prevFilterMembershipKeyRef.current = visibleMembershipKey;
      onNodeRosterRebuilt();
      scheduleDraw();
      return;
    }
    if (w < 10 || h < 10) return;

    const fullLayoutKey = [
      accountsProposalRef.current,
      visibleMembershipKey,
      plebsMode ? 1 : 0,
      equalAvatarSizeEnabled ? 1 : 0,
      useInfluenceLayout ? 1 : 0,
      equalAvatarSizeEnabled
        ? equalGridStacked
          ? "grid-stacked"
          : "grid"
        : layoutTransposed
          ? "portrait"
          : layoutWide
            ? "wide"
            : "normal",
    ].join("|");
    {
      const last = lastLayoutRef.current;
      const near = (a, b, tol) => b > 0 && Math.abs(a - b) / b <= tol;
      if (
        last.complete &&
        last.key === fullLayoutKey &&
        (nodesRef.current || []).length > 0 &&
        near(w, last.w, 0.2) &&
        near(h, last.h, 0.25)
      ) {
        // Same people, same orientation, slightly different canvas: the fit
        // rescales the settled layout; no new simulation, no interrupted intro.
        frozenFitRef.current = null;
        invalidatePanLayer();
        scheduleDraw();
        return undefined;
      }
      cancelOrientationPrecompute();
      last.complete = false;
      last.key = fullLayoutKey;
      last.w = w;
      last.h = h;
    }

    const base = getBase();
    const baseNoSlash = base.replace(/\/$/, "");
    const missingSrc = canonicalAvatarSrc(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);
    const avatarSrc = (a) => resolveAvatarUrlForAccount(a, baseNoSlash, missingSrc);

    const prevNodes = nodesRef.current || [];
    // Rotation (portrait <-> landscape layout change) on the same roster:
    // remember where each avatar is on screen so the new layout animates in.
    const layoutMode = equalAvatarSizeEnabled
      ? equalGridStacked
        ? "grid-stacked"
        : "grid"
      : layoutTransposed
        ? "portrait"
        : layoutWide
          ? "wide"
          : "normal";
    const prevLayoutMode = layoutModeRef.current;
    layoutModeRef.current = layoutMode;
    {
      const tw = relayoutTweenRef.current;
      const sameRoster =
        prevNodes.length > 0 && nodesProposalRef.current && nodesProposalRef.current === accountsProposalRef.current;
      const modeChanged = Boolean(prevLayoutMode) && prevLayoutMode !== layoutMode;
      // A pure relayout (rotation / resize: same galaxy, same visible people)
      // must not replay "New since your last visit". The rebuild below would
      // interrupt a running intro and release its once-per-visit lock, so the
      // intro restarted after every rotation. Count it as seen instead.
      if (sameRoster && prevFilterMembershipKeyRef.current === visibleMembershipKey) {
        settleNewStancesIntroAsSeen();
      }
      if (!sameRoster || prefersGalaxyReducedMotion) {
        cancelRelayoutTween();
      } else if (modeChanged && tw.phase !== "hold") {
        // (Already holding from a rotation moments ago: keep that origin.)
        const view = viewRef.current;
        if (tw.phase === "tween") cancelRelayoutTween();
        if (view && Number.isFinite(view.scale) && view.scale > 0) {
          const from = new Map();
          for (const n of prevNodes) {
            const key = nodeStableKey(n);
            if (!key || !Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
            from.set(key, {
              sx: view.tx + n.x * view.scale,
              sy: view.ty + n.y * view.scale,
              sidePx: (n.side || 1) * view.scale,
            });
          }
          if (from.size) {
            // The canvas has already changed shape: fit the old arrangement into
            // it (centred, aspect kept) so every avatar starts on screen.
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const f of from.values()) {
              x0 = Math.min(x0, f.sx - f.sidePx / 2);
              y0 = Math.min(y0, f.sy - f.sidePx / 2);
              x1 = Math.max(x1, f.sx + f.sidePx / 2);
              y1 = Math.max(y1, f.sy + f.sidePx / 2);
            }
            const pad = 28;
            const bw = Math.max(1, x1 - x0);
            const bh = Math.max(1, y1 - y0);
            const k = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh, 1.5);
            const ox = (w - bw * k) / 2 - x0 * k;
            const oy = (h - bh * k) / 2 - y0 * k;
            for (const f of from.values()) {
              f.sx = ox + f.sx * k;
              f.sy = oy + f.sy * k;
              f.sidePx *= k;
            }
            // Each stance's on-screen centre (area-weighted), so the soft stance
            // glow behind a cluster can travel with its avatars.
            const acc = {};
            for (const n of prevNodes) {
              const f = from.get(nodeStableKey(n));
              if (!f) continue;
              const st = getNodeStance(n, labelsRef.current);
              const wgt = f.sidePx * f.sidePx;
              const a = acc[st] || (acc[st] = { x: 0, y: 0, w: 0 });
              a.x += f.sx * wgt;
              a.y += f.sy * wgt;
              a.w += wgt;
            }
            const zoneFrom = {};
            for (const [st, a] of Object.entries(acc)) {
              if (a.w > 0) zoneFrom[st] = { x: a.x / a.w, y: a.y / a.w };
            }
            tw.phase = "hold";
            tw.from = from;
            tw.zoneFrom = zoneFrom;
            tw.holdPaintedKey = "";
            tw.haloSpriteRadius = null;
          }
        }
      }
    }
    const prevMembership = prevFilterMembershipKeyRef.current;
    const membershipChanged = prevMembership != null && prevMembership !== visibleMembershipKey;
    const isFirstMembership = prevMembership == null;

    // Build nodes: accounts that tweeted about bip110, plus manually stance-labeled accounts
    const nodes = visibleAccounts
      .map((a) => {
        const tweetCount = tweetCountByHandle.get(a.handle) || 0;
        const seedStance = String(a.stance ?? a.position ?? "").trim()
          ? normalizedStance(a.stance ?? a.position)
          : "";
        const hasManualStance = Boolean(getStanceForHandle(labelsRef.current, a.handle) || seedStance);
        return { a, tweetCount, hasManualStance, seedStance };
      })
      .filter(({ tweetCount, hasManualStance }) => tweetCount > 0 || hasManualStance)
      .map(({ a, tweetCount, seedStance }) => {
        const followerInfo = getFollowersFromUser(a);
        const followersForSize = followersForAvatarSize(followerInfo, Boolean(seedStance));
        const side = equalAvatarSizeEnabled ? EQUAL_AVATAR_SIDE : sideFromFollowers(followersForSize);
        const resolvedAvatar = avatarSrc(a);
        const hasStance = Boolean(seedStance);
        if (hasStance && resolvedAvatar === missingSrc && !import.meta.env.PROD) {
          const dbgFields = collectAvatarFieldValues(a);
          console.log("[avatar-missing][stance-node]", {
            handle: normalizeHandle(a.handle),
            matchedAccountKey: String(a.x_user_id || normalizeHandle(a.handle) || ""),
            stance: seedStance,
            avatarFieldsInspected: dbgFields,
            reason: "No avatar_path or known avatar URL fields present",
          });
        }
        return {
          handle: a.handle,
          x_user_id: String(a.x_user_id ?? a.xUserId ?? "").trim() || null,
          seedStance,
          followers: followerInfo.followers,
          bio: String(a.bio ?? "").trim() || null,
          accountCreatedAt: a.accountCreatedAt ?? a.account_created_at ?? null,
          stanceExplanation: a.stance_explanation || null,
          hasUserStanceChange: Boolean(a.hasUserStanceChange),
          side,
          half: side / 2,
          tweetCount,
          avatarUrl: resolvedAvatar,
          x: w / 2 + (Math.random() - 0.5) * w * 0.6,
          y: h / 2 + (Math.random() - 0.5) * h * 0.6,
          vx: 0,
          vy: 0,
        };
      });

    const prevKeys = prevNodes.map(nodeStableKey).filter(Boolean);
    const nextKeys = nodes.map(nodeStableKey).filter(Boolean);
    // Options filter changes (join-date / Plebs / Influencers) update membership
    // instantly — no enter/exit flights. New Stances intro keeps its own animation.
    const runFilterTransition = false;
    if (membershipChanged && !isFirstMembership) {
      interruptFilterTransition();
    }

    if (!isFirstMembership) {
      // Keep retained node positions when possible (resize, equal-size, or filter roster change).
      const prevByKey = new Map();
      for (const n of prevNodes) {
        const k = nodeStableKey(n);
        if (k) prevByKey.set(k, n);
      }
      for (const n of nodes) {
        const prev = prevByKey.get(nodeStableKey(n));
        if (prev) {
          n.x = prev.x;
          n.y = prev.y;
          n.vx = 0;
          n.vy = 0;
        }
      }
    }
    // Retain key diffs for layout seeding below (retained roster stability).
    const membershipDiff = diffAccountKeySets(prevKeys, nextKeys);
    prevFilterMembershipKeyRef.current = visibleMembershipKey;
    filterMembershipPrevNodesRef.current = nodes;

    if (useInfluenceLayout && !equalAvatarSizeEnabled) {
      const pw = layoutTransposed ? h : w;
      const ph = layoutTransposed ? w : h;
      const regionsPreview = computeStanceRegions(nodes, labelsRef.current, pw, layoutRegionOpts);
      const previewCenterX = regionsPreview
        ? (d) => regionsPreview.stanceCenterX[getNodeStance(d, labelsRef.current)] ?? pw / 2
        : () => pw / 2;
      for (const n of nodes) {
        seedInfluenceLayoutPosition(n, previewCenterX(n), ph);
      }
      // Seeds are in simulation space; keep nodes in screen space until the run.
      if (layoutTransposed) transposeNodePositions(nodes);
    }

    nodesRef.current = nodes;
    onNodeRosterRebuilt();
    hoverDrawHandleRef.current = null;

    if (useInfluenceLayout && !equalAvatarSizeEnabled) {
      breathingHaloHandlesRef.current = selectTopBreathingHaloHandles(
        nodes,
        (n) => getNodeStance(n, labelsRef.current)
      );
    } else {
      breathingHaloHandlesRef.current = new Set();
    }

    // Preload avatar images for visible nodes (priority by followers; progressive paint).
    const cache = avatarCacheRef.current;
    const warnedHandles = avatarWarnedHandlesRef.current;
    const hooked = avatarHookedRef.current;
    const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "unknown";
    const urlToHandles = new Map();
    for (const n of nodes) {
      if (!n.avatarUrl) continue;
      const key = canonicalAvatarSrc(n.avatarUrl);
      if (!urlToHandles.has(key)) urlToHandles.set(key, []);
      urlToHandles.get(key).push(n.handle);
    }
    const missingImg = getAvatarPrioritized(missingSrc, 0);
    if (!hooked.has(missingImg)) {
      hooked.add(missingImg);
      missingImg.addEventListener("load", () => {
        notifyAvatarLoaded();
      });
    }
    const rankedNodes = [...nodes].sort((a, b) => (b.followers || 0) - (a.followers || 0));
    const seenUrl = new Set();
    rankedNodes.forEach((n, idx) => {
      if (!n.avatarUrl) return;
      const key = canonicalAvatarSrc(n.avatarUrl);
      if (seenUrl.has(key)) return;
      seenUrl.add(key);
      const priority = idx < 24 ? 10 : 60;
      const img = getAvatarPrioritized(key, priority);
      // Inside a URL's failure window the cache returns a shared sentinel: never
      // store it under the key (that used to stick as a permanently blank box);
      // drawableAvatar paints the placeholder and a later draw retries the URL.
      if (isAvatarSentinel(img)) {
        cache.delete(key);
        return;
      }
      cache.set(key, img);
      if (!hooked.has(img)) {
        hooked.add(img);
        const handleError = (onErrorFired = true) => {
          const handles = urlToHandles.get(key) || [];
          for (const handle of handles) {
            if (warnedHandles.has(handle)) continue;
            warnedHandles.add(handle);
            if (!import.meta.env.PROD) {
              console.warn("[avatar-load-failed]", {
                handle,
                avatarUrl: key,
                userAgent,
                onErrorFired,
                placeholderFallbackUsed: true,
              });
            }
          }
          // drawableAvatar paints the `_missing` placeholder for a failed URL
          // (and getGraphAvatar retries it after the failure window), so the
          // failed element is not replaced here.
          notifyAvatarLoaded();
        };
        img.addEventListener("load", () => {
          notifyAvatarLoaded();
        });
        img.addEventListener("error", () => handleError(true));
        // A brand-new Image() is `complete` with naturalWidth 0 before `src` is
        // assigned by the load queue — do not treat that as a failed load.
        const srcStarted = Boolean(img.getAttribute("data-ch-src") === "1" || img.src);
        if (srcStarted && img.complete) {
          if (img.naturalWidth > 0) {
            notifyAvatarLoaded();
          } else handleError(false);
        }
      }
    });

    // Stop old sim
    if (simRef.current) simRef.current.stop();

    // "Equal avatar size" mode: skip the force simulation entirely and pack the
    // avatars into a screen-filling grid (uniform size, per-stance columns). The
    // starfield background, fit, and zoom/pan pipeline are all preserved by draw().
    if (equalAvatarSizeEnabled) {
      if (settleRafRef.current) {
        cancelAnimationFrame(settleRafRef.current);
        settleRafRef.current = 0;
      }
      layoutSettlingRef.current = false;
      simRef.current = null;
      regionRef.current = layoutEqualGrid(nodes, labelsRef.current);
      lastLayoutRef.current.complete = true;
      invalidatePanLayer();
      if (runFilterTransition) {
        armFilterEnterAnimations(nodes, labelsRef.current);
        scheduleDraw();
      } else {
        // Rotating (or toggling equal size) animates into the new grid too.
        if (!beginRelayoutTween()) draw();
        reapplySelectionFxAfterLayout();
        tryStartNewStancesIntro();
      }
      return () => {};
    }

    // Simulation space: swapped for the stacked portrait layout (see
    // transposeNodePositions). Everything below until the transpose-back uses lw/lh.
    const transposed = layoutTransposed;
    const lw = transposed ? h : w;
    const lh = transposed ? w : h;

    // Proportional stance regions + forces (shared with the background
    // other-orientation precompute so both produce the same layout).
    const { sim, regions, stanceCenterX } = buildLayoutSimulation(nodes, {
      lw,
      lh,
      regionRef: simRegionRef,
      labelsRef,
      plebsMode,
      useInfluenceLayout,
      isFirefox: isFirefoxBrowser,
      transposed,
      wide: layoutWide,
      regionOpts: layoutRegionOpts,
    });
    regionRef.current = transposed ? transposedDisplayRegions(regions, w) : regions;

    simRef.current = sim;
    sim.stop(); // static layout: we compute final positions once, then never move

    sim.on("tick", () => {
      draw();
      if (sim.alpha() < 0.01) sim.stop();
    });

    // Fast path: restore the previously settled positions from cache so the graph
    // appears in its FINAL layout immediately on reload — no simulation at all.
    const layoutSig = computeLayoutSignature(
      nodes,
      labelsRef.current,
      w,
      h,
      plebsMode,
      equalAvatarSizeEnabled,
      layoutMode
    );
    const cachedPos = loadLayoutPositions(layoutSig);
    const restored = cachedPos ? applyLayoutPositions(nodes, cachedPos) : 0;
    const cacheHit = nodes.length > 0 && restored >= Math.floor(nodes.length * 0.8);

    // Cancel any settle still in flight from a previous effect run so we never
    // have two simulations driving the same nodes at once.
    if (settleRafRef.current) {
      cancelAnimationFrame(settleRafRef.current);
      settleRafRef.current = 0;
    }

    if (cacheHit) {
      // Previously settled positions restored from cache: paint the final layout
      // immediately. No simulation, no delay.
      layoutSettlingRef.current = false;
      lastLayoutRef.current.complete = true;
      schedulePrecomputeOtherOrientation(layoutMode);
      invalidatePanLayer();
      if (runFilterTransition) {
        armFilterEnterAnimations(nodes, labelsRef.current);
        scheduleDraw();
      } else {
        if (!beginRelayoutTween()) draw();
        reapplySelectionFxAfterLayout();
        tryStartNewStancesIntro();
      }
      return () => {
        sim.stop();
      };
    }

    // Cache miss (first visit / resize / roster or stance change): seed each node
    // near its stance region so the layout converges quickly, then compute the
    // FINAL positions across animation frames. Drawing is suppressed until the
    // layout has fully settled, so avatars appear ONCE in their final spots (no
    // fly-in). Because the work is time-sliced, the main thread stays responsive
    // and UI like the Stats button opens instantly instead of freezing.
    // Filter transitions are an exception: exits animate immediately and drawing
    // stays enabled via filterTransitionRef.allowDrawDuringSettle.
    if (transposed) {
      transposeNodePositions(nodes);
      nodesInSimSpaceRef.current = true;
    }
    for (const n of nodes) {
      const key = nodeStableKey(n);
      // Preserve settled positions for accounts that remain visible across filter changes.
      const retained = membershipDiff.retained.includes(key);
      if (retained) {
        n.vx = 0;
        n.vy = 0;
        continue;
      }
      if (useInfluenceLayout) {
        seedInfluenceLayoutPosition(n, stanceCenterX(n), lh);
      } else {
        n.x = stanceCenterX(n) + (Math.random() - 0.5) * 60;
        n.y = lh / 2 + (Math.random() - 0.5) * Math.min(lh * 0.5, 400);
        n.vx = 0;
        n.vy = 0;
      }
    }
    sim.alpha(1);
    layoutSettlingRef.current = !runFilterTransition;

    const TOTAL_TICKS = runFilterTransition ? 90 : 180;
    let ticksDone = 0;
    const settleChunk = () => {
      const budgetEnd = performance.now() + 8; // ~8ms/frame keeps the UI responsive
      while (ticksDone < TOTAL_TICKS && performance.now() < budgetEnd) {
        sim.tick();
        ticksDone++;
      }
      if (ticksDone < TOTAL_TICKS) {
        settleRafRef.current = requestAnimationFrame(settleChunk);
        if (runFilterTransition) scheduleDraw();
        return;
      }
      if (!plebsMode) {
        normalizeIslandEdgeGaps(nodes, labelsRef.current, Math.max(16, (regions?.gapPx || 12) * 0.85), 0.5);
      }
      sim.stop();
      if (nodesInSimSpaceRef.current) {
        transposeNodePositions(nodes);
        nodesInSimSpaceRef.current = false;
      }
      saveLayoutPositions(layoutSig, nodes);
      lastLayoutRef.current.complete = true;
      schedulePrecomputeOtherOrientation(layoutMode);
      settleRafRef.current = 0;
      layoutSettlingRef.current = false;
      invalidatePanLayer();
      if (runFilterTransition) {
        armFilterEnterAnimations(nodes, labelsRef.current);
        scheduleDraw();
      } else {
        // Single paint of the fully-settled layout (or animate into it after a rotation).
        if (!beginRelayoutTween()) draw();
        reapplySelectionFxAfterLayout();
        tryStartNewStancesIntro();
      }
    };
    settleRafRef.current = requestAnimationFrame(settleChunk);

    return () => {
      if (settleRafRef.current) {
        cancelAnimationFrame(settleRafRef.current);
        settleRafRef.current = 0;
      }
      layoutSettlingRef.current = false;
      sim.stop();
      // Interrupted mid-settle: hand the next run screen-space coordinates.
      if (nodesInSimSpaceRef.current) {
        transposeNodePositions(nodes);
        nodesInSimSpaceRef.current = false;
      }
    };

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, err, visibleMembershipKey, w, h, plebsMode, equalAvatarSizeEnabled, stanceListsViewEnabled, useInfluenceLayout]);

  // Filter transition RAF must not leak across unmount or get killed by layout rebuilds.
  useEffect(() => {
    return () => {
      stopFilterTransitionRaf();
      clearFilterTransitionState();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // On resize: recompute stance regions and update forces
  useEffect(() => {
    if (stanceListsViewEnabled) return;
    // The phone portrait/landscape layouts are fully rebuilt by the layout effect.
    if (layoutTransposed || layoutWide) return;
    // A relayout is computing or animating (e.g. narrow -> wide): the layout
    // effect owns the nodes and the frozen tween framing. Touching them here
    // made the graph snap sideways when the tween finished and refit.
    if (layoutSettlingRef.current || relayoutTweenRef.current.phase !== "idle") return;
    const sim = simRef.current;
    const nodes = nodesRef.current;
    if (!sim || !nodes || nodes.length === 0) return;
    const regions = computeStanceRegions(nodes, labelsRef.current, w);
    regionRef.current = regions;
    simRegionRef.current = regions;
    const stanceCenterX = regions
      ? (d) => regions.stanceCenterX[getNodeStance(d, labelsRef.current)] ?? w / 2
      : () => w / 2;
    sim.force("center", forceCenter(w / 2, h / 2));
    sim.force("stanceX", forceX(stanceCenterX).strength(0.11));
    sim.force("pullY", forceY(h / 2).strength(0.03));
    // No after-the-fact cluster nudging (normalizeIslandEdgeGaps) here: every
    // settle already evens the gaps, and moving clusters now — unanimated, after
    // the layout was cached — showed up as a sideways jump. Just refit.
    drawRef.current();
    reapplySelectionFxAfterLayout();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, h, stanceListsViewEnabled]);

  // On stance change: recompute regions, update forces, run short reflow then stop (keeps layout static, no lag)
  useEffect(() => {
    labelsRef.current = labels;
    const sim = simRef.current;
    const nodes = nodesRef.current;
    // Equal-size grid mode: re-pack the grid so nodes move to their new stance
    // column when a stance changes (no force sim involved).
    if (equalAvatarSizeEnabled) {
      if (nodes && nodes.length > 0) {
        regionRef.current = layoutEqualGrid(nodes, labels);
      }
      draw();
      return;
    }
    if (!sim || !nodes || nodes.length === 0) {
      draw();
      return;
    }
    // The initial layout is still computing (it already uses the current labels).
    // Don't start a competing settle; the mount effect will paint when done.
    if (layoutSettlingRef.current) return;

    const transposed = layoutTransposed;
    const lw = transposed ? h : w;
    const regions = computeStanceRegions(nodes, labels, lw, layoutRegionOpts);
    simRegionRef.current = regions;
    regionRef.current = transposed ? transposedDisplayRegions(regions, w) : regions;
    const stanceCenterX = regions
      ? (d) => regions.stanceCenterX[getNodeStance(d, labels)] ?? lw / 2
      : () => lw / 2;
    sim.force("stanceX", forceX(stanceCenterX).strength(0.11));
    if (transposed && !nodesInSimSpaceRef.current) {
      transposeNodePositions(nodes);
      nodesInSimSpaceRef.current = true;
    }

    // Reflow after a stance change across animation frames (no fly-in: drawing is
    // suppressed until the reflow settles, then painted once).
    if (settleRafRef.current) {
      cancelAnimationFrame(settleRafRef.current);
      settleRafRef.current = 0;
    }
    sim.alpha(0.8);
    layoutSettlingRef.current = true;
    const TOTAL_TICKS = 90;
    let ticksDone = 0;
    const settleChunk = () => {
      const budgetEnd = performance.now() + 8;
      while (ticksDone < TOTAL_TICKS && performance.now() < budgetEnd) {
        sim.tick();
        ticksDone++;
      }
      if (ticksDone < TOTAL_TICKS) {
        settleRafRef.current = requestAnimationFrame(settleChunk);
        return;
      }
      normalizeIslandEdgeGaps(nodes, labels, Math.max(16, (regions?.gapPx || 12) * 0.85), 0.5);
      sim.stop();
      if (nodesInSimSpaceRef.current) {
        transposeNodePositions(nodes);
        nodesInSimSpaceRef.current = false;
      }
      settleRafRef.current = 0;
      layoutSettlingRef.current = false;
      draw();
    };
    settleRafRef.current = requestAnimationFrame(settleChunk);

    return () => {
      if (settleRafRef.current) {
        cancelAnimationFrame(settleRafRef.current);
        settleRafRef.current = 0;
      }
      layoutSettlingRef.current = false;
      if (nodesInSimSpaceRef.current) {
        transposeNodePositions(nodes);
        nodesInSimSpaceRef.current = false;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labels]);

  // The canvas stays mounted across question switches: before the browser paints
  // the switch commit, wipe the previous question's pixels so they never show
  // under the new title (draw() also refuses to paint an unowned scene).
  useLayoutEffect(() => {
    if (sceneOwnedByActiveQuestion()) return;
    clearCanvasNow();
    // Every other source-owned overlay goes before paint too: the new-stances
    // intro (flight DOM, staging panel, heading, aria labels, intro canvas) and
    // the imperative hover tooltip / history card. Landed arrivals stay seen,
    // the rest stay unseen (interruptNewStancesIntro).
    const intro = newStancesIntroRef.current;
    if (intro.active && (showOverview || intro.proposalId !== activeProposalId)) interruptNewStancesIntro();
    const introCanvas = introCanvasRef.current;
    const ictx = introCanvas?.getContext?.("2d");
    if (introCanvas && ictx) clearCanvasBitmap(ictx, introCanvas);
    forceClearHoverUi();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- helpers only touch refs / reset state
  }, [activeProposalId, showOverview]);

  // Leaving a galaxy (another question or the overview) cancels its pending fetch
  // and interrupts its running intro without marking anything seen.
  useEffect(() => {
    const pending = introFetchRef.current;
    if (pending.controller && (showOverview || pending.proposalId !== activeProposalId)) {
      pending.controller.abort();
      // Free that galaxy now so a quick return can fetch again; the stale request's
      // own later release is a no-op (token no longer current).
      releaseIntroSessionLock(pending.proposalId, pending.lockToken);
      introFetchRef.current = { proposalId: "", controller: null, lockToken: null };
    }
    const intro = newStancesIntroRef.current;
    if (intro.active && (showOverview || intro.proposalId !== activeProposalId)) {
      interruptNewStancesIntro();
    }
    // Outgoing question's selection, hover/history and selection animation layers
    // end here; they can never be shown or hit under the destination question.
    if (lastSceneQuestionRef.current !== null && lastSceneQuestionRef.current !== activeProposalId) {
      clearSelectionFxImmediate();
      forceClearHoverUi();
      setSelectedHandle(null);
      badgeHitsRef.current = [];
      kbFocusHandleRef.current = null;
    }
    lastSceneQuestionRef.current = activeProposalId;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- interruptNewStancesIntro declared later
  }, [activeProposalId, showOverview]);

  useEffect(() => {
    if (loading || err || layoutSettlingRef.current) return;
    if (stanceListsViewEnabled || !nodesRef.current?.length) return;
    tryStartNewStancesIntro();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, loading, err]);

  useEffect(() => {
    refreshIntroStagingPositions();
    if (newStancesIntroRef.current.active) scheduleDraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, h, headerHeightPx]);

  useEffect(() => {
    // Explanation badges are paint-only; account metadata changes must not
    // rebuild the layout, but must discard a cached pre-edit bitmap.
    invalidatePanLayer();
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedHandle, accountByHandle]);

  useEffect(() => {
    const intro = newStancesIntroRef.current;
    return () => {
      if (zoomCueRafRef.current) cancelAnimationFrame(zoomCueRafRef.current);
      if (drawRafRef.current) cancelAnimationFrame(drawRafRef.current);
      if (settleRafRef.current) cancelAnimationFrame(settleRafRef.current);
      if (intro?.rafId) cancelAnimationFrame(intro.rafId);
      if (intro) {
        intro.rafId = 0;
        intro.active = false;
      }
    };
  }, []);

  useEffect(() => {
    if (zoomCuePlayedRef.current) return;
    if (loading || err) return;
    if (stanceListsViewEnabled) return;
    if (!visibleAccounts.length || w < 10 || h < 10) return;

    zoomCuePlayedRef.current = true;
    const baselinePanX = Number.isFinite(camRef.current.panX) ? camRef.current.panX : 0;
    const baselinePanY = Number.isFinite(camRef.current.panY) ? camRef.current.panY : 0;
    const baseline = Number.isFinite(camRef.current.scaleMul) && camRef.current.scaleMul > 0
      ? camRef.current.scaleMul
      : 1;
    const zoomOutMul = baseline * 0.96; // subtle ~4% zoom-out cue
    const startDelayMs = 180;
    const durationMs = 560;
    const startAt = performance.now() + startDelayMs;
    const centerX = w / 2;
    const centerY = h / 2;
    const fitAtStart = fitRef.current || { scale: 1, tx: 0, ty: 0 };
    const viewAtStart = viewRef.current || {
      scale: fitAtStart.scale * baseline,
      tx: fitAtStart.tx + baselinePanX,
      ty: fitAtStart.ty + baselinePanY,
    };
    const worldAnchorX = (centerX - viewAtStart.tx) / (viewAtStart.scale || 1);
    const worldAnchorY = (centerY - viewAtStart.ty) / (viewAtStart.scale || 1);

    const step = (now) => {
      if (now < startAt) {
        zoomCueRafRef.current = requestAnimationFrame(step);
        return;
      }
      const t = Math.min(1, (now - startAt) / durationMs);
      // 0 -> 1 -> 0 curve so we zoom out then return smoothly.
      const wave = Math.sin(Math.PI * t);
      const nextScaleMul = baseline - (baseline - zoomOutMul) * wave;
      const fit = fitRef.current || fitAtStart;
      const nextWorldScale = (fit.scale || 1) * nextScaleMul;
      const nextPanX = centerX - fit.tx - worldAnchorX * nextWorldScale;
      const nextPanY = centerY - fit.ty - worldAnchorY * nextWorldScale;
      camRef.current = { ...camRef.current, scaleMul: nextScaleMul, panX: nextPanX, panY: nextPanY };
      drawRef.current();
      if (t < 1) {
        zoomCueRafRef.current = requestAnimationFrame(step);
      } else {
        camRef.current = { ...camRef.current, scaleMul: baseline, panX: baselinePanX, panY: baselinePanY };
        drawRef.current();
        zoomCueRafRef.current = 0;
      }
    };

    zoomCueRafRef.current = requestAnimationFrame(step);
    return () => {
      if (zoomCueRafRef.current) cancelAnimationFrame(zoomCueRafRef.current);
      zoomCueRafRef.current = 0;
    };
  }, [loading, err, visibleAccounts.length, w, h, stanceListsViewEnabled]);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key !== "Escape") return;
      if (!hoverRef.current && !historyPanel) return;
      forceClearHoverUi();
      drawRef.current?.();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- forceClearHoverUi declared later
  }, [historyPanel]);

  useEffect(
    () => () => {
      clearHistoryDelayTimer();
      clearHistoryHideTimer();
      abortHistoryFetch();
    },
    []
  );

  function clearHistoryDelayTimer() {
    if (historyDelayTimerRef.current) {
      window.clearTimeout(historyDelayTimerRef.current);
      historyDelayTimerRef.current = 0;
    }
  }

  function clearHistoryHideTimer() {
    if (historyHideTimerRef.current) {
      window.clearTimeout(historyHideTimerRef.current);
      historyHideTimerRef.current = 0;
    }
  }

  function abortHistoryFetch() {
    if (historyAbortRef.current) {
      historyAbortRef.current.abort();
      historyAbortRef.current = null;
    }
  }

  function forceClearHoverUi() {
    clearHistoryDelayTimer();
    clearHistoryHideTimer();
    abortHistoryFetch();
    historyTargetKeyRef.current = null;
    historyPanelHoveredRef.current = false;
    setHistoryPanel(null);
    const tip = tooltipRef.current;
    if (tip) tip.style.display = "none";
    hoverRef.current = null;
    hoverDrawHandleRef.current = null;
  }

  function scheduleHideHoverAndHistory() {
    clearHistoryHideTimer();
    historyHideTimerRef.current = window.setTimeout(() => {
      if (historyPanelHoveredRef.current) return;
      forceClearHoverUi();
      drawRef.current?.();
    }, 120);
  }

  function positionHistoryPanelUnderTooltip(handle) {
    const tip = tooltipRef.current;
    const wrap = tip?.parentElement;
    if (!tip || !wrap || tip.style.display === "none") return null;
    const tipRect = tip.getBoundingClientRect();
    const wrapRect = wrap.getBoundingClientRect();
    const width = tip.offsetWidth || 220;
    let left = tipRect.left - wrapRect.left;
    let top = tipRect.bottom - wrapRect.top + 7;
    left = clamp(left, 8, Math.max(8, wrapRect.width - width - 8));
    top = clamp(top, 8, Math.max(8, wrapRect.height - 40));
    return { handle, left, top, width };
  }

  async function openHistoryPanelForHover(hover) {
    if (!canViewAvatarStanceHistoryRef.current) return;
    if (!hover?.handle) return;
    const key = historyCacheKey({ xUserId: hover.xUserId, handle: hover.handle });
    if (!key) return;
    if (normalizeHandle(hoverRef.current?.handle) !== normalizeHandle(hover.handle)) return;

    const placed = positionHistoryPanelUnderTooltip(hover.handle);
    if (!placed) return;

    const cached = historyCacheRef.current.get(key);
    if (cached) {
      setHistoryPanel({
        ...placed,
        loading: false,
        view: buildHistoryPanelView(cached, hover.stance, stanceLabels(activeProposalRef.current)),
      });
      return;
    }

    setHistoryPanel({ ...placed, loading: true, view: null });
    abortHistoryFetch();
    const controller = new AbortController();
    historyAbortRef.current = controller;
    try {
      const events = await fetchAvatarStanceHistory({
        apiBase: API_BASE,
        handle: hover.handle,
        xUserId: hover.xUserId,
        proposalId: activeProposalId,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (normalizeHandle(hoverRef.current?.handle) !== normalizeHandle(hover.handle)) return;
      historyCacheRef.current.set(key, events);
      const again = positionHistoryPanelUnderTooltip(hover.handle);
      if (!again) return;
      setHistoryPanel({
        ...again,
        loading: false,
        view: buildHistoryPanelView(events, hover.stance, stanceLabels(activeProposalRef.current)),
      });
    } catch {
      if (controller.signal.aborted) return;
      if (normalizeHandle(hoverRef.current?.handle) !== normalizeHandle(hover.handle)) return;
      const again = positionHistoryPanelUnderTooltip(hover.handle);
      if (!again) return;
      setHistoryPanel({
        ...again,
        loading: false,
        view: buildHistoryPanelView([], hover.stance, stanceLabels(activeProposalRef.current)),
      });
    } finally {
      if (historyAbortRef.current === controller) historyAbortRef.current = null;
    }
  }

  function syncHistoryHoverDelay(nextHover) {
    if (!canViewAvatarStanceHistoryRef.current) {
      clearHistoryDelayTimer();
      abortHistoryFetch();
      if (historyPanelHoveredRef.current) return;
      setHistoryPanel(null);
      historyTargetKeyRef.current = null;
      return;
    }
    const key = historyCacheKey({ xUserId: nextHover.xUserId, handle: nextHover.handle });
    if (!key) {
      clearHistoryDelayTimer();
      abortHistoryFetch();
      setHistoryPanel(null);
      historyTargetKeyRef.current = null;
      return;
    }

    if (historyTargetKeyRef.current === key) return;

    clearHistoryDelayTimer();
    abortHistoryFetch();
    historyTargetKeyRef.current = key;
    setHistoryPanel(null);
    historyDelayTimerRef.current = window.setTimeout(() => {
      historyDelayTimerRef.current = 0;
      const current = hoverRef.current;
      if (!current?.handle) return;
      if (!canViewAvatarStanceHistoryRef.current) return;
      if (historyCacheKey({ xUserId: current.xUserId, handle: current.handle }) !== key) return;
      openHistoryPanelForHover(current);
    }, 700);
  }

  function updateHoverOverlay(nextHover) {
    const tip = tooltipRef.current;
    if (!tip) return;
    if (!nextHover) {
      scheduleHideHoverAndHistory();
      return;
    }
    clearHistoryHideTimer();
    const left = clamp(nextHover.x + 12, 8, Math.max(8, w - 260));
    const top = clamp(nextHover.y + 12, 8, Math.max(8, h - 160));
    tip.style.display = "block";
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
    const isSelfHover = safeLower(nextHover.handle) === meHandleLower;
    if (tooltipHandleRef.current) tooltipHandleRef.current.textContent = `@${nextHover.handle}`;
    if (tooltipFollowersRef.current) {
      tooltipFollowersRef.current.textContent = `followers: ${formatNum(nextHover.followers)}`;
    }
    const joinDate = formatXJoinDate(nextHover.accountCreatedAt);
    if (tooltipAgeRef.current) {
      tooltipAgeRef.current.style.display = joinDate ? "block" : "none";
      tooltipAgeRef.current.textContent = joinDate;
    }
    const bio = String(nextHover.bio ?? "").trim();
    if (tooltipBioRef.current) {
      tooltipBioRef.current.style.display = bio ? "block" : "none";
      tooltipBioRef.current.textContent = bio;
    }
    const explanationSnippet = snippetStanceExplanation(
      nextHover.stanceExplanation?.tweet_text,
      160
    );
    if (tooltipExplanationLabelRef.current) {
      tooltipExplanationLabelRef.current.style.display = explanationSnippet ? "block" : "none";
    }
    if (tooltipExplanationRef.current) {
      tooltipExplanationRef.current.style.display = explanationSnippet ? "block" : "none";
      tooltipExplanationRef.current.textContent = explanationSnippet;
    }
    if (tooltipSelfRef.current) {
      tooltipSelfRef.current.style.display = isSelfHover ? "inline-block" : "none";
    }
    syncHistoryHoverDelay(nextHover);
  }

  // Drawing
  // Batches redraw requests to at most one per frame. Use this (instead of
  // calling draw() directly) for events that can fire in large bursts, such as
  // cached avatar images all resolving their `load` handlers at once — and for
  // pointermove pan/pinch so we never draw more than once per animation frame.
  function scheduleDraw() {
    if (drawRafRef.current) return;
    drawRafRef.current = requestAnimationFrame(() => {
      drawRafRef.current = 0;
      drawRef.current();
    });
  }

  function stopFilterTransitionRaf() {
    const ft = filterTransitionRef.current;
    if (ft.rafId) {
      cancelAnimationFrame(ft.rafId);
      ft.rafId = 0;
    }
  }

  function logFilterTransitionDebug(extra = {}) {
    const ft = filterTransitionRef.current;
    if (!ft.debug) return;
    console.info(
      formatFilterTransitionDebug({
        previousVisibleCount: ft.prevCount,
        nextVisibleCount: ft.nextCount,
        enteringCount: ft.enteringCount,
        exitingCount: ft.exitingCount,
        retainedCount: ft.retainedCount,
        tier: ft.tierId,
        transitionDurationMs: ft.durationMs,
        animationFrames: ft.frameCount,
        canceled: ft.canceled,
        interrupted: ft.interrupted,
        finalSimulationNodeCount: (nodesRef.current || []).length,
        exitingRemoved: ft.exiting.length === 0 || !ft.active,
        ...extra,
      })
    );
  }

  function clearFilterTransitionState() {
    const ft = filterTransitionRef.current;
    stopFilterTransitionRaf();
    ft.active = false;
    ft.allowDrawDuringSettle = false;
    ft.haloFrozen = false;
    ft.entersStartedAt = 0;
    ft.exiting = [];
    ft.entering = new Map();
  }

  function interruptFilterTransition() {
    const ft = filterTransitionRef.current;
    if (!ft.active && ft.exiting.length === 0 && ft.entering.size === 0) return;
    ft.interrupted = true;
    ft.canceled = true;
    logFilterTransitionDebug();
    const now = performance.now();
    if (ft.entersStartedAt > 0) {
      const elapsed = now - ft.entersStartedAt;
      for (const n of nodesRef.current || []) {
        const key = nodeStableKey(n);
        const ent = ft.entering.get(key);
        if (!ent) continue;
        const sample = sampleEnterMotion({
          elapsedMs: elapsed,
          delayMs: ent.delayMs,
          durationMs: ent.durationMs,
          startX: ent.startX,
          startY: ent.startY,
          targetX: n.x,
          targetY: n.y,
          startScale: ent.startScale,
          reducedMotion: ft.reducedMotion,
        });
        n.x = sample.x;
        n.y = sample.y;
        n.vx = 0;
        n.vy = 0;
      }
    }
    clearFilterTransitionState();
  }

  function filterTransitionTick() {
    const ft = filterTransitionRef.current;
    if (!ft.active) return;
    ft.rafId = 0;
    ft.frameCount += 1;
    const now = performance.now();
    let exitsDone = true;
    const nextExiting = [];
    for (const item of ft.exiting) {
      const sample = sampleExitMotion({
        elapsedMs: now - ft.startedAt,
        delayMs: item.delayMs,
        durationMs: item.durationMs,
        startX: item.startX,
        startY: item.startY,
        driftX: item.driftX,
        driftY: item.driftY,
        endScale: item.endScale,
        reducedMotion: ft.reducedMotion,
      });
      item.opacity = sample.opacity;
      item.scale = sample.scale;
      item.x = sample.x;
      item.y = sample.y;
      item.progress = sample.t;
      if (!sample.done) {
        exitsDone = false;
        nextExiting.push(item);
      }
    }
    ft.exiting = nextExiting;

    let entersDone = true;
    if (ft.entersStartedAt > 0) {
      const elapsed = now - ft.entersStartedAt;
      for (const [, ent] of ft.entering) {
        const sample = sampleEnterMotion({
          elapsedMs: elapsed,
          delayMs: ent.delayMs,
          durationMs: ent.durationMs,
          startX: ent.startX,
          startY: ent.startY,
          targetX: ent.targetX,
          targetY: ent.targetY,
          startScale: ent.startScale,
          reducedMotion: ft.reducedMotion,
        });
        ent.progress = sample.t;
        ent.opacity = sample.opacity;
        ent.scale = sample.scale;
        ent.x = sample.x;
        ent.y = sample.y;
        if (!sample.done) entersDone = false;
        else {
          ent.opacity = 1;
          ent.scale = 1;
          ent.progress = 1;
        }
      }
    } else {
      entersDone = ft.entering.size === 0;
    }

    const timedOut = now - ft.startedAt >= ft.durationMs + 48;
    scheduleDraw();
    if ((exitsDone && entersDone && ft.entersStartedAt > 0) || (exitsDone && ft.entering.size === 0) || timedOut) {
      ft.exiting = [];
      ft.entering = new Map();
      ft.active = false;
      ft.allowDrawDuringSettle = false;
      ft.haloFrozen = false;
      clusterHaloResumeSnapRef.current = true;
      logFilterTransitionDebug({ exitingRemoved: true });
      scheduleDraw();
      return;
    }
    ft.rafId = requestAnimationFrame(filterTransitionTick);
  }

  function armFilterEnterAnimations(nodes, labelsMap) {
    const ft = filterTransitionRef.current;
    if (!ft.active || ft.entering.size === 0) {
      if (ft.active && ft.exiting.length === 0) {
        ft.active = false;
        ft.allowDrawDuringSettle = false;
      }
      return;
    }
    const retainedForBounds = nodes.filter((n) => !ft.entering.has(nodeStableKey(n)));
    const bounds = computeStanceClusterBounds(retainedForBounds.length ? retainedForBounds : nodes, (n) =>
      getNodeStance(n, labelsMap)
    );
    let idx = 0;
    for (const n of nodes) {
      const key = nodeStableKey(n);
      const ent = ft.entering.get(key);
      if (!ent) continue;
      const stance = getNodeStance(n, labelsMap);
      const staging = enterStagingPosition({
        stance,
        key,
        targetX: n.x,
        targetY: n.y,
        bounds: bounds[String(stance || "neutral").toLowerCase()] || null,
      });
      ent.startX = staging.x;
      ent.startY = staging.y;
      ent.targetX = n.x;
      ent.targetY = n.y;
      ent.delayMs = staggerDelayMs(idx, {
        staggerMs: ent.staggerMs,
        maxStaggerMs: ent.maxStaggerMs,
      });
      idx += 1;
    }
    ft.entersStartedAt = performance.now();
    if (!ft.rafId) ft.rafId = requestAnimationFrame(filterTransitionTick);
  }

  function beginFilterMembershipTransition(opts) {
    const { prevNodes, nextNodes, diff, labelsMap, reducedMotion, debug } = opts;
    if (!diff.changedCount) return false;

    if (newStancesIntroRef.current?.active) {
      interruptNewStancesIntro();
    }

    interruptFilterTransition();

    const tier = selectFilterTransitionTier(diff.changedCount, reducedMotion);
    const durationMs = transitionTotalDurationMs(diff.entering.length, diff.exiting.length, tier);
    const prevByKey = new Map();
    for (const n of prevNodes || []) {
      const k = nodeStableKey(n);
      if (k) prevByKey.set(k, n);
    }

    if (hoverRef.current) {
      const hoverNorm = normalizeHandle(hoverRef.current.handle);
      const hoverGone = diff.exiting.some((k) => {
        const n = prevByKey.get(k);
        return n && normalizeHandle(n.handle) === hoverNorm;
      });
      if (hoverGone) {
        hoverRef.current = null;
        hoverDrawHandleRef.current = null;
        updateHoverOverlay(null);
      }
    }
    if (selectedHandleRef.current) {
      const selNorm = normalizeHandle(selectedHandleRef.current);
      const selGone = diff.exiting.some((k) => {
        const n = prevByKey.get(k);
        return n && normalizeHandle(n.handle) === selNorm;
      });
      if (selGone) setSelectedHandle(null);
    }

    const exiting = [];
    diff.exiting.forEach((key, i) => {
      const n = prevByKey.get(key);
      if (!n) return;
      const stance = getNodeStance(n, labelsMap);
      const drift = exitDriftDelta(stance, key, tier.driftPx);
      exiting.push({
        key,
        handle: n.handle,
        x_user_id: n.x_user_id,
        side: n.side,
        half: n.half,
        avatarUrl: n.avatarUrl,
        tweetCount: n.tweetCount,
        seedStance: n.seedStance,
        followers: n.followers,
        bio: n.bio,
        accountCreatedAt: n.accountCreatedAt,
        startX: n.x,
        startY: n.y,
        x: n.x,
        y: n.y,
        driftX: drift.x,
        driftY: drift.y,
        delayMs: staggerDelayMs(i, tier),
        durationMs: tier.exitMs,
        endScale: tier.exitEndScale,
        opacity: 1,
        scale: 1,
        progress: 0,
      });
    });

    const entering = new Map();
    diff.entering.forEach((key, i) => {
      entering.set(key, {
        key,
        delayMs: staggerDelayMs(i, tier),
        durationMs: tier.enterMs,
        staggerMs: tier.staggerMs,
        maxStaggerMs: tier.maxStaggerMs,
        startScale: tier.enterStartScale,
        startX: 0,
        startY: 0,
        targetX: 0,
        targetY: 0,
        x: 0,
        y: 0,
        opacity: 0,
        scale: tier.enterStartScale,
        progress: 0,
      });
    });

    const ft = filterTransitionRef.current;
    ft.active = true;
    ft.allowDrawDuringSettle = true;
    ft.haloFrozen = false;
    ft.startedAt = performance.now();
    ft.entersStartedAt = 0;
    ft.durationMs = durationMs;
    ft.tierId = tier.id;
    ft.reducedMotion = reducedMotion;
    ft.simplifyGlow = Boolean(reducedMotion || isFirefoxBrowser || diff.changedCount > 40);
    ft.frameCount = 0;
    ft.interrupted = false;
    ft.canceled = false;
    ft.debug = debug;
    ft.prevCount = diff.previousCount;
    ft.nextCount = diff.nextCount;
    ft.enteringCount = diff.entering.length;
    ft.exitingCount = diff.exiting.length;
    ft.retainedCount = diff.retained.length;
    ft.exiting = exiting;
    ft.entering = entering;

    const nextByKey = new Map();
    for (const n of nextNodes || []) {
      const k = nodeStableKey(n);
      if (k) nextByKey.set(k, n);
    }
    for (const key of diff.retained) {
      const prev = prevByKey.get(key);
      const next = nextByKey.get(key);
      if (prev && next) {
        next.x = prev.x;
        next.y = prev.y;
        next.vx = 0;
        next.vy = 0;
      }
    }

    if (exiting.length || entering.size) {
      if (!ft.rafId) ft.rafId = requestAnimationFrame(filterTransitionTick);
    }
    if (debug) {
      console.info(
        `[filterTransitions] start tier=${tier.id} enter=${diff.entering.length} exit=${diff.exiting.length} retained=${diff.retained.length} durationMs=${durationMs}`
      );
    }
    setFilterAriaStatus(
      filterTransitionAnnouncement({
        joinDateActive: joinDateFilterActive,
        plebs: plebsMode,
        influencers: influencersMode,
        visibleCount: diff.nextCount,
      })
    );
    return true;
  }

  function invalidatePanLayer() {
    panLayerRef.current.valid = false;
    worldLayerVersionRef.current += 1;
  }

  /**
   * The node array was rebuilt (filter roster, data, resize, layout mode). Never
   * draw it with the previous roster's frozen fit or pan bitmap. If the visitor
   * changed a membership filter, also drop stale user pan/zoom so the new group
   * is centred and fitted. Ordinary clicks/hover never rebuild nodes, so they
   * never reach this.
   */
  function onNodeRosterRebuilt() {
    // A running intro targets the previous layout's positions: interrupt it (landed
    // avatars stay seen, the rest stay unseen and can animate on the new layout).
    if (newStancesIntroRef.current.active) interruptNewStancesIntro();
    // A view reset targets the previous layout's camera: stop it.
    cancelViewReset();
    lastPointerTapRef.current = null;
    nodesProposalRef.current = accountsProposalRef.current;
    frozenFitRef.current = null;
    badgeHitsRef.current = [];
    invalidatePanLayer();
    const sig = membershipFilterSignatureRef.current;
    const applied = appliedFilterSignatureRef.current;
    if (applied !== null && applied !== sig) camRef.current = defaultUserCamera();
    appliedFilterSignatureRef.current = sig;
  }

  /** Coalesce avatar load/error paints: mark dirty, redraw at most once per frame. */
  function notifyAvatarLoaded() {
    avatarGraphDirtyRef.current = true;
    if (avatarRedrawScheduledRef.current) return;
    avatarRedrawScheduledRef.current = true;
    requestAnimationFrame(() => {
      avatarRedrawScheduledRef.current = false;
      if (!avatarGraphDirtyRef.current) return;
      avatarGraphDirtyRef.current = false;
      invalidatePanLayer();
      scheduleDraw();
    });
  }

  function refreshCanvasRect() {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    canvasRectRef.current = canvas.getBoundingClientRect();
    return canvasRectRef.current;
  }

  function buildPanLayer() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const layer = panLayerRef.current;
    layer.valid = false;
    if (!layer.canvas) layer.canvas = document.createElement("canvas");
    const dpr = resolveCanvasDpr(window.devicePixelRatio || 1);
    const cw = Math.max(1, w);
    const ch = Math.max(1, h);
    const bw = Math.floor(cw * dpr);
    const bh = Math.floor(ch * dpr);
    if (layer.canvas.width !== bw || layer.canvas.height !== bh) {
      layer.canvas.width = bw;
      layer.canvas.height = bh;
    }
    // Paint graph content (no starfield) onto the main canvas, copy into the
    // pan layer, then restore a full frame with starfield.
    suppressStarfieldRef.current = true;
    cameraInteractingRef.current = false; // force full content path
    draw();
    const lctx = layer.canvas.getContext("2d");
    if (lctx) {
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      lctx.clearRect(0, 0, bw, bh);
      lctx.drawImage(canvas, 0, 0);
    }
    suppressStarfieldRef.current = false;
    layer.panX = camRef.current.panX;
    layer.panY = camRef.current.panY;
    layer.scaleMul = camRef.current.scaleMul;
    layer.dpr = dpr;
    layer.cw = cw;
    layer.ch = ch;
    layer.valid = true;
    if (isPerfDebugEnabled()) perfInc("worldLayerBuilds");
    cameraInteractingRef.current = true;
    draw(); // restore starfield under the current view
  }

  function beginCameraInteraction() {
    if (cameraInteractingRef.current) return;
    refreshCanvasRect();
    cameraInteractingRef.current = true;
    hoverRef.current = null;
    hoverDrawHandleRef.current = null;
    forceClearHoverUi();
    buildPanLayer();
  }

  function endCameraInteraction() {
    if (!cameraInteractingRef.current) return;
    cameraInteractingRef.current = false;
    invalidatePanLayer();
    scheduleDraw();
  }

  cameraInteractApiRef.current = {
    begin: beginCameraInteraction,
    end: endCameraInteraction,
    scheduleDraw,
    invalidatePanLayer,
    // Stops a running reset animation only; a valid first tap is kept so the
    // second tap of a double tap can still complete the gesture.
    cancelViewReset,
    /** Pinch / drag / navigation: the next tap cannot be half of a double tap. */
    clearTapHistory: () => {
      lastPointerTapRef.current = null;
    },
  };

  function resolveDrawAvatarUrl(n) {
    const baseNoSlash = getBase().replace(/\/$/, "");
    const missingSrc = canonicalAvatarSrc(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);
    const account = accountByHandleRef.current.get(normalizeHandle(n.handle));
    if (account) return resolveAvatarUrlForAccount(account, baseNoSlash, missingSrc);
    const fallback = String(n?.avatarUrl ?? "").trim();
    return fallback ? canonicalAvatarSrc(fallback) : missingSrc;
  }

  function resolveDrawExplanation(n) {
    // Read current presentation data, not the snapshot captured by the layout.
    const account = accountByHandleRef.current.get(normalizeHandle(n.handle));
    return explanationForDisplay(
      account?.stance_explanation,
      getNodeStance(n, labelsRef.current),
      activeProposalRef.current?.id
    );
  }


  function resolveIntroAvatarUrl(item) {
    const baseNoSlash = getBase().replace(/\/$/, "");
    const missingSrc = canonicalAvatarSrc(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);
    const account = accountByHandleRef.current.get(normalizeHandle(item.handle));
    if (account) return resolveAvatarUrlForAccount(account, baseNoSlash, missingSrc);
    const fallback = String(item?.avatarUrl ?? "").trim();
    return fallback ? canonicalAvatarSrc(fallback) : missingSrc;
  }

  function getGraphAvatar(url) {
    const key = canonicalAvatarSrc(String(url ?? "").trim());
    if (!key) return null;
    const cache = avatarCacheRef.current;
    let img = cache.get(key);
    // Never keep a handle that cannot paint: the failure-window sentinel or an
    // errored element. Ask again (the cache returns the sentinel during the
    // failure window and a fresh load after it), and only cache real elements.
    if (!img || avatarLoadFailed(img)) {
      const next = getAvatar(key);
      if (next !== img) {
        img = next;
        if (isAvatarSentinel(img)) cache.delete(key);
        else cache.set(key, img);
      }
    }
    const hooked = avatarHookedRef.current;
    if (!hooked.has(img)) {
      hooked.add(img);
      img.addEventListener("load", () => notifyAvatarLoaded());
      img.addEventListener("error", () => notifyAvatarLoaded());
      if (img.complete) notifyAvatarLoaded();
    }
    return img;
  }

  /**
   * The image to paint for `url`: the portrait once loaded; the existing
   * `_missing` placeholder when the portrait FAILED (error or failure window) —
   * never an indefinitely blank box; null while it is still loading (the box is
   * filled, and its load event repaints).
   */
  function drawableAvatar(url) {
    const img = getGraphAvatar(url);
    if (img && img.complete && img.naturalWidth > 0) return img;
    if (!avatarLoadFailed(img)) return null;
    const baseNoSlash = getBase().replace(/\/$/, "");
    const placeholder = getGraphAvatar(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);
    return placeholder && placeholder.complete && placeholder.naturalWidth > 0 ? placeholder : null;
  }

  function getNewStancesStagingView() {
    const fit = fitRef.current;
    const view = viewRef.current;
    const r = regionRef.current;
    return {
      cw: Math.max(1, w),
      ch: Math.max(1, h),
      headerHeight: headerHeightPx,
      scale: view?.scale ?? fit?.scale ?? 1,
      tx: view?.tx ?? fit?.tx ?? 0,
      ty: view?.ty ?? fit?.ty ?? 0,
      stanceCenterX: {
        [STANCE.AGAINST]: r?.stanceCenterX?.[STANCE.AGAINST] ?? w * 0.33,
        [STANCE.NEUTRAL]: r?.stanceCenterX?.[STANCE.NEUTRAL] ?? w * 0.5,
        [STANCE.APPROVE]: r?.stanceCenterX?.[STANCE.APPROVE] ?? w * 0.67,
      },
    };
  }

  function refreshIntroStagingPositions() {
    const intro = newStancesIntroRef.current;
    if (!intro.active || !intro.items.length) return;
    const layouts = computeStagingLayouts(intro.items, getNewStancesStagingView());
    intro.items = intro.items.map((it) => {
      const lay = layouts.get(it.xUserId);
      return lay
        ? { ...it, stagingSx: lay.sx, stagingSy: lay.sy, stagingSidePx: lay.stagingSidePx }
        : it;
    });
  }

  function syncHeadingOpacity(opacity) {
    const intro = newStancesIntroRef.current;
    const clamped = Math.max(0, Math.min(1, opacity));
    if (intro.headingOpacityCached === clamped) return;
    intro.headingOpacityCached = clamped;
    const el = introHeadingRef.current;
    if (el) el.style.opacity = String(clamped);
  }

  function releaseGraphSnapshot() {
    const snap = introGraphSnapshotRef.current;
    snap.active = false;
    const intro = newStancesIntroRef.current;
    intro.graphFrozen = false;
    clusterHaloResumeSnapRef.current = true;
  }

  function captureGraphSnapshot(cw, ch, dpr) {
    clusterHaloBreathEpochRef.current = performance.now();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const snap = introGraphSnapshotRef.current;
    if (!snap.canvas) snap.canvas = document.createElement("canvas");
    const sw = Math.floor(cw * dpr);
    const sh = Math.floor(ch * dpr);
    if (snap.canvas.width !== sw || snap.canvas.height !== sh) {
      snap.canvas.width = sw;
      snap.canvas.height = sh;
    }
    snap.cw = cw;
    snap.ch = ch;
    snap.dpr = dpr;
    const sctx = snap.canvas.getContext("2d");
    if (!sctx) return;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    // The snapshot canvas is reused across intros (and galaxies): clear it so
    // transparent areas of this frame never keep an earlier galaxy's pixels.
    sctx.clearRect(0, 0, snap.canvas.width, snap.canvas.height);
    sctx.drawImage(canvas, 0, 0);
    snap.active = true;
    newStancesIntroRef.current.graphFrozen = true;
  }

  function cleanupFlightDom() {
    const intro = newStancesIntroRef.current;
    if (intro.waapiHandles?.length) {
      cancelWaapiFlight(intro.waapiHandles);
      intro.waapiHandles = [];
    }
    const layer = introFlightLayerRef.current;
    if (layer) layer.replaceChildren();
    intro.flightDomActive = false;
    intro.motionProfiler = null;
  }

  /** `batchId` = the intro the flight belonged to; stale batches never land in a newer intro. */
  function onFlightAvatarLanded(xUserId, batchId) {
    const intro = newStancesIntroRef.current;
    if (!intro.active || batchId !== intro.batchId) return;
    const item = intro.items.find((it) => it.xUserId === xUserId);
    if (!item || item.landed) return;
    item.landed = true;
    intro.landedIds.add(xUserId);
    if (item.handle) intro.landedHandles.add(normalizeHandle(item.handle));
    scheduleDraw();
    if (intro.items.every((it) => it.landed)) {
      cleanupFlightDom();
      releaseGraphSnapshot();
      finishNewStancesIntro();
    }
  }

  function beginFlightDomAnimations(viewIntro) {
    const intro = newStancesIntroRef.current;
    const layer = introFlightLayerRef.current;
    if (!layer || intro.flightDomActive) return;

    // Targets were captured when the intro started (several seconds earlier).
    // Land on each avatar's CURRENT layout spot in this question's scene: the
    // base position, never a spot a selection is temporarily pushing it to
    // (idea from contributor PR #3, w-s-bitcoin). If the scene is not the
    // intro's question or any target has gone, no flight starts: the intro is
    // interrupted (landed items stay seen, the rest stay unseen for later).
    const tr = selectionFxRef.current.tr;
    const targetsOk = refreshIntroLandingTargets(
      intro.items,
      nodesRef.current || [],
      (n) => (tr ? tr.basePositionOf(n) : { x: n.x, y: n.y }),
      sceneOwnedByActiveQuestion() && nodesProposalRef.current === intro.proposalId
    );
    if (!targetsOk) {
      interruptNewStancesIntro();
      return;
    }

    intro.waapiHandles = [];
    layer.replaceChildren();
    const flightBatchId = intro.batchId;

    const baseNoSlash = getBase().replace(/\/$/, "");
    const missingSrc = canonicalAvatarSrc(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);

    intro.items.forEach((item, itemIndex) => {
      if (item.landed) return;
      const baseSide = item.stagingSidePx || Math.max(8, item.finalSide * viewIntro.scale);
      const shell = document.createElement("div");
      shell.className = `newStancesFlightAvatar newStancesFlightAvatar--${item.stance}`;
      shell.style.width = `${baseSide}px`;
      shell.style.height = `${baseSide}px`;
      shell.dataset.xUserId = item.xUserId;

      const img = document.createElement("img");
      img.alt = "";
      img.decoding = "async";
      const url = resolveIntroAvatarUrl(item);
      const cached = getGraphAvatar(url);
      img.src =
        cached?.complete && cached.naturalWidth > 0 ? cached.src : url || missingSrc;
      shell.appendChild(img);
      layer.appendChild(shell);

      const handle = startWaapiFlightAnimation({
        element: shell,
        item,
        view: viewIntro,
        reducedMotion: intro.reducedMotion,
        itemIndex,
        onFinished: (landedId) => onFlightAvatarLanded(landedId, flightBatchId),
      });
      if (handle) intro.waapiHandles.push(handle);
    });

    if (!intro.waapiHandles.length) {
      layer.replaceChildren();
      scheduleDraw();
      return;
    }

    intro.flightDomActive = true;
    scheduleDraw();

    requestAnimationFrame(() => {
      if (!intro.active || !intro.flightDomActive) return;
      const live = intro.waapiHandles.filter(
        (h) => h.animation.playState === "running" || h.animation.playState === "pending"
      );
      if (live.length > 0) return;
      intro.flightDomActive = false;
      cancelWaapiFlight(intro.waapiHandles);
      intro.waapiHandles = [];
      layer.replaceChildren();
      scheduleDraw();
    });

    if (intro.motionProfiler && intro.motionDebug) {
      setTimeout(() => {
        if (!intro.motionProfiler || !intro.motionDebug) return;
        if (intro.motionProfiler.shouldSimplifyEffects(INTRO_FLIGHT_PERF_SAMPLE_MS)) {
          intro.simplifiedEffects = true;
          for (const child of layer.children) {
            child.classList.add("newStancesFlightAvatar--simplified");
          }
        }
        const report = intro.motionProfiler.buildReport({
          flightDurationMs: flightDurationMs(intro.reducedMotion),
          flyingAvatarCount: intro.items.length,
          simplifiedEffects: intro.simplifiedEffects,
          reducedMotion: intro.reducedMotion,
        });
        const debugEl = introMotionDebugRef.current;
        if (debugEl) {
          debugEl.textContent = [
            `FPS (250ms): ${report.measuredFps}`,
            `Long frames >32ms: ${report.longFramesAbove32Ms}`,
            `Flight: ${report.flightDurationMs}ms`,
            `Avatars: ${report.flyingAvatarCount}`,
            `Simplified: ${report.simplifiedEffects ? "yes" : "no"}`,
            `Reduced motion: ${report.reducedMotion ? "yes" : "no"}`,
          ].join("\n");
        }
        if (typeof console !== "undefined" && console.info) {
          console.info("[newStances motion]", report);
        }
      }, INTRO_FLIGHT_PERF_SAMPLE_MS + 40);
    }
  }

  /** End a running intro as fully seen, keeping its once-per-visit lock. */
  function settleNewStancesIntroAsSeen() {
    const intro = newStancesIntroRef.current;
    if (!intro.active) return;
    intro.markerEvents = markerEventsFromIntroItems(intro.items);
    finishNewStancesIntro();
  }

  /**
   * Interrupted intro (left its galaxy, or its roster/layout was rebuilt): clean up
   * overlays/frozen state. Only avatars that fully LANDED count as seen; unlanded and
   * filter-hidden events stay unseen (the marker never passes them), and the lock is
   * released so the galaxy can animate the rest when it is next ready.
   */
  function interruptNewStancesIntro() {
    const intro = newStancesIntroRef.current;
    if (!intro.active) return;
    const introProposalId = intro.proposalId;
    const lockToken = intro.lockToken;
    const landed = intro.items.filter((it) => it.landed);
    const unlanded = intro.items.filter((it) => !it.landed);
    intro.markerEvents = markerEventsFromIntroItems(landed);
    intro.deferredEvents = [...(intro.deferredEvents || []), ...markerEventsFromIntroItems(unlanded)];
    finishNewStancesIntro();
    releaseIntroSessionLock(introProposalId, lockToken);
    // The heading's CSS opacity transition would otherwise keep a fading-in
    // heading faintly visible for a few frames under the destination question.
    const headingEl = introHeadingRef.current;
    if (headingEl) {
      headingEl.style.transition = "none";
      headingEl.style.opacity = "0";
      void headingEl.offsetWidth;
      headingEl.style.transition = "";
    }
  }

  function finishNewStancesIntro() {
    const intro = newStancesIntroRef.current;
    if (!intro.active) return;
    cleanupFlightDom();
    releaseGraphSnapshot();
    if (intro.rafId) cancelAnimationFrame(intro.rafId);
    intro.rafId = 0;
    intro.active = false;
    // Panel exit fade has completed with the final landing; clear it so the
    // element is reset for the next intro (opacity already ~0, so no visible jump).
    intro.panelExiting = false;
    const panelEl = introPanelRef.current;
    if (panelEl) {
      panelEl.style.transition = "none";
      panelEl.style.opacity = "0";
      panelEl.style.display = "none";
    }
    const markerEvents = intro.markerEvents;
    const deferredEvents = intro.deferredEvents || [];
    const introProposalId = intro.proposalId;
    intro.deferredEvents = [];
    intro.proposalId = "";
    intro.lockToken = null;
    intro.items = [];
    intro.hiddenIds = new Set();
    intro.hiddenHandles = new Set();
    intro.landedIds = new Set();
    intro.landedHandles = new Set();
    intro.markerEvents = [];
    intro.phase = "done";

    // Decided when this intro started — never from the current URL (debug →
    // normal navigation must not make a debug intro persist anything).
    const persistMarker = intro.persistMarker;
    if (intro.ownsPlayingSession) clearPlayingSession(sessionStorage, introProposalId);
    intro.persistMarker = false;
    intro.ownsPlayingSession = false;
    if (persistMarker && markerEvents.length && introProposalId) {
      const marker = resolveIntroMarker({ displayed: markerEvents, deferred: deferredEvents });
      if (marker) writeLastSeenMarker(localStorage, introProposalId, marker);
    }
    setNewStancesUi((prev) => ({
      headingOpacity: 0,
      debug: false,
      debugMotion: false,
      bandActive: prev.bandActive,
      ariaLabels: [],
    }));
    introBandLiftReleasePendingRef.current = true;
    syncHeadingOpacity(0);
    scheduleDraw();
  }

  function newStancesIntroTick() {
    const intro = newStancesIntroRef.current;
    if (!intro.active) return;
    const now = performance.now();
    const elapsed = now - intro.startedAt;
    const prevPhase = intro.lastPhase || "fade-in";
    const phase = getIntroPhase(elapsed, intro.reducedMotion);
    intro.phase = phase;

    if (prevPhase !== phase) {
      intro.lastPhase = phase;
      if (phase === "flying" && !intro.flightDomActive) {
        intro.captureSnapshotPending = true;
        // Keep the glass panel visible and start its GPU-composited exit fade so
        // it only fully disappears once the last avatar has landed (title first).
        startPanelFlightExit(intro);
        syncHeadingOpacity(headingOpacityForPhase(phase, elapsed, intro.reducedMotion, intro.items.length));
        scheduleDraw();
      }
    }

    if (phase === "flying") {
      if (intro.motionProfiler) intro.motionProfiler.tick(now);
      for (const item of intro.items) {
        if (!item.landed && now >= item.flightEnd) {
          onFlightAvatarLanded(item.xUserId, intro.batchId);
        }
      }
      if (!intro.flightDomActive) {
        scheduleDraw();
      }
      if (elapsed < INTRO_TIMING.holdMs + INTRO_TIMING.headingFadeOutMs) {
        syncHeadingOpacity(
          headingOpacityForPhase(phase, elapsed, intro.reducedMotion, intro.items.length)
        );
      } else if (intro.headingOpacityCached !== 0) {
        syncHeadingOpacity(0);
      }
      if (intro.items.every((it) => it.landed)) {
        finishNewStancesIntro();
        return;
      }
      intro.rafId = requestAnimationFrame(newStancesIntroTick);
      return;
    }

    if (phase === "done") {
      finishNewStancesIntro();
      return;
    }

    syncHeadingOpacity(headingOpacityForPhase(phase, elapsed, intro.reducedMotion, intro.items.length));
    scheduleDraw();
    intro.rafId = requestAnimationFrame(newStancesIntroTick);
  }

  async function tryStartNewStancesIntro() {
    const intro = newStancesIntroRef.current;
    if (intro.active) return;
    if (stanceListsViewEnabled || historyPlaybackRef.current.active) return;
    if (layoutSettlingRef.current) return;

    const debug = parseDebugNewStancesParams(typeof window !== "undefined" ? window.location.search : "");
    const decision = resolveShowIntroDecision({
      publicEnabled: NEW_STANCES_PUBLIC_ENABLED,
      debug,
    });
    if (!decision.show) return;

    // Only the galaxy on screen, once its own accounts are laid out (never the
    // overview, and never another galaxy's still-visible nodes).
    const proposalId = activeProposalIdRef.current;
    if (!proposalId || showOverviewRef.current || nodesProposalRef.current !== proposalId) return;

    const playing = readPlayingSession(sessionStorage, proposalId);
    if (shouldDeferIntroForPlayingSession(playing, decision)) {
      return;
    }
    const lockToken = lockIntroSession(proposalId);
    if (!lockToken) return;

    const marker =
      decision.publicEnabled && !decision.debug.enabled ? readLastSeenMarker(localStorage, proposalId) : null;
    const afterEventId = resolveFetchAfterEventId({
      publicEnabled: decision.publicEnabled,
      debug: decision.debug,
      marker,
    });
    const limit = decision.debug.enabled ? debug.limit : 9;

    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    introFetchRef.current = { proposalId, controller, lockToken };
    const stillCurrent = () =>
      activeProposalIdRef.current === proposalId &&
      nodesProposalRef.current === proposalId &&
      !showOverviewRef.current &&
      !(controller && controller.signal.aborted);

    let events = [];
    try {
      events = await fetchNewStanceEvents({ proposal: proposalId, afterEventId, limit, signal: controller?.signal });
    } catch {
      // Failed or aborted: nothing was shown, so allow a later legitimate retry.
      releaseIntroSessionLock(proposalId, lockToken);
      return;
    } finally {
      if (introFetchRef.current.controller === controller) {
        introFetchRef.current = { proposalId: "", controller: null, lockToken: null };
      }
    }
    if (!stillCurrent() || newStancesIntroRef.current.active) {
      releaseIntroSessionLock(proposalId, lockToken);
      return;
    }
    events = normalizeIntroEvents(events, limit);
    if (!events.length) return;

    const nodes = nodesRef.current;
    if (!nodes?.length) {
      releaseIntroSessionLock(proposalId, lockToken);
      return;
    }

    const base = getBase();
    const baseNoSlash = base.replace(/\/$/, "");
    const missingSrc = canonicalAvatarSrc(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);

    const items = matchEventsToIntroItems(events, nodes, (e, nodeUrl) => {
      const path = String(e.avatarPath ?? "").trim();
      if (path) {
        const rel = path.startsWith("/") ? path : `/${path}`;
        return canonicalAvatarSrc(`${baseNoSlash}${rel}?v=${AVATAR_REV}`);
      }
      return nodeUrl ? canonicalAvatarSrc(nodeUrl) : missingSrc;
    });
    // In this galaxy's roster but hidden by a display filter: not drawn, not seen.
    const deferredEvents = deferredIntroEvents(events, items, accountsRef.current || []);
    if (!items.length) {
      // Nothing drawable now; if only filters hid them, allow a later retry.
      if (deferredEvents.length) releaseIntroSessionLock(proposalId, lockToken);
      return;
    }

    for (const it of items) {
      it.avatarUrl = resolveIntroAvatarUrl(it);
    }

    const cache = avatarCacheRef.current;
    const hooked = avatarHookedRef.current;
    for (const it of items) {
      const url = it.avatarUrl;
      if (!url) continue;
      const key = canonicalAvatarSrc(url);
      const img = getAvatar(key);
      cache.set(key, img);
      if (!hooked.has(img)) {
        hooked.add(img);
        img.addEventListener("load", () => notifyAvatarLoaded());
        img.addEventListener("error", () => notifyAvatarLoaded());
      }
    }
    preloadAvatarUrls(
      items.map((it) => it.avatarUrl),
      { eager: true }
    );

    const layouts = computeStagingLayouts(items, getNewStancesStagingView());
    for (const it of items) {
      const lay = layouts.get(it.xUserId);
      if (lay) {
        it.stagingSx = lay.sx;
        it.stagingSy = lay.sy;
        it.stagingSidePx = lay.stagingSidePx;
      }
    }

    const reducedMotion = prefersReducedMotion();
    const motionDebug = parseDebugNewStancesMotionParams(
      typeof window !== "undefined" ? window.location.search : ""
    );
    if (motionDebug.enabled && typeof console !== "undefined" && console.info) {
      console.info("[newStances motion] reduced-motion preference:", readReducedMotionPreference());
    }
    // The intro freezes the graph at the current camera: stop any view reset first.
    cancelViewReset();
    intro.active = true;
    intro.startedAt = performance.now();
    intro.lastPhase = "fade-in";
    intro.flightDomActive = false;
    intro.graphFrozen = false;
    intro.captureSnapshotPending = false;
    intro.simplifiedEffects = false;
    intro.motionDebug = motionDebug.enabled;
    intro.motionProfiler = motionDebug.enabled ? new IntroFlightMotionProfiler(intro.startedAt) : null;
    intro.waapiHandles = [];
    intro.headingOpacityCached = -1;
    intro.panelExiting = false;
    // Reset the panel element so per-frame fade-in works crisply and the CSS
    // entrance animation re-triggers on this fresh appearance.
    const panelElReset = introPanelRef.current;
    if (panelElReset) {
      panelElReset.style.transition = "none";
      panelElReset.style.opacity = "0";
      panelElReset.style.display = "none";
    }
    const flightBase = intro.startedAt + INTRO_TIMING.holdMs;
    const scheduled = scheduleFlightTimes(items, flightBase, reducedMotion);

    intro.items = scheduled;
    intro.hiddenIds = new Set(scheduled.map((it) => it.xUserId));
    intro.hiddenHandles = new Set(scheduled.map((it) => normalizeHandle(it.handle)).filter(Boolean));
    intro.landedIds = new Set();
    intro.reducedMotion = reducedMotion;
    intro.batchId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
    intro.markerEvents = markerEventsFromIntroItems(scheduled);
    intro.deferredEvents = deferredEvents;
    intro.proposalId = proposalId;
    intro.lockToken = lockToken;
    intro.persistMarker = shouldPersistMarker(decision);
    intro.ownsPlayingSession = false;
    intro.phase = "fade-in";

    if (decision.publicEnabled && !decision.debug.enabled) {
      intro.ownsPlayingSession = true;
      writePlayingSession(sessionStorage, proposalId, {
        batchId: intro.batchId,
        eventIds: scheduled.map((it) => it.eventId),
        startedAt: new Date().toISOString(),
      });
    }

    // Discard a release still queued by an earlier (finished or interrupted) intro.
    introBandLiftReleasePendingRef.current = false;
    setNewStancesUi({
      headingOpacity: 0,
      debug: debug.enabled,
      debugMotion: motionDebug.enabled,
      bandActive: true,
      ariaLabels: scheduled.map((it) => introAvatarAriaLabel(it.handle, it.stance)),
    });
    if (intro.rafId) cancelAnimationFrame(intro.rafId);
    intro.rafId = requestAnimationFrame(newStancesIntroTick);
    scheduleDraw();
  }

  function drawNewStancesOverlay(cw, ch, dpr) {
    const introCanvas = introCanvasRef.current;
    const intro = newStancesIntroRef.current;
    if (!introCanvas) return;
    const ictx = introCanvas.getContext("2d");
    if (!ictx) return;

    const sized = syncWrapperCanvas(introCanvas, cw, ch, dpr);
    if (sized.changed) ictx.setTransform(dpr, 0, 0, dpr, 0, 0);

    clearCanvasBitmap(ictx, introCanvas);
    ictx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!intro.active || !intro.items.length) {
      syncIntroOverlayDom({ x: 0, y: 0, w: 0, h: 0 }, 0, intro, 0, "idle");
      return;
    }

    const nowIntro = performance.now();
    const elapsedIntro = nowIntro - intro.startedAt;
    const phase = getIntroPhase(elapsedIntro, intro.reducedMotion);
    const viewIntro = getNewStancesStagingView();

    if (intro.flightDomActive) {
      syncIntroOverlayDom({ x: 0, y: 0, w: 0, h: 0 }, 0, intro, elapsedIntro, phase);
      return;
    }

    const stagingSide = intro.items[0]?.stagingSidePx || 48;
    const panelBounds = computeStagingPanelBounds(intro.items.length, stagingSide, viewIntro);
    const panelAlpha = stagingPanelOpacityForPhase(
      phase,
      elapsedIntro,
      intro.items.length,
      intro.reducedMotion
    );
    if (phase === "flying") {
      syncIntroOverlayDom({ x: 0, y: 0, w: 0, h: 0 }, 0, intro, elapsedIntro, phase);
    } else {
      syncIntroOverlayDom(panelBounds, panelAlpha, intro, elapsedIntro, phase);
    }

    const simpleFlightStroke = phase === "flying" && (intro.simplifiedEffects || isFirefoxBrowser);

    let itemIndex = 0;
    for (const item of intro.items) {
      if (item.landed) continue;
      const pos = computeFlightScreenPos(item, nowIntro, viewIntro, intro.reducedMotion);
      const inFlight = nowIntro >= item.flightStart;
      const entrance =
        inFlight || phase === "hold"
          ? { opacity: 1, scale: 1 }
          : introAvatarEntrance(itemIndex, elapsedIntro, intro.reducedMotion);
      const sidePx = Math.max(8, pos.sidePx * entrance.scale);
      const drawX = pos.sx - sidePx / 2;
      const drawY = pos.sy - sidePx / 2;
      const rOv = Math.min(14, sidePx * 0.22);
      const aura = introStanceAura(item.stance);
      ictx.save();
      ictx.globalAlpha = entrance.opacity;
      const img = drawableAvatar(resolveIntroAvatarUrl(item));
      if (img?.complete && img.naturalWidth > 0) {
        ictx.save();
        ictx.beginPath();
        if (typeof ictx.roundRect === "function") {
          ictx.roundRect(drawX, drawY, sidePx, sidePx, rOv);
        } else {
          ictx.rect(drawX, drawY, sidePx, sidePx);
        }
        ictx.clip();
        ictx.imageSmoothingQuality = "high";
        ictx.drawImage(img, drawX, drawY, sidePx, sidePx);
        ictx.restore();
      } else {
        ictx.fillStyle = aura.fill;
        ictx.beginPath();
        if (typeof ictx.roundRect === "function") {
          ictx.roundRect(drawX, drawY, sidePx, sidePx, rOv);
        } else {
          ictx.rect(drawX, drawY, sidePx, sidePx);
        }
        ictx.fill();
      }
      ictx.strokeStyle = aura.border;
      ictx.lineWidth = 2;
      if (!simpleFlightStroke) {
        ictx.shadowColor = aura.glow;
        ictx.shadowBlur = item.stance === "neutral" ? 9 : 10;
      }
      ictx.beginPath();
      if (typeof ictx.roundRect === "function") {
        ictx.roundRect(drawX, drawY, sidePx, sidePx, rOv);
      } else {
        ictx.rect(drawX, drawY, sidePx, sidePx);
      }
      ictx.stroke();
      ictx.shadowBlur = 0;
      ictx.restore();
      itemIndex += 1;
    }
  }

  // One-time: begin the panel's flight-exit fade. A single CSS opacity
  // transition (duration = full flight span) owns the disappearance from here,
  // so there are no extra per-frame renders while avatars fly.
  function startPanelFlightExit(intro) {
    const panelEl = introPanelRef.current;
    if (!panelEl) return;
    intro.panelExiting = true;
    const durMs = panelFlightExitDurationMs(intro.items.length, intro.reducedMotion);
    panelEl.style.transition = `opacity ${durMs}ms cubic-bezier(0.55, 0, 1, 0.45)`;
    panelEl.style.opacity = "0";
  }

  function syncIntroOverlayDom(panelBounds, panelAlpha, intro, elapsedIntro, phase) {
    const panelEl = introPanelRef.current;
    const countdownEl = introCountdownRef.current;
    const panelOpacity = Math.min(1, panelAlpha / 0.94);
    if (panelEl && !intro.panelExiting) {
      if (panelAlpha > 0.01) {
        panelEl.style.display = "block";
        panelEl.style.left = `${panelBounds.x}px`;
        panelEl.style.top = `${panelBounds.y}px`;
        panelEl.style.width = `${panelBounds.w}px`;
        panelEl.style.height = `${panelBounds.h}px`;
        panelEl.style.opacity = String(panelOpacity);
      } else {
        panelEl.style.display = "none";
      }
    }
    if (countdownEl) {
      let showCountdown = false;
      for (let d = 0; d < 3; d++) {
        const op = introCountdownDotOpacity(d, phase, elapsedIntro, intro.reducedMotion);
        const dot = countdownEl.children[d];
        if (dot) dot.style.opacity = String(op);
        if (op > 0.13) showCountdown = true;
      }
      if (showCountdown && panelAlpha > 0.01) {
        countdownEl.style.display = "flex";
        countdownEl.style.left = `${panelBounds.x + panelBounds.w / 2}px`;
        countdownEl.style.top = `${panelBounds.y + panelBounds.h - 14}px`;
        countdownEl.style.transform = "translateX(-50%)";
      } else {
        countdownEl.style.display = "none";
      }
    }
  }

  function drawIntroLandedNodesOnly(ctx) {
    const intro = newStancesIntroRef.current;
    if (!intro.landedIds.size) return;
    const nodes = nodesRef.current;
    const view = viewRef.current;
    if (!nodes?.length || !view) return;
    const { scale, tx, ty } = view;
    const labels = labelsRef.current;
    const radius = (side) => Math.min(14, side * 0.22);

    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);

    for (const n of nodes) {
      const xid = String(n.x_user_id ?? "").trim();
      if (!xid || !intro.landedIds.has(xid)) continue;
      const drawHalf = n.side / 2;
      const drawX = n.x - drawHalf;
      const drawY = n.y - drawHalf;
      const drawSide = n.side;
      const r = radius(drawSide);
      const stance = getNodeStance(n, labels);
      const aura = stanceColor(stance, activeProposalRef.current);
      const baseFill =
        aura && n.tweetCount > 0
          ? aura.replace(/[\d.]+\)$/, "0.16)")
          : n.tweetCount > 0
            ? "rgba(40,45,55,0.16)"
            : "rgba(70,75,85,0.16)";
      const baseStroke = aura ? aura.replace(/[\d.]+\)$/, "0.72)") : "rgba(120,130,150,0.72)";
      const img = drawableAvatar(resolveDrawAvatarUrl(n));
      if (img?.complete && img.naturalWidth > 0) {
        ctx.save();
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(drawX, drawY, drawSide, drawSide, r);
        } else {
          ctx.rect(drawX, drawY, drawSide, drawSide);
        }
        ctx.clip();
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, drawX, drawY, drawSide, drawSide);
        ctx.restore();
      } else {
        ctx.fillStyle = baseFill;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(drawX, drawY, drawSide, drawSide, r);
        } else {
          ctx.rect(drawX, drawY, drawSide, drawSide);
        }
        ctx.fill();
      }
      ctx.strokeStyle = baseStroke;
      ctx.lineWidth = 1 / scale;
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(drawX, drawY, drawSide, drawSide, r);
      } else {
        ctx.rect(drawX, drawY, drawSide, drawSide);
      }
      ctx.stroke();
      // No badge on transient intro avatars: they bypass collision placement.
    }
    ctx.restore();
  }

  function draw() {
    drawRef.current = draw;
    const dragFrameStart = cameraInteractingRef.current ? performance.now() : 0;
    if (isPerfDebugEnabled()) perfInc("drawCalls");

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = resolveCanvasDpr(window.devicePixelRatio || 1);
    // Live wrapper rect is authoritative — never let a stale window fallback
    // leave the bitmap/CSS larger than the mounted graph wrap.
    const live = sizeFromContainerRect(canvas.parentElement?.getBoundingClientRect());
    const cw = Math.max(1, live?.w ?? w);
    const ch = Math.max(1, live?.h ?? h);
    // Keep React size in sync when RO/window events miss a layout change.
    if (live && (live.w !== w || live.h !== h)) applyMeasuredRef.current?.(live);

    // Size every full-wrapper canvas before paint/early-return so overlay/intro
    // never keeps the default 300×150 backing store stretched to the viewport.
    const mainSized = syncWrapperCanvas(canvas, cw, ch, dpr);
    if (mainSized.changed) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      invalidatePanLayer();
    }
    const introCanvas = introCanvasRef.current;
    if (introCanvas) syncWrapperCanvas(introCanvas, cw, ch, dpr);

    // Suppress intermediate paints while the layout is settling off the main
    // thread. This prevents avatar `load` events and simulation ticks from
    // showing nodes mid-flight; we paint exactly once when settling completes.
    // Avatar loads still schedule draws that no-op here, then paint progressively
    // after settle without waiting for the full image set.
    // Filter transitions keep drawing enabled so exits remain visible mid-settle.
    // Only the active question's own laid-out scene may paint. Until its roster
    // is rebuilt (async load, remount after the loading screen), show an empty
    // frame rather than the previous question's avatars under the new header.
    if (!sceneOwnedByActiveQuestion()) {
      clearCanvasBitmap(ctx, canvas);
      return;
    }

    const ftDraw = filterTransitionRef.current;
    const rtw = relayoutTweenRef.current;
    const relayoutHold = rtw.phase === "hold" && Boolean(rtw.from);
    const relayoutTweening = rtw.phase === "tween" && Boolean(rtw.nodeFrom);
    const relayoutMotion = relayoutHold || relayoutTweening;
    const relayoutEase = relayoutTweening
      ? rtw.t < 0.5
        ? 4 * rtw.t * rtw.t * rtw.t
        : 1 - Math.pow(-2 * rtw.t + 2, 3) / 2
      : 0;
    if (layoutSettlingRef.current && !ftDraw.allowDrawDuringSettle && !ftDraw.active && !relayoutHold) return;
    // The held rotation frame is static: paint it once per canvas size and let
    // the layout computation have every other frame.
    if (relayoutHold) {
      const holdKey = `${cw}x${ch}@${dpr}`;
      if (rtw.holdPaintedKey === holdKey) return;
      rtw.holdPaintedKey = holdKey;
    }

    const introEarly = newStancesIntroRef.current;
    const snap = introGraphSnapshotRef.current;
    const useFrozenIntroGraph =
      introEarly.active && introEarly.graphFrozen && snap.active && snap.canvas;

    if (useFrozenIntroGraph) {
      clearCanvasBitmap(ctx, canvas);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.drawImage(snap.canvas, 0, 0, cw, ch);
      drawIntroLandedNodesOnly(ctx);
      drawNewStancesOverlay(cw, ch, dpr);
      return;
    }

    // Fast pan/pinch path: blit a screen-space content snapshot with the pan
    // delta. No node/halo recompute or decorative background dots.
    const panLayer = panLayerRef.current;
    const camUser = camRef.current;
    if (
      cameraInteractingRef.current &&
      panLayer.valid &&
      !suppressStarfieldRef.current &&
      panLayer.dpr === dpr &&
      panLayer.cw === cw &&
      panLayer.ch === ch &&
      panLayer.scaleMul === camUser.scaleMul
    ) {
      clearCanvasBitmap(ctx, canvas);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const dx = camUser.panX - panLayer.panX;
      const dy = camUser.panY - panLayer.panY;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(panLayer.canvas, dx * dpr, dy * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Keep viewRef in sync for hit-testing after drag ends.
      const fit = fitRef.current;
      viewRef.current = {
        scale: fit.scale * camUser.scaleMul,
        tx: fit.tx + camUser.panX,
        ty: fit.ty + camUser.panY,
      };
      if (isPerfDebugEnabled()) {
        perfInc("fastPanDrawCalls");
        if (dragFrameStart) perfRecordDragFrame(performance.now() - dragFrameStart);
      }
      return;
    }

    // Full-bitmap clear in device pixels (identity transform). Avoids Chrome
    // HiDPI trails when the ambient transform is identity or a leftover world
    // scale — CSS-pixel clearRect would only wipe a fraction of the canvas.
    clearCanvasBitmap(ctx, canvas);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!suppressStarfieldRef.current && isPerfDebugEnabled()) {
      perfSetMs("firstBackgroundPaintMs", perfNowSinceNav());
    }
    if (isPerfDebugEnabled()) perfInc("fullDrawCalls");

    const nodes = nodesRef.current || [];
    const qset = filteredHandlesSet;
    const pb = historyPlaybackRef.current;
    const playbackActive = Boolean(pb.active);
    const intro = newStancesIntroRef.current;
    const introActive = Boolean(intro.active);

    if (nodes.length === 0 && !filterTransitionRef.current.exiting.length) return;

    const introShowsWorldNode = (n) => {
      if (!introActive) return true;
      const xid = String(n.x_user_id ?? "").trim();
      const nh = normalizeHandle(n.handle);
      if (xid && isIntroNodeHidden(xid, intro.hiddenIds, intro.landedIds)) return false;
      if (nh && intro.hiddenHandles.has(nh) && !intro.landedHandles.has(nh)) return false;
      return true;
    };

    const contributesToPlaybackFit = (n) => {
      if (!playbackActive) return true;
      if (!n.hasUserStanceChange) return true;
      const h = normalizeHandle(n.handle);
      return pb.played.has(h);
    };

    const playbackShowsWorldNode = (n) => {
      if (!playbackActive) return true;
      if (!n.hasUserStanceChange) return true;
      const h = normalizeHandle(n.handle);
      if (pb.played.has(h)) return true;
      const cur = pb.currentHandle ? normalizeHandle(pb.currentHandle) : "";
      if (cur === h && (pb.phase === "hold" || pb.phase === "move")) return false;
      return false;
    };

    // Includes outgoing (shrinking) layers after a switch or deselect.
    const selectionFxActive =
      selectionFxRef.current.handle != null || Boolean(selectionFxRef.current.tr?.active);
    const ftEarly = filterTransitionRef.current;
    const filterMotionActive = Boolean(
      ftEarly.active || ftEarly.exiting.length || ftEarly.entering.size
    );
    // Freeze fit during selection FX, camera drag, and filter enter/exit so
    // translucent stance backgrounds do not reproject every frame mid-flight.
    const reuseFit =
      (selectionFxActive ||
        cameraInteractingRef.current ||
        suppressStarfieldRef.current ||
        filterMotionActive ||
        relayoutTweening) &&
      frozenFitRef.current &&
      frozenFitRef.current.cw === cw && frozenFitRef.current.ch === ch;

    let fitScale;
    let fitTx;
    let fitTy;
    if (reuseFit) {
      ({ scale: fitScale, tx: fitTx, ty: fitTy } = frozenFitRef.current);
    } else {
      const maxDrawScale = 2;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      const fitNodes = nodes;
      for (const n of fitNodes) {
        if (playbackActive && !contributesToPlaybackFit(n)) continue;
        const half = (n.side * maxDrawScale) / 2;
        const x0 = n.x - half, y0 = n.y - half, x1 = n.x + half, y1 = n.y + half;
        if (x0 < minX) minX = x0;
        if (y0 < minY) minY = y0;
        if (x1 > maxX) maxX = x1;
        if (y1 > maxY) maxY = y1;
      }
      for (const item of filterTransitionRef.current.exiting) {
        const half = (item.side * maxDrawScale) / 2;
        const x0 = item.x - half, y0 = item.y - half, x1 = item.x + half, y1 = item.y + half;
        if (x0 < minX) minX = x0;
        if (y0 < minY) minY = y0;
        if (x1 > maxX) maxX = x1;
        if (y1 > maxY) maxY = y1;
      }
      if (!Number.isFinite(minX)) {
        minX = 0;
        minY = 0;
        maxX = w;
        maxY = h;
      }

      const blobW = Math.max(1, maxX - minX);
      const blobH = Math.max(1, maxY - minY);
      // Fill the canvas below fixed card clearance, leaving a small footer margin;
      // this area never changes when an avatar/card/explanation is selected.
      // Stacked portrait layout: the canvas already starts below the header, so
      // only keep room for the selected user card, and clear the bottom bar (the
      // disclaimer sits behind an info button on phones).
      const cloudViewport = layoutTransposed || equalGridStacked
        ? phonePortraitFitViewport(ch)
        : cloudFitViewport(ch, cw);
      const pad = 28;
      let nextFitScale = Math.min((cw - pad * 2) / blobW, (cloudViewport.height - pad * 2) / blobH) * 0.96;
      let maxNodeSide = 1;
      let visibleFitCount = 0;
      for (const n of fitNodes) {
        if (playbackActive && !contributesToPlaybackFit(n)) continue;
        visibleFitCount += 1;
        if (n.side > maxNodeSide) maxNodeSide = n.side;
      }
      const userScaleMul = Number(camRef.current?.scaleMul);
      nextFitScale = applySparseFitCap({
        fitScale: nextFitScale,
        maxNodeSide,
        visibleNodeCount: visibleFitCount,
        viewportWidth: cw,
        viewportHeight: ch,
        userScaleMul: Number.isFinite(userScaleMul) && userScaleMul > 0 ? userScaleMul : 1,
      });
      fitScale = nextFitScale;
      ({ fitTx, fitTy } = fitTranslationForBounds({
        minX,
        minY,
        maxX,
        maxY,
        cw,
        ch: cloudViewport.height,
        fitScale,
      }));
      fitTy += cloudViewport.top;
      // Phones: a width-limited cloud sits just below the card reserve rather
      // than centred in a tall empty area (scale and layout unchanged).
      fitTy = narrowFitTy({
        minY,
        maxY,
        fitScale,
        centeredTy: fitTy,
        viewportTop: cloudViewport.top,
        viewportHeight: cloudViewport.height,
        width: cw,
        pad,
      });
      frozenFitRef.current = { scale: fitScale, tx: fitTx, ty: fitTy, cw, ch };
    }

    fitRef.current = { scale: fitScale, tx: fitTx, ty: fitTy };

    const user = camRef.current;
    // Rotation hold: avatars paint at their old screen boxes, so world = screen.
    const scale = relayoutHold ? 1 : fitScale * user.scaleMul;
    const tx = relayoutHold ? 0 : fitTx + user.panX;
    const ty = relayoutHold ? 0 : fitTy + user.panY;

    if (!relayoutHold) viewRef.current = { scale, tx, ty };
    // beginRelayoutTween only needs the final fit; its first tween frame paints
    // in the same task, so skip the (expensive, full-glow) paint here.
    if (fitOnlyDrawRef.current) return;

    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);

    // Ambient cluster halos — world-space pass before avatars.
    // During filter enter/exit, freeze halo geometry so translucent backgrounds
    // stay in stable positions while avatars fly (avoids Chrome ring trails).
    if (showClusterHalo && !relayoutMotion) {
      const resolveClusterStance = (n) => getNodeStance(n, labels);
      if (clusterHaloResumeSnapRef.current) {
        clusterHaloSmoothRef.current = snapClusterHaloState(nodes, resolveClusterStance);
        clusterHaloResumeSnapRef.current = false;
      }
      if (filterMotionActive && !ftEarly.haloFrozen) {
        const retained = nodes.filter((n) => !ftEarly.entering.has(nodeStableKey(n)));
        clusterHaloSmoothRef.current = snapClusterHaloState(
          retained.length ? retained : nodes,
          resolveClusterStance
        );
        ftEarly.haloFrozen = true;
      }
      const breathEpoch = clusterHaloBreathEpochRef.current;
      const haloNowMs = breathEpoch != null ? breathEpoch : performance.now();
      if (breathEpoch != null) clusterHaloBreathEpochRef.current = null;
      clusterHaloSmoothRef.current = drawClusterHalos(
        ctx,
        nodes,
        resolveClusterStance,
        haloNowMs,
        clusterHaloCacheRef.current,
        clusterHaloSmoothRef.current,
        filterMotionActive ? { freeze: true } : undefined
      );
    } else if (showClusterHalo && relayoutMotion) {
      // Rotation: the halo never glides. While the new layout computes it stays
      // with the held arrangement; the moment the motion starts it snaps to each
      // cluster's final spot and the avatars fly into it.
      const proxies = [];
      for (const n of nodes) {
        if (relayoutHold) {
          const f = rtw.from.get(nodeStableKey(n));
          if (f) proxies.push({ x: f.sx, y: f.sy, side: f.sidePx, src: n });
        } else {
          proxies.push({ x: n.x, y: n.y, side: n.side, src: n });
        }
      }
      const resolveProxyStance = (p) => getNodeStance(p.src, labels);
      const snapped = snapClusterHaloState(proxies, resolveProxyStance);
      if (!rtw.haloSpriteRadius) {
        rtw.haloSpriteRadius = {};
        for (const [st, g] of Object.entries(snapped)) rtw.haloSpriteRadius[st] = g.radius;
      }
      drawClusterHalos(ctx, proxies, resolveProxyStance, performance.now(), clusterHaloCacheRef.current, snapped, {
        freeze: true,
        spriteRadius: rtw.haloSpriteRadius,
      });
      // When normal drawing resumes, snap halos to the final layout (no glide).
      clusterHaloResumeSnapRef.current = true;
    }

    ctx.restore();

    // Legacy stance anchor zones (production default when cluster halos are off).
    if (!showClusterHalo && (!relayoutMotion || rtw.zoneFrom)) {
      const r = regionRef.current;
      const againstCx = r?.stanceCenterX?.[STANCE.AGAINST] ?? (w * 0.33);
      const neutralCx = r?.stanceCenterX?.[STANCE.NEUTRAL] ?? (w * 0.5);
      const approveCx = r?.stanceCenterX?.[STANCE.APPROVE] ?? (w * 0.67);
      const zoneCyWorld = h / 2;
      const againstX = againstCx * scale + tx;
      const neutralX = neutralCx * scale + tx;
      const approveX = approveCx * scale + tx;
      const zoneY = zoneCyWorld * scale + ty;
      // Stacked portrait layout: zones share x and sit at each band's centre y.
      const zoneYFor = (key) =>
        r?.transposed && Number.isFinite(r.stanceCenterY?.[key])
          ? r.stanceCenterY[key] * scale + ty
          : zoneY;
      const baseRadius = Math.min(cw, ch) * (isFirefoxBrowser ? 0.28 : 0.31);
      const zoneRadius = Math.max(120, Math.min(420, baseRadius));
      const getZone = (key, rgb, alpha) => {
        const cacheKey = `${key}|${Math.round(zoneRadius)}|${alpha}|${glowProfile.id}`;
        const cache = stanceZoneCacheRef.current;
        if (cache.has(cacheKey)) return cache.get(cacheKey);
        const sprite = createStanceZoneSprite(rgb, zoneRadius, alpha);
        if (cache.size > 24) cache.clear();
        cache.set(cacheKey, sprite);
        return sprite;
      };
      const zoneAlphaMul = glowProfile.zoneAlphaMultiplier;
      const redZone = getZone("red", [220, 38, 38], (isFirefoxBrowser ? 0.055 : 0.07) * zoneAlphaMul);
      const neutralZone = getZone("neutral", [156, 163, 175], (isFirefoxBrowser ? 0.032 : 0.042) * zoneAlphaMul);
      const greenZone = getZone("green", [34, 197, 94], (isFirefoxBrowser ? 0.055 : 0.07) * zoneAlphaMul);
      const drawZone = (sprite, cx, cy) => {
        const rad = sprite.width / 2;
        ctx.drawImage(sprite, cx - rad, cy - rad);
      };
      // Rotation: glide each zone from its cluster's old on-screen centre to its
      // new one in step with the avatars (hold = still at the old centre).
      const zoneAt = (key, x, y) => {
        const from = relayoutMotion ? rtw.zoneFrom?.[key] : null;
        if (!from) return [x, y];
        if (relayoutHold) return [from.x, from.y];
        return [x, y]; // snap to the final spot with the motion's first frame
      };
      drawZone(redZone, ...zoneAt(STANCE.AGAINST, againstX, zoneYFor(STANCE.AGAINST)));
      drawZone(neutralZone, ...zoneAt(STANCE.NEUTRAL, neutralX, zoneYFor(STANCE.NEUTRAL)));
      drawZone(greenZone, ...zoneAt(STANCE.APPROVE, approveX, zoneYFor(STANCE.APPROVE)));
    }

    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);

    const radius = (side) => Math.min(14, side * 0.22);
    const ft = filterTransitionRef.current;
    // filterMotionActive already computed above for fit/halo freezing.
    const glowQuality =
      ft.simplifyGlow && filterMotionActive
        ? Math.min(glowProfile.quality, isFirefoxBrowser ? 0.4 : 0.55)
        : glowProfile.quality;
    const nonEmphasizedGlowPasses =
      ft.simplifyGlow && filterMotionActive ? 1 : glowProfile.nonEmphasizedPasses;
    const sparseNodeCount = Array.isArray(nodes) ? nodes.length : 0;
    const sparseGlowMul = sparseGlowFootprintMultiplier(sparseNodeCount);
    const getGlow = (aura, drawSide, emphasize) => {
      const bucketSide = Math.max(6, Math.round(drawSide));
      const key = `${aura}|${bucketSide}|${emphasize ? "1" : "0"}|${glowProfile.id}|${glowQuality}|g${sparseGlowMul}`;
      const cacheKey = `${GLOW_CACHE_VERSION}|${key}`;
      const cache = glowCacheRef.current;
      if (cache.has(cacheKey)) return cache.get(cacheKey);
      const sprite = createGlowSprite(aura, bucketSide, emphasize, glowQuality, {
        blurMultiplier: (glowProfile.blurMultiplier || 1) * sparseGlowMul,
        opacityMultiplier: glowProfile.opacityMultiplier,
        padMultiplier: sparseGlowMul,
      });
      if (cache.size > 420) cache.clear();
      cache.set(cacheKey, sprite);
      return sprite;
    };
    const drawNode = (n, scaleFactor, emphasize = false, motionOverride = null) => {
      const shouldDim =
        !playbackActive &&
        dimOthersEnabled &&
        Boolean(curSelected) &&
        n.handle !== curSelected;
      ctx.save();
      if (shouldDim) {
        ctx.globalAlpha *= 0.6;
      }
      let nodeX = n.x;
      let nodeY = n.y;
      let motionScale = 1;
      let motionOpacity = 1;
      if (motionOverride) {
        nodeX = motionOverride.x;
        nodeY = motionOverride.y;
        motionScale = motionOverride.scale ?? 1;
        motionOpacity = motionOverride.opacity ?? 1;
      } else if (relayoutHold) {
        const f = rtw.from.get(nodeStableKey(n));
        if (!f) {
          ctx.restore();
          return;
        }
        nodeX = f.sx;
        nodeY = f.sy;
        motionScale = f.sidePx / Math.max(0.001, n.side || 1);
      } else if (relayoutTweening) {
        const f = rtw.nodeFrom.get(n);
        if (f) {
          nodeX = f.x + (n.x - f.x) * relayoutEase;
          nodeY = f.y + (n.y - f.y) * relayoutEase;
          motionScale = f.s + (1 - f.s) * relayoutEase;
        }
      } else if (filterMotionActive) {
        const key = nodeStableKey(n);
        const ent = ft.entering.get(key);
        if (ent) {
          if (ft.entersStartedAt <= 0) {
            ctx.restore();
            return;
          }
          if (ent.opacity <= 0.01 && ent.progress < 0.01) {
            ctx.restore();
            return;
          }
          nodeX = ent.x;
          nodeY = ent.y;
          motionScale = ent.scale ?? 1;
          motionOpacity = ent.opacity ?? 1;
        }
      }
      if (motionOpacity < 1) ctx.globalAlpha *= Math.max(0, motionOpacity);
      const drawScale = scaleFactor * motionScale;
      const drawHalf = (n.side * drawScale) / 2;
      const drawX = nodeX - drawHalf;
      const drawY = nodeY - drawHalf;
      const drawSide = n.side * drawScale;
      const r = radius(drawSide);
      const isSelected = curSelected && n.handle === curSelected;
      const isHovered = curHover && n.handle === curHover.handle;
      const isInSearch = qset ? qset.has(n.handle) : true;
      const alpha = playbackActive || isInSearch ? 1 : 0.12;
      const stance = getNodeStance(n, labels);
      const aura = stanceColor(stance, activeProposalRef.current);
      const baseFill =
        aura && n.tweetCount > 0
          ? aura.replace(/[\d.]+\)$/, `${0.16 * alpha})`)
          : n.tweetCount > 0
            ? "rgba(40,45,55," + alpha + ")"
            : "rgba(70,75,85," + alpha + ")";
      const baseStroke = aura
        ? aura.replace(/[\d.]+\)$/, `${0.72 * alpha})`)
        : "rgba(120,130,150," + alpha + ")";
      // Rotation motion: the glow travels with its avatar. Use the cached sprite
      // for the avatar's final size and scale the draw (sizes change every frame;
      // a sprite per size would rebuild blurred canvases and stutter).
      if (aura && relayoutMotion) {
        const baseSide = n.side * scaleFactor;
        const glow = getGlow(aura, baseSide, emphasize);
        if (glow && glow.canvas) {
          const k = motionScale;
          const cx = nodeX;
          const cy = nodeY;
          const gw = glow.canvas.width * k;
          const gh = glow.canvas.height * k;
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.drawImage(glow.canvas, cx - gw / 2, cy - gh / 2, gw, gh);
          ctx.restore();
        }
      } else if (aura && !(ft.simplifyGlow && filterMotionActive && !emphasize)) {
        const hasBreathingHalo =
          useBreathingHalo &&
          breathingHaloHandlesRef.current.has(normalizeHandle(n.handle));
        if (!hasBreathingHalo) {
          const glow = getGlow(aura, drawSide, emphasize);
          if (glow && glow.canvas) {
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            ctx.globalAlpha = emphasize ? 1 : 1;
            ctx.drawImage(glow.canvas, drawX - glow.pad, drawY - glow.pad);
            if (!emphasize) {
              // Multi-pass only on non-Firefox profile.
              for (let p = 1; p < nonEmphasizedGlowPasses; p++) {
                ctx.drawImage(glow.canvas, drawX - glow.pad, drawY - glow.pad);
              }
            }
            ctx.restore();
          }
        }
      }

      const img = drawableAvatar(resolveDrawAvatarUrl(n));
      if (img && img.complete && img.naturalWidth > 0) {
        if (isPerfDebugEnabled()) {
          perfSetMs("firstAvatarPaintMs", perfNowSinceNav());
        }
        ctx.save();
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(drawX, drawY, drawSide, drawSide, r);
        } else {
          ctx.rect(drawX, drawY, drawSide, drawSide);
        }
        ctx.clip();
        // Preserve photo detail when a large source is reduced to an avatar.
        // Keep this inside the avatar save/restore: glows and layers are unchanged.
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, drawX, drawY, drawSide, drawSide);
        ctx.restore();
      } else {
        ctx.fillStyle = baseFill;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(drawX, drawY, drawSide, drawSide, r);
        } else {
          ctx.rect(drawX, drawY, drawSide, drawSide);
        }
        ctx.fill();
      }
      ctx.strokeStyle = baseStroke;
      ctx.lineWidth = (isSelected ? 3 : isHovered ? 2 : 1) / scale;
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(drawX, drawY, drawSide, drawSide, r);
      } else {
        ctx.rect(drawX, drawY, drawSide, drawSide);
      }
      ctx.stroke();
      ctx.restore();
      // Badges are placed and painted after every avatar, in screen space, so a
      // badge can be rejected when it would touch any neighbour's current extent.
      const handleKey = normalizeHandle(n.handle);
      frameAvatars.push({
        key: handleKey,
        node: motionOverride ? null : n,
        x: drawX * scale + tx,
        y: drawY * scale + ty,
        side: drawSide * scale,
        eligible: !motionOverride && Boolean(resolveDrawExplanation(n)),
        priority: isSelected ? 3e6 : handleKey === kbFocusHandleRef.current ? 2e6 : isHovered ? 1e6 : drawSide,
        alpha: alpha * (shouldDim ? 0.6 : 1) * Math.max(0, motionOpacity),
      });
    };
    const frameAvatars = [];

    const curHover = hoverRef.current;
    const curSelected = selectedHandleRef.current;

    if (useBreathingHalo && !relayoutMotion && breathingHaloHandlesRef.current.size > 0) {
      const breathingReducedMotion = readReducedMotionPreference();
      const breathNowMs = performance.now();
      for (const n of nodes) {
        const handleKey = normalizeHandle(n.handle);
        if (!breathingHaloHandlesRef.current.has(handleKey)) continue;
        if (!playbackShowsWorldNode(n)) continue;
        if (!introShowsWorldNode(n)) continue;
        const stance = getNodeStance(n, labels);
        const aura = stanceColor(stance, activeProposalRef.current);
        if (!aura) continue;
        const glow = getGlow(aura, n.side, false);
        if (!glow?.canvas) continue;
        const breathAlpha = breathingHaloAlpha(
          breathNowMs,
          breathingHaloPhaseOffsetMs(n.handle),
          breathingReducedMotion
        );
        const drawHalf = n.side / 2;
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = breathAlpha;
        ctx.drawImage(glow.canvas, n.x - drawHalf - glow.pad, n.y - drawHalf - glow.pad);
        for (let p = 1; p < nonEmphasizedGlowPasses; p++) {
          ctx.drawImage(glow.canvas, n.x - drawHalf - glow.pad, n.y - drawHalf - glow.pad);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
        ctx.restore();
      }
    }

    const base = [], hovered = [], selected = [];
    const hoverScale = 1.14;
    const selectedScaleBase = isFirefoxBrowser ? 1.72 : 2;
    const selectedPulseScale =
      pulseSelectedEnabled && curSelected
        ? 1 + Math.sin(performance.now() * 0.005) * 0.06
        : 1;
    const selectedScale = selectedScaleBase * selectedPulseScale;
    const cullMargin = 28;
    const isVisible = (n, scaleFactor) => {
      if (relayoutMotion) return true;
      const halfPx = (n.side * scaleFactor * scale) / 2;
      const sx = n.x * scale + tx;
      const sy = n.y * scale + ty;
      return (
        sx + halfPx >= -cullMargin &&
        sx - halfPx <= cw + cullMargin &&
        sy + halfPx >= -cullMargin &&
        sy - halfPx <= ch + cullMargin
      );
    };
    const selFx = selectionFxRef.current;
    const adminSelFxOn = selFx.handle != null;
    // Previously selected avatars still shrinking back after a switch/deselect.
    const shrinkingScale = new Map(
      (selFx.tr ? selFx.tr.shrinkingNodes() : []).map(({ node, scale }) => [node, scale])
    );
    const shrinking = [];
    for (const n of nodes) {
      if (!playbackShowsWorldNode(n)) continue;
      if (!introShowsWorldNode(n)) continue;
      if (curSelected && n.handle === curSelected) {
        // Selected node always draws (it may be enlarged well past the cull box).
        selected.push(n);
      } else if (shrinkingScale.has(n)) {
        // Drawn above neighbours at its current (shrinking) size; always drawn.
        shrinking.push(n);
      } else if (curHover && n.handle === curHover.handle) {
        if (isVisible(n, hoverScale)) hovered.push(n);
      } else if (isVisible(n, 1)) {
        base.push(n);
      }
    }
    for (const n of base) drawNode(n, 1, false);
    for (const n of hovered) drawNode(n, hoverScale, true);
    for (const n of shrinking) {
      const sc = shrinkingScale.get(n) || 1;
      drawNode(n, curHover && n.handle === curHover.handle ? Math.max(sc, hoverScale) : sc, false);
    }
    for (const n of selected) {
      const useFx = adminSelFxOn && normalizeHandle(n.handle) === normalizeHandle(selFx.handle);
      drawNode(n, useFx ? selFx.scale : selectedScale, true);
    }

    // Temporary exit layer: filtered-out avatars fade/drift here, then drop out.
    if (ft.exiting.length) {
      for (const item of ft.exiting) {
        if (item.opacity <= 0.01) continue;
        drawNode(
          {
            handle: item.handle,
            x_user_id: item.x_user_id,
            side: item.side,
            half: item.half,
            avatarUrl: item.avatarUrl,
            tweetCount: item.tweetCount,
            seedStance: item.seedStance,
            followers: item.followers,
            bio: item.bio,
            accountCreatedAt: item.accountCreatedAt,
            x: item.x,
            y: item.y,
          },
          1,
          false,
          { x: item.x, y: item.y, scale: item.scale, opacity: item.opacity }
        );
      }
    }

    ctx.restore();

    {
      // Explanation badges + keyboard focus ring, in screen px.
      const placed = placeExplanationBadges(frameAvatars);
      const hits = [];
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const a of frameAvatars) {
        const c = placed.get(a.key);
        if (!c || !a.node) continue;
        ctx.globalAlpha = a.alpha;
        paintExplanationBadge(ctx, c);
        if (a.alpha > 0.5) hits.push({ node: a.node, circle: c });
      }
      badgeHitsRef.current = hits;
      const focusKey = kbFocusHandleRef.current;
      if (focusKey) {
        const f = frameAvatars.find((a) => a.key === focusKey && a.node);
        const onScreen = Boolean(f) && f.x < cw && f.y < ch && f.x + f.side > 0 && f.y + f.side > 0;
        const hint = kbHintRef.current;
        if (hint && hint.dataset.offscreen !== (onScreen ? "0" : "1")) hint.dataset.offscreen = onScreen ? "0" : "1";
        if (f) {
          const pad = 4;
          ctx.globalAlpha = 1;
          ctx.lineWidth = 4;
          ctx.strokeStyle = "rgba(2,6,23,0.95)";
          ctx.strokeRect(f.x - pad, f.y - pad, f.side + pad * 2, f.side + pad * 2);
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#facc15";
          ctx.strokeRect(f.x - pad, f.y - pad, f.side + pad * 2, f.side + pad * 2);
        }
      }
      ctx.restore();
    }

    // Coin freeze captions are paint-only, in CSS pixels. They never participate
    // in the simulation, fitting or selection displacement.
    if (activeProposalRef.current?.id === "quantum-freeze" && !introActive && !playbackActive) {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = CLOUD_LABEL_FONT;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.globalAlpha = 0.85;
      const captions = placeCloudLabels(
        frameAvatars.filter((a) => a.node).map((a) => ({
          x: a.x, y: a.y, side: a.side, stance: getNodeStance(a.node, labels),
        })),
        cw, ch, stanceShortLabels(activeProposalRef.current), (text) => ctx.measureText(text).width
      );
      for (const caption of captions) {
        ctx.fillStyle = presentationStanceColor(activeProposalRef.current, caption.stance, "header");
        ctx.fillText(caption.text, caption.x, caption.y);
      }
      ctx.restore();
    }

    if (playbackActive && pb.currentHandle && (pb.phase === "hold" || pb.phase === "move")) {
      const nowOv = performance.now();
      const nh = normalizeHandle(pb.currentHandle);
      const nin = nodes.find((nn) => normalizeHandle(nn.handle) === nh);
      if (nin) {
        const stanceOv = getNodeStance(nin, labels);
        const auraOv = stanceColor(stanceOv, activeProposalRef.current);
        const finalCx = nin.x * scale + tx;
        const finalCy = nin.y * scale + ty;
        const finalSide = nin.side * scale;
        const bigMult = 2.45;
        const centerCx = cw / 2;
        const centerCy = ch / 2;
        const bigSide = Math.max(finalSide * bigMult, Math.min(cw, ch) * 0.2);
        let cx = centerCx;
        let cy = centerCy;
        let sidePx = bigSide;
        if (pb.phase === "move") {
          const tm = pb.moveMs > 0 ? clamp((nowOv - pb.phaseStart) / pb.moveMs, 0, 1) : 1;
          const e = tm < 0.5 ? 2 * tm * tm : 1 - (-2 * tm + 2) ** 2 / 2;
          cx = centerCx + (finalCx - centerCx) * e;
          cy = centerCy + (finalCy - centerCy) * e;
          sidePx = bigSide + (finalSide - bigSide) * e;
        }
        const drawX = cx - sidePx / 2;
        const drawY = cy - sidePx / 2;
        const rOv = Math.min(14, sidePx * 0.22);
        if (auraOv) {
          const glow = getGlow(auraOv, sidePx, true);
          if (glow?.canvas) {
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            ctx.drawImage(glow.canvas, drawX - glow.pad, drawY - glow.pad);
            ctx.restore();
          }
        }
        const img = drawableAvatar(resolveDrawAvatarUrl(nin));
        if (img?.complete && img.naturalWidth > 0) {
          ctx.save();
          ctx.beginPath();
          if (typeof ctx.roundRect === "function") {
            ctx.roundRect(drawX, drawY, sidePx, sidePx, rOv);
          } else {
            ctx.rect(drawX, drawY, sidePx, sidePx);
          }
          ctx.clip();
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, drawX, drawY, sidePx, sidePx);
          ctx.restore();
        } else {
          ctx.fillStyle = auraOv ? auraOv.replace(/[\d.]+\)$/, "0.22)") : "rgba(70,75,85,0.35)";
          ctx.beginPath();
          if (typeof ctx.roundRect === "function") {
            ctx.roundRect(drawX, drawY, sidePx, sidePx, rOv);
          } else {
            ctx.rect(drawX, drawY, sidePx, sidePx);
          }
          ctx.fill();
        }
        ctx.strokeStyle = auraOv ? auraOv.replace(/[\d.]+\)$/, "0.85)") : "rgba(120,130,150,0.9)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(drawX, drawY, sidePx, sidePx, rOv);
        } else {
          ctx.rect(drawX, drawY, sidePx, sidePx);
        }
        ctx.stroke();
        // No badge on the transient playback avatar (not collision-placed).
      }
    }

    drawNewStancesOverlay(cw, ch, dpr);

    if (intro.captureSnapshotPending) {
      captureGraphSnapshot(cw, ch, dpr);
      intro.captureSnapshotPending = false;
      beginFlightDomAnimations(getNewStancesStagingView());
    }

    if (introBandLiftReleasePendingRef.current) {
      introBandLiftReleasePendingRef.current = false;
      requestAnimationFrame(() => {
        // A newer intro may have started since the previous one finished; never
        // clear its heading/labels with the old intro's release.
        if (newStancesIntroRef.current.active) return;
        setNewStancesUi((prev) => (prev.bandActive ? { ...prev, bandActive: false } : prev));
      });
    }
  }

  function cancelOrientationPrecompute() {
    const pc = precomputeRef.current;
    pc.token += 1;
    if (pc.timer) clearTimeout(pc.timer);
    if (pc.idle && typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(pc.idle);
    pc.timer = 0;
    pc.idle = 0;
  }

  /**
   * After a phone layout settles, lay out the other orientation in the
   * background (idle-time slices on copies of the nodes) and store it in the
   * layout cache, so the first rotation is a cache hit and animates at once
   * instead of pausing ~1-2 s while the force layout runs. Yields whenever the
   * user is dragging, something animates, or a real layout is computing.
   */
  function schedulePrecomputeOtherOrientation(currentMode) {
    cancelOrientationPrecompute();
    if (currentMode !== "portrait" && currentMode !== "wide") return;
    const nodesNow = nodesRef.current || [];
    if (!nodesNow.length || w < 10 || h < 10) return;
    // Predict the canvas after rotating: the screen's sides swap and each
    // orientation has its own header height (rough estimates: ~57 px on its
    // side, ~115 px upright). Phone layouts are cached by orientation, not pixels,
    // and the fit rescales them, so an estimate is enough.
    // Viewport after rotating (sides swap), judged by the same thresholds as
    // PHONE_PORTRAIT_MQ / PHONE_LANDSCAPE_MQ. A narrow desktop window never
    // rotates, and its swapped size matches neither, so nothing is computed.
    const vw2 = window.innerHeight;
    const vh2 = window.innerWidth;
    const otherMode =
      vw2 <= 600 && vw2 / vh2 <= 3 / 4 ? "portrait" : vh2 <= 500 && vw2 > vh2 ? "wide" : "";
    const w2 = vw2;
    const h2 = Math.max(1, vh2 - (otherMode === "wide" ? 57 : 115));
    if (!otherMode || otherMode === currentMode) return;
    const labelsMap = labelsRef.current;
    const sig = computeLayoutSignature(nodesNow, labelsMap, w2, h2, plebsMode, equalAvatarSizeEnabled, otherMode);
    if (loadLayoutPositions(sig)) return;

    const pc = precomputeRef.current;
    const token = pc.token;
    const transposed2 = otherMode === "portrait";
    const lw = transposed2 ? h2 : w2;
    const lh = transposed2 ? w2 : h2;
    const clones = nodesNow.map((n) => ({ ...n, vx: 0, vy: 0 }));
    const { sim, regions, stanceCenterX } = buildLayoutSimulation(clones, {
      lw,
      lh,
      regionRef: { current: null },
      labelsRef: { current: labelsMap },
      plebsMode,
      useInfluenceLayout,
      isFirefox: isFirefoxBrowser,
      transposed: transposed2,
      wide: otherMode === "wide",
      regionOpts: transposed2 ? PORTRAIT_REGION_OPTS : WIDE_REGION_OPTS,
    });
    for (const c of clones) {
      if (useInfluenceLayout) {
        seedInfluenceLayoutPosition(c, stanceCenterX(c), lh);
      } else {
        c.x = stanceCenterX(c) + (Math.random() - 0.5) * 60;
        c.y = lh / 2 + (Math.random() - 0.5) * Math.min(lh * 0.5, 400);
      }
    }
    sim.alpha(1);

    const TOTAL_TICKS = 180; // same as the live layout
    let ticksDone = 0;
    const busy = () =>
      cameraInteractingRef.current ||
      layoutSettlingRef.current ||
      relayoutTweenRef.current.phase !== "idle" ||
      newStancesIntroRef.current.active ||
      document.visibilityState === "hidden";
    const schedule = () => {
      if (token !== pc.token) return;
      if (typeof window.requestIdleCallback === "function") {
        pc.idle = window.requestIdleCallback(slice, { timeout: 1000 });
      } else {
        pc.timer = setTimeout(slice, 32); // Safari: no requestIdleCallback
      }
    };
    function slice(deadline) {
      pc.idle = 0;
      pc.timer = 0;
      if (token !== pc.token) return;
      if (busy()) {
        pc.timer = setTimeout(schedule, 250);
        return;
      }
      const room = deadline && typeof deadline.timeRemaining === "function" ? deadline.timeRemaining() : 6;
      const budgetEnd = performance.now() + Math.max(4, Math.min(12, room));
      do {
        sim.tick();
        ticksDone++;
      } while (ticksDone < TOTAL_TICKS && performance.now() < budgetEnd);
      if (ticksDone < TOTAL_TICKS) {
        schedule();
        return;
      }
      sim.stop();
      if (!plebsMode) {
        normalizeIslandEdgeGaps(clones, labelsMap, Math.max(16, (regions?.gapPx || 12) * 0.85), 0.5);
      }
      if (transposed2) transposeNodePositions(clones);
      saveLayoutPositions(sig, clones);
    }
    // Let the just-finished layout (and any intro) settle first.
    pc.timer = setTimeout(schedule, 1200);
  }

  function cancelRelayoutTween() {
    const tw = relayoutTweenRef.current;
    if (tw.raf) cancelAnimationFrame(tw.raf);
    tw.raf = 0;
    tw.phase = "idle";
    tw.from = null;
    tw.nodeFrom = null;
    tw.zoneFrom = null;
  }

  /**
   * Layout settled after a rotation: freeze the new fit, convert each avatar's
   * old screen box into the new world space, and ease every avatar from there
   * to its new position and size. Returns false when no rotation is pending.
   */
  function beginRelayoutTween() {
    const tw = relayoutTweenRef.current;
    if (tw.phase !== "hold" || !tw.from) return false;
    const fromByKey = tw.from;
    tw.phase = "idle";
    tw.from = null;
    // One synchronous paint computes (and freezes) the final fit; the tween's
    // first frame overwrites it before the browser presents.
    frozenFitRef.current = null;
    fitOnlyDrawRef.current = true;
    try {
      draw();
    } finally {
      fitOnlyDrawRef.current = false;
    }
    const view = viewRef.current;
    if (!view || !Number.isFinite(view.scale) || view.scale <= 0) return true;
    const nodeFrom = new Map();
    for (const n of nodesRef.current || []) {
      const f = fromByKey.get(nodeStableKey(n));
      if (!f) continue;
      nodeFrom.set(n, {
        x: (f.sx - view.tx) / view.scale,
        y: (f.sy - view.ty) / view.scale,
        s: f.sidePx / Math.max(0.001, (n.side || 1) * view.scale),
      });
    }
    if (!nodeFrom.size) return true;
    tw.nodeFrom = nodeFrom;
    tw.haloSpriteRadius = null;
    tw.phase = "tween";
    tw.startAt = performance.now();
    tw.dur = 720;
    tw.t = 0;
    draw();
    const step = (now) => {
      if (tw.phase !== "tween") return;
      tw.t = Math.min(1, (now - tw.startAt) / tw.dur);
      if (tw.t < 1) {
        drawRef.current?.();
        tw.raf = requestAnimationFrame(step);
        return;
      }
      // Present the landed frame (t = 1, still the cheap motion paint), then do
      // the full-quality repaint (breathing halos, multi-pass glows, labels)
      // once the browser is idle so it never hitches the motion itself.
      drawRef.current?.();
      tw.raf = 0;
      tw.phase = "idle";
      tw.nodeFrom = null;
      tw.zoneFrom = null;
      const finalPaint = () => {
        if (relayoutTweenRef.current.phase !== "idle") return;
        invalidatePanLayer();
        drawRef.current?.();
      };
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(finalPaint, { timeout: 200 });
      else setTimeout(finalPaint, 30);
    };
    tw.raf = requestAnimationFrame(step);
    return true;
  }

  function historyPlaybackResolvePlayable() {
    const raw = stancePlaybackItemsRef.current;
    const nodeList = nodesRef.current || [];
    if (!raw?.length || !nodeList.length) return [];
    const out = [];
    const seen = new Set();
    for (const it of raw) {
      const h = normalizeHandle(it.handle);
      if (!h || seen.has(h)) continue;
      const n = nodeList.find((nn) => normalizeHandle(nn.handle) === h);
      if (!n || !n.hasUserStanceChange) continue;
      const stance = getNodeStance(n, labelsRef.current);
      if (!stance) continue;
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      seen.add(h);
      out.push({ handle: n.handle });
    }
    return out;
  }

  function historyPlaybackAdvance(pb, now) {
    while (pb.index < pb.sequence.length) {
      const item = pb.sequence[pb.index];
      const h = normalizeHandle(item?.handle);
      const n = nodesRef.current.find((nn) => normalizeHandle(nn.handle) === h);
      pb.index += 1;
      if (!n || !n.hasUserStanceChange) continue;
      const stance = getNodeStance(n, labelsRef.current);
      if (!stance || !Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      pb.currentHandle = n.handle;
      pb.phase = "hold";
      pb.phaseStart = now;
      return true;
    }
    return false;
  }

  function historyPlaybackTick() {
    const pb = historyPlaybackRef.current;
    if (!pb.active) return;
    const now = performance.now();
    const elapsed = now - pb.phaseStart;
    if (pb.phase === "hold") {
      if (elapsed >= pb.holdMs) {
        pb.phase = "move";
        pb.phaseStart = now;
      }
    } else if (pb.phase === "move") {
      if (elapsed >= pb.moveMs) {
        const ch = pb.currentHandle;
        if (ch) pb.played.add(normalizeHandle(ch));
        pb.phase = "gap";
        pb.phaseStart = now;
      }
    } else if (pb.phase === "gap") {
      if (elapsed >= pb.gapMs) {
        if (!historyPlaybackAdvance(pb, now)) {
          if (pb.rafId) cancelAnimationFrame(pb.rafId);
          pb.rafId = 0;
          pb.active = false;
          pb.currentHandle = null;
          pb.phase = "idle";
          pb.played = new Set();
          pb.sequence = [];
          setHistoryPlaybackHasFinishedOnce(true);
          setHistoryPlaybackPlaying(false);
          drawRef.current();
          return;
        }
      }
    }
    drawRef.current();
    pb.rafId = requestAnimationFrame(historyPlaybackTick);
  }

  function stopHistoryPlayback() {
    const pb = historyPlaybackRef.current;
    if (pb.rafId) cancelAnimationFrame(pb.rafId);
    pb.rafId = 0;
    pb.active = false;
    pb.currentHandle = null;
    pb.phase = "idle";
    pb.played = new Set();
    pb.sequence = [];
    pb.index = 0;
    setHistoryPlaybackPlaying(false);
    drawRef.current();
  }

  function applyStanceListsView(on) {
    if (on) {
      stopHistoryPlayback();
      setPlebsMode(false);
      setInfluencersMode(false);
      setManualEditMode(false);
      void setEqualAvatarSizePreference(false);
      setStanceListsViewEnabled(true);
    } else {
      setStanceListsViewEnabled(false);
    }
  }

  // Retained for optional re-enable of filter flights / stance-lists chrome / debug hooks.
  void beginFilterMembershipTransition;
  void applyStanceListsView;
  void parseDebugFilterTransitions;
  void prefersFilterReducedMotion;

  function beginHistoryPlayback() {
    cancelViewReset();
    const pb = historyPlaybackRef.current;
    if (pb.rafId) cancelAnimationFrame(pb.rafId);
    pb.rafId = 0;
    pb.active = false;
    pb.currentHandle = null;
    pb.phase = "idle";
    pb.played = new Set();
    pb.sequence = [];
    pb.index = 0;

    const sequence = historyPlaybackResolvePlayable();
    if (!sequence.length) return;

    const count = sequence.length;
    const totalBudget = 60000;
    const stepDuration = clamp(Math.round(totalBudget / count), 200, 520);
    const holdMs = clamp(Math.round(stepDuration * 0.24), 80, 120);
    const moveMs = clamp(Math.round(stepDuration * 0.62), 200, 340);
    const gapMs = Math.max(12, stepDuration - holdMs - moveMs);

    pb.active = true;
    pb.sequence = sequence;
    pb.index = 0;
    pb.holdMs = holdMs;
    pb.moveMs = moveMs;
    pb.gapMs = gapMs;
    setHistoryPlaybackPlaying(true);

    const t0 = performance.now();
    if (!historyPlaybackAdvance(pb, t0)) {
      pb.active = false;
      setHistoryPlaybackPlaying(false);
      drawRef.current();
      return;
    }
    pb.rafId = requestAnimationFrame(historyPlaybackTick);
    drawRef.current();
  }

  // Hit test squares (screen -> world using current view)
  /** The laid-out nodes belong to the question now on screen (never a previous one). */
  function sceneOwnedByActiveQuestion() {
    return Boolean(activeProposalIdRef.current) && nodesProposalRef.current === activeProposalIdRef.current;
  }

  /** Wipe the main canvas bitmap now (the shell, and so the canvas, stays mounted across switches). */
  function clearCanvasNow() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext?.("2d");
    if (canvas && ctx) clearCanvasBitmap(ctx, canvas);
  }

  function hitTest(mx, my) {
    // A previous question's nodes are never interactive under another question.
    if (!sceneOwnedByActiveQuestion()) return null;
    // A visible badge protrudes past its avatar's corner; it selects that avatar.
    // Placement guarantees it never overlaps a neighbour, so no neighbour is stolen.
    if (!cameraInteractingRef.current) {
      const hits = badgeHitsRef.current;
      for (let i = hits.length - 1; i >= 0; i--) {
        if (badgeContains(hits[i].circle, mx, my) && nodesRef.current.includes(hits[i].node)) return hits[i].node;
      }
    }
    const v = viewRef.current || { scale: 1, tx: 0, ty: 0 };
    const wx = (mx - v.tx) / v.scale;
    const wy = (my - v.ty) / v.scale;
    const nodes = nodesRef.current;
    const ft = filterTransitionRef.current;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      const key = nodeStableKey(n);
      const ent = ft.entering.get(key);
      if (ent) {
        if (ft.entersStartedAt <= 0 || !isEnterHoverable(ent.progress || 0)) continue;
        const hx = ent.x;
        const hy = ent.y;
        const half = (n.side * (ent.scale || 1)) / 2;
        if (wx >= hx - half && wx <= hx + half && wy >= hy - half && wy <= hy + half) return n;
        continue;
      }
      const x = n.x - n.half;
      const y = n.y - n.half;
      if (wx >= x && wx <= x + n.side && wy >= y && wy <= y + n.side) return n;
    }
    return null;
  }

  function cancelViewReset() {
    const vr = viewResetRef.current;
    vr.epoch += 1;
    if (vr.rafId) cancelAnimationFrame(vr.rafId);
    vr.rafId = 0;
  }

  /** Ease the camera back to the default fit (zoom 1, no pan); reduced motion jumps. */
  function resetViewToDefault() {
    cancelViewReset();
    const from = { ...camRef.current };
    const target = defaultUserCamera();
    if (isAtCamera(from, target)) return;
    const vr = viewResetRef.current;
    const epoch = vr.epoch;
    const finish = () => {
      if (vr.epoch !== epoch) return;
      vr.rafId = 0;
      camRef.current = target;
      invalidatePanLayer();
      drawRef.current?.();
    };
    if (prefersGalaxyReducedMotion) {
      finish();
      return;
    }
    hoverRef.current = null;
    forceClearHoverUi();
    const t0 = performance.now();
    const step = (now) => {
      if (vr.epoch !== epoch) return;
      const t = Math.min(1, (now - t0) / VIEW_RESET_MS);
      if (t >= 1) {
        finish();
        return;
      }
      camRef.current = { ...camRef.current, ...interpolateCamera(from, target, easeOutCubic(t)) };
      invalidatePanLayer();
      drawRef.current?.();
      vr.rafId = requestAnimationFrame(step);
    };
    vr.rafId = requestAnimationFrame(step);
  }

  /**
   * Record a click/tap on the canvas; a second one on empty background, close in
   * time and space and not part of a drag, resets the view.
   */
  function noteCanvasTap(mx, my, dragged) {
    const tap = { t: performance.now(), x: mx, y: my, background: !hitTest(mx, my), dragged: Boolean(dragged) };
    const prev = lastPointerTapRef.current;
    if (isBackgroundDoubleGesture(prev, tap)) {
      lastPointerTapRef.current = null;
      resetViewToDefault();
      return;
    }
    lastPointerTapRef.current = tap;
  }
  tapAtPointRef.current = noteCanvasTap;

  function onMouseDown(e) {
    if (e.button !== 0) return;
    cancelViewReset();
    mouseDraggedRef.current = false;
    isPanningRef.current = true;
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: camRef.current.panX,
      panY: camRef.current.panY,
    };
    refreshCanvasRect();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* pointer capture optional for mouse events */
    }
  }

  function onMouseUp() {
    isPanningRef.current = false;
    endCameraInteraction();
  }

  function onWheel(e) {
    e.preventDefault();
    cancelViewReset();
    lastPointerTapRef.current = null;
    // Zoom invalidates the pan-layer blit (scaleMul changes).
    invalidatePanLayer();
    const rect = canvasRectRef.current || e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const v = viewRef.current || { scale: 1, tx: 0, ty: 0 };
    const user = camRef.current;
    const wx = (mx - v.tx) / v.scale;
    const wy = (my - v.ty) / v.scale;
    const delta = -e.deltaY;
    const zoom = delta > 0 ? 1.08 : 1 / 1.08;
    user.scaleMul = clamp(user.scaleMul * zoom, 0.35, 6);
    const fit = fitRef.current;
    const newScale = fit.scale * user.scaleMul;
    user.panX = mx - fit.tx - wx * newScale;
    user.panY = my - fit.ty - wy * newScale;
    camRef.current = user;
    scheduleDraw();
  }

  function onMouseMove(e) {
    if (isPanningRef.current) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      if (!cameraInteractingRef.current && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
        mouseDraggedRef.current = true;
        beginCameraInteraction();
      }
      camRef.current = {
        ...camRef.current,
        panX: panStartRef.current.panX + dx,
        panY: panStartRef.current.panY + dy,
      };
      // One draw per animation frame; no React state; no hover hit-test while dragging.
      scheduleDraw();
      return;
    }
    const rect = canvasRectRef.current || e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const n = hitTest(mx, my);
    const nextHover = n
      ? {
          x: mx,
          y: my,
          handle: n.handle,
          xUserId: n.x_user_id || null,
          stance: getNodeStance(n, labelsRef.current),
          followers: n.followers,
          tweetCount: n.tweetCount,
          bio: n.bio,
          accountCreatedAt: n.accountCreatedAt,
          stanceExplanation: n.stanceExplanation || null,
        }
      : null;
    hoverRef.current = nextHover;
    if (!hoverRafScheduledRef.current) {
      hoverRafScheduledRef.current = true;
      requestAnimationFrame(() => {
        hoverRafScheduledRef.current = false;
        const nextHandle = hoverRef.current ? hoverRef.current.handle : null;
        if (hoverDrawHandleRef.current !== nextHandle) {
          hoverDrawHandleRef.current = nextHandle;
          drawRef.current();
        }
        updateHoverOverlay(hoverRef.current);
      });
    }
  }

  // Shared selection used by both desktop click and mobile tap so behavior
  // (popup open/close + manual-edit) stays identical across input types.
  function selectAtCanvasPoint(mx, my) {
    selectNode(hitTest(mx, my));
  }

  /** Same selection for mouse, touch and keyboard. */
  function selectNode(n) {
    if (!n) {
      setSelectedHandle(null);
      return;
    }
    setSelectedHandle(n.handle);
    if (manualEditMode && isPrivilegedEditor) {
      const targetHandle = normalizeHandle(n.handle);
      if (targetHandle && targetHandle === meHandleLower) {
        setManualEditError("Self-edit disabled in manual mode");
        return;
      }
      const account = accountByHandle.get(targetHandle) || null;
      const currentStance = normalizedStance(
        getStanceForHandle(labelsRef.current, targetHandle) || account?.stance || account?.position || n.seedStance || "neutral"
      );
      const base = getBase();
      const baseNoSlash = base.replace(/\/$/, "");
      const missingSrc = canonicalAvatarSrc(`${baseNoSlash}/avatars/_missing.svg?v=${AVATAR_REV}`);
      setManualEditTarget({
        proposalId: activeProposalId,
        handle: targetHandle || n.handle,
        x_user_id: String(account?.x_user_id ?? "").trim(),
        followers_count: Number(account?.followers_count ?? n.followers ?? 0) || 0,
        avatar_url: account?.avatar_url || account?.profile_image_url || "",
        avatar_path: account?.avatar_path || "",
        avatarSrc: resolveAvatarUrlForAccount(account || { ...n, handle: targetHandle }, baseNoSlash, missingSrc),
        currentStance,
      });
      setManualEditChoice(currentStance);
      setManualEditError("");
      if (!import.meta.env.PROD) {
        console.log("[manual-edit] selected", {
          handle: targetHandle || n.handle,
          x_user_id: String(account?.x_user_id ?? ""),
          currentStance,
        });
      }
    }
  }

  selectAtPointRef.current = selectAtCanvasPoint;

  function activateAvatarFromKeyboard(key) {
    if (!sceneOwnedByActiveQuestion()) return;
    const n = nodesRef.current.find((nn) => normalizeHandle(nn.handle) === key);
    if (n) selectNode(n);
  }

  function onClick(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    // Classify before selecting (selection may grow/move avatars).
    noteCanvasTap(mx, my, mouseDraggedRef.current);
    selectAtCanvasPoint(mx, my);
  }

  // Native touch listeners (attached non-passive so preventDefault stops page
  // scroll/pinch-zoom). One finger pans, two fingers pinch-zoom about the
  // midpoint — both feed the existing camRef transform. Desktop mouse/wheel
  // handlers are untouched.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const st = touchStateRef.current;
    const ZOOM_MIN = 0.35;
    const ZOOM_MAX = 6;
    const TAP_MOVE_TOLERANCE_PX = 8;

    function beginGesture(touches) {
      const rect = canvasRectRef.current || canvas.getBoundingClientRect();
      canvasRectRef.current = rect;
      if (touches.length >= 2) {
        const t0 = touches[0];
        const t1 = touches[1];
        const midX = (t0.clientX + t1.clientX) / 2 - rect.left;
        const midY = (t0.clientY + t1.clientY) / 2 - rect.top;
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1;
        const v = viewRef.current || { scale: 1, tx: 0, ty: 0 };
        st.mode = "pinch";
        st.startDist = dist;
        st.startScaleMul = camRef.current.scaleMul;
        st.midWorldX = (midX - v.tx) / v.scale;
        st.midWorldY = (midY - v.ty) / v.scale;
        // Pinch changes scaleMul — use full draws, not the pan-layer blit.
        cameraInteractApiRef.current.invalidatePanLayer();
      } else if (touches.length === 1) {
        const t = touches[0];
        st.mode = "pan";
        st.startX = t.clientX;
        st.startY = t.clientY;
        st.startPanX = camRef.current.panX;
        st.startPanY = camRef.current.panY;
      } else {
        st.mode = "none";
      }
    }

    function onTouchStart(e) {
      e.preventDefault();
      cameraInteractApiRef.current.cancelViewReset?.();
      if (e.touches.length >= 2) cameraInteractApiRef.current.clearTapHistory?.();
      st.moved = false;
      beginGesture(e.touches);
      if (e.touches.length >= 2) {
        // Pinch uses full redraws (scale changes); mark interacting to pause halo RAF.
        cameraInteractingRef.current = true;
        cameraInteractApiRef.current.invalidatePanLayer();
      }
    }

    function onTouchMove(e) {
      e.preventDefault();
      if (st.mode === "pinch" && e.touches.length >= 2) {
        const rect = canvasRectRef.current || canvas.getBoundingClientRect();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const midX = (t0.clientX + t1.clientX) / 2 - rect.left;
        const midY = (t0.clientY + t1.clientY) / 2 - rect.top;
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1;
        const fit = fitRef.current;
        const nextScaleMul = clamp(st.startScaleMul * (dist / st.startDist), ZOOM_MIN, ZOOM_MAX);
        const newScale = fit.scale * nextScaleMul;
        // Keep the world point under the initial midpoint locked to the current
        // midpoint → smooth pinch-zoom + two-finger pan in one gesture.
        camRef.current = {
          ...camRef.current,
          scaleMul: nextScaleMul,
          panX: midX - fit.tx - st.midWorldX * newScale,
          panY: midY - fit.ty - st.midWorldY * newScale,
        };
        st.moved = true;
        cameraInteractApiRef.current.invalidatePanLayer();
        cameraInteractApiRef.current.scheduleDraw();
      } else if (st.mode === "pan" && e.touches.length === 1) {
        const t = e.touches[0];
        const dx = t.clientX - st.startX;
        const dy = t.clientY - st.startY;
        if (Math.abs(dx) > TAP_MOVE_TOLERANCE_PX || Math.abs(dy) > TAP_MOVE_TOLERANCE_PX) {
          st.moved = true;
          if (!cameraInteractingRef.current) {
            cameraInteractApiRef.current.begin();
          }
        }
        // Panning preserves the current zoom level (scaleMul untouched).
        camRef.current = {
          ...camRef.current,
          panX: st.startPanX + dx,
          panY: st.startPanY + dy,
        };
        hoverRef.current = null;
        hoverDrawHandleRef.current = null;
        cameraInteractApiRef.current.scheduleDraw();
      }
    }

    function onTouchEnd(e) {
      if (st.mode === "pan" && !st.moved && e.touches.length === 0) {
        const t = e.changedTouches[0];
        if (t) {
          const rect = canvasRectRef.current || canvas.getBoundingClientRect();
          const mx = t.clientX - rect.left;
          const my = t.clientY - rect.top;
          // Classify before selecting (selection may grow/move avatars).
          if (tapAtPointRef.current) tapAtPointRef.current(mx, my, false);
          if (selectAtPointRef.current) selectAtPointRef.current(mx, my);
        }
      } else if (e.touches.length === 0) {
        // A pan or pinch is never half of a double tap.
        cameraInteractApiRef.current.clearTapHistory?.();
      }
      if (e.touches.length > 0) {
        // Fingers remain (e.g. lifting one of two) — re-init with what's left and
        // suppress a stray tap.
        beginGesture(e.touches);
        st.moved = true;
      } else {
        st.mode = "none";
        cameraInteractApiRef.current.end();
      }
    }

    canvas.addEventListener("touchstart", onTouchStart, { passive: false });
    canvas.addEventListener("touchmove", onTouchMove, { passive: false });
    canvas.addEventListener("touchend", onTouchEnd, { passive: false });
    canvas.addEventListener("touchcancel", onTouchEnd, { passive: false });
    return () => {
      canvas.removeEventListener("touchstart", onTouchStart);
      canvas.removeEventListener("touchmove", onTouchMove);
      canvas.removeEventListener("touchend", onTouchEnd);
      canvas.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [stanceListsViewEnabled, loading, err]);

  const infoPagesOverlay = infoPagePath ? (
    <InfoPages
      page={infoPagePath}
      contactEmail={contactEmail}
      sessionTtlDays={sessionTtlDays}
      backupRetentionDays={backupRetentionDays}
      onClose={closeInfoPage}
    />
  ) : null;

  const brandTitle = (
    <div className="appHeader__brand" style={styles.brandWrap}>
      <img src={`${getBase()}/favicon.svg`} width="20" height="20" alt="" aria-hidden="true" style={{ flexShrink: 0 }} />
      <div className="appHeader__brandText" style={styles.title}>Consensus Health</div>
    </div>
  );

  // Synchronous, same-commit guard: the moment the question changes, the previous
  // question's canvas bitmap, selected card and details are not rendered under the
  // new header (effects that reset them run only after paint).
  // A load error is shown only for the question it belongs to.
  const questionErr = !showOverview && err && errProposalId === activeProposalId ? err : "";
  const awaitingQuestionData = !showOverview && !questionErr && accountsProposalId !== activeProposalId;
  const retryQuestionLoad = () => {
    noteLocalRosterWrite();
    setErr("");
    setErrProposalId(null);
    setErrRequestId("");
    setLoading(true);
    setDataReloadToken((n) => n + 1);
  };

  // Full-page loading and error screens are for the very first load only. Later
  // question changes keep the shell mounted with a destination-scoped status in
  // the galaxy area (see galaxyStatus below).
  if ((loading || awaitingQuestionData) && !hasLoadedOnce) {
    return (
      <div style={styles.page}>
        <div style={styles.header}>
          {brandTitle}
          <div style={styles.sub}>Loading data…</div>
        </div>
        {infoPagesOverlay}
      </div>
    );
  }

  const loadErrorBody = (
    <>
      <div style={{ fontWeight: 700, marginBottom: 8 }}>Consensus Health is having trouble loading</div>
      <div style={{ whiteSpace: "pre-wrap", marginBottom: 10 }}>
        The community map or readiness check failed. This is usually temporary — try again in a
        moment.
      </div>
      {errRequestId ? (
        <div style={{ whiteSpace: "pre-wrap", opacity: 0.75, marginBottom: 12, fontSize: 12 }}>
          Reference: {errRequestId}
        </div>
      ) : null}
      <button type="button" className="toolbarBtn" onClick={retryQuestionLoad}>
        Retry
      </button>
    </>
  );

  if (questionErr && !hasLoadedOnce) {
    return (
      <div style={styles.page}>
        <div style={styles.header}>
          {brandTitle}
          <div style={styles.sub}>Temporarily unavailable</div>
        </div>
        <div style={styles.errBox} role="alert">
          {loadErrorBody}
        </div>
        {infoPagesOverlay}
      </div>
    );
  }

  // In-shell status for the active question only (after the first load).
  // Current question / view explanation: inline footer on desktop, info panel on
  // mobile — the same content either way.
  const footerNoteContent = (
    <>
      <div style={styles.footerNoteLine}>
        <span>
          {isFinalProposal(activeProposal)
            ? "Final positions are self-reported or curated and are now read-only."
            : activeProposal?.bipNumber == null
              ? "Answers are self-reported by authenticated accounts for this open question. Not a binding vote."
              : "Positions are self-reported by authenticated accounts for this ongoing proposal."}
        </span>
        {isFinalProposal(activeProposal) ? <CuratedStanceInfo /> : null}
      </div>
      {stanceListsViewEnabled ? (
        <div>Within each stance: avatar + @username, multi-column grid, followers (highest first).</div>
      ) : equalAvatarSizeEnabled ? (
        <div>
          Equal-size avatars packed to fill the screen; within each stance, highest followers fill
          left-to-right, then down.
        </div>
      ) : (
        <div>Size of avatars is proportional to number of followers.</div>
      )}
    </>
  );

  const galaxyStatus = showOverview ? null : questionErr ? (
    <div className="galaxyLoadState galaxyLoadState--error" style={{ ...styles.errBox, margin: 0 }} role="alert">
      {loadErrorBody}
    </div>
  ) : !galaxyTravel && (awaitingQuestionData || (loading && accounts.length === 0)) ? (
    <div className="galaxyLoadState" role="status" data-testid="galaxy-loading">
      <span className="galaxyLoadState__spinner" aria-hidden="true" />
      Loading {activeProposal?.shortName || "galaxy"}…
    </div>
  ) : null;
  const questionDataHidden = awaitingQuestionData || Boolean(questionErr);

  return (
    <div
      style={{
        ...styles.page,
        ...(showOverview
          ? {
              background:
                "radial-gradient(ellipse 85% 38% at 50% -8%, rgba(30, 41, 59, 0.35) 0%, rgba(2, 6, 23, 0.85) 42%, #000 72%)",
            }
          : adminGalaxiesEnabled && activeProposal?.visualTheme
            ? {
                background: `radial-gradient(ellipse 85% 38% at 50% -8%, ${activeProposal.visualTheme.nebulaFrom} 0%, ${activeProposal.visualTheme.nebulaTo} 42%, #000 72%)`,
              }
            : null),
      }}
      onPointerMove={
        adminGalaxiesEnabled && !showOverview && !prefersGalaxyReducedMotion
          ? (e) => {
              if (e.pointerType === "touch") return;
              if (cameraInteractingRef.current) return;
              const nx = (e.clientX / window.innerWidth - 0.5) * 2;
              const ny = (e.clientY / window.innerHeight - 0.5) * 2;
              parallaxNearRef.current = { x: -nx * 6, y: -ny * 4 };
              const root = e.currentTarget;
              if (parallaxRafRef.current) return;
              parallaxRafRef.current = requestAnimationFrame(() => {
                parallaxRafRef.current = 0;
                const { x, y } = parallaxNearRef.current;
                root.style.setProperty("--gx-par-nx", `${x.toFixed(2)}px`);
                root.style.setProperty("--gx-par-ny", `${y.toFixed(2)}px`);
              });
            }
          : undefined
      }
    >
      <div ref={headerRef} className="appHeader" style={styles.header}>
        {brandTitle}
        <div
          ref={searchWrapRef}
          className={`appHeader__search${searchOpen ? " is-open" : ""}`}
          style={styles.searchWrap}
        >
          {/* The toggle stays in place while search is open and becomes its close
              control (idea from contributor PR #3, w-s-bitcoin). */}
          <button
            ref={searchToggleRef}
            type="button"
            className="searchToggleBtn"
            onClick={() => (searchOpen ? closeSearch({ restoreFocus: true }) : setSearchOpen(true))}
            title={searchOpen ? "Close search" : "Search @handle"}
            aria-label={searchOpen ? "Close search" : "Search @handle"}
            aria-expanded={searchOpen}
          >
            {searchOpen ? (
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  d="M6 6l12 12M18 6 6 18"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="m21 21-4.3-4.3M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14Z"
                />
              </svg>
            )}
          </button>
          {searchOpen ? (
            <>
              <input
                ref={searchInputRef}
                className="appInput appHeader__searchInput"
                style={styles.search}
                placeholder="Search @handle..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setDropdownHoverHandle(null);
                }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  // Enter selects only a result in the CURRENT list: the hovered one
                  // if it is still listed, else the first. Nothing while loading.
                  const pick = pickSearchEnterResult(dropdownHoverHandle, searchDropdownResults);
                  if (!pick) return;
                  e.preventDefault();
                  setSelectedHandle(pick);
                  closeSearch({ restoreFocus: false });
                }}
                aria-label="Search @handle"
              />
              {search.trim() !== "" && searchDropdownResults.length === 0 && (
                <div style={styles.searchDropdown} className="appHeader__searchDropdown" role="status">
                  <div style={{ ...styles.searchDropdownItem, cursor: "default", opacity: 0.66 }}>
                    {awaitingQuestionData
                      ? "Loading…"
                      : `No matching @handle in ${activeProposal?.shortName || "this galaxy"}`}
                  </div>
                </div>
              )}
              {search.trim() !== "" && searchDropdownResults.length > 0 && (
                <div style={styles.searchDropdown} className="appHeader__searchDropdown">
                  {searchDropdownResults.map((handle) => (
                    <button
                      key={handle}
                      type="button"
                      style={{
                        ...styles.searchDropdownItem,
                        background: dropdownHoverHandle === handle ? "rgba(255,255,255,0.1)" : undefined,
                      }}
                      onClick={() => {
                        setSelectedHandle(handle);
                        closeSearch({ restoreFocus: false });
                      }}
                      onMouseEnter={() => setDropdownHoverHandle(handle)}
                      onMouseLeave={() => setDropdownHoverHandle(null)}
                    >
                      @{handle}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </div>
        <div className="appHeader__center" style={styles.headerCenter}>
          {showOverview ? (
            <div className="consensusOverviewHeader">
              <div className="consensusOverviewHeader__title">
                {overviewHeading(listOverviewOngoingProposals(proposalCatalog).length)}
              </div>
              <div className="consensusOverviewHeader__meta">Consensus Overview</div>
            </div>
          ) : adminGalaxiesEnabled ? (
            <Suspense fallback={<div className="galaxyHeaderNav" aria-hidden="true" />}>
              <ConsensusUniverseChrome
                slot="header"
                proposalId={activeProposalId}
                catalog={proposalCatalog}
                // Stays usable during a travel: the latest pick wins (navIntent).
                disabled={false}
                onNavigate={travelToGalaxy}
                onPrefetch={requestRosterPrefetch}
                onOverview={goToOverview}
              />
            </Suspense>
          ) : null}
          {!showOverview && selectedHandle && !questionDataHidden ? (
            <div
              className={`selectedUserCard${selectedHeaderExplanation ? " selectedUserCard--withExplanation" : ""}`}
              role="status"
              aria-live="polite"
            >
              <div className="selectedUserCard__identity">
                <img
                  src={selectedHeaderAvatarSrc}
                  alt=""
                  loading="eager"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const fallback = missingAvatarSrcUrl();
                    if (canonicalAvatarSrc(e.currentTarget.src) !== fallback) e.currentTarget.src = fallback;
                  }}
                  className="selectedUserCard__avatar"
                />
                <div className="selectedUserCard__meta">
                  <a
                    href={`https://x.com/${encodeURIComponent(selectedHandle)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="selectedUserCard__handle"
                    title="Open profile on X"
                  >
                    @{selectedHandle}
                  </a>
                  <span
                    className="selectedUserCard__stance"
                    style={{
                      color: stanceHeaderColor(selectedHeaderStance, activeProposal),
                      textTransform: activeProposal?.bipNumber == null ? "none" : undefined,
                    }}
                  >
                    {stanceLabel(activeProposal, selectedHeaderStance) || selectedHeaderStance || "unlabeled"}
                  </span>
                </div>
              </div>
              {selectedHeaderExplanation ? (
                <div className="selectedUserCard__explanation">
                  <div className="selectedUserCard__explanationLabel">Stance explanation</div>
                  {selectedHeaderExplanation.text ? (
                    <div className="selectedUserCard__explanationText">{selectedHeaderExplanation.text}</div>
                  ) : null}
                  {selectedHeaderExplanation.url ? (
                    <a
                      className="selectedUserCard__explanationLink"
                      href={selectedHeaderExplanation.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      View post on X
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="appHeader__controls" style={styles.controls}>
          <div style={styles.accountBar}>
          <div ref={adminOptionsRef} style={styles.optionsWrap}>
            <button
              type="button"
              className="toolbarBtn"
              onClick={() => setAdminOptionsOpen((v) => !v)}
              disabled={Boolean(me?.authenticated) && authBusy}
              title="Options"
              aria-haspopup="menu"
              aria-expanded={adminOptionsOpen}
            >
              Options
            </button>
            {adminOptionsOpen && (
              <div ref={optionsMenuRef} style={styles.optionsMenu}>
                {!showOverview ? (
                  <label style={styles.optionsItem}>
                    <input
                      type="checkbox"
                      checked={explanationsOnly}
                      onChange={(e) => setExplanationsOnly(e.target.checked)}
                      aria-label="With explanations"
                    />
                    <span>With explanations</span>
                    <span style={styles.optionsState}>{explanationsOnly ? "ON" : "OFF"}</span>
                  </label>
                ) : null}
                <label style={styles.optionsItem}>
                  <input
                    type="checkbox"
                    checked={equalAvatarSizeEnabled}
                    onChange={(e) => {
                      const v = e.target.checked;
                      if (v) {
                        stopHistoryPlayback();
                      }
                      setEqualAvatarSizePreference(v);
                    }}
                  />
                  <span>Equal avatar size</span>
                  <span style={styles.optionsState}>{equalAvatarSizeEnabled ? "ON" : "OFF"}</span>
                </label>
                <label style={styles.optionsItem}>
                  <input
                    type="checkbox"
                    checked={plebsMode}
                    onChange={(e) => {
                      const v = e.target.checked;
                      if (v) {
                        stopHistoryPlayback();
                        setInfluencersMode(false);
                      }
                      setPlebsMode(v);
                    }}
                  />
                  <span>Plebs (&lt;3k followers)</span>
                  <span style={styles.optionsState}>{plebsMode ? "ON" : "OFF"}</span>
                </label>
                <label style={styles.optionsItem}>
                  <input
                    type="checkbox"
                    checked={influencersMode}
                    onChange={(e) => {
                      const v = e.target.checked;
                      if (v) {
                        stopHistoryPlayback();
                        setPlebsMode(false);
                      }
                      setInfluencersMode(v);
                    }}
                  />
                  <span>Influencers (&gt;3k followers)</span>
                  <span style={styles.optionsState}>{influencersMode ? "ON" : "OFF"}</span>
                </label>
                {isStanceAnalystUser ? (
                  <>
                    <label style={styles.optionsItem}>
                      <input
                        type="checkbox"
                        checked={seedOnlyMode}
                        onChange={(e) => {
                          const v = e.target.checked;
                          if (v) {
                            stopHistoryPlayback();
                            setSelfReportedMode(false);
                          }
                          setSeedOnlyMode(v);
                        }}
                      />
                      <span>Seeded only (never self-set)</span>
                      <span style={styles.optionsState}>{seedOnlyMode ? "ON" : "OFF"}</span>
                    </label>
                    <label style={styles.optionsItem}>
                      <input
                        type="checkbox"
                        checked={selfReportedMode}
                        onChange={(e) => {
                          const v = e.target.checked;
                          if (v) {
                            stopHistoryPlayback();
                            setSeedOnlyMode(false);
                          }
                          setSelfReportedMode(v);
                        }}
                      />
                      <span>Self-set stances only</span>
                      <span style={styles.optionsState}>{selfReportedMode ? "ON" : "OFF"}</span>
                    </label>
                  </>
                ) : null}
                <label style={styles.optionsItem}>
                  <input
                    type="checkbox"
                    checked={joinDateFilterEnabled}
                    onChange={(e) => enableJoinDateFilter(e.target.checked)}
                  />
                  <span>X join date</span>
                  <span style={styles.optionsState}>{joinDateFilterEnabled ? "ON" : "OFF"}</span>
                </label>
                {joinDateFilterEnabled && joinDateMinYear != null && joinDateMaxYear != null ? (
                  <XJoinDateRangeSlider
                    boundMin={joinDateBoundMin}
                    boundMax={joinDateBoundMax}
                    minYear={joinDateMinYear}
                    maxYear={joinDateMaxYear}
                    onChange={onJoinDateRangeChange}
                    onCommit={onJoinDateRangeCommit}
                    showingCount={joinDateFilterStats.showingCount}
                    totalCount={joinDateFilterStats.totalCount}
                  />
                ) : null}
              </div>
            )}
          </div>
          {!me?.authenticated ? (
            <>
              <div style={styles.barDivider} aria-hidden="true" />
              <button type="button" className="toolbarBtn toolbarBtn--primary" onClick={beginLogin}>
                <span style={styles.btnInline}>
                  <span>Login with</span>
                  <svg viewBox="0 0 24 24" aria-hidden="true" style={styles.xLogoIcon}>
                    <path
                      fill="currentColor"
                      d="M18.244 2h3.308l-7.227 8.26L22.82 22h-6.648l-5.204-6.807L4.99 22H1.68l7.73-8.835L1 2h6.816l4.704 6.231L18.244 2Zm-1.16 18h1.833L6.82 3.894H4.853L17.084 20Z"
                    />
                  </svg>
                </span>
              </button>
            </>
          ) : (
            <>
              {!showOverview ? (
                <>
                  <div style={styles.barDivider} aria-hidden="true" />
                  {canChooseOwnStance ? (
                    <div
                      style={{ ...styles.stanceSegment, gridTemplateColumns: "1fr" }}
                      aria-label={
                        meHasStance && meStanceToolbar
                          ? `Your ${activeProposal?.title || "proposal"} position: ${meStanceToolbar.fullLabel}`
                          : `Choose your ${activeProposal?.title || "proposal"} position`
                      }
                    >
                      <button
                        type="button"
                        className={`stanceSeg stanceSeg--solo ${meStanceToolbar?.className || ""} ${
                          meHasStance ? "is-active" : ""
                        }`}
                        title={meHasStance ? "Change your position" : "Choose your position"}
                        onClick={openOwnStanceChoice}
                      >
                        {meHasStance && meStanceToolbar ? meStanceToolbar.label : "Choose position"}
                      </button>
                    </div>
                  ) : meHasStance && meStanceToolbar ? (
                    <div
                      style={{ ...styles.stanceSegment, gridTemplateColumns: "1fr" }}
                      aria-label={`Your recorded ${activeProposal?.title || "proposal"} position: ${meStanceToolbar.fullLabel}`}
                    >
                      <button
                        type="button"
                        className={`stanceSeg stanceSeg--solo stanceSeg--locked ${meStanceToolbar.className} is-active`}
                        title={
                          isFinalProposal(activeProposal)
                            ? `Your recorded ${activeProposal?.title || "proposal"} position: ${meStanceToolbar.fullLabel}. Manage your stance explanation.`
                            : `Your recorded ${activeProposal?.title || "proposal"} position: ${meStanceToolbar.fullLabel}.`
                        }
                        onClick={canManageOwnExplanation ? openOwnStanceChoice : undefined}
                        disabled={!canManageOwnExplanation}
                      >
                        <span aria-hidden="true">🔒</span>
                        {meStanceToolbar.label}
                      </button>
                    </div>
                  ) : (
                    <span
                      className="stanceArchiveEmpty"
                      title={`No ${activeProposal?.title || "proposal"} position was recorded for this account.`}
                    >
                      No position recorded
                    </span>
                  )}
                </>
              ) : null}
              <div style={styles.barDivider} aria-hidden="true" />
              <div ref={profileMenuRef} style={styles.profileWrap}>
                <button
                  ref={profileMenuButtonRef}
                  type="button"
                  className="avatarButton"
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={profileMenuOpen}
                  aria-label={`Account menu for @${me.handle}`}
                  title={`@${me.handle}`}
                >
                  <img
                    src={meChipAvatarSrc}
                    alt={`@${me.handle}`}
                    loading="eager"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const fallback = missingAvatarSrcUrl();
                      if (canonicalAvatarSrc(e.currentTarget.src) !== fallback) e.currentTarget.src = fallback;
                      if (!import.meta.env.PROD) {
                        console.warn("[avatar-load-failed]", {
                          handle: normalizeHandle(me.handle),
                          avatarUrl: me.avatar_url || "",
                          userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
                          onErrorFired: true,
                          placeholderFallbackUsed: true,
                        });
                      }
                    }}
                    style={styles.userChipAvatar}
                  />
                </button>
                {profileMenuOpen && (
                  <div style={styles.profileMenu} role="menu" aria-label="Account">
                    <div style={styles.profileMenuHandle}>@{me.handle}</div>
                    <div style={styles.optionsDivider} role="separator" />
                    {isPrivilegedEditor && !showOverview ? (
                      <button
                        type="button"
                        className="optionsMenuAction"
                        role="menuitem"
                        onClick={openManualUserPicker}
                      >
                        <span>Set user position…</span>
                      </button>
                    ) : null}
                    {SELF_SERVICE_ACCOUNT_DELETION_ENABLED ? (
                      <button
                        type="button"
                        className="optionsMenuAction"
                        role="menuitem"
                        onClick={() => {
                          deleteAccountInvokerRef.current = profileMenuButtonRef.current;
                          setProfileMenuOpen(false);
                          setDeleteAccountError("");
                          setDeleteAccountOpen(true);
                        }}
                      >
                        <span>Delete my account and data</span>
                      </button>
                    ) : null}
                    {canDownloadHaloAvatar ? (
                      <button
                        type="button"
                        className="optionsMenuAction"
                        role="menuitem"
                        onClick={() => {
                          try {
                            assertHaloAvatarAdmin(me);
                          } catch {
                            return;
                          }
                          setProfileMenuOpen(false);
                          setHaloAvatarOpen(true);
                        }}
                        title="Download Halo Avatar"
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true" style={styles.logoutIcon}>
                          <path
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14"
                          />
                        </svg>
                        <span>Download Halo Avatar</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="optionsMenuAction"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        logout();
                      }}
                      disabled={authBusy}
                      title="Log out"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true" style={styles.logoutIcon}>
                        <path
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M15 12H4m0 0 4-4m-4 4 4 4M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"
                        />
                      </svg>
                      <span>Log out</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
          </div>
        </div>
      </div>

      <div style={styles.main}>
        <div
          ref={setCanvasWrapRef}
          className={!showOverview && !stanceListsViewEnabled ? "galaxySpaceBackdrop" : undefined}
          style={styles.canvasWrap}
        >
          {showOverview ? (
            <>
              <ConsensusOverview
                catalog={proposalCatalog}
                apiBase={API_BASE}
                reducedMotion={prefersGalaxyReducedMotion}
                onEnterProposal={travelToGalaxy}
                authenticated={me?.authenticated === true}
                proposalStances={me?.authenticated === true ? me?.proposal_stances || null : null}
              />
              {galaxyTravel ? (
                <Suspense fallback={null}>
                  <ConsensusUniverseChrome
                    slot="overlays"
                    proposalId={activeProposalId}
                    catalog={proposalCatalog}
                    disabled
                    onNavigate={travelToGalaxy}
                    reducedMotion={prefersGalaxyReducedMotion}
                    parallaxRef={parallaxLayerRef}
                    travel={galaxyTravel}
                    fromProposal={getProposalById(galaxyTravel?.from, proposalCatalog)}
                    toProposal={getProposalById(galaxyTravel?.to, proposalCatalog)}
                  />
                </Suspense>
              ) : null}
            </>
          ) : !stanceListsViewEnabled ? (
            <>
              <canvas
                ref={canvasRef}
                onWheel={onWheel}
                onMouseDown={onMouseDown}
                onMouseUp={onMouseUp}
                onMouseLeave={() => {
                  onMouseUp();
                  scheduleHideHoverAndHistory();
                }}
                onMouseMove={onMouseMove}
                onClick={onClick}
                style={{
                  ...styles.canvas,
                  touchAction: "none",
                  cursor: manualEditMode && isPrivilegedEditor ? "crosshair" : "default",
                  pointerEvents: historyPlaybackPlaying || questionDataHidden ? "none" : "auto",
                  // Same-commit guard: never show the source question's bitmap.
                  visibility: awaitingQuestionData ? "hidden" : undefined,
                }}
              />
              {galaxyStatus}
              <AvatarKeyboardNav
                label={`Avatars in ${activeProposal?.shortName || "this galaxy"}`}
                options={questionDataHidden ? EMPTY_AVATAR_OPTIONS : avatarKeyboardOptions}
                selectedKey={selectedHandle ? normalizeHandle(selectedHandle) : null}
                onActivate={activateAvatarFromKeyboard}
                onActiveChange={onAvatarKeyboardActiveChange}
                hintRef={kbHintRef}
              />
              {!questionDataHidden && joinDateFilterActive && filterBaseAccounts.length === 0 ? (
                <div className="joinDateEmptyMsg" role="status">
                  No accounts joined X in this range.
                </div>
              ) : null}
              {!loading && !questionDataHidden && explanationsOnly && filterBaseAccounts.length > 0 && visibleAccounts.length === 0 ? (
                <div className="galaxyEmptyState" role="status" data-testid="explanations-empty">
                  <div className="galaxyEmptyState__title">No stance explanations yet</div>
                  <div className="galaxyEmptyState__msg">
                    {filterBaseAccounts.length === 1
                      ? "1 response is hidden"
                      : `${filterBaseAccounts.length} responses are hidden`}{" "}
                    because none include an explanation. Turn off “With explanations” to see them.
                  </div>
                </div>
              ) : null}
              {!loading &&
              !questionDataHidden &&
              !joinDateFilterActive &&
              filterBaseAccounts.length === 0 &&
              activeProposalId !== DEFAULT_PROPOSAL_ID ? (
                <div className="galaxyEmptyState" role="status">
                  <div className="galaxyEmptyState__title">{activeProposal?.shortName || "Galaxy"}</div>
                  <div className="galaxyEmptyState__msg">
                    {activeProposal?.emptyMessage || "Be the first to map this consensus galaxy."}
                  </div>
                </div>
              ) : null}
              {adminGalaxiesEnabled ? (
                <Suspense fallback={null}>
                  <ConsensusUniverseChrome
                    slot="overlays"
                    proposalId={activeProposalId}
                    catalog={proposalCatalog}
                    disabled={Boolean(galaxyTravel)}
                    onNavigate={travelToGalaxy}
                    onOverview={goToOverview}
                    reducedMotion={prefersGalaxyReducedMotion}
                    parallaxRef={parallaxLayerRef}
                    travel={galaxyTravel}
                    fromProposal={getProposalById(galaxyTravel?.from, proposalCatalog)}
                    toProposal={getProposalById(galaxyTravel?.to, proposalCatalog)}
                  />
                </Suspense>
              ) : null}
              <div className="sr-only" aria-live="polite">
                {filterAriaStatus}
              </div>
              <div ref={introPanelRef} className="newStancesPanel" aria-hidden="true" />
              <canvas ref={introCanvasRef} style={styles.introCanvas} aria-hidden="true" />
              <div ref={introFlightLayerRef} className="newStancesFlightLayer" aria-hidden="true" />
              {(newStancesUi.headingOpacity > 0.01 || newStancesUi.bandActive) && (
                <div
                  ref={introHeadingRef}
                  className="newStancesHeading"
                  style={{ opacity: newStancesUi.headingOpacity }}
                  aria-live="polite"
                >
                  {NEW_STANCES_HEADING}
                </div>
              )}
              {newStancesUi.bandActive && newStancesUi.ariaLabels.length > 0 && (
                <div className="sr-only" aria-live="polite">
                  {newStancesUi.ariaLabels.join("; ")}
                </div>
              )}
              <div ref={introCountdownRef} className="newStancesCountdown" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              {newStancesUi.debug && (
                <div className="newStancesDebugLabel">Debug new stances</div>
              )}
              {newStancesUi.debugMotion && (
                <div ref={introMotionDebugRef} className="newStancesMotionDebug" aria-hidden="true" />
              )}
              <div ref={tooltipRef} data-hover-tooltip="" style={{ ...styles.tooltip, display: "none" }}>
                <div ref={tooltipHandleRef} style={{ fontWeight: 700 }} />
                <div ref={tooltipSelfRef} style={styles.tooltipSelf}>You</div>
                <div ref={tooltipFollowersRef} style={{ opacity: 0.9 }} />
                <div ref={tooltipAgeRef} style={styles.tooltipAge} />
                <div ref={tooltipBioRef} style={styles.tooltipBio} />
                <div ref={tooltipExplanationLabelRef} style={styles.tooltipExplanationLabel}>
                  Stance explanation
                </div>
                <div ref={tooltipExplanationRef} style={styles.tooltipExplanation} />
              </div>
              {historyPanel && canViewAvatarStanceHistory && !questionDataHidden ? (
                <div
                  className={`avatarHistoryCard${historyPanel.loading || historyPanel.view ? " is-open" : ""}`}
                  style={{ left: historyPanel.left, top: historyPanel.top, width: historyPanel.width }}
                  onMouseEnter={() => {
                    historyPanelHoveredRef.current = true;
                    clearHistoryHideTimer();
                  }}
                  onMouseLeave={() => {
                    historyPanelHoveredRef.current = false;
                    scheduleHideHoverAndHistory();
                  }}
                >
                  <div className="avatarHistoryCard__title">Stance history</div>
                  {historyPanel.loading ? (
                    <div className="avatarHistoryCard__loading">Loading...</div>
                  ) : historyPanel.view?.kind === "initial" ? (
                    <>
                      <div className="avatarHistoryCard__initialRow">
                        <span className="avatarHistoryCard__label">Current</span>
                        <span className="avatarHistoryCard__value">{historyPanel.view.currentLabel}</span>
                      </div>
                      <div className="avatarHistoryCard__initialRow">
                        <span className="avatarHistoryCard__label">Initial stance</span>
                        <span className="avatarHistoryCard__muted">Curated</span>
                      </div>
                    </>
                  ) : historyPanel.view?.kind === "timeline" ? (
                    historyPanel.view.rows.map((row, idx) => (
                      <div className="avatarHistoryCard__row" key={`${row.label}-${row.dateLabel}-${idx}`}>
                        <span className={`avatarHistoryCard__stance avatarHistoryCard__stance--${row.stance}`}>
                          {row.label}
                        </span>
                        <span className="avatarHistoryCard__date">{row.dateLabel}</span>
                        <span className="avatarHistoryCard__prov">{row.provenance}</span>
                      </div>
                    ))
                  ) : (
                    <div className="avatarHistoryCard__muted">Current stance</div>
                  )}
                </div>
              ) : null}
            </>
          ) : questionDataHidden ? (
            galaxyStatus
          ) : stanceListLayout ? (
            <div
              style={{
                ...styles.stanceListsRoot,
                flexDirection: stanceListLayout.isNarrow ? "column" : "row",
              }}
            >
              {[STANCE.AGAINST, STANCE.NEUTRAL, STANCE.APPROVE].map((key) => ({
                key,
                title: stanceShortLabels(activeProposal)[key],
                color: stanceHeaderColor(key, activeProposal),
              })).map(({ key, title, color }) => {
                const rows = stanceListRowsByStance[key] || [];
                const sel = selectedHandle ? normalizeHandle(selectedHandle) : "";
                const L = stanceListLayout;
                return (
                  <div
                    key={key}
                    style={{
                      ...styles.stanceListColumn,
                      flex: "1 1 0",
                      minWidth: 0,
                      minHeight: 0,
                    }}
                  >
                    <div
                      style={{
                        ...styles.stanceListHeader,
                        color,
                        minHeight: L.colHeader,
                        maxHeight: L.colHeader,
                        fontSize: L.headerFont,
                        padding: "4px 6px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        boxSizing: "border-box",
                      }}
                    >
                      {title}
                    </div>
                    <div
                      style={{
                        ...styles.stanceListScroll,
                        padding: `${Math.max(4, L.scrollPad * 0.5)}px ${L.scrollPad}px`,
                        overflowY: L.scrollOverflow,
                        display: "grid",
                        gridTemplateColumns: `repeat(${L.gridCols}, minmax(0, 1fr))`,
                        gridAutoRows: `${L.rowH}px`,
                        gap: L.cellGap,
                        alignContent: "start",
                      }}
                    >
                      {rows.map((row) => (
                        <button
                          key={row.normHandle}
                          type="button"
                          style={{
                            ...styles.stanceListHandleBtn,
                            height: L.rowH,
                            minHeight: L.rowH,
                            maxHeight: L.rowH,
                            fontSize: L.fontSize,
                            background:
                              sel === row.normHandle ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.05)",
                            borderColor: sel === row.normHandle ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.12)",
                          }}
                          title={`Open @${row.normHandle}`}
                          onClick={() => setSelectedHandle(row.handle)}
                        >
                          <img
                            src={row.avatarSrc}
                            alt=""
                            style={{
                              width: L.avatarPx,
                              height: L.avatarPx,
                              borderRadius: 999,
                              objectFit: "cover",
                              flexShrink: 0,
                              border: "1px solid rgba(255,255,255,0.2)",
                            }}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              const fb = missingAvatarSrcUrl();
                              if (canonicalAvatarSrc(e.currentTarget.src) !== fb) e.currentTarget.src = fb;
                            }}
                          />
                          <span style={styles.stanceListHandleText}>@{row.normHandle}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
      {!showOverview && !compactFooter ? <div className="footerNote" style={styles.footerNote}>
        {footerNoteContent}
      </div> : null}
      {!showOverview && compactFooter ? (
        <>
          {/* Outside taps close the panel without reaching the graph (no pan,
              selection or reset underneath). */}
          {footerInfoOpen ? (
            // Covers only the graph area (below the header, under the bottom
            // bar) and swallows the WHOLE tap: it closes on click, so the tap's
            // later events never reach the canvas (no pan/select/deselect/reset).
            <div
              className="footerInfoBackdrop"
              aria-hidden="true"
              style={{ top: headerHeightPx }}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => setFooterInfoOpen(false)}
            />
          ) : null}
          <button
            ref={footerInfoButtonRef}
            type="button"
            className="footerInfoButton"
            aria-label="About these positions"
            aria-expanded={footerInfoOpen}
            aria-controls={footerInfoPanelId}
            onClick={() => setFooterInfoOpen((v) => !v)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <circle cx="12" cy="12" r="9.25" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <path d="M12 10.6v6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
              <circle cx="12" cy="7.6" r="1.15" fill="currentColor" />
            </svg>
          </button>
          {footerInfoOpen ? (
            <div id={footerInfoPanelId} className="footerInfoPanel" role="region" aria-label="About these positions">
              <button
                type="button"
                className="footerInfoPanel__close"
                aria-label="Close"
                onClick={() => {
                  setFooterInfoOpen(false);
                  footerInfoButtonRef.current?.focus?.();
                }}
              >
                ×
              </button>
              {footerNoteContent}
            </div>
          ) : null}
        </>
      ) : null}
      <div ref={bottomControlsRef} style={styles.bottomControls}>
        {!showOverview ? (
          <>
            <button type="button" className="toolbarBtn" onClick={openStatsModal}>
              {statsActionLabel}
            </button>
            <div style={styles.barDivider} aria-hidden="true" />
          </>
        ) : null}
        <button type="button" className="toolbarBtn" onClick={() => setShowDonateModal(true)}>
          Donate
        </button>
        {!showOverview && stancePlaybackSequenceCount > 0 && !stanceListsViewEnabled ? (
          <>
            <div style={styles.barDivider} aria-hidden="true" />
            <button
              type="button"
              className="toolbarBtn"
              onClick={() => (historyPlaybackPlaying ? stopHistoryPlayback() : beginHistoryPlayback())}
            >
              {historyPlaybackPlaying ? "Stop" : historyPlaybackHasFinishedOnce ? "Replay History" : "Play History"}
            </button>
          </>
        ) : null}
      </div>
      {showStatsModal && (
        <Suspense fallback={null}>
          <StatisticsModal
            open={showStatsModal}
            onClose={() => setShowStatsModal(false)}
            data={statsData && statsForProposalId === activeProposalId ? statisticsData : null}
            loading={statsLoading || (showStatsModal && statsForProposalId !== activeProposalId)}
            error={statsError}
            apiBase={API_BASE}
            proposalId={activeProposalId}
            proposal={activeProposal}
            heading={statsModalCopy.heading}
            subtitle={statsModalCopy.subtitle}
            escapeEnabled={!infoPagePath}
            inertWhileCovered={Boolean(infoPagePath)}
            onOpenInfoPage={(page) => {
              // Keep Statistics open underneath so Escape restores focus to the
              // Privacy/Terms invoker (InfoPages captures that active element).
              openInfoPage(page);
            }}
            onRetryHistory={() => {
              statsFetchStartedAtRef.current = performance.now();
              fetchStats({ forceLoading: true });
            }}
          />
        </Suspense>
      )}
      {stanceChoiceOpen && canManageOwnExplanation && !showOverview ? (
        <StanceChoiceCard
          key={`stance-card:${stanceChoiceSession}:${activeProposalId}`}
          open={stanceChoiceOpen}
          mode={meHasStance ? "change" : "choose"}
          currentStance={meStance || ""}
          busy={stanceChoiceBusy}
          verifyBusy={stanceVerifyBusy}
          stanceFrozen={isFinalProposal(activeProposal)}
          existingExplanation={meExplanation}
          statusMessage={stanceChoiceStatus}
          errorMessage={stanceChoiceError}
          proposalLabel={activeProposal?.title || "proposal"}
          proposal={activeProposal}
          proposalGithubUrl={activeProposalGithubUrl}
          proposalAbout={activeProposalAbout}
          onSave={saveOwnStanceChoice}
          onRemoveExplanation={removeOwnExplanation}
          onDismiss={() => {
            if (stanceChoiceBusy || stanceVerifyBusy) return;
            stancePromptVisitRef.current = {
              ...stancePromptVisitRef.current,
              proposalId: activeProposalId,
              dismissed: true,
              prompted: true,
            };
            setStanceChoiceOpen(false);
            setStanceChoiceError("");
            setStanceChoiceStatus("");
          }}
        />
      ) : null}
      {infoPagesOverlay}
      {SELF_SERVICE_ACCOUNT_DELETION_ENABLED ? (
        <DeleteAccountDialog
          key={deleteAccountOpen ? `delete:${normalizeHandle(me?.handle || "")}` : "delete:closed"}
          open={deleteAccountOpen}
          handle={me?.handle || ""}
          busy={deleteAccountBusy}
          errorMessage={deleteAccountError}
          returnFocusRef={deleteAccountInvokerRef}
          onConfirm={confirmDeleteAccount}
          onCancel={() => {
            if (deleteAccountBusy) return;
            setDeleteAccountOpen(false);
            setDeleteAccountError("");
          }}
        />
      ) : null}
      {manualUserPickerOpen ? (
        <div style={styles.modalBackdrop} onClick={closeManualUserPicker}>
          <div
            style={{ ...styles.manualEditCard, width: "min(440px, calc(100vw - 32px))" }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="manualPickerTitle"
            data-testid="manual-user-picker"
          >
            <div id="manualPickerTitle" style={styles.manualEditTitle}>
              Set user position · {activeProposal?.title || "proposal"}
            </div>
            <div className="manualPickerTabs" role="tablist" aria-label="Choose how to pick a user">
              {[
                ["existing", "Existing users in this galaxy"],
                ["add", "Add user"],
              ].map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  id={`manualPickerTab-${mode}`}
                  aria-selected={manualPickerMode === mode}
                  aria-controls={`manualPickerPanel-${mode}`}
                  className={`manualPickerTab${manualPickerMode === mode ? " is-active" : ""}`}
                  onClick={() => {
                    setManualPickerMode(mode);
                    setManualAddError("");
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {manualPickerMode === "existing" ? (
              <div role="tabpanel" id="manualPickerPanel-existing" aria-labelledby="manualPickerTab-existing">
                <input
                  className="appInput"
                  style={{ ...styles.search, width: "100%" }}
                  autoFocus
                  aria-label="Search users in this galaxy"
                  placeholder="Search @handle or name…"
                  value={manualUserQuery}
                  onChange={(e) => setManualUserQuery(e.target.value)}
                />
                <div style={styles.manualUserPickerList} aria-live="polite">
                  {loading ? (
                    <div style={styles.manualUserPickerStatus}>Loading this galaxy’s users…</div>
                  ) : err ? (
                    <div style={styles.manualUserPickerStatus}>
                      Couldn’t load this galaxy’s users. Close and try again, or use Add user.
                    </div>
                  ) : manualUserPickerResults.length ? (
                    manualUserPickerResults.map((row) => {
                      const handle = normalizeHandle(row?.handle);
                      const stance = getAccountStanceValue(row, labels);
                      return (
                        <button
                          key={String(row?.x_user_id || handle)}
                          type="button"
                          className="optionsMenuAction"
                          style={styles.manualUserPickerRow}
                          onClick={() => selectManualUser(row)}
                        >
                          <span style={{ fontWeight: 850 }}>@{handle}</span>
                          <span style={styles.manualUserPickerName}>
                            {[String(row?.name || ""), stanceLabel(activeProposal, stance) || stance]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </button>
                      );
                    })
                  ) : manualUserQuery.trim() ? (
                    <div style={styles.manualUserPickerStatus}>
                      No one in this galaxy matches “{manualUserQuery.trim()}”. Use Add user to add them.
                    </div>
                  ) : (
                    <div style={styles.manualUserPickerStatus}>
                      No other users have a position on this question yet. Use Add user to add one.
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <form
                role="tabpanel"
                id="manualPickerPanel-add"
                aria-labelledby="manualPickerTab-add"
                onSubmit={continueManualAdd}
                noValidate
              >
                <label style={styles.manualAddLabel} htmlFor="manualAddHandle">
                  X handle
                </label>
                <input
                  id="manualAddHandle"
                  className="appInput"
                  style={{ ...styles.search, width: "100%" }}
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="@handle"
                  value={manualAddInput}
                  aria-invalid={Boolean(manualAddError)}
                  aria-describedby="manualAddHelp"
                  onChange={(e) => {
                    setManualAddInput(e.target.value);
                    setManualAddError("");
                  }}
                />
                {manualAddError ? (
                  <div role="alert" style={styles.manualEditErr}>
                    {manualAddError}
                  </div>
                ) : null}
                <p id="manualAddHelp" style={styles.manualAddHelp}>
                  Adds an admin-entered position for this question only. Existing site accounts keep their profile.
                  A handle not yet on the site appears with a placeholder avatar until profile data exists.
                </p>
                <button type="submit" className="toolbarBtn">
                  Choose position…
                </button>
              </form>
            )}
            <button type="button" className="toolbarBtn" onClick={closeManualUserPicker}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {manualEditOpen && (
        <div style={styles.modalBackdrop} onClick={() => (manualEditBusy ? null : setManualEditTarget(null))}>
          <div
            style={styles.manualEditCard}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Set user position"
            data-testid="manual-edit-dialog"
          >
            <div style={styles.manualEditTitle}>
              {manualEditTargetIsSelf ? "Choose your position" : "Set user position"} · {activeProposal?.title || "proposal"}
            </div>
            <div style={styles.manualEditRow}>
              <img
                src={manualEditTarget.avatarSrc}
                alt={`@${manualEditTarget.handle}`}
                loading="eager"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const fallback = missingAvatarSrcUrl();
                  if (canonicalAvatarSrc(e.currentTarget.src) !== fallback) e.currentTarget.src = fallback;
                }}
                style={styles.manualEditAvatar}
              />
              <div style={{ minWidth: 0 }}>
                <div style={styles.manualEditHandle}>@{manualEditTarget.handle}</div>
                <div style={styles.manualEditMeta}>
                  Current: {manualEditTarget.currentStance
                    ? stanceLabel(activeProposal, manualEditTarget.currentStance) || manualEditTarget.currentStance
                    : "Not set for this question"}
                </div>
                <div style={styles.manualEditMeta}>
                  Followers:{" "}
                  {knownFollowers(manualEditTarget.followers_count) == null
                    ? "unknown"
                    : formatNum(knownFollowers(manualEditTarget.followers_count))}
                </div>
              </div>
            </div>
            <div style={styles.manualEditChoices}>
              {(["against", "neutral", "approve"]).map((stanceKey) => (
                <button
                  key={stanceKey}
                  className={`stanceGlow ${
                    stanceKey === "against" ? "stance-red" : stanceKey === "neutral" ? "stance-gray" : "stance-green"
                  } ${manualEditChoice === stanceKey ? (stanceKey === "against" ? "aura aura-red" : stanceKey === "neutral" ? "aura aura-gray" : "aura aura-green") : ""}`}
                  style={{
                    ...styles.pill,
                    opacity: manualEditChoice === stanceKey ? 1 : 0.72,
                    ...(manualEditChoice === stanceKey ? pillActiveStyle(stanceKey === "approve" ? "support" : stanceKey) : null),
                  }}
                  onClick={() => setManualEditChoice(stanceKey)}
                  disabled={manualEditBusy}
                  aria-pressed={manualEditChoice === stanceKey}
                >
                  {stanceLabels(activeProposal)[stanceKey]}
                </button>
              ))}
            </div>
            {manualEditTarget.isManualAdd ? (
              <p style={styles.manualAddHelp} data-testid="manual-add-note">
                Admin-entered position for this question — not a self-reported answer. If @{manualEditTarget.handle}{" "}
                isn’t on the site yet, they appear with a placeholder avatar until profile data exists.
              </p>
            ) : null}
            {manualEditError ? (
              <div role="alert" style={styles.manualEditErr}>
                {manualEditError}
              </div>
            ) : null}
            <div style={styles.manualEditFooter}>
              <button style={styles.btn} onClick={() => setManualEditTarget(null)} disabled={manualEditBusy}>
                Cancel
              </button>
              <button
                style={styles.btn}
                onClick={saveManualStanceEdit}
                disabled={manualEditBusy || !manualEditChoice}
                aria-busy={manualEditBusy}
              >
                {manualEditBusy ? "Saving..." : manualEditError ? "Try again" : "Save"}
              </button>
            </div>
            {!manualEditTargetIsSelf && !manualEditTarget.isManualAdd ? (
              <button
                style={styles.manualEditRemoveBtn}
                onClick={removeManualEditUser}
                disabled={manualEditBusy}
              >
                Remove from website
              </button>
            ) : null}
          </div>
        </div>
      )}
      {showDonateModal && (
        <div style={styles.modalBackdrop} onClick={() => setShowDonateModal(false)}>
          <div style={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <img
              src={donateAvatarSrc}
              alt="@zndtoshi"
              loading="eager"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={(e) => {
                const fallback = missingAvatarSrcUrl();
                if (canonicalAvatarSrc(e.currentTarget.src) !== fallback) e.currentTarget.src = fallback;
                if (!import.meta.env.PROD) {
                  console.warn("[avatar-load-failed]", {
                    handle: "zndtoshi",
                    avatarUrl: donateAvatarSrc,
                    userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
                    onErrorFired: true,
                    placeholderFallbackUsed: true,
                  });
                }
              }}
              style={styles.donateProfileAvatar}
            />
            <a href="https://x.com/zndtoshi" target="_blank" rel="noreferrer" style={styles.donateHandleLink}>
              @zndtoshi
            </a>
            {donationAddress ? (
              <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
                <Suspense fallback={<div style={{ width: 220, height: 220 }} />}>
                  <BitcoinQr value={`bitcoin:${donationAddress}`} size={220} />
                </Suspense>
              </div>
            ) : null}
            <div style={styles.donateAddr}>{donationAddress}</div>
            <button style={{ ...styles.btn, marginTop: 10 }} onClick={() => setShowDonateModal(false)}>
              Close
            </button>
          </div>
        </div>
      )}
      {haloAvatarOpen && canDownloadHaloAvatar ? (
        <HaloAvatarModal
          open={haloAvatarOpen}
          onClose={() => setHaloAvatarOpen(false)}
          user={me}
          avatarSrc={meHaloAvatarSrc || meChipAvatarSrc}
          stance={meStance || labels[normalizeHandle(me?.handle)] || "neutral"}
          proposal={activeProposal}
        />
      ) : null}
    </div>
  );
}

const styles = {
  page: {
    height: "100vh",
    width: "100vw",
    display: "flex",
    flexDirection: "column",
    fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial",
    background: "radial-gradient(ellipse 120% 100% at 50% 0%, #0f172a 0%, #020617 50%, #000 100%)",
    color: "#e2e8f0",
    overflow: "hidden",
  },
  header: {
    position: "relative",
    zIndex: 11,
    padding: "12px 16px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    flexWrap: "wrap",
    background: "rgba(15,23,42,0.85)",
    borderBottom: "1px solid rgba(255,255,255,0.08)",
    minHeight: 60,
    boxSizing: "border-box",
  },
  headerLeft: { display: "flex", alignItems: "center", gap: 16 },
  brandWrap: { display: "flex", alignItems: "center", gap: 8 },
  searchWrap: { position: "relative" },
  searchDropdown: {
    position: "absolute",
    top: "100%",
    left: 0,
    marginTop: 4,
    minWidth: 260,
    maxHeight: 280,
    overflowY: "auto",
    background: "rgba(15,23,42,0.98)",
    border: "1px solid rgba(255,255,255,0.15)",
    borderRadius: 10,
    boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
    zIndex: 100,
    display: "flex",
    flexDirection: "column",
  },
  searchDropdownItem: {
    padding: "10px 12px",
    border: "none",
    background: "none",
    color: "#e2e8f0",
    fontSize: 13,
    fontWeight: 600,
    textAlign: "left",
    cursor: "pointer",
  },
  headerCenter: {
    position: "absolute",
    left: "50%",
    transform: "translateX(-50%)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 0,
    pointerEvents: "none",
    zIndex: 20,
  },
  selectedMetaBlock: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "4px 8px",
    borderRadius: 999,
    border: "1px solid rgba(255,255,255,0.12)",
    background: "rgba(15,23,42,0.62)",
  },
  selectedHeaderAvatar: {
    width: 30,
    height: 30,
    borderRadius: 999,
    objectFit: "cover",
    border: "1px solid rgba(255,255,255,0.24)",
  },
  selectedHandle: { fontWeight: 800, fontSize: 14, color: "#e2e8f0" },
  selectedHandleLink: {
    ...{
      fontWeight: 900,
      fontSize: 15,
      color: "#f1f5f9",
    },
    textDecoration: "none",
    cursor: "pointer",
  },
  selectedStanceBadge: { fontWeight: 850, fontSize: 17, letterSpacing: 0.25, lineHeight: 1, textTransform: "capitalize" },
  title: { fontSize: 16, fontWeight: 900, letterSpacing: 0.2, color: "#e2e8f0" },
  stanceRow: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" },
  stanceLabel: { fontSize: 12, opacity: 0.9, marginRight: 4 },
  userChip: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "4px 8px",
    borderRadius: 999,
    border: "1px solid rgba(255,255,255,0.2)",
    background: "rgba(30,41,59,0.65)",
  },
  userChipAvatar: {
    width: 22,
    height: 22,
    borderRadius: 999,
    objectFit: "cover",
    border: "1px solid rgba(255,255,255,0.28)",
  },
  userChipStance: {
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: 0.3,
    color: "#cbd5e1",
  },
  controls: {
    position: "absolute",
    right: 16,
    top: "50%",
    transform: "translateY(-50%)",
    zIndex: 30,
    display: "flex",
    gap: 8,
    alignItems: "center",
    flexWrap: "nowrap",
    justifyContent: "flex-end",
    maxWidth: "calc(100vw - 32px)",
  },
  // One cohesive floating toolbar surface that groups all account controls.
  // Height/radius match the left search field so both header chips feel congruent.
  accountBar: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    height: 36,
    boxSizing: "border-box",
    padding: "2px 8px",
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.1)",
    background: "rgba(17,24,39,0.72)",
    backdropFilter: "blur(8px)",
    WebkitBackdropFilter: "blur(8px)",
    boxShadow: "0 6px 20px rgba(0,0,0,0.35)",
    flexWrap: "nowrap",
    justifyContent: "flex-end",
    maxWidth: "calc(100vw - 32px)",
  },
  // Subtle vertical separator between toolbar groups.
  barDivider: {
    width: 1,
    alignSelf: "center",
    height: 18,
    minHeight: 18,
    margin: "0 2px",
    background: "rgba(255,255,255,0.08)",
  },
  // Profile group: avatar + handle, no heavy outline of its own.
  profileGroup: {
    display: "inline-flex",
    alignItems: "center",
    gap: 10,
    padding: "0 6px",
  },
  profileHandle: {
    fontSize: 12,
    fontWeight: 700,
    color: "#f1f5f9",
    whiteSpace: "nowrap",
    maxWidth: 140,
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  // Clickable avatar + its account dropdown, anchored at the far right.
  profileWrap: {
    position: "relative",
    display: "inline-flex",
  },
  profileMenu: {
    position: "absolute",
    top: "calc(100% + 6px)",
    right: 0,
    minWidth: 220,
    padding: 8,
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.18)",
    background: "rgba(15,23,42,0.98)",
    boxShadow: "0 8px 22px rgba(0,0,0,0.35)",
    display: "flex",
    flexDirection: "column",
    gap: 6,
    zIndex: 120,
  },
  profileMenuHandle: {
    fontSize: 12,
    fontWeight: 800,
    color: "#f1f5f9",
    padding: "2px 6px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  // Segmented stance control track (three equal-width cells).
  stanceSegment: {
    display: "inline-grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: 2,
    padding: 2,
    borderRadius: 8,
    background: "rgba(0,0,0,0.28)",
    border: "1px solid rgba(255,255,255,0.06)",
  },
  optionsDivider: {
    height: 1,
    margin: "4px 2px",
    background: "rgba(255,255,255,0.08)",
  },
  search: {
    width: 260,
    height: 36,
    boxSizing: "border-box",
    padding: "0 12px",
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.1)",
    background: "rgba(17,24,39,0.72)",
    backdropFilter: "blur(8px)",
    WebkitBackdropFilter: "blur(8px)",
    color: "#e2e8f0",
  },
  btn: {
    padding: "8px 12px",
    borderRadius: 8,
    border: "1px solid rgba(255,255,255,0.2)",
    background: "rgba(30,41,59,0.8)",
    color: "#e2e8f0",
    cursor: "pointer",
    fontWeight: 700,
    fontSize: 12,
  },
  optionsWrap: {
    position: "relative",
    display: "inline-flex",
  },
  optionsMenu: {
    position: "absolute",
    top: "calc(100% + 6px)",
    right: 0,
    minWidth: 240,
    maxWidth: "min(320px, calc(100vw - 16px))",
    padding: 8,
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.18)",
    background: "rgba(15,23,42,0.98)",
    boxShadow: "0 8px 22px rgba(0,0,0,0.35)",
    display: "flex",
    flexDirection: "column",
    gap: 6,
    zIndex: 120,
    boxSizing: "border-box",
    overflowY: "auto",
  },
  optionsItem: {
    display: "grid",
    gridTemplateColumns: "16px 1fr auto",
    alignItems: "center",
    gap: 8,
    fontSize: 12,
    color: "#e2e8f0",
    padding: "6px 6px",
    borderRadius: 8,
    background: "rgba(255,255,255,0.02)",
  },
  optionsState: {
    fontSize: 11,
    fontWeight: 800,
    color: "rgba(255,255,255,0.75)",
  },
  manualEditBtnOff: {
    borderColor: "rgba(255,255,255,0.22)",
    background: "rgba(30,41,59,0.8)",
  },
  manualEditBtnOn: {
    borderColor: "rgba(251,191,36,0.85)",
    background: "rgba(251,191,36,0.18)",
    boxShadow: "0 0 0 1px rgba(251,191,36,0.35), 0 0 14px rgba(251,191,36,0.35)",
  },
  btnInline: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
  },
  xLogoIcon: {
    width: 12,
    height: 12,
    display: "inline-block",
  },
  logoutIcon: {
    width: 15,
    height: 15,
    display: "inline-block",
    flexShrink: 0,
    opacity: 0.85,
  },
  main: {
    flex: 1,
    minHeight: 0,
    width: "100vw",
    position: "relative",
    overflow: "hidden",
  },
  canvasWrap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: "100%",
    height: "100%",
    minWidth: 0,
    minHeight: 0,
    background: "transparent",
    overflow: "hidden",
    isolation: "isolate",
  },
  canvas: {
    width: "100%",
    height: "100%",
    display: "block",
    cursor: "pointer",
    position: "relative",
    zIndex: 2,
  },
  introCanvas: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
    display: "block",
    pointerEvents: "none",
    zIndex: 15,
  },
  stanceListsRoot: {
    position: "absolute",
    inset: 0,
    display: "flex",
    flexDirection: "row",
    gap: "clamp(6px, 1vmin, 14px)",
    padding: "clamp(6px, 1.2vmin, 16px)",
    boxSizing: "border-box",
    overflow: "hidden",
  },
  stanceListColumn: {
    flex: "1 1 0",
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    borderRadius: 12,
    border: "1px solid rgba(255,255,255,0.12)",
    background: "rgba(15,23,42,0.55)",
    overflow: "hidden",
  },
  stanceListHeader: {
    fontWeight: 900,
    letterSpacing: 0.02,
    textAlign: "center",
    borderBottom: "1px solid rgba(255,255,255,0.1)",
    flexShrink: 0,
  },
  stanceListScroll: {
    flex: 1,
    minHeight: 0,
    overflowX: "hidden",
  },
  stanceListHandleBtn: {
    boxSizing: "border-box",
    margin: 0,
    borderRadius: 6,
    border: "1px solid rgba(255,255,255,0.12)",
    color: "#e2e8f0",
    fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial",
    fontWeight: 700,
    lineHeight: 1.2,
    cursor: "pointer",
    overflow: "hidden",
    padding: "0 5px 0 4px",
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 6,
    textAlign: "left",
  },
  stanceListHandleText: {
    minWidth: 0,
    flex: 1,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  tooltip: {
    position: "absolute",
    width: 220,
    padding: "10px 10px",
    borderRadius: 12,
    background: "rgba(15,23,42,0.92)",
    color: "#e2e8f0",
    border: "1px solid rgba(255,255,255,0.15)",
    pointerEvents: "none",
    fontSize: 12,
    zIndex: 25,
  },
  tooltipSelf: {
    display: "none",
    marginTop: 4,
    marginBottom: 2,
    fontSize: 11,
    fontWeight: 800,
    color: "#ffffff",
    padding: "2px 6px",
    borderRadius: 999,
    border: "1px solid rgba(255,255,255,0.75)",
    background: "rgba(255,255,255,0.12)",
  },
  tooltipAge: {
    display: "none",
    marginTop: 4,
    opacity: 0.86,
  },
  tooltipBio: {
    display: "none",
    marginTop: 4,
    lineHeight: 1.3,
    opacity: 0.92,
    maxHeight: "3.9em",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  tooltipExplanationLabel: {
    display: "none",
    marginTop: 6,
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    opacity: 0.72,
  },
  tooltipExplanation: {
    display: "none",
    marginTop: 2,
    lineHeight: 1.3,
    opacity: 0.92,
    maxHeight: "3.9em",
    overflow: "hidden",
  },
  side: {
    borderLeft: "1px solid rgba(0,0,0,0.08)",
    background: "#fff",
    minHeight: 0,
    display: "flex",
  },
  sideEmpty: { padding: 16, fontSize: 13 },
  sideInner: { flex: 1, display: "flex", flexDirection: "column", minHeight: 0 },
  sideTitle: {
    padding: 16,
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
    borderBottom: "1px solid rgba(0,0,0,0.08)",
  },
  xLink: { textDecoration: "none", fontWeight: 800, color: "#111" },
  tweets: { padding: 16, overflow: "auto", display: "flex", flexDirection: "column", gap: 10 },
  tweetCard: {
    border: "1px solid rgba(0,0,0,0.10)",
    borderRadius: 14,
    padding: 12,
    background: "#fff",
  },
  tweetMeta: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 },
  tweetLink: { textDecoration: "none", fontWeight: 800, color: "#111" },
  tweetText: { marginTop: 8, fontSize: 13, lineHeight: 1.35 },
  footer: {
    padding: "10px 16px",
    fontSize: 12,
    opacity: 0.75,
    borderTop: "1px solid rgba(0,0,0,0.08)",
    background: "#fff",
  },
  errBox: {
    margin: 16,
    padding: 16,
    borderRadius: 14,
    border: "1px solid rgba(255,255,255,0.14)",
    background: "rgba(15,23,42,0.92)",
    color: "#e2e8f0",
    fontSize: 13,
    maxWidth: 520,
  },
  pill: {
    padding: "6px 10px",
    borderRadius: 999,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "rgba(255,255,255,0.2)",
    background: "rgba(30,41,59,0.8)",
    color: "#e2e8f0",
    cursor: "pointer",
    fontWeight: 800,
    fontSize: 11,
  },
  textarea: {
    width: "100%",
    minHeight: 90,
    marginTop: 6,
    padding: 10,
    borderRadius: 12,
    border: "1px solid rgba(0,0,0,0.15)",
    outline: "none",
    resize: "vertical",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
    fontSize: 12,
  },
  footerNote: {
    position: "fixed",
    left: 12,
    bottom: 10,
    fontSize: 11,
    opacity: 0.65,
    pointerEvents: "none",
    zIndex: 20,
  },
  footerNoteLine: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
  },
  // Same floating toolbar surface as the header accountBar (shared pill, ghost buttons).
  bottomControls: {
    position: "fixed",
    right: 18,
    bottom: 18,
    zIndex: 40,
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    height: 36,
    boxSizing: "border-box",
    padding: "2px 8px",
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.1)",
    background: "rgba(17,24,39,0.72)",
    boxShadow: "0 6px 20px rgba(0,0,0,0.35)",
    backdropFilter: "blur(8px)",
    WebkitBackdropFilter: "blur(8px)",
    flexWrap: "nowrap",
  },
  modalBackdrop: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.55)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 200,
  },
  modalCard: {
    width: "min(380px, 92vw)",
    padding: 14,
    borderRadius: 12,
    border: "1px solid rgba(255,255,255,0.2)",
    background: "rgba(15,23,42,0.97)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 8,
  },
  manualEditCard: {
    width: "min(360px, 92vw)",
    padding: 14,
    borderRadius: 12,
    border: "1px solid rgba(255,255,255,0.2)",
    background: "rgba(15,23,42,0.97)",
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  manualEditTitle: {
    fontSize: 14,
    fontWeight: 900,
    color: "#e2e8f0",
  },
  manualEditRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
  },
  manualEditAvatar: {
    width: 48,
    height: 48,
    borderRadius: 999,
    objectFit: "cover",
    border: "1px solid rgba(255,255,255,0.24)",
  },
  manualEditHandle: {
    fontSize: 13,
    fontWeight: 900,
    color: "#e2e8f0",
  },
  manualEditMeta: {
    fontSize: 12,
    color: "rgba(255,255,255,0.76)",
  },
  manualUserPickerList: {
    maxHeight: 320,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 4,
    padding: 4,
    borderRadius: 8,
    border: "1px solid rgba(255,255,255,0.08)",
    background: "rgba(2,6,23,0.55)",
  },
  manualUserPickerRow: {
    display: "grid",
    gridTemplateColumns: "minmax(110px, auto) 1fr",
    gap: 10,
    alignItems: "center",
    textAlign: "left",
  },
  manualUserPickerName: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "rgba(226,232,240,0.68)",
  },
  manualAddLabel: {
    display: "block",
    fontSize: 12,
    fontWeight: 700,
    color: "#cbd5e1",
    margin: "4px 0 6px",
  },
  manualAddHelp: {
    fontSize: 12,
    lineHeight: 1.45,
    color: "rgba(226,232,240,0.78)",
    margin: "8px 0",
  },
  manualUserPickerStatus: {
    padding: "18px 10px",
    textAlign: "center",
    color: "rgba(226,232,240,0.68)",
    fontSize: 12,
  },
  manualEditChoices: {
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
  },
  manualEditFooter: {
    display: "flex",
    justifyContent: "flex-end",
    gap: 8,
  },
  manualEditRemoveBtn: {
    alignSelf: "stretch",
    marginTop: 2,
    padding: "8px 10px",
    borderRadius: 8,
    border: "1px solid rgba(248,113,113,0.45)",
    background: "rgba(127,29,29,0.35)",
    color: "#fecaca",
    fontWeight: 800,
    fontSize: 12,
    cursor: "pointer",
  },
  manualEditErr: {
    fontSize: 12,
    color: "#fca5a5",
    fontWeight: 700,
  },
  donateProfileAvatar: {
    width: 64,
    height: 64,
    borderRadius: 999,
    objectFit: "cover",
    border: "1px solid rgba(255,255,255,0.3)",
  },
  donateHandleLink: {
    color: "#93c5fd",
    fontWeight: 800,
    textDecoration: "none",
    fontSize: 13,
  },
  donateQr: {
    width: 260,
    maxWidth: "86vw",
    borderRadius: 8,
    border: "1px solid rgba(255,255,255,0.2)",
    background: "#fff",
  },
  donateAddr: {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    fontSize: 12,
    textAlign: "center",
    wordBreak: "break-all",
    color: "#e2e8f0",
  },
};
