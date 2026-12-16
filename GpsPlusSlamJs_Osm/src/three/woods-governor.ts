/**
 * The woods governor: on a phone too slow for the invented woods it draws
 * fewer of them (above 50 ms a frame the library lowers the density on the
 * phone by itself; the desktop stays full).
 *
 * WHAT IT SETS. A rung on a ladder of `rungs` (default 5): rung 0 is the
 * full forest, each rung below draws fewer trees, and the last is never no
 * forest (the rule asks for less density, not for no woods). The
 * governor moves only the index; the consumer maps it to a setting, the
 * forests through `forest-rungs.ts` (`forestRung`).
 *
 * WHAT IT MEASURES. A consumer may draw on demand (OsmDemo draws a frame only
 * when something moved), so the time since the last frame is often idle time.
 * Only a CHAINED frame is measured: one requested from within the previous
 * frame's callback (camera damping, an animation, a walk). The first frame
 * of a burst measures nothing. A consumer with a continuous loop passes
 * `chained: true` for every frame.
 *
 * THE RULE, modelled on a cloud quality governor the globe package once had
 * (removed with the cloud renderer it stepped; this is now the only copy):
 * - the smoothed interval above `slowMs` for `slowS` of counted frames steps
 *   one rung down; under `fastMs` for `fastS` steps one rung up;
 * - one frame longer than `gapMs` says nothing of the device (a hitch, a tab
 *   coming back); two in a row do. A counted frame enters the average at
 *   most `spikeLimit` times the average and credits the verdicts at most
 *   `gapMs` of time, so a pair of hitches cannot make a verdict while a
 *   device at a second a frame still reads as slow as it is. A fresh
 *   average is seeded unlimited: the session's at the median of its first
 *   three counted frames, a rung's after a step at the smaller of its first
 *   two. So one long warm-up frame near the line is not the start the limit
 *   then defends (a second one is, at its own length), and one short frame
 *   among a slow device's first three is not its baseline (two outliers in
 *   the same direction among the three are the seed, an open limit the
 *   sidecar measures). Each rung is judged by its own frames: at a step
 *   the average starts afresh, so a device with few frames a verdict does
 *   not judge the new rung by the old one's, and the step's own frame
 *   (the woods re-sort their draw order) counts toward nothing;
 * - the worthwhile test: when thinning bought less than `worthwhile` of the
 *   frame time, measured against the full woods, the woods were not the
 *   cost, so they come back in full and the step-down rests for `restS`.
 *   It speaks first at `judgeRung`, the first rung that cuts every cost: a
 *   step above it may cut one cost and raise another, so on a device bound
 *   by the other it proves nothing. A slow verdict there steps on and
 *   remembers the slowness that sent it, as a rung that bought its time
 *   does (next);
 * - a thinned rung that stayed under `slowMs` for `fastS` has bought its
 *   time. A later slow verdict there is a new one: it steps on a rung and
 *   remembers the slowness that sent it, and the next rung is worthwhile
 *   against that or the full woods; the last rung, once it had bought its
 *   time, has no rung left and keeps that purchase until it steps up. A
 *   rung re-entered from below counts as bought: the rung under it paid;
 * - a rung left for being too slow is not returned to within `restS` of
 *   leaving it, so the governor does not pop between two rungs, and once it
 *   was too slow `tries` times it is not returned to at all: a device whose
 *   load does not change would pop every `restS` for as long as it runs.
 *   Thinning that proved worthless `tries` times likewise rests until the
 *   full woods are clearly slower than they were then; it does not count
 *   against the rungs it passed since the last one that bought its time.
 *
 * A LOAD IS NOT THE DEVICE. While a page loads, its frames are slow for
 * reasons that end with the load. The governor may thin then, which helps,
 * but `startOver()` forgets all it learnt, and the consumer calls it once,
 * when its first load has settled.
 *
 * Rests run on the clock passed in (wall time), so idle time counts toward
 * them; the verdicts run on counted frames only.
 *
 * @see woods-governor.ts.md
 */

export const WOODS_GOVERNOR = Object.freeze({
  /** Slower than this for `slowS` steps down (ms). */
  slowMs: 50,
  /**
   * Faster than this for `fastS` gives back a step (ms). Above a 30 Hz
   * cap's 33.3 ms, so a capped phone gets its woods back; far below 50.
   */
  fastMs: 36,
  /** How long a verdict must hold, in counted frames (s). */
  slowS: 2,
  fastS: 12,
  /** The share of the frame time thinning must save. */
  worthwhile: 0.15,
  /** How long a too-slow rung and a worthless step are remembered (s). */
  restS: 300,
  /**
   * How often a rung may prove too slow, and thinning worthless, before the
   * answer is taken as final: the first time, and one retry.
   */
  tries: 2,
  /** How much of a frame reaches the average. */
  smoothing: 0.1,
  /**
   * One frame this long says nothing of the device (ms); of two in a row,
   * each counts as this long.
   */
  gapMs: 250,
  /**
   * A counted frame enters the average at most this many times the average,
   * so one long frame on a device near the line cannot lift the average for
   * the seconds its decay takes (the verdicts' seconds are capped at
   * `gapMs` apart from this).
   */
  spikeLimit: 4,
  /**
   * The ladder's default length: rung 0 is full, the last the fewest, never
   * none. Five is the forest ladder (`FOREST_RUNGS`).
   */
  rungs: 5,
  /**
   * The first rung the worthwhile test judges. On the forest ladder rung 1
   * only draws the close trees less finely and nearer; rung 2 is the first
   * with fewer trees in both rings.
   */
  judgeRung: 2,
});

/**
 * `off`: auto is off; `full`: rung 0; `thinned`: a rung down; `resting`:
 * rung 0 after a step that bought nothing, not stepping down.
 */
export type WoodsGovernorMode = "off" | "full" | "thinned" | "resting";

export interface WoodsGovernorState {
  /** The rung, 0 (full) to the ladder's length minus one (the fewest). */
  readonly rung: number;
  readonly mode: WoodsGovernorMode;
  /** The smoothed counted-frame interval (ms), undefined before the first. */
  readonly averageMs: number | undefined;
}

export interface WoodsGovernor {
  /**
   * One frame drawn at `atMs` (a monotonic clock, ms); `chained` when it was
   * requested from within the previous frame's callback. A non-finite time
   * or one not after the last is ignored.
   */
  frame(atMs: number, chained: boolean): void;
  /**
   * Forgets every verdict and goes back to rung 0, as a new governor: for
   * the moment the consumer's first load has settled. Takes effect at the
   * next frame, so the consumer sees the rung change where it sees them all.
   */
  startOver(): void;
  state(): WoodsGovernorState;
}

/**
 * The governor on a ladder of `rungs` (a whole number of at least 1,
 * RangeError otherwise), its worthwhile test speaking first at `judgeRung`
 * (a whole number of at least 1, RangeError otherwise; the last rung where
 * the ladder ends before it); with `auto` false it never moves the rung
 * (desktop) and still measures, so a readout can show the frame time there
 * too.
 */
export function createWoodsGovernor({
  auto = true,
  rungs = WOODS_GOVERNOR.rungs,
  judgeRung = WOODS_GOVERNOR.judgeRung,
}: {
  readonly auto?: boolean;
  readonly rungs?: number;
  readonly judgeRung?: number;
} = {}): WoodsGovernor {
  if (!Number.isInteger(rungs) || rungs < 1) {
    throw new RangeError(`woods governor: ${rungs} rungs is not a ladder`);
  }
  if (!Number.isInteger(judgeRung) || judgeRung < 1) {
    throw new RangeError(
      `woods governor: rung ${judgeRung} cannot be judged against rung 0`,
    );
  }
  const G = WOODS_GOVERNOR;
  const lowest = rungs - 1;
  const restMs = G.restS * 1000;
  let steps = 0;
  let last: number | undefined;
  let average: number | undefined;
  let slowFor = 0;
  let fastFor = 0;
  /** The average when the thinning began, for the worthwhile test. */
  let slowAt = 0;
  /**
   * The average when a thinned rung that had bought its time, or one above
   * `judgeRung`, got slow.
   */
  let againAt: number | undefined;
  /** The average stayed under `slowMs` for `fastS` at this rung. */
  let bought = false;
  let boughtFor = 0;
  /**
   * The fresh average's first counted frames while they seed it: the
   * average is their lower median, so the first frame, then the smaller of
   * two, then the median of three.
   */
  const seed: number[] = [];
  /**
   * How many counted frames seed the fresh average: three at the session's
   * start, two after a step, where the first may be the re-sort's second
   * frame (below); seeding at three there too rests more often under
   * natural jitter (the sidecar has the counts). No verdict can come before
   * a seed is complete: three counted frames credit at most three `gapMs`,
   * under `slowS`.
   */
  let seedOf = 3;
  /**
   * A step was taken: the next interval is the step's own frame (the woods
   * re-sort their draw order), so it counts toward nothing.
   */
  let afterStep = false;
  let gapBefore = false;
  /** No step-down before this time (the worthwhile test's rest). */
  let restUntil = Number.NEGATIVE_INFINITY;
  /** How often thinning bought nothing, and the average it last began at. */
  let worthless = 0;
  let worthlessAt = 0;
  /** When each rung was left for being too slow, and how often. */
  const leftAt: number[] = [];
  let leftTimes: number[] = [];
  /** `leftTimes` when the thinning began, or last left a rung that paid. */
  let leftBefore: number[] = [];
  /** `startOver()` was called and no frame has come since. */
  let startingOver = false;

  /** A new rung: its purchase and its average start over. */
  const enter = (rung: number): void => {
    steps = rung;
    bought = false;
    boughtFor = 0;
    seed.length = 0;
    seedOf = 2;
    afterStep = true;
  };

  /** The thinning bought its time: against where it began, or got slow again. */
  const paid = (now: number): boolean => {
    const line = 1 - G.worthwhile;
    return (
      now <= slowAt * line || (againAt !== undefined && now <= againAt * line)
    );
  };

  /**
   * Whether the full woods are left alone: for `restS` after thinning bought
   * nothing, and after the last of the `tries` until they are slower than
   * they were then by what a step has to save.
   */
  const rests = (at: number, now: number): boolean =>
    at < restUntil ||
    (worthless >= G.tries && now * (1 - G.worthwhile) <= worthlessAt);

  /**
   * A thinning begins at the full woods or at a rung that bought its time;
   * should it buy nothing, only what it counted from here on is undone.
   */
  const noteTrial = (): void => {
    if (steps === 0 || bought) leftBefore = [...leftTimes];
  };

  const stepDown = (at: number, now: number): void => {
    noteTrial();
    if (steps === 0) {
      if (rests(at, now)) return;
      slowAt = now;
      againAt = undefined;
    } else if ((bought || steps < judgeRung) && steps < lowest) {
      againAt = now;
    } else if (bought) {
      // The fewest woods bought their time: no rung left, and the purchase
      // holds until a step up, so a phone that heats up keeps its last rung
      // rather than getting every tree back with a rest.
      return;
    } else if (!paid(now)) {
      enter(0);
      restUntil = at + restMs;
      worthless += 1;
      worthlessAt = slowAt;
      // It was not the woods, so no rung it passed proved too slow for them.
      leftTimes = leftBefore;
      return;
    }
    if (steps < lowest) {
      leftAt[steps] = at;
      leftTimes[steps] = (leftTimes[steps] ?? 0) + 1;
      enter(steps + 1);
    }
  };

  const stepUp = (at: number): void => {
    if (steps === 0) return;
    if ((leftTimes[steps - 1] ?? 0) >= G.tries) return;
    if (at - (leftAt[steps - 1] ?? Number.NEGATIVE_INFINITY) < restMs) return;
    enter(steps - 1);
    // A rung re-entered from below: the rung under it bought its time, so a
    // slow verdict here is a new one rather than the woods not paying.
    bought = steps > 0;
  };

  /** As a new governor, but for the clock and the frame that brings it. */
  const reset = (): void => {
    startingOver = false;
    enter(0);
    seedOf = 3;
    average = undefined;
    slowFor = 0;
    fastFor = 0;
    againAt = undefined;
    restUntil = Number.NEGATIVE_INFINITY;
    worthless = 0;
    leftAt.length = 0;
    leftTimes = [];
  };

  /** The interval this frame measures, or undefined when it measures none. */
  const measured = (atMs: number, chained: boolean): number | undefined => {
    if (!Number.isFinite(atMs)) return undefined;
    if (last !== undefined && !(atMs > last)) return undefined;
    const before = last;
    last = atMs;
    if (!chained || before === undefined) return undefined;
    const ms = atMs - before;
    const gap = ms > G.gapMs;
    const alone = gap && !gapBefore;
    gapBefore = gap;
    return alone ? undefined : ms;
  };

  /**
   * One counted interval into the average: while the fresh average is
   * seeded, the lower median of its seed frames, unlimited; then smoothed,
   * a frame entering at most `spikeLimit` times the average.
   */
  const smooth = (ms: number): number => {
    if (average === undefined || seed.length < seedOf) {
      seed.push(ms);
      const sorted = [...seed].sort((a, b) => a - b);
      average = sorted[(sorted.length - 1) >> 1] ?? ms;
    } else {
      average += (Math.min(ms, G.spikeLimit * average) - average) * G.smoothing;
    }
    return average;
  };

  /** One counted interval into the average and the verdicts. */
  const count = (atMs: number, ms: number): void => {
    const now = smooth(ms);
    const seconds = Math.min(ms, G.gapMs) / 1000;
    boughtFor = steps > 0 && now < G.slowMs ? boughtFor + seconds : 0;
    if (boughtFor >= G.fastS) bought = true;
    slowFor = now > G.slowMs ? slowFor + seconds : 0;
    fastFor = now < G.fastMs ? fastFor + seconds : 0;
    if (!auto) return;
    if (slowFor >= G.slowS) {
      slowFor = 0;
      fastFor = 0;
      stepDown(atMs, now);
    } else if (fastFor >= G.fastS) {
      fastFor = 0;
      stepUp(atMs);
    }
  };

  return {
    frame(atMs, chained) {
      const ms = measured(atMs, chained);
      if (startingOver) {
        reset();
        return;
      }
      if (ms === undefined) return;
      if (afterStep) {
        afterStep = false;
        return;
      }
      count(atMs, ms);
    },
    startOver() {
      // With auto off there is no verdict to forget, and the measured
      // average stays on the readout.
      startingOver = auto;
    },
    state() {
      const mode: WoodsGovernorMode = !auto
        ? "off"
        : steps > 0
          ? "thinned"
          : worthless >= G.tries || (last !== undefined && last < restUntil)
            ? "resting"
            : "full";
      return { rung: steps, mode, averageMs: average };
    },
  };
}
