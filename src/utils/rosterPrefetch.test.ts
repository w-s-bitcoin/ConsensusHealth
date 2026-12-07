import test from "node:test";
import assert from "node:assert/strict";
import { createRosterPrefetch } from "./rosterPrefetch.js";

type Deferred = {
  id: string;
  signal: AbortSignal;
  resolve: (v: string[]) => void;
  reject: (e: unknown) => void;
};

function harness(overrides: Record<string, number> = {}) {
  let clock = 1_000;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let nextTimer = 1;
  const calls: Deferred[] = [];
  const pf = createRosterPrefetch<string[]>({
    loader: (id, signal) =>
      new Promise<string[]>((resolve, reject) => {
        calls.push({ id, signal, resolve, reject });
        signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      }),
    now: () => clock,
    setTimer: (fn, ms) => {
      const h = nextTimer++;
      timers.set(h, { at: clock + ms, fn });
      return h;
    },
    clearTimer: (h) => {
      timers.delete(h as number);
    },
    ...overrides,
  });
  const advance = (ms: number) => {
    clock += ms;
    for (const [h, t] of [...timers]) {
      if (t.at <= clock) {
        timers.delete(h);
        t.fn();
      }
    }
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));
  return { pf, calls, advance, flush, timers };
}

test("fresh hit: a settled prefetch is handed out once, then gone", async () => {
  const { pf, calls, flush } = harness();
  assert.equal(pf.prefetch("bip54"), true);
  calls[0]!.resolve(["a"]);
  await flush();
  const entry = pf.take("bip54");
  assert.ok(entry);
  assert.deepEqual(await pf.awaitEntry(entry!), { status: "ok", value: ["a"] });
  assert.equal(pf.take("bip54"), null, "single use");
});

test("stale miss: an ok entry older than the freshness window is not returned", async () => {
  const { pf, calls, flush, advance } = harness({ freshMs: 15_000 });
  pf.prefetch("bip54");
  calls[0]!.resolve(["a"]);
  await flush();
  advance(15_001);
  assert.equal(pf.take("bip54"), null);
});

test("pending entry is handed out and resolves for the consumer", async () => {
  const { pf, calls } = harness();
  pf.prefetch("bip54");
  const entry = pf.take("bip54")!;
  assert.equal(entry.status, "pending");
  const result = pf.awaitEntry(entry);
  calls[0]!.resolve(["x"]);
  assert.deepEqual(await result, { status: "ok", value: ["x"] });
});

test("hard pending timeout aborts a hung request before take()", async () => {
  const { pf, calls, advance, flush } = harness({ pendingTimeoutMs: 8_000 });
  pf.prefetch("bip54");
  advance(8_000);
  await flush();
  assert.equal(calls[0]!.signal.aborted, true);
  assert.equal(pf.take("bip54"), null, "a hung request is never handed out");
  assert.equal(pf.debugState().live, 0);
});

test("hard pending timeout still aborts AFTER take() (consumed entries keep their owner)", async () => {
  const { pf, calls, advance } = harness({ pendingTimeoutMs: 8_000 });
  pf.prefetch("bip54");
  const entry = pf.take("bip54")!;
  const result = pf.awaitEntry(entry);
  advance(8_000);
  assert.deepEqual(await result, { status: "miss" });
  assert.equal(calls[0]!.signal.aborted, true);
  calls[0]!.resolve(["late"]); // a late body is ignored
  assert.equal(entry.status, "cancelled");
});

test("failure: not returned, and the same id cools down before another attempt", async () => {
  const { pf, calls, flush, advance } = harness({ failureCooldownMs: 15_000 });
  pf.prefetch("bip54");
  calls[0]!.reject(new Error("500"));
  await flush();
  assert.equal(pf.take("bip54"), null);
  assert.equal(pf.prefetch("bip54"), false, "cool-down");
  advance(15_001);
  assert.equal(pf.prefetch("bip54"), true);
});

test("session change while a CONSUMED entry is pending: aborted and never valid", async () => {
  const { pf, calls } = harness();
  pf.prefetch("bip54");
  const entry = pf.take("bip54")!;
  const result = pf.awaitEntry(entry);
  pf.bumpSession(); // signed out / another account
  assert.equal(calls[0]!.signal.aborted, true);
  assert.deepEqual(await result, { status: "miss" });
  assert.equal(pf.isValid(entry), false);
  assert.equal(pf.debugState().live, 0);
});

test("local write while a CONSUMED entry is pending: aborted, late resolution ignored", async () => {
  const { pf, calls, flush } = harness();
  pf.prefetch("bip54");
  const entry = pf.take("bip54")!;
  const gens = pf.generations();
  const result = pf.awaitEntry(entry);
  pf.bumpWrite(); // own stance save
  calls[0]!.resolve(["pre-write"]);
  await flush();
  assert.deepEqual(await result, { status: "miss" });
  assert.equal(pf.sameGenerations(gens), false, "the consumer sees the write and refetches");
});

test("invalidation leaves nothing live and no timers armed", async () => {
  const { pf, timers } = harness({ maxPending: 1, maxStored: 2 });
  pf.prefetch("bip54");
  pf.bumpWrite();
  assert.equal(pf.debugState().live, 0);
  assert.equal(pf.debugState().stored, 0);
  assert.equal(timers.size, 0);
});

test("eviction aborts the oldest stored entry; at most one request in flight", async () => {
  const { pf, calls, flush } = harness({ maxPending: 1, maxStored: 2 });
  assert.equal(pf.prefetch("a"), true);
  assert.equal(pf.prefetch("b"), false, "second request waits while one is in flight");
  calls[0]!.resolve(["A"]);
  await flush();
  assert.equal(pf.prefetch("b"), true);
  calls[1]!.resolve(["B"]);
  await flush();
  assert.equal(pf.prefetch("c"), true);
  assert.equal(pf.take("a"), null, "oldest evicted");
  assert.ok(pf.take("b"));
});

test("per-minute cap bounds hover sweeps", async () => {
  const { pf, calls, flush, advance } = harness({ perMinute: 3, maxStored: 10 });
  for (const id of ["a", "b", "c"]) {
    assert.equal(pf.prefetch(id), true);
    calls[calls.length - 1]!.resolve([id]);
    await flush();
  }
  assert.equal(pf.prefetch("d"), false);
  advance(60_001);
  assert.equal(pf.prefetch("d"), true);
});

test("consumer abort while waiting aborts the entry and resolves (no unhandled rejection)", async () => {
  const { pf, calls } = harness();
  pf.prefetch("bip54");
  const entry = pf.take("bip54")!;
  const ac = new AbortController();
  const result = pf.awaitEntry(entry, ac.signal);
  ac.abort();
  assert.deepEqual(await result, { status: "miss" });
  assert.equal(calls[0]!.signal.aborted, true);
});

/** A loader that ignores abort and never settles (worst-case hung request). */
function hungHarness(overrides: Record<string, number> = {}) {
  let clock = 1_000;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let nextTimer = 1;
  const signals: AbortSignal[] = [];
  const pf = createRosterPrefetch<string[]>({
    loader: (_id, signal) => {
      signals.push(signal);
      return new Promise<string[]>(() => {});
    },
    now: () => clock,
    setTimer: (fn, ms) => {
      const h = nextTimer++;
      timers.set(h, { at: clock + ms, fn });
      return h;
    },
    clearTimer: (h) => {
      timers.delete(h as number);
    },
    ...overrides,
  });
  const advance = (ms: number) => {
    clock += ms;
    for (const [h, t] of [...timers]) {
      if (t.at <= clock) {
        timers.delete(h);
        t.fn();
      }
    }
  };
  return { pf, signals, advance };
}

test("consumed never-settling loader: the hard timeout alone releases the waiter", async () => {
  const { pf, signals, advance } = hungHarness({ pendingTimeoutMs: 8_000 });
  pf.prefetch("bip54");
  const entry = pf.take("bip54")!;
  const result = pf.awaitEntry(entry); // no consumer signal at all
  advance(8_000);
  assert.deepEqual(await result, { status: "miss" });
  assert.equal(signals[0]!.aborted, true);
  assert.equal(pf.debugState().live, 0);
});

test("consumed never-settling loader: invalidation alone releases the waiter", async () => {
  for (const bump of ["bumpWrite", "bumpSession"] as const) {
    const { pf, signals } = hungHarness();
    pf.prefetch("bip54");
    const entry = pf.take("bip54")!;
    const result = pf.awaitEntry(entry);
    pf[bump]();
    assert.deepEqual(await result, { status: "miss" }, bump);
    assert.equal(signals[0]!.aborted, true, bump);
  }
});

test("an entry started under an older generation is never taken", async () => {
  const { pf, calls, flush } = harness();
  pf.prefetch("bip54");
  calls[0]!.resolve(["a"]);
  await flush();
  pf.bumpSession();
  assert.equal(pf.take("bip54"), null);
});

// --- Consumer: loadRosterWithPrefetch -------------------------------------------

import { loadRosterWithPrefetch, RosterSupersededError } from "./rosterPrefetch.js";

/**
 * Records what was applied and whether the generations were still current at the
 * exact moment of application (the caller's setAccounts point).
 */
function applier(pf: ReturnType<typeof harness>["pf"]) {
  const applied: Array<{ value: string[]; current: boolean }> = [];
  let expected = pf.generations();
  return {
    applied,
    stamp() {
      expected = pf.generations();
    },
    apply: (value: string[]) => applied.push({ value, current: pf.sameGenerations(expected) }),
  };
}

test("consumer: a valid prefetched roster is applied without a fresh request", async () => {
  const { pf, calls, flush } = harness();
  pf.prefetch("bip54");
  calls[0]!.resolve(["pre"]);
  await flush();
  let fresh = 0;
  const a = applier(pf);
  const ok = await loadRosterWithPrefetch(pf, "bip54", async () => {
    fresh += 1;
    return ["fresh"];
  }, new AbortController().signal, a.apply);
  assert.equal(ok, true);
  assert.deepEqual(a.applied, [{ value: ["pre"], current: true }]);
  assert.equal(fresh, 0);
});

test("consumer: a write during the prefetch drops it; recovery is a fresh load", async () => {
  const { pf, calls } = harness();
  pf.prefetch("bip54");
  const applied: string[][] = [];
  const pending = loadRosterWithPrefetch(pf, "bip54", async () => ["fresh-after-write"], new AbortController().signal, (v) => applied.push(v));
  pf.bumpWrite();
  calls[0]!.resolve(["pre-write"]);
  assert.equal(await pending, true);
  assert.deepEqual(applied, [["fresh-after-write"]], "fresh recovery, never the obsolete payload");
});

test("consumer: a write during a fresh load refetches, and only the post-write payload is applied", async () => {
  const { pf } = harness();
  let n = 0;
  const applied: string[][] = [];
  await loadRosterWithPrefetch(pf, "bip54", async () => {
    n += 1;
    if (n === 1) pf.bumpWrite(); // the write lands while the first request is in flight
    return [`attempt${n}`];
  }, new AbortController().signal, (v) => applied.push(v));
  assert.deepEqual(applied, [["attempt2"]]);
});

test("consumer: invalidation between load resolution and application is caught (no async gap)", async () => {
  for (const bump of ["bumpWrite", "bumpSession"] as const) {
    const { pf } = harness();
    let n = 0;
    const a = applier(pf);
    await loadRosterWithPrefetch(pf, "bip54", async () => {
      n += 1;
      // The invalidation runs after the request resolved but before the helper's
      // continuation can apply the result.
      if (n === 1) queueMicrotask(() => pf[bump]());
      return [`attempt${n}`];
    }, new AbortController().signal, (v) => {
      a.stamp();
      a.apply(v);
    });
    assert.deepEqual(a.applied.map((x) => x.value), [["attempt2"]], `${bump}: the pre-invalidation payload was not applied`);
    assert.equal(a.applied[0]!.current, true);
  }
});

test("consumer: invalidation on EVERY attempt (> 2) never applies mismatched data", async () => {
  for (const bump of ["bumpWrite", "bumpSession"] as const) {
    const { pf } = harness();
    let n = 0;
    const applied: string[][] = [];
    await assert.rejects(
      loadRosterWithPrefetch(pf, "bip54", async () => {
        n += 1;
        pf[bump]();
        return [`stale${n}`];
      }, new AbortController().signal, (v) => applied.push(v), 5),
      (err: unknown) => err instanceof RosterSupersededError,
      `${bump}: budget exhausted → error (Retry), not stale data`
    );
    assert.equal(n, 5, `${bump}: every attempt was made`);
    assert.deepEqual(applied, [], `${bump}: nothing applied`);
  }
});

test("consumer: caller abort applies nothing", async () => {
  const { pf } = harness();
  const ac = new AbortController();
  const applied: string[][] = [];
  const ok = await loadRosterWithPrefetch(pf, "bip54", async () => {
    ac.abort();
    return ["late"];
  }, ac.signal, (v) => applied.push(v));
  assert.equal(ok, false);
  assert.deepEqual(applied, []);
});

test("consumer: a hung consumed prefetch times out and recovers with a fresh load", async () => {
  const { pf, advance } = hungHarness({ pendingTimeoutMs: 8_000 });
  pf.prefetch("bip54");
  const applied: string[][] = [];
  const pending = loadRosterWithPrefetch(pf, "bip54", async () => ["fresh"], new AbortController().signal, (v) => applied.push(v));
  advance(8_000);
  assert.equal(await pending, true);
  assert.deepEqual(applied, [["fresh"]]);
});

test("dispose (App unmount) aborts stored and consumed entries", async () => {
  const { pf, signals } = hungHarness();
  pf.prefetch("a");
  const consumed = pf.take("a")!;
  const wait = pf.awaitEntry(consumed);
  pf.dispose();
  assert.deepEqual(await wait, { status: "miss" });
  assert.equal(signals[0]!.aborted, true);
  assert.equal(pf.debugState().live, 0);
});
