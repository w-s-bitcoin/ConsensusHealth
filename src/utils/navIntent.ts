/**
 * Navigation intent epochs.
 *
 * Every navigation intent (travel start, back/forward, Overview, information
 * pages, landing normalisation) takes a new epoch. Asynchronous work that was
 * started for an older intent — a queued travel animation frame, a mid-travel
 * route swap — checks `isCurrent(epoch)` and does nothing once a newer intent
 * exists. This is what lets the latest destination win and keeps a cancelled
 * travel from writing history or changing the active question later.
 */
export type NavEpoch = {
  /** Start a new intent and return its epoch. */
  begin(): number;
  /** The epoch of the most recent intent. */
  current(): number;
  /** True while `epoch` is still the most recent intent. */
  isCurrent(epoch: number): boolean;
};

export function createNavEpoch(): NavEpoch {
  let epoch = 0;
  return {
    begin() {
      epoch += 1;
      return epoch;
    },
    current() {
      return epoch;
    },
    isCurrent(e: number) {
      return e === epoch;
    },
  };
}
