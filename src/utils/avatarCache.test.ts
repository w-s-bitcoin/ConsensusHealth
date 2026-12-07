import test from "node:test";
import assert from "node:assert/strict";
import {
  __resetAvatarCacheForTests,
  canonicalAvatarSrc,
  getAvatarCacheSize,
  getAvatarLoadConcurrency,
  getAvatarPrioritized,
  preloadAvatarUrls,
  setAvatarLoadConcurrency,
} from "./avatarCache.js";

class FakeImage {
  static instances: FakeImage[] = [];
  src = "";
  complete = false;
  naturalWidth = 0;
  decoding = "async";
  referrerPolicy = "";
  loading = "";
  private listeners = new Map<string, Set<() => void>>();
  private attrs = new Map<string, string>();

  constructor() {
    FakeImage.instances.push(this);
  }

  addEventListener(type: string, fn: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }

  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }

  getAttribute(name: string) {
    return this.attrs.has(name) ? this.attrs.get(name)! : null;
  }

  decode() {
    return Promise.resolve();
  }

  trigger(type: "load" | "error") {
    if (type === "load") {
      this.complete = true;
      this.naturalWidth = 32;
    }
    for (const fn of this.listeners.get(type) || []) fn();
  }
}

test("canonicalAvatarSrc strips hash and trims", () => {
  assert.equal(canonicalAvatarSrc("  /avatars/a.jpg#x  "), "/avatars/a.jpg");
});

test("getAvatarPrioritized dedupes concurrent requests for the same URL", () => {
  __resetAvatarCacheForTests();
  FakeImage.instances = [];
  const PrevImage = globalThis.Image;
  globalThis.Image = FakeImage as unknown as typeof Image;
  try {
    setAvatarLoadConcurrency(2);
    const a = getAvatarPrioritized("/avatars/one.jpg", 10);
    const b = getAvatarPrioritized("/avatars/one.jpg", 10);
    assert.equal(a, b);
    assert.equal(FakeImage.instances.length, 1);
    assert.equal(getAvatarCacheSize(), 1);
  } finally {
    globalThis.Image = PrevImage;
    __resetAvatarCacheForTests();
  }
});

test("preloadAvatarUrls respects concurrency bound", () => {
  __resetAvatarCacheForTests();
  FakeImage.instances = [];
  const PrevImage = globalThis.Image;
  globalThis.Image = FakeImage as unknown as typeof Image;
  try {
    setAvatarLoadConcurrency(2);
    assert.equal(getAvatarLoadConcurrency(), 2);
    preloadAvatarUrls(
      ["/avatars/a.jpg", "/avatars/b.jpg", "/avatars/c.jpg", "/avatars/d.jpg"],
      { priority: 20 }
    );
    // Only two should have src assigned while in-flight slots are full.
    const assigned = FakeImage.instances.filter((img) => img.getAttribute("data-ch-src") === "1");
    assert.ok(assigned.length <= 2);
    // Completing one should allow another to start.
    assigned[0]?.trigger("load");
    const assignedAfter = FakeImage.instances.filter((img) => img.getAttribute("data-ch-src") === "1");
    assert.ok(assignedAfter.length >= 2);
  } finally {
    globalThis.Image = PrevImage;
    __resetAvatarCacheForTests();
  }
});

test("new Image complete-before-src is not treated as a loaded failure", () => {
  __resetAvatarCacheForTests();
  FakeImage.instances = [];
  const PrevImage = globalThis.Image;
  globalThis.Image = FakeImage as unknown as typeof Image;
  try {
    setAvatarLoadConcurrency(4);
    const img = getAvatarPrioritized("/avatars/pending.jpg", 5) as unknown as FakeImage;
    // Browser semantics: brand-new Image is complete with naturalWidth 0.
    assert.equal(img.complete, false); // our FakeImage starts incomplete until trigger
    img.complete = true;
    img.naturalWidth = 0;
    // Re-getting must still be the same queued image, not the empty failure placeholder.
    const again = getAvatarPrioritized("/avatars/pending.jpg", 5);
    assert.equal(again, img);
    assert.equal(img.getAttribute("data-ch-src"), "1");
  } finally {
    globalThis.Image = PrevImage;
    __resetAvatarCacheForTests();
  }
});

test("failed avatar is not retried within failure TTL", () => {
  __resetAvatarCacheForTests();
  FakeImage.instances = [];
  const PrevImage = globalThis.Image;
  globalThis.Image = FakeImage as unknown as typeof Image;
  try {
    setAvatarLoadConcurrency(4);
    const img = getAvatarPrioritized("/avatars/missing.jpg", 5) as unknown as FakeImage;
    img.trigger("error");
    const again = getAvatarPrioritized("/avatars/missing.jpg", 5) as unknown as FakeImage;
    // Failure cache returns the empty placeholder, not the failed network Image,
    // and does not enqueue another network assign for the same URL.
    assert.notEqual(again, img);
    assert.notEqual(again.getAttribute("data-ch-src"), "1");
    const networkAssigned = FakeImage.instances.filter((i) => i.getAttribute("data-ch-src") === "1");
    assert.equal(networkAssigned.length, 1);
  } finally {
    globalThis.Image = PrevImage;
    __resetAvatarCacheForTests();
  }
});

import { canonicalAvatarSrcCacheSizeForTests, canonicalAvatarSrcUncached } from "./avatarCache.js";

test("memoised canonicalAvatarSrc equals the uncached result under different page URLs", () => {
  const corpus = [
    "/avatars/a.jpg?v=1",
    "  /avatars/a.jpg#frag  ",
    "avatars/rel.png",
    "../up/x.png?q=1",
    "https://pbs.twimg.com/profile_images/1/x_normal.jpg",
    "/api/avatar-proxy?url=https%3A%2F%2Fpbs.twimg.com%2Fx.jpg",
    "",
    "   ",
  ];
  const prevWindow = (globalThis as { window?: unknown }).window;
  try {
    for (const href of ["https://consensus.health/bip/54", "https://consensus.health/topic/quantum-freeze/x", undefined]) {
      if (href) (globalThis as { window?: unknown }).window = { location: { href } };
      else delete (globalThis as { window?: unknown }).window;
      for (let round = 0; round < 2; round++) {
        for (const s of corpus) assert.equal(canonicalAvatarSrc(s), canonicalAvatarSrcUncached(s), `${href} ${JSON.stringify(s)}`);
      }
    }
  } finally {
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test("canonicalAvatarSrc memo stays bounded", () => {
  for (let i = 0; i < 6500; i++) canonicalAvatarSrc(`/avatars/u${i}.jpg`);
  assert.ok(canonicalAvatarSrcCacheSizeForTests() <= 6000);
  const size = canonicalAvatarSrcCacheSizeForTests();
  for (let i = 0; i < 50; i++) canonicalAvatarSrc("/avatars/u6499.jpg");
  assert.equal(canonicalAvatarSrcCacheSizeForTests(), size, "repeated calls do not grow it");
});

import { avatarLoadFailed, isAvatarSentinel } from "./avatarCache.js";

test("a failed avatar is never permanent: sentinel during the failure window, fresh load after it", () => {
  __resetAvatarCacheForTests();
  FakeImage.instances = [];
  const PrevImage = globalThis.Image;
  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  globalThis.Image = FakeImage as unknown as typeof Image;
  try {
    const first = getAvatarPrioritized("/avatars/flaky.jpg", 10) as unknown as FakeImage;
    assert.equal(avatarLoadFailed(first as unknown as HTMLImageElement), false, "loading is not failed");
    // The browser reports an error: complete with no pixels.
    first.complete = true;
    first.trigger("error");
    assert.equal(avatarLoadFailed(first as unknown as HTMLImageElement), true, "errored element counts as failed");
    // Inside the window: the shared sentinel (never a new network request).
    const during = getAvatarPrioritized("/avatars/flaky.jpg", 10);
    assert.equal(isAvatarSentinel(during), true);
    assert.equal(avatarLoadFailed(during), true);
    // (The sentinel is an Image too, but it never gets a src: count real loads.)
    assert.equal(FakeImage.instances.filter((i) => i.src).length, 1, "no retry storm inside the window");
    // After the window: a brand-new element and a fresh load.
    now += 30_001;
    const after = getAvatarPrioritized("/avatars/flaky.jpg", 10) as unknown as FakeImage;
    assert.notEqual(after, first);
    assert.equal(isAvatarSentinel(after), false);
    assert.equal(after.src, "/avatars/flaky.jpg", "the retry really starts loading");
    after.trigger("load");
    assert.equal(avatarLoadFailed(after as unknown as HTMLImageElement), false);
    assert.equal(after.naturalWidth > 0, true);
  } finally {
    Date.now = realNow;
    globalThis.Image = PrevImage;
    __resetAvatarCacheForTests();
  }
});

test("avatarLoadFailed: not-started and loading images are not failed; null is not failed", () => {
  __resetAvatarCacheForTests();
  FakeImage.instances = [];
  const PrevImage = globalThis.Image;
  globalThis.Image = FakeImage as unknown as typeof Image;
  try {
    setAvatarLoadConcurrency(1);
    const a = getAvatarPrioritized("/avatars/a.jpg", 10) as unknown as FakeImage;
    const queued = getAvatarPrioritized("/avatars/b.jpg", 10) as unknown as FakeImage;
    // A new element is `complete` before any src is assigned: that is not a failure.
    queued.complete = true;
    assert.equal(avatarLoadFailed(queued as unknown as HTMLImageElement), false);
    assert.equal(avatarLoadFailed(a as unknown as HTMLImageElement), false);
    assert.equal(avatarLoadFailed(null), false);
  } finally {
    globalThis.Image = PrevImage;
    __resetAvatarCacheForTests();
  }
});
