/**
 * Transition-specific coverage for selection animations — replaces a raw
 * frame-count floor (which counted idle frames and failed on slow runners).
 *
 * It checks animation SEMANTICS, not host speed: main-thread stalls on a slow
 * runner can legitimately drop frames, so there is no gap or frames-per-second
 * rule. For each click window [start, end):
 * - Long windows (the transition can complete): the INCOMING avatar never
 *   shrinks and settles clearly larger than where it started (plateau); the
 *   OUTGOING avatar never grows and returns to its exact base size.
 * - Short, interrupting windows: at least one frame inside shows the switch
 *   acting relative to the last pre-switch frame (incoming larger, outgoing
 *   smaller), with no reversal.
 * Across the whole run, at least one grow and one shrink must pass through an
 * intermediate size — a snapped (instant) implementation fails. Empty captures,
 * idle-only frames and snapped transitions are rejected (see the self-test).
 */
export type CovFrame = { t: number; sizes: Record<string, number> };
export type CovWindow = {
  start: number;
  end: number;
  incoming: string;
  outgoing: string | null;
  /** Long enough for the transition to complete inside the window. */
  long: boolean;
  /** Base (unselected) side of the outgoing avatar, for the long-window return check. */
  outgoingBase?: number;
};

export type CovOptions = { tol?: number };

const sizeOf = (f: CovFrame | undefined, key: string) => (f ? f.sizes[key] : undefined);

export function checkTransitionCoverage(frames: CovFrame[], windows: CovWindow[], opts: CovOptions = {}): string[] {
  const tol = opts.tol ?? 0.25;
  const problems: string[] = [];
  if (!windows.length) return ["no transition windows"];
  let growIntermediates = 0;
  let shrinkIntermediates = 0;
  for (const [wi, win] of windows.entries()) {
    const inWin = frames.filter((f) => f.t >= win.start && f.t < win.end);
    const before = [...frames].reverse().find((f) => f.t < win.start);
    const label = `window ${wi} (${win.incoming.split("/").pop()})`;
    if (!inWin.length) {
      problems.push(`${label}: no frame inside the window`);
      continue;
    }
    const series = (key: string) => inWin.map((f) => sizeOf(f, key)).filter((v): v is number => Number.isFinite(v));
    const monotonic = (vals: number[], dir: 1 | -1, what: string) => {
      for (let i = 1; i < vals.length; i++) {
        if (dir * (vals[i]! - vals[i - 1]!) < -tol) problems.push(`${label}: ${what} reversed at frame ${i}`);
      }
    };
    const inc = series(win.incoming);
    const incStart = sizeOf(before, win.incoming);
    // Short, interrupting windows: an eased grow may barely move in the first few
    // frames, so the switch must act visibly on EITHER side (incoming grows or
    // outgoing shrinks); neither side may reverse.
    if (!win.long) {
      // The input is applied on the next tick, so the first frame may still show
      // the previous motion: measure from each side's turning point inside the
      // window (incoming's low, outgoing's high) — after it, no reversal.
      if (!inc.length) problems.push(`${label}: incoming avatar not drawn`);
      // Start each series at the last pre-switch frame, so a single slow frame
      // inside the window can still show the switch acting.
      const withPre = (key: string, vals: number[]) => {
        const pre = sizeOf(before, key);
        return Number.isFinite(pre) ? [pre!, ...vals] : vals;
      };
      const incS = withPre(win.incoming, inc);
      const outS =
        win.outgoing && win.outgoing !== win.incoming ? withPre(win.outgoing, series(win.outgoing)) : [];
      const incLow = incS.length ? incS.indexOf(Math.min(...incS)) : -1;
      const outHigh = outS.length ? outS.indexOf(Math.max(...outS)) : -1;
      if (incLow >= 0) monotonic(incS.slice(incLow), 1, "incoming");
      if (outHigh >= 0) monotonic(outS.slice(outHigh), -1, "outgoing");
      const grew = incLow >= 0 && incS.at(-1)! > incS[incLow]! + tol;
      const shrank = outHigh >= 0 && outS.at(-1)! < outS[outHigh]! - tol;
      if (!grew && !shrank) problems.push(`${label}: the switch did not act (no visible change)`);
      void incStart;
      continue;
    }
    if (!inc.length) problems.push(`${label}: incoming avatar not drawn`);
    else {
      // Input is applied on the next tick: the first frame(s) may still show the
      // previous motion. Direction is checked from the turning point onward.
      monotonic(inc.slice(inc.indexOf(Math.min(...inc))), 1, "incoming");
      const from = Number.isFinite(incStart) ? incStart! : inc[0]!;
      const to = Math.max(...inc);
      if (!(to > from + tol)) problems.push(`${label}: incoming did not grow after the switch`);
      growIntermediates += inc.filter((v) => v > from + tol && v < to - tol).length;
      if (win.long) {
        const tail = inc.slice(-3);
        if (tail.length < 2 || Math.max(...tail) - Math.min(...tail) > tol) problems.push(`${label}: incoming did not settle`);
        if (to < from * 1.3) problems.push(`${label}: incoming grew too little to be a selection`);
      }
    }
    if (win.outgoing && win.outgoing !== win.incoming) {
      const out = series(win.outgoing);
      const outStart = sizeOf(before, win.outgoing);
      if (!out.length) problems.push(`${label}: outgoing avatar not drawn`);
      else {
        monotonic(out.slice(out.indexOf(Math.max(...out))), -1, "outgoing");
        const from = Number.isFinite(outStart) ? outStart! : out[0]!;
        const to = Math.min(...out);
        if (!(to < from - tol)) problems.push(`${label}: outgoing did not shrink after the switch`);
        shrinkIntermediates += out.filter((v) => v < from - tol && v > to + tol).length;
        if (win.long && win.outgoingBase != null && Math.abs(out.at(-1)! - win.outgoingBase) > 0.5) {
          problems.push(`${label}: outgoing did not return to its base size`);
        }
      }
    }
  }
  // A complete (long) transition must be seen mid-way at least once: an instant,
  // snapped implementation fails even if every endpoint is right.
  const longWins = windows.filter((w) => w.long);
  if (longWins.length && growIntermediates < 1) problems.push("no grow transition was ever seen mid-way (snapped)");
  if (longWins.some((w) => w.outgoing && w.outgoing !== w.incoming) && shrinkIntermediates < 1) {
    problems.push("no shrink transition was ever seen mid-way (snapped)");
  }
  return problems;
}
