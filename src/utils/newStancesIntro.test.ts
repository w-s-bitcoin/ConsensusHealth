import test from "node:test";
import assert from "node:assert/strict";
import type { NewStanceEvent } from "../api/newStances.js";
import { NEW_STANCES_PUBLIC_ENABLED } from "../config/newStances.js";
import {
  LAST_SEEN_MARKER_KEY,
  PLAYING_SESSION_KEY,
  clearPlayingSession,
  deferredIntroEvents,
  lastSeenMarkerKey,
  lockIntroSession,
  playingSessionKey,
  releaseIntroSessionLock,
  resetIntroSessionLockForTests,
  resolveIntroMarker,
  computeFlightScreenPos,
  computeIntroBandLiftPx,
  computeStagingLayouts,
  computeStagingPanelBounds,
  getIntroPhase,
  headingOpacityForPhase,
  panelFlightExitDurationMs,
  introAvatarAriaLabel,
  introAvatarEntrance,
  introCountdownDotOpacity,
  introHeadingMinContentWidthPx,
  introStanceAura,
  stagingPanelOpacityForPhase,
  INTRO_MAX_USERS,
  INTRO_FLIGHT_DURATION_MS,
  INTRO_FLIGHT_STAGGER_MS,
  INTRO_TIMING,
  INTRO_HEADING_GAP_PX,
  INTRO_HEADING_HEIGHT_PX,
  INTRO_HEADING_TOP_PX,
  isIntroNodeHidden,
  markerEventsFromIntroItems,
  matchEventsToIntroItems,
  normalizeIntroEvents,
  parseDebugNewStancesParams,
  pickNewestMarker,
  readLastSeenMarker,
  readPlayingSession,
  resolveFetchAfterEventId,
  resolveShowIntroDecision,
  shouldDeferIntroForPlayingSession,
  shouldPersistMarker,
  writeLastSeenMarker,
  writePlayingSession,
} from "./newStancesIntro.js";

const memStorage = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      m.set(k, v);
    },
    removeItem: (k: string) => {
      m.delete(k);
    },
  };
};

function sampleEvent(id: number, xUserId: string, stance: "against" | "neutral" | "approve"): NewStanceEvent {
  return {
    eventId: id,
    xUserId,
    handle: `user${id}`,
    displayName: null,
    stance,
    createdAt: new Date(Date.UTC(2026, 6, 15, 12, id)).toISOString(),
    avatarPath: null,
    hasAvatarBlob: false,
  };
}

test("public new-stances intro is enabled (every galaxy)", () => {
  assert.equal(NEW_STANCES_PUBLIC_ENABLED, true);
  const d = resolveShowIntroDecision({ publicEnabled: true });
  assert.equal(d.show, true);
  assert.equal(d.publicEnabled, true);
});

test("feature flag false disables intro for everyone", () => {
  const d = resolveShowIntroDecision({ publicEnabled: false });
  assert.equal(d.show, false);
});

test("no admin-only restriction remains in show decision", () => {
  const d = resolveShowIntroDecision({ publicEnabled: true });
  assert.equal("adminPreview" in d, false);
  assert.equal(d.show, true);
});

test("anonymous and logged-in visitors share the same fetch rules", () => {
  const marker = { eventId: 50, createdAt: "2026-07-15T00:00:00.000Z" };
  const firstVisit = resolveFetchAfterEventId({
    publicEnabled: true,
    debug: { enabled: false, limit: 9 },
    marker: null,
  });
  const returning = resolveFetchAfterEventId({
    publicEnabled: true,
    debug: { enabled: false, limit: 9 },
    marker,
  });
  assert.equal(firstVisit, null);
  assert.equal(returning, 50);
});

test("debug query enables intro without public flag", () => {
  const debug = parseDebugNewStancesParams("?debugNewStances=1&debugNewStancesCount=3");
  const d = resolveShowIntroDecision({ publicEnabled: false, debug });
  assert.equal(d.show, true);
  assert.equal(debug.limit, 3);
});

test("debug mode ignores marker and does not update it", () => {
  const after = resolveFetchAfterEventId({
    publicEnabled: true,
    debug: { enabled: true, limit: 9 },
    marker: { eventId: 100, createdAt: "2026-07-15T00:00:00.000Z" },
  });
  assert.equal(after, null);
  assert.equal(
    shouldPersistMarker({ publicEnabled: true, debug: { enabled: true, limit: 9 } }),
    false
  );
});

test("public mode persists marker when not in debug", () => {
  assert.equal(
    shouldPersistMarker({ publicEnabled: true, debug: { enabled: false, limit: 9 } }),
    true
  );
});

test("corrupt localStorage marker returns null", () => {
  const s = memStorage();
  s.setItem(lastSeenMarkerKey("bip54")!, "{not-json");
  assert.equal(readLastSeenMarker(s, "bip54"), null);
  s.setItem(LAST_SEEN_MARKER_KEY, "{not-json");
  assert.equal(readLastSeenMarker(s, "bip110"), null);
});

test("normalizeIntroEvents dedupes to latest per user and caps at 9", () => {
  const events = [
    sampleEvent(1, "a", "against"),
    sampleEvent(5, "a", "approve"),
    sampleEvent(2, "b", "neutral"),
  ];
  const out = normalizeIntroEvents(events, 9);
  assert.equal(out.length, 2);
  assert.equal(out.find((e) => e.xUserId === "a")?.eventId, 5);
});

test("maximum 9 enforced client-side", () => {
  const events = Array.from({ length: 12 }, (_, i) =>
    sampleEvent(i + 1, `u${i}`, "neutral")
  );
  const out = normalizeIntroEvents(events, 9);
  assert.equal(out.length, 9);
  assert.equal(out[0]!.eventId, 12);
  assert.equal(out[8]!.eventId, 4);
});

test("marker advances to newest displayed event only", () => {
  const displayed = markerEventsFromIntroItems([
    { eventId: 3, createdAt: sampleEvent(3, "a", "against").createdAt },
    { eventId: 9, createdAt: sampleEvent(9, "b", "approve").createdAt },
  ]);
  const marker = pickNewestMarker(displayed);
  assert.deepEqual(marker, { eventId: 9, createdAt: sampleEvent(9, "b", "approve").createdAt });
});

test("skipped unseen events beyond the 9-cap are not in the marker batch", () => {
  const fetched = Array.from({ length: 12 }, (_, i) =>
    sampleEvent(i + 1, `u${i}`, "neutral")
  );
  const displayed = normalizeIntroEvents(fetched, 9);
  const marker = pickNewestMarker(displayed);
  assert.equal(marker?.eventId, 12);
  assert.equal(displayed.length, 9);
  assert.equal(displayed.some((e) => e.eventId === 1), false);
});

test("localStorage marker roundtrip", () => {
  const s = memStorage();
  writeLastSeenMarker(s, "quantum-freeze", { eventId: 77, createdAt: "2026-07-15T12:00:00.000Z" });
  assert.deepEqual(readLastSeenMarker(s, "quantum-freeze"), { eventId: 77, createdAt: "2026-07-15T12:00:00.000Z" });
  const raw = s.getItem(lastSeenMarkerKey("quantum-freeze")!);
  assert.ok(raw);
  assert.deepEqual(JSON.parse(raw!), { eventId: 77, createdAt: "2026-07-15T12:00:00.000Z" });
});

test("refresh mid-animation defers replay while session is fresh", () => {
  const session = memStorage();
  writePlayingSession(session, "bip54", {
    batchId: "batch-1",
    eventIds: [10, 11],
    startedAt: new Date().toISOString(),
  });
  const playing = readPlayingSession(session, "bip54");
  assert.ok(playing);
  assert.equal(
    shouldDeferIntroForPlayingSession(playing, {
      publicEnabled: true,
      debug: { enabled: false, limit: 9 },
    }),
    true
  );
});

test("stale in-progress session does not block a new intro", () => {
  const session = memStorage();
  writePlayingSession(session, "bip54", {
    batchId: "batch-1",
    eventIds: [10],
    startedAt: new Date(Date.now() - 120_000).toISOString(),
  });
  assert.equal(readPlayingSession(session, "bip54"), null);
  assert.equal(
    shouldDeferIntroForPlayingSession(null, {
      publicEnabled: true,
      debug: { enabled: false, limit: 9 },
    }),
    false
  );
});

test("debug mode does not defer for in-progress session", () => {
  const playing = {
    batchId: "batch-1",
    eventIds: [10],
    startedAt: new Date().toISOString(),
  };
  assert.equal(
    shouldDeferIntroForPlayingSession(playing, {
      publicEnabled: true,
      debug: { enabled: true, limit: 9 },
    }),
    false
  );
});

test("no-new-events means intro should not start", () => {
  assert.equal(normalizeIntroEvents([], 9).length, 0);
});

test("reduced motion uses the same staging hold before flight", () => {
  assert.equal(getIntroPhase(1500, true), "hold");
  assert.equal(getIntroPhase(INTRO_TIMING.holdMs - 1, true), "hold");
  assert.equal(getIntroPhase(INTRO_TIMING.holdMs, true), "flying");
});

test("matchEventsToIntroItems reserves final graph coordinates", () => {
  const events = [sampleEvent(10, "u1", "against")];
  const nodes = [
    { x_user_id: "u1", handle: "user10", x: 120, y: 340, side: 24, avatarUrl: "/avatars/u1.jpg" },
  ];
  const items = matchEventsToIntroItems(events, nodes, (e, nodeUrl) => nodeUrl || "/missing.svg");
  assert.equal(items.length, 1);
  assert.equal(items[0]!.finalX, 120);
  assert.equal(items[0]!.finalY, 340);
});

test("intro nodes hidden until landed", () => {
  const hidden = new Set(["u1"]);
  const landed = new Set<string>();
  assert.equal(isIntroNodeHidden("u1", hidden, landed), true);
  landed.add("u1");
  assert.equal(isIntroNodeHidden("u1", hidden, landed), false);
});

test("intro avatar entrance scales and fades with stagger", () => {
  const first = introAvatarEntrance(0, 150, false);
  const second = introAvatarEntrance(1, 150, false);
  assert.ok(first.opacity > second.opacity);
  assert.ok(first.scale > 0.92 && first.scale <= 1);
  const reduced = introAvatarEntrance(0, 150, true);
  assert.equal(reduced.scale, 1);
});

test("intro stance aura uses graph stance colors", () => {
  assert.equal(introStanceAura("against").border, "#ef4444");
  assert.equal(introStanceAura("approve").border, "#22c55e");
  assert.equal(introStanceAura("neutral").border, "#9ca3af");
});

test("intro aria labels preserve accessible names without visible handles", () => {
  assert.match(introAvatarAriaLabel("alice", "approve"), /@alice, stance Approve/);
});

test("arrival flight timing is tunable from shared constants", () => {
  assert.equal(INTRO_FLIGHT_DURATION_MS, 3400);
  assert.equal(INTRO_FLIGHT_STAGGER_MS, 120);
  assert.equal(INTRO_TIMING.flightMs, INTRO_FLIGHT_DURATION_MS);
  assert.equal(INTRO_TIMING.flightStaggerMs, INTRO_FLIGHT_STAGGER_MS);
  assert.equal(INTRO_TIMING.holdMs, 3000);
});

test("countdown dots appear only near end of hold", () => {
  assert.equal(introCountdownDotOpacity(0, "hold", 1000, false), 0);
  assert.ok(introCountdownDotOpacity(0, "hold", 2500, false) > 0.1);
  assert.equal(introCountdownDotOpacity(0, "flying", 3100, false), 0);
});

test("title fades out first, before the panel exit completes", () => {
  // Heading is gone shortly into the flight...
  const headingAtFadeEnd = headingOpacityForPhase(
    "flying",
    INTRO_TIMING.holdMs + INTRO_TIMING.headingFadeOutMs,
    false,
    9
  );
  assert.ok(headingAtFadeEnd < 0.02);
  // ...while the panel exit is scheduled to last far longer (until last landing).
  assert.ok(
    panelFlightExitDurationMs(9, false) > INTRO_TIMING.headingFadeOutMs * 2
  );
});

test("panel exit lasts until the final avatar has landed", () => {
  // Exit duration matches last flightEnd relative to flight start:
  // (n-1)*stagger + flightMs.
  assert.equal(
    panelFlightExitDurationMs(9, false),
    8 * INTRO_FLIGHT_STAGGER_MS + INTRO_FLIGHT_DURATION_MS
  );
  assert.equal(panelFlightExitDurationMs(1, false), INTRO_FLIGHT_DURATION_MS);
  // Reduced motion collapses to the short crossfade.
  assert.equal(
    panelFlightExitDurationMs(9, true),
    INTRO_TIMING.reducedCrossfadeMs
  );
});

test("intro band lift reaches the header vertical midpoint", () => {
  assert.equal(computeIntroBandLiftPx(56), 28);
  assert.equal(computeIntroBandLiftPx(0), 0);
});

test("staging layouts use a tight centered row under the heading", () => {
  const view = {
    cw: 900,
    ch: 600,
    headerHeight: 56,
    scale: 1,
    tx: 0,
    ty: 0,
    stanceCenterX: { against: 200, neutral: 450, approve: 700 },
  };
  const layouts = computeStagingLayouts(
    [
      { xUserId: "a", handle: "short" },
      { xUserId: "b", handle: "mediumname" },
      { xUserId: "c", handle: "verylonghandle" },
    ],
    view
  );
  const a = layouts.get("a")!;
  const b = layouts.get("b")!;
  const c = layouts.get("c")!;
  assert.equal(a.stagingSidePx, b.stagingSidePx);
  assert.equal(b.stagingSidePx, c.stagingSidePx);
  assert.ok(b.sx - a.sx < 70);
  assert.ok(Math.abs((a.sx + c.sx) / 2 - view.cw / 2) < 2);
  const avatarTopY = a.sy - a.stagingSidePx / 2;
  assert.ok(avatarTopY >= INTRO_HEADING_TOP_PX + INTRO_HEADING_HEIGHT_PX + INTRO_HEADING_GAP_PX - 0.5);
});

test("staging panel stays solid through the full 3s hold", () => {
  const holdAt2500 = stagingPanelOpacityForPhase("hold", 2500, 9, false);
  const holdAt2999 = stagingPanelOpacityForPhase("hold", 2999, 9, false);
  // Panel remains fully present through the hold and into flight start; the
  // disappearance is then driven by a CSS transition, not this value.
  const flightStart = stagingPanelOpacityForPhase("flying", INTRO_TIMING.holdMs, 9, false);
  assert.ok(holdAt2500 > 0.9);
  assert.ok(holdAt2999 > 0.9);
  assert.ok(flightStart > 0.9);
  assert.equal(headingOpacityForPhase("hold", 2500, false, 9), 1);
});

test("computeStagingPanelBounds wraps heading and avatar row", () => {
  const view = {
    cw: 900,
    ch: 600,
    headerHeight: 56,
    scale: 1,
    tx: 0,
    ty: 0,
    stanceCenterX: { against: 200, neutral: 450, approve: 700 },
  };
  const panel = computeStagingPanelBounds(9, 48, view);
  assert.ok(panel.w > 200);
  assert.ok(panel.h > 70);
  assert.ok(panel.x > 0);
  assert.ok(panel.x + panel.w < view.cw);
});

test("single-avatar panel is wide enough for the heading text", () => {
  const view = {
    cw: 900,
    ch: 600,
    headerHeight: 56,
    scale: 1,
    tx: 0,
    ty: 0,
    stanceCenterX: { against: 200, neutral: 450, approve: 700 },
  };
  const stagingSidePx = 60;
  const panel = computeStagingPanelBounds(1, stagingSidePx, view);
  const minInner = introHeadingMinContentWidthPx();
  assert.ok(panel.w >= minInner + 32);
  assert.ok(Math.abs(panel.x + panel.w / 2 - view.cw / 2) < 1);
  assert.ok(stagingSidePx + 32 < panel.w);
});

test("flight interpolates avatar size and fades handle label", () => {
  const item = {
    eventId: 1,
    xUserId: "u1",
    handle: "alice",
    stance: "approve" as const,
    createdAt: "2026-07-15T00:00:00.000Z",
    avatarUrl: "/a.jpg",
    finalX: 400,
    finalY: 300,
    finalSide: 20,
    stagingSx: 450,
    stagingSy: 80,
    stagingSidePx: 72,
    flightStart: 1000,
    flightEnd: 2000,
    landed: false,
    opacity: 1,
  };
  const view = {
    cw: 900,
    ch: 600,
    headerHeight: 56,
    scale: 1,
    tx: 0,
    ty: 0,
    stanceCenterX: { against: 200, neutral: 450, approve: 700 },
  };
  const hold = computeFlightScreenPos(item, 500, view, false);
  assert.equal(hold.sidePx, 72);
  assert.equal(hold.labelOpacity, 0);
  const mid = computeFlightScreenPos(item, 1500, view, false);
  assert.ok(mid.sidePx < 72 && mid.sidePx > 20);
  assert.equal(mid.labelOpacity, 0);
  const done = computeFlightScreenPos(item, 2500, view, false);
  assert.equal(done.sidePx, 20);
  assert.equal(done.labelOpacity, 0);
});

test("storage keys: legacy global v2 kept for BIP110 history; per-galaxy v3 keys", () => {
  assert.equal(LAST_SEEN_MARKER_KEY, "consensus_health_last_seen_stance_event_v2");
  assert.equal(PLAYING_SESSION_KEY, "consensus_health_new_stances_playing_v2");
  assert.equal(lastSeenMarkerKey("Quantum-Freeze"), "consensus_health_last_seen_stance_event_v3:quantum-freeze");
  assert.equal(playingSessionKey("bip54"), "consensus_health_new_stances_playing_v3:bip54");
  for (const bad of ["", " ", "../x", "a b", null, undefined]) {
    assert.equal(lastSeenMarkerKey(bad), null);
    assert.equal(playingSessionKey(bad), null);
  }
  assert.equal(INTRO_MAX_USERS, 9);
});

test("markers are independent per galaxy; legacy global marker applies to BIP110 only", () => {
  const s = memStorage();
  const legacy = { eventId: 40, createdAt: "2026-03-01T00:00:00.000Z" };
  s.setItem(LAST_SEEN_MARKER_KEY, JSON.stringify(legacy));
  assert.deepEqual(readLastSeenMarker(s, "bip110"), legacy);
  for (const other of ["bip54", "bip448", "bip460", "quantum-freeze"]) assert.equal(readLastSeenMarker(s, other), null);
  writeLastSeenMarker(s, "bip54", { eventId: 7, createdAt: "2026-07-01T00:00:00.000Z" });
  assert.equal(readLastSeenMarker(s, "quantum-freeze"), null);
  assert.equal(readLastSeenMarker(s, "bip54")!.eventId, 7);
  // A per-galaxy BIP110 marker supersedes the legacy one; the legacy key is never rewritten.
  writeLastSeenMarker(s, "bip110", { eventId: 41, createdAt: "2026-03-02T00:00:00.000Z" });
  assert.equal(readLastSeenMarker(s, "bip110")!.eventId, 41);
  assert.deepEqual(JSON.parse(s.getItem(LAST_SEEN_MARKER_KEY)!), legacy);
  // Invalid scope never reads or writes anything.
  writeLastSeenMarker(s, "", { eventId: 99, createdAt: "2026-07-01T00:00:00.000Z" });
  assert.equal(readLastSeenMarker(s, ""), null);
});

test("playing sessions are independent per galaxy", () => {
  const session = memStorage();
  writePlayingSession(session, "bip54", { batchId: "b", eventIds: [3], startedAt: new Date().toISOString() });
  assert.ok(readPlayingSession(session, "bip54"));
  assert.equal(readPlayingSession(session, "quantum-freeze"), null);
  clearPlayingSession(session, "quantum-freeze");
  assert.ok(readPlayingSession(session, "bip54"));
  clearPlayingSession(session, "bip54");
  assert.equal(readPlayingSession(session, "bip54"), null);
});

test("session locks: per galaxy, owner-only release, stale A→B→A request cannot free the newer lock", () => {
  resetIntroSessionLockForTests();
  const a1 = lockIntroSession("bip54");
  assert.ok(a1);
  assert.equal(lockIntroSession("bip54"), null, "duplicate start in the same page load");
  assert.ok(lockIntroSession("quantum-freeze"), "other galaxy independent");
  // Navigation away aborts A's fetch and frees A immediately.
  assert.equal(releaseIntroSessionLock("bip54", a1), true);
  const a2 = lockIntroSession("bip54");
  assert.ok(a2);
  // The stale first request finishes later: its release is a no-op.
  assert.equal(releaseIntroSessionLock("bip54", a1), false);
  assert.equal(lockIntroSession("bip54"), null, "newer request still owns the lock");
  assert.equal(releaseIntroSessionLock("bip54", null), false);
  assert.equal(releaseIntroSessionLock("bip54", a2), true);
  assert.equal(lockIntroSession(""), null);
  resetIntroSessionLockForTests();
});

test("marker: newest displayed, but never past a deferred (filtered or unlanded) event", () => {
  const ev = (id: number) => ({ eventId: id, createdAt: sampleEvent(id, `u${id}`, "neutral").createdAt });
  assert.deepEqual(resolveIntroMarker({ displayed: [ev(3), ev(9), ev(5)] }), ev(9));
  // Deferred event 6 must stay unseen: stop at the newest displayed older than it.
  assert.deepEqual(resolveIntroMarker({ displayed: [ev(3), ev(9), ev(5)], deferred: [ev(6)] }), ev(5));
  assert.equal(resolveIntroMarker({ displayed: [ev(7), ev(9)], deferred: [ev(6)] }), null);
  assert.equal(resolveIntroMarker({ displayed: [] }), null);
  // Interrupted mid-flight: only landed are displayed, unlanded deferred.
  assert.deepEqual(resolveIntroMarker({ displayed: [ev(2)], deferred: [ev(8), ev(4)] }), ev(2));
});

test("deferred events = in the galaxy roster but not drawn; non-roster accounts are not deferred", () => {
  const events = [sampleEvent(1, "drawn", "against"), sampleEvent(2, "hidden", "neutral"), sampleEvent(3, "gone", "approve")];
  const deferred = deferredIntroEvents(
    events,
    [{ xUserId: "drawn", handle: "userdrawn" }],
    [{ x_user_id: "drawn" }, { handle: "user2" }]
  );
  assert.deepEqual(deferred.map((e) => e.xUserId), ["hidden"]);
});

import { computeStagingGrid, STAGING_ROW_GAP_PX } from "./newStancesIntro.js";

test("staging wraps into balanced, centred rows that stay inside the viewport without overlaps", () => {
  const views = [
    { cw: 320, ch: 568 },
    { cw: 390, ch: 844 },
    { cw: 844, ch: 390 },
    { cw: 1280, ch: 800 },
  ];
  for (const v of views) {
    const view = {
      ...v,
      headerHeight: 56,
      scale: 1,
      tx: 0,
      ty: 0,
      stanceCenterX: { against: v.cw * 0.25, neutral: v.cw * 0.5, approve: v.cw * 0.75 },
    };
    for (let count = 1; count <= INTRO_MAX_USERS; count++) {
      const items = Array.from({ length: count }, (_, i) => ({ xUserId: `u${i}`, handle: `h${i}` }));
      const layouts = [...computeStagingLayouts(items, view).values()];
      const { side, perRow, rows } = computeStagingGrid(count, view);
      assert.equal(layouts.length, count);
      assert.ok(side >= 42, `${v.cw}: readable size (${side})`);
      assert.equal(rows, Math.ceil(count / perRow));
      // Balanced: row lengths differ by at most one.
      const perRowCounts = new Map<number, number>();
      for (const l of layouts) perRowCounts.set(l.sy, (perRowCounts.get(l.sy) || 0) + 1);
      const lengths = [...perRowCounts.values()];
      assert.ok(Math.max(...lengths) - Math.min(...lengths) <= 1, `${v.cw}/${count}: balanced rows ${lengths}`);
      // Inside the viewport, no overlaps.
      for (const l of layouts) {
        assert.ok(l.sx - side / 2 >= 0 && l.sx + side / 2 <= v.cw, `${v.cw}/${count}: inside horizontally`);
      }
      for (let i = 0; i < layouts.length; i++)
        for (let j = i + 1; j < layouts.length; j++) {
          const a = layouts[i]!, b = layouts[j]!;
          assert.ok(Math.abs(a.sx - b.sx) >= side || Math.abs(a.sy - b.sy) >= side, `${v.cw}/${count}: no overlap`);
        }
      // Each row is centred.
      for (const sy of perRowCounts.keys()) {
        const row = layouts.filter((l) => l.sy === sy);
        const mid = (Math.min(...row.map((l) => l.sx)) + Math.max(...row.map((l) => l.sx))) / 2;
        assert.ok(Math.abs(mid - v.cw / 2) < 1, `${v.cw}/${count}: row centred`);
      }
      // The panel covers every staged avatar and fits on screen.
      const panel = computeStagingPanelBounds(count, side, view);
      assert.ok(panel.x >= 0 && panel.x + panel.w <= v.cw, `${v.cw}/${count}: panel width`);
      assert.ok(panel.y + panel.h <= v.ch, `${v.cw}/${count}: panel height`);
      for (const l of layouts) assert.ok(l.sy + side / 2 <= panel.y + panel.h, `${v.cw}/${count}: avatar inside panel`);
      if (rows > 1) {
        const ys = [...perRowCounts.keys()].sort((a, b) => a - b);
        assert.ok(Math.abs(ys[1]! - ys[0]! - (side + STAGING_ROW_GAP_PX)) < 1e-9);
      }
    }
  }
  // A narrow phone with the full batch really wraps (the previous single row
  // shrank to the 42 px floor and overflowed 320 px).
  const narrow = computeStagingGrid(9, { cw: 320, ch: 568, headerHeight: 56, scale: 1, tx: 0, ty: 0, stanceCenterX: { against: 0, neutral: 0, approve: 0 } });
  assert.ok(narrow.rows >= 2);
});

import { refreshIntroLandingTargets } from "./newStancesIntro.js";

function introItem(xUserId: string, landed = false) {
  return {
    eventId: 1,
    xUserId,
    handle: xUserId,
    stance: "approve" as const,
    createdAt: "2026-01-01T00:00:00Z",
    avatarUrl: "",
    finalX: -1,
    finalY: -1,
    finalSide: 10,
    stagingSx: 0,
    stagingSy: 0,
    stagingSidePx: 48,
    flightStart: 0,
    flightEnd: 0,
    landed,
    opacity: 1,
  };
}

test("landing targets: live base positions are used (never a displaced spot)", () => {
  const items = [introItem("1"), introItem("2")];
  const nodes = [
    { x_user_id: "1", x: 105, y: 205, side: 20 },
    { x_user_id: "2", x: 300, y: 400, side: 30 },
  ];
  const base = new Map([[nodes[0]!, { x: 100, y: 200 }]]); // node 1 pushed by a selection
  const ok = refreshIntroLandingTargets(items, nodes, (n) => base.get(n) ?? { x: n.x, y: n.y }, true);
  assert.equal(ok, true);
  assert.deepEqual([items[0]!.finalX, items[0]!.finalY, items[0]!.finalSide], [100, 200, 20]);
  assert.deepEqual([items[1]!.finalX, items[1]!.finalY, items[1]!.finalSide], [300, 400, 30]);
});

test("landing targets: a target that disappeared before takeoff → nothing changes, caller interrupts", () => {
  const items = [introItem("1"), introItem("gone")];
  const nodes = [{ x_user_id: "1", x: 10, y: 20, side: 5 }];
  const ok = refreshIntroLandingTargets(items, nodes, (n) => ({ x: n.x, y: n.y }), true);
  assert.equal(ok, false);
  assert.equal(items[0]!.finalX, -1, "all-or-nothing: no partial update");
});

test("landing targets: foreign scene or non-finite position → refused", () => {
  const items = [introItem("1")];
  const nodes = [{ x_user_id: "1", x: 10, y: 20, side: 5 }];
  assert.equal(refreshIntroLandingTargets(items, nodes, (n) => ({ x: n.x, y: n.y }), false), false);
  assert.equal(refreshIntroLandingTargets(items, nodes, () => ({ x: Number.NaN, y: 1 }), true), false);
});

test("landing targets: already-landed items are left alone and do not need a node", () => {
  const items = [introItem("landed", true), introItem("1")];
  const nodes = [{ x_user_id: "1", x: 10, y: 20, side: 5 }];
  assert.equal(refreshIntroLandingTargets(items, nodes, (n) => ({ x: n.x, y: n.y }), true), true);
  assert.equal(items[0]!.finalX, -1);
  assert.equal(items[1]!.finalX, 10);
});
