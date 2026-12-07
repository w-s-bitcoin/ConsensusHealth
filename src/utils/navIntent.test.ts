import test from "node:test";
import assert from "node:assert/strict";
import { createNavEpoch } from "./navIntent.js";

test("a newer intent makes every older epoch stale", () => {
  const nav = createNavEpoch();
  const travel = nav.begin();
  assert.equal(nav.isCurrent(travel), true);
  const back = nav.begin(); // e.g. back/forward during the travel
  assert.equal(nav.isCurrent(travel), false, "the travel's queued frames must stop");
  assert.equal(nav.isCurrent(back), true);
  assert.equal(nav.current(), back);
});

test("epochs are independent per instance and strictly increase", () => {
  const a = createNavEpoch();
  const b = createNavEpoch();
  const seen: number[] = [];
  for (let i = 0; i < 5; i++) seen.push(a.begin());
  assert.deepEqual(seen, [1, 2, 3, 4, 5]);
  assert.equal(b.current(), 0);
  assert.equal(b.isCurrent(5), false);
});

test("a stale callback simulated as a queued frame does nothing after cancellation", () => {
  const nav = createNavEpoch();
  const applied: string[] = [];
  const start = (target: string) => {
    const epoch = nav.begin();
    return () => {
      if (!nav.isCurrent(epoch)) return;
      applied.push(target);
    };
  };
  const frameForB = start("B");
  const frameForC = start("C"); // the user picked C while travelling to B
  frameForB();
  frameForC();
  assert.deepEqual(applied, ["C"]);
});
