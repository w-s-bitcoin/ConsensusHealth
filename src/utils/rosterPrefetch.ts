/**
 * Owned roster prefetch cache. The idea of prefetching a question's roster on
 * navigation intent comes from contributor PR #2 ("Keep the app mounted on
 * question switch and prefetch rosters", w-s-bitcoin); this is a rewrite with
 * explicit ownership, cancellation and invalidation.
 *
 * Why not a Map + TTL: a TTL alone never times out a pending request, a consumed
 * entry would lose its abort/invalidation owner, and a response could outlive the
 * session or a local write that should have superseded it.
 *
 * Ownership rules:
 * - Two generations owned here: `session` (trusted identity changed) and `write`
 *   (any local roster write or forced reload). Every entry is stamped with both
 *   when its request starts; it is valid only while both are unchanged.
 * - `live` holds every entry whose request has not settled, INCLUDING entries
 *   already handed to a consumer. Invalidation aborts all of them, so taking an
 *   entry out of `stored` never loses abort / timeout / invalidation ownership.
 * - Each request has its own AbortController and a hard pending timeout that
 *   aborts it whether or not it has been consumed. Freshness counts from settle.
 * - Single use: `take` removes the entry from `stored`. Failed, cancelled, stale
 *   or generation-mismatched entries are never returned as data; the consumer
 *   then performs a normal fresh load.
 * - Budget: at most `maxPending` requests in flight and `maxStored` stored
 *   entries (oldest evicted and aborted), a per-id failure cooldown and a rolling
 *   per-minute cap.
 */

export type PrefetchStatus = "pending" | "ok" | "failed" | "cancelled";

export type PrefetchEntry<T> = {
  readonly proposalId: string;
  readonly session: number;
  readonly write: number;
  status: PrefetchStatus;
  startedAt: number;
  settledAt: number;
  value: T | null;
  controller: AbortController;
  timer: unknown;
  done: Promise<void>;
  /**
   * Resolves the moment this module cancels the entry (timeout, invalidation,
   * eviction). Waiters race it, so cancellation completes for them even if the
   * underlying loader ignores its abort signal and never settles.
   */
  cancelled: Promise<void>;
  resolveCancelled: () => void;
};

export type PrefetchResult<T> = { status: "ok"; value: T } | { status: "miss" };

export type RosterPrefetchOptions<T> = {
  loader: (proposalId: string, signal: AbortSignal) => Promise<T>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  freshMs?: number;
  pendingTimeoutMs?: number;
  maxStored?: number;
  maxPending?: number;
  failureCooldownMs?: number;
  perMinute?: number;
};

export type Generations = { session: number; write: number };

export function createRosterPrefetch<T>(opts: RosterPrefetchOptions<T>) {
  const now = opts.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const freshMs = opts.freshMs ?? 15_000;
  const pendingTimeoutMs = opts.pendingTimeoutMs ?? 8_000;
  const maxStored = Math.max(1, opts.maxStored ?? 2);
  const maxPending = Math.max(1, opts.maxPending ?? 1);
  const failureCooldownMs = opts.failureCooldownMs ?? 15_000;
  const perMinute = Math.max(1, opts.perMinute ?? 6);

  let session = 0;
  let write = 0;
  const stored = new Map<string, PrefetchEntry<T>>();
  const live = new Set<PrefetchEntry<T>>();
  const failedAt = new Map<string, number>();
  let starts: number[] = [];

  function cancel(entry: PrefetchEntry<T>) {
    if (entry.status === "pending") entry.status = "cancelled";
    if (entry.timer != null) clearTimer(entry.timer);
    entry.timer = null;
    try {
      entry.controller.abort();
    } catch {
      /* ignore */
    }
    live.delete(entry);
    entry.resolveCancelled();
  }

  function isValid(entry: PrefetchEntry<T> | null | undefined): entry is PrefetchEntry<T> {
    return Boolean(entry) && entry!.session === session && entry!.write === write;
  }

  function invalidateAll() {
    for (const entry of [...live]) cancel(entry);
    for (const entry of stored.values()) cancel(entry);
    stored.clear();
  }

  function pendingCount() {
    let n = 0;
    for (const e of live) if (e.status === "pending") n += 1;
    return n;
  }

  function prefetch(proposalId: string): boolean {
    const id = String(proposalId || "").trim();
    if (!id) return false;
    const t = now();
    const existing = stored.get(id);
    if (existing && isValid(existing)) {
      if (existing.status === "pending") return false;
      if (existing.status === "ok" && t - existing.settledAt < freshMs) return false;
    }
    const lastFail = failedAt.get(id);
    if (lastFail != null && t - lastFail < failureCooldownMs) return false;
    starts = starts.filter((s) => t - s < 60_000);
    if (starts.length >= perMinute) return false;
    if (pendingCount() >= maxPending) return false;
    if (existing) {
      stored.delete(id);
      cancel(existing);
    }
    while (stored.size >= maxStored) {
      const oldestKey = stored.keys().next().value as string;
      const oldest = stored.get(oldestKey)!;
      stored.delete(oldestKey);
      cancel(oldest);
    }
    starts.push(t);
    const controller = new AbortController();
    let resolveCancelled = () => {};
    const cancelled = new Promise<void>((resolve) => {
      resolveCancelled = resolve;
    });
    const entry = {
      proposalId: id,
      session,
      write,
      status: "pending",
      startedAt: t,
      settledAt: 0,
      value: null,
      controller,
      timer: null,
      done: Promise.resolve(),
      cancelled,
      resolveCancelled,
    } as PrefetchEntry<T>;
    entry.timer = setTimer(() => {
      entry.timer = null;
      if (entry.status === "pending") cancel(entry);
    }, pendingTimeoutMs);
    entry.done = (async () => {
      try {
        const value = await opts.loader(id, controller.signal);
        if (entry.status !== "pending" || controller.signal.aborted) return;
        entry.value = value;
        entry.status = "ok";
      } catch {
        if (entry.status !== "pending" || controller.signal.aborted) return;
        entry.status = "failed";
        failedAt.set(id, now());
      } finally {
        if (entry.status === "pending") entry.status = "cancelled";
        entry.settledAt = now();
        if (entry.timer != null) clearTimer(entry.timer);
        entry.timer = null;
        live.delete(entry);
        if (entry.status !== "ok" && stored.get(id) === entry) stored.delete(id);
      }
    })();
    stored.set(id, entry);
    live.add(entry);
    return true;
  }

  /** Remove and return the stored entry for `proposalId` (still owned via `live` until settled). */
  function take(proposalId: string): PrefetchEntry<T> | null {
    const id = String(proposalId || "").trim();
    const entry = stored.get(id) || null;
    if (!entry) return null;
    stored.delete(id);
    if (!isValid(entry)) {
      cancel(entry);
      return null;
    }
    if (entry.status === "ok" && now() - entry.settledAt >= freshMs) return null;
    if (entry.status === "failed" || entry.status === "cancelled") return null;
    return entry;
  }

  /**
   * Wait for a taken entry, raced against (a) the entry's own settlement, (b)
   * this module cancelling it (timeout, invalidation, eviction) and (c) the
   * consumer's abort signal. So the wait always ends within the hard pending
   * timeout even if the loader never settles. If the consumer is aborted the
   * entry is aborted too (it has no other use). Only a valid, successful
   * result is returned as data.
   */
  async function awaitEntry(entry: PrefetchEntry<T>, signal?: AbortSignal): Promise<PrefetchResult<T>> {
    if (signal?.aborted) {
      cancel(entry);
      return { status: "miss" };
    }
    if (entry.status === "pending") {
      let onAbort: (() => void) | null = null;
      const aborted = new Promise<void>((resolve) => {
        if (!signal) return;
        onAbort = () => {
          cancel(entry);
          resolve();
        };
        signal.addEventListener("abort", onAbort, { once: true });
      });
      await Promise.race([entry.done, entry.cancelled, aborted]);
      if (signal && onAbort) signal.removeEventListener("abort", onAbort);
    }
    if (entry.status === "ok" && isValid(entry) && entry.value != null) {
      return { status: "ok", value: entry.value };
    }
    return { status: "miss" };
  }

  return {
    prefetch,
    take,
    awaitEntry,
    isValid,
    /** Trusted identity changed (sign-in, sign-out, different account). */
    bumpSession() {
      session += 1;
      invalidateAll();
    },
    /** A local roster write or forced reload happened. */
    bumpWrite() {
      write += 1;
      invalidateAll();
    },
    /** Owner teardown (App unmount): abort and drop every entry, stored or consumed. */
    dispose() {
      session += 1;
      invalidateAll();
    },
    generations(): Generations {
      return { session, write };
    },
    sameGenerations(g: Generations) {
      return g.session === session && g.write === write;
    },
    /** Test/diagnostic view. */
    debugState() {
      return { stored: stored.size, live: live.size, session, write, recentStarts: starts.length };
    },
  };
}

export type RosterPrefetch<T> = ReturnType<typeof createRosterPrefetch<T>>;

/** Thrown when every attempt was superseded by a newer session/write generation. */
export class RosterSupersededError extends Error {
  code = "roster_superseded";
  constructor() {
    super("roster_superseded");
    this.name = "RosterSupersededError";
  }
}

/**
 * Consumer for a question's roster load. Prefers a valid prefetched result,
 * otherwise loads fresh. A payload is APPLIED (via `apply`, called synchronously
 * in the same continuation as the generation check, so nothing can interleave
 * between validation and application) only if no session change or local write
 * happened while it was in flight; an obsolete payload is dropped and fetched
 * again. The attempt budget never waives that check: when it is exhausted the
 * load fails with RosterSupersededError (the caller shows its normal error +
 * Retry), never with mismatched data.
 * Returns true when applied, false when the caller's signal was aborted.
 */
export async function loadRosterWithPrefetch<T>(
  prefetch: RosterPrefetch<T>,
  proposalId: string,
  load: (proposalId: string, signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
  apply: (value: T) => void,
  maxFreshAttempts = 3
): Promise<boolean> {
  const prefetched = prefetch.take(proposalId);
  if (prefetched) {
    const gens = prefetch.generations();
    const result = await prefetch.awaitEntry(prefetched, signal);
    if (signal.aborted) return false;
    if (result.status === "ok" && prefetch.isValid(prefetched) && prefetch.sameGenerations(gens)) {
      apply(result.value);
      return true;
    }
  }
  for (let attempt = 0; attempt < Math.max(1, maxFreshAttempts); attempt += 1) {
    const gens = prefetch.generations();
    const value = await load(proposalId, signal);
    if (signal.aborted) return false;
    if (prefetch.sameGenerations(gens)) {
      apply(value);
      return true;
    }
  }
  throw new RosterSupersededError();
}
