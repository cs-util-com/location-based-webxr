import { describe, expect, it } from "vitest";

import {
  createWoodsGovernor as createLadderGovernor,
  WOODS_GOVERNOR,
  type WoodsGovernorState,
} from "./woods-governor.js";

/**
 * THE OLD LADDER. These scenarios and the sidecar's sweep tables were made
 * on the woods' three shares, 1, 0.5 and 0.25, so they run on a ladder of
 * three rungs and read each rung as its old share: the rules are the same
 * on any ladder, and a frame time modelled on the share stays the one the
 * tables describe. On it every step thins, so each is judged (`judgeRung`
 * 1). The default ladder is tested beside the forest rungs
 * (`forest-rungs.test.ts`).
 */
const OLD_SHARES = [1, 0.5, 0.25] as const;

interface WoodsGovernor {
  frame(atMs: number, chained: boolean): void;
  startOver(): void;
  state(): WoodsGovernorState & { readonly share: number };
}

function createWoodsGovernor(
  options: { readonly auto?: boolean } = {},
): WoodsGovernor {
  const governor = createLadderGovernor({
    ...options,
    rungs: 3,
    judgeRung: 1,
  });
  return {
    frame: (atMs, chained) => governor.frame(atMs, chained),
    startOver: () => governor.startOver(),
    state: () => {
      const state = governor.state();
      return { ...state, share: OLD_SHARES[state.rung] ?? Number.NaN };
    },
  };
}

/*
 * The phone's woods governor: above 50 ms a frame it thins the invented
 * woods, and only for frames that belong to a burst, because OsmDemo draws
 * on demand. These scenarios pin that rule and the guards around it:
 * idle time is never a slow frame, one hitch is never a verdict, a step that
 * buys nothing is taken back, and a share that proved too slow is not
 * re-entered for a rest period (no popping between 1 and 0.5).
 */

/** Feeds a burst: one unchained frame, then chained frames `ms(share)` apart. */
function burst(
  governor: WoodsGovernor,
  startMs: number,
  durationMs: number,
  ms: number | ((share: number) => number),
): number {
  let at = startMs;
  governor.frame(at, false);
  while (at - startMs < durationMs) {
    at += typeof ms === "number" ? ms : ms(governor.state().share);
    governor.frame(at, true);
  }
  return at;
}

/** The time (ms) of the first frame at which the share left 1, or undefined. */
function firstStepAt(
  governor: WoodsGovernor,
  durationMs: number,
  ms: number,
): number | undefined {
  let at = 0;
  governor.frame(at, false);
  while (at < durationMs) {
    at += ms;
    governor.frame(at, true);
    if (governor.state().share < 1) return at;
  }
  return undefined;
}

describe("createWoodsGovernor", () => {
  // The ladder is the consumer's; a length that is no ladder is a caller's
  // mistake, not a governor that never moves.
  it("throws RangeError for a ladder that is not a whole number of rungs", () => {
    for (const rungs of [0, -1, 2.5, Number.NaN]) {
      expect(() => createLadderGovernor({ rungs })).toThrow(RangeError);
    }
    expect(createLadderGovernor().state().rung).toBe(0);
  });

  // The rule itself: a steady 60 ms frame is a phone too slow for the
  // woods, and two seconds of it is the verdict.
  it("steps down to half after about two seconds of 60 ms frames", () => {
    const governor = createWoodsGovernor();
    const at = firstStepAt(governor, 10_000, 60);
    expect(at).toBeDefined();
    expect(at).toBeGreaterThanOrEqual(WOODS_GOVERNOR.slowS * 1000);
    expect(at).toBeLessThan(WOODS_GOVERNOR.slowS * 1000 + 1500);
    expect(governor.state()).toMatchObject({ share: 0.5, mode: "thinned" });
  });

  // The ladder: each further slow verdict halves again while the steps buy
  // something, and it stops at a quarter, never at no woods.
  it("goes on to a quarter while each step buys time, and never below", () => {
    const governor = createWoodsGovernor();
    // Frame time proportional to the woods drawn: 120 ms at full, 60 at half.
    burst(governor, 0, 60_000, (share) => 30 + 90 * share);
    expect(governor.state().share).toBe(0.25);
  });

  // The worthwhile test: when thinning bought less than 15 percent, the trees
  // were not the cost, so the woods come back and the step-down rests.
  it("brings the woods back and rests when a step bought nothing", () => {
    const governor = createWoodsGovernor();
    const end = burst(governor, 0, 8_000, 60);
    expect(governor.state()).toMatchObject({ share: 1, mode: "resting" });
    // Still resting a little before the rest runs out: no step-down.
    burst(governor, end, WOODS_GOVERNOR.restS * 1000 - 20_000, 60);
    expect(governor.state().share).toBe(1);
  });

  // The guard against a hitch (a GC pause, a texture upload): one 250 ms
  // frame inside smooth frames is not a slow device.
  it("ignores a single 250 ms frame", () => {
    const governor = createWoodsGovernor();
    let at = burst(governor, 0, 5_000, 16.7);
    at += 250;
    governor.frame(at, true);
    burst(governor, at, 5_000, 16.7);
    expect(governor.state()).toMatchObject({ share: 1, mode: "full" });
  });

  // A tab that comes back from the background mid-burst delivers one chained
  // frame seconds long; alone, it says nothing about the device.
  it("ignores a single chained frame seconds long", () => {
    const governor = createWoodsGovernor();
    let at = burst(governor, 0, 5_000, 16.7);
    at += 3_000;
    governor.frame(at, true);
    burst(governor, at, 5_000, 16.7);
    expect(governor.state()).toMatchObject({ share: 1, mode: "full" });
  });

  // OsmDemo renders on demand: the 30 s between two drags is idle time, not
  // a frame. A governor that read it as one would strip the woods on every
  // phone; a burst that IS slow still steps down.
  it("never counts the idle gaps between bursts, yet a slow burst steps down", () => {
    const governor = createWoodsGovernor();
    let at = 0;
    for (let i = 0; i < 20; i++) at = burst(governor, at + 30_000, 1_000, 16.7);
    expect(governor.state().share).toBe(1);
    burst(governor, at + 30_000, 3_000, 60);
    expect(governor.state().share).toBe(0.5);
  });

  // An unchained frame starts a burst and measures nothing, however late.
  it("measures nothing from unchained frames", () => {
    const governor = createWoodsGovernor();
    for (let at = 0; at < 60_000; at += 100) governor.frame(at, false);
    expect(governor.state()).toMatchObject({ share: 1, mode: "full" });
    expect(governor.state().averageMs).toBeUndefined();
  });

  // No popping: the share that proved too slow is not re-entered within the
  // rest, however fast the thinned woods are; after the rest it is tried
  // again (a device that cooled down deserves its woods back).
  it("does not return to a share that proved too slow within the rest, and does after it", () => {
    const governor = createWoodsGovernor();
    // 60 ms with all the woods, 20 ms with half: thinning is worthwhile.
    const frameMs = (share: number) => (share === 1 ? 60 : 20);
    const stepped = firstStepAt(governor, 10_000, 60);
    expect(stepped).toBeDefined();
    const steppedAt = stepped ?? 0;
    const at = burst(governor, steppedAt, 250_000, frameMs);
    expect(governor.state().share).toBe(0.5);
    // Past the rest: the full woods are tried again (at full, 60 ms frames
    // step down once more, which is the device telling the same story).
    let backAt: number | undefined;
    let now = at;
    burst(governor, at, 80_000, (share) => {
      if (share === 1 && backAt === undefined) backAt = now;
      const ms = frameMs(share);
      now += ms;
      return ms;
    });
    expect(backAt).toBeDefined();
    expect((backAt ?? 0) - steppedAt).toBeGreaterThanOrEqual(
      WOODS_GOVERNOR.restS * 1000,
    );
    expect(governor.state().share).toBe(0.5);
  });

  // A thinned share that bought its time and then met a denser district is
  // judged against the slowness that sent it down, not only the full woods:
  // full at 60 ms, half at 45, later 70 at half (heavier woods), a quarter at
  // 55. The quarter saved over 15 percent against the 70, so it stays,
  // though against the full woods' 60 it would read as worthless.
  it("keeps a quarter that pays against the half's later slowness", () => {
    const governor = createWoodsGovernor();
    let at = burst(governor, 0, 3_000, 60);
    expect(governor.state().share).toBe(0.5);
    at = burst(governor, at, 60_000, 45);
    burst(governor, at + 60_000, 30_000, (share) => (share === 0.5 ? 70 : 55));
    expect(governor.state()).toMatchObject({ share: 0.25, mode: "thinned" });
  });

  // A thinned share has bought its time only after `fastS` of counted frames
  // under the line, not after one fast frame: a short dip at half (a pause in
  // the scene, startup frames) followed by the same slowness as before is
  // still the woods not paying, so the full woods come back and rest. A dip
  // as long as `fastS` is a real purchase and the next verdict steps on.
  it("counts a thinned share as having bought its time only after fastS under the line", () => {
    const dip = (seconds: number) => {
      const governor = createWoodsGovernor();
      let at = burst(governor, 0, 3_000, 60);
      expect(governor.state().share).toBe(0.5);
      at = burst(governor, at, seconds * 1000, 30);
      burst(governor, at, 4_000, 55);
      return governor.state();
    };
    for (const seconds of [0.1, 1, 5, WOODS_GOVERNOR.fastS - 2]) {
      expect(dip(seconds)).toMatchObject({ share: 1, mode: "resting" });
    }
    for (const seconds of [WOODS_GOVERNOR.fastS + 2, 30]) {
      expect(dip(seconds)).toMatchObject({ share: 0.25, mode: "thinned" });
    }
  });

  // A step that once bought its time is not judged against the full woods
  // forever. Full at 60 ms steps to half; at half the phone runs at 45 ms
  // (between the lines: it stays); minutes later a denser district makes it
  // 55 ms at half. That is a phone still too slow, so it steps down a rung,
  // never back to the full woods with a five-minute rest.
  it("steps down a rung when a thinned share that had bought its time gets slow later", () => {
    const governor = createWoodsGovernor();
    let at = burst(governor, 0, 3_000, 60);
    expect(governor.state().share).toBe(0.5);
    at = burst(governor, at, 60_000, 45);
    expect(governor.state()).toMatchObject({ share: 0.5, mode: "thinned" });
    // Minutes later (idle wall time), a slow burst at half.
    burst(governor, at + 180_000, 4_000, 55);
    expect(governor.state()).toMatchObject({ share: 0.25, mode: "thinned" });
  });

  // At the fewest woods there is no rung left to buy time with: a quarter
  // that had bought its time and gets slow later stays a quarter (the
  // thinning still pays against the full woods), rather than re-taking the
  // baseline and judging its own next verdict worthless.
  it("stays at a quarter when a quarter that had bought its time gets slow later", () => {
    const governor = createWoodsGovernor();
    let at = burst(governor, 0, 8_000, (share) => (share === 1 ? 80 : 60));
    expect(governor.state().share).toBe(0.25);
    at = burst(governor, at, 30_000, 45);
    burst(governor, at + 180_000, 20_000, 55);
    expect(governor.state()).toMatchObject({ share: 0.25, mode: "thinned" });
  });

  // A quarter that bought its time keeps it until it steps up: when the
  // phone later slows whatever the woods (heat), the fewest woods stay rather
  // than every tree coming back with a 300 s rest, even when the later frame
  // is over 85 % of the full woods' (here 80 ms full, later 56-90 ms).
  it("keeps a quarter that bought its time when it gets slow later, above the worthwhile line too", () => {
    for (const later of [56, 65, 70, 90]) {
      const governor = createWoodsGovernor();
      let at = burst(governor, 0, 8_000, (share) => (share === 1 ? 80 : 60));
      expect(governor.state().share).toBe(0.25);
      at = burst(governor, at, 30_000, 45);
      burst(governor, at + 180_000, 120_000, later);
      expect(governor.state(), `later ${later} ms`).toMatchObject({
        share: 0.25,
        mode: "thinned",
      });
    }
  });

  // A pair of long frames says the device is slow, but only by the gap's
  // worth each in the verdict's seconds: the second of two hitches, 1.9 s
  // long, must not by itself fill the two slow seconds on an otherwise fast
  // device. The average takes it in at most `spikeLimit` times the average,
  // so one long frame cannot lift it for seconds; a device whose every frame
  // is that long still reaches its true time, the limit growing with the
  // average (see the slow devices).
  it("credits at most gapMs of a long frame to the verdict, and at most spikeLimit times the average to the average", () => {
    const governor = createWoodsGovernor();
    let at = burst(governor, 0, 5_000, 16.7);
    const before = governor.state().averageMs ?? 0;
    at += 300;
    governor.frame(at, true);
    at += 1_900;
    governor.frame(at, true);
    const G = WOODS_GOVERNOR;
    expect(governor.state().averageMs ?? 0).toBeCloseTo(
      before + (G.spikeLimit * before - before) * G.smoothing,
      6,
    );
    burst(governor, at, 10_000, 16.7);
    expect(governor.state()).toMatchObject({ share: 1, mode: "full" });
  });

  // A phone capped at 30 Hz delivers 33.3 ms frames: fast enough to get the
  // woods back once the rest is over, though never under 33 ms.
  it("gives the woods back to a 30 Hz phone (33.3 ms) after the rest", () => {
    const governor = createWoodsGovernor();
    let at = burst(governor, 0, 3_000, 60);
    expect(governor.state().share).toBe(0.5);
    at += WOODS_GOVERNOR.restS * 1000;
    burst(governor, at, 20_000, 1000 / 30);
    expect(governor.state()).toMatchObject({ share: 1, mode: "full" });
  });

  // WHY: a phone whose load does not change would otherwise pop between two
  // settings every five minutes for as long as the page is open. Each try
  // that fails makes the next one rarer, down to one every half an hour, and
  // none is the last: the phone may have cooled down by then.
  it("tries a share that proved too slow ever more rarely, and never stops", () => {
    const governor = createWoodsGovernor();
    const entries: number[] = [];
    let before = 1;
    let now = 0;
    burst(governor, 0, 4 * 3_600_000, (share) => {
      if (share === 1 && before < 1) entries.push(now);
      before = share;
      const ms = share === 1 ? 60 : 20;
      now += ms;
      return ms;
    });
    // The step down comes about 2 s after each entry.
    const rests = entries.map((at, i) =>
      Math.round((at - (entries[i - 1] ?? 0)) / 60_000),
    );
    expect(rests).toEqual([5, 10, 20, 30, 30, 30, 30, 30, 30]);
  });

  // WHY: the same for a phone whose slowness is not the woods: thinning
  // them every five minutes to learn the same thing again is only a change
  // to look at. But a wood that is the cost may come later, so it goes on
  // asking.
  it("thins for nothing ever more rarely, and still finds the woods that are the cost", () => {
    const governor = createWoodsGovernor();
    const thinnings: number[] = [];
    let before = 1;
    let now = 0;
    const at = burst(governor, 0, 2 * 3_600_000, (share) => {
      if (share < 1 && before === 1) thinnings.push(now);
      before = share;
      now += 60;
      return 60;
    });
    const rests = thinnings
      .slice(1)
      .map((time, i) => Math.round((time - (thinnings[i] ?? 0)) / 60_000));
    expect(rests).toEqual([5, 10, 20, 30, 30]);
    expect(governor.state()).toMatchObject({ share: 1, mode: "resting" });
    // A dense wood comes into view, and the woods are its cost.
    burst(governor, at, WOODS_GOVERNOR.restMaxS * 1000, (share) =>
      share === 1 ? 120 : 30 + 90 * share,
    );
    expect(governor.state()).toMatchObject({ share: 0.25, mode: "thinned" });
  });

  // WHY: a thinning that bought nothing must not wipe what earlier ones
  // proved, or each would hand the phone a fresh set of short rests and it
  // would change the forests every five minutes for as long as it runs.
  it("keeps counting a rung's failures across a thinning that bought nothing", () => {
    const ladder = createLadderGovernor();
    let atRung1 = 0;
    let before = 0;
    const byRung =
      (...ms: readonly number[]) =>
      (rung: number) => {
        if (rung === 1 && before === 2) atRung1 += 1;
        before = rung;
        return ms[rung] ?? 20;
      };
    const governor: WoodsGovernor = {
      frame: (atMs, chained) => ladder.frame(atMs, chained),
      startOver: () => ladder.startOver(),
      state: () => ({ ...ladder.state(), share: ladder.state().rung }),
    };
    // Rungs 0 and 1 are too slow, rung 2 pays; after the rest rung 1 is tried
    // again, while the scene gets so heavy that rung 2 no longer pays.
    let at = burst(governor, 0, 60_000, byRung(100, 60, 20));
    expect(governor.state().rung).toBe(2);
    at = burst(governor, at + 310_000, 14_000, byRung(100, 60, 20));
    expect(atRung1).toBe(1);
    at = burst(governor, at, 8_000, byRung(100, 60, 95));
    expect(governor.state()).toMatchObject({ rung: 0, mode: "resting" });
    // The scene is as before: the next thinning leaves rung 1 for the third
    // time, so it rests for twenty minutes.
    at = burst(governor, at + 610_000, 20_000, byRung(100, 60, 20));
    expect(governor.state().rung).toBe(2);
    at = burst(governor, at + 1_100_000, 20_000, byRung(100, 60, 20));
    expect(atRung1).toBe(1);
    burst(governor, at + 100_000, 20_000, byRung(100, 60, 20));
    expect(atRung1).toBe(2);
  });

  // WHY: while a page loads, its frames are slow for reasons that end with
  // the load. A phone judged by them would keep thinned woods for minutes,
  // and one between the two lines (36 to 50 ms) for good.
  it("forgets every verdict when it starts over", () => {
    for (const after of [20, 33, 45, 49]) {
      const governor = createWoodsGovernor();
      let at = burst(governor, 0, 30_000, (share) => 30 + 90 * share);
      expect(governor.state().share).toBe(0.25);
      governor.startOver();
      at = burst(governor, at + after, 120_000, after);
      expect(governor.state(), `${after} ms`).toMatchObject({
        share: 1,
        mode: "full",
      });
      expect(at).toBeGreaterThan(0);
    }
    // A rest that a loading scene's frames led to is forgotten too.
    const governor = createWoodsGovernor();
    const at = burst(governor, 0, 8_000, 60);
    expect(governor.state().mode).toBe("resting");
    governor.startOver();
    const thinned = burst(governor, at + 60, 8_000, 60);
    expect(governor.state().mode).toBe("resting");
    // And so is how often the full woods were left: the rest is a first one.
    burst(governor, thinned + WOODS_GOVERNOR.restS * 1000, 1_000, 60);
    expect(governor.state()).toMatchObject({ share: 0.5, mode: "thinned" });
  });

  // WHY: the consumer applies a rung inside the frame that brought it; a
  // rung that changed between two frames would be missed by it, and the
  // step's own frame would be counted as the device's.
  it("starts over at the next frame, not before it, and counts neither that frame nor the next", () => {
    const governor = createWoodsGovernor();
    const at = burst(governor, 0, 3_000, 60);
    governor.startOver();
    expect(governor.state().share).toBe(0.5);
    governor.frame(at + 200, true);
    expect(governor.state()).toMatchObject({ share: 1, averageMs: undefined });
    governor.frame(at + 400, true);
    expect(governor.state().averageMs).toBeUndefined();
    governor.frame(at + 420, true);
    expect(governor.state().averageMs).toBeCloseTo(20, 6);
  });

  // WHY: a frame the governor ignores is in no log. Had it used up the fresh
  // start, a replay of the logged frames would count one frame differently.
  it("waits with the fresh start for a frame it does not ignore", () => {
    const governor = createWoodsGovernor();
    const at = burst(governor, 0, 3_000, 60);
    governor.startOver();
    governor.frame(at, true);
    governor.frame(Number.NaN, true);
    expect(governor.state().share).toBe(0.5);
    governor.frame(at + 20, true);
    expect(governor.state().share).toBe(1);
  });

  // Desktop and `woodsauto=off`: the measurement link must be able to switch
  // the governor off, and then nothing moves the share.
  it("never steps with auto off", () => {
    const governor = createWoodsGovernor({ auto: false });
    burst(governor, 0, 60_000, 200);
    expect(governor.state()).toMatchObject({ share: 1, mode: "off" });
    // It still measures: the readout shows the desktop's frame time too.
    expect(governor.state().averageMs).toBeCloseTo(200, 6);
  });

  // Fast for twelve seconds gives a step back when the rest allows it.
  it("gives a step back after twelve seconds of fast frames once the rest is over", () => {
    const governor = createWoodsGovernor();
    let at = burst(governor, 0, 3_000, 60);
    expect(governor.state().share).toBe(0.5);
    // An idle wait beyond the rest (wall time, not counted frames).
    at += WOODS_GOVERNOR.restS * 1000;
    burst(governor, at, 11_000, 20);
    expect(governor.state().share).toBe(0.5);
    burst(governor, at + 11_100, 13_000, 20);
    expect(governor.state().share).toBe(1);
  });

  // Defensive: a clock that runs backwards or a non-number is ignored rather
  // than poisoning the average.
  it("ignores non-finite times and time running backwards", () => {
    const governor = createWoodsGovernor();
    governor.frame(1000, false);
    governor.frame(Number.NaN, true);
    governor.frame(500, true);
    governor.frame(Number.POSITIVE_INFINITY, true);
    expect(governor.state().averageMs).toBeUndefined();
    expect(governor.state().share).toBe(1);
  });
});

/**
 * The sweep the plan asks for (verdicts across a range, not at one value):
 * where between 33 and 250 ms a steady frame starts to thin the woods, and
 * how soon. Below the 50 ms threshold nothing moves; above it the first
 * step lands at two seconds of counted frames plus the smoothing's lag.
 */
describe("the step-down across steady frame times", () => {
  for (const ms of [34, 40, 45, 49]) {
    it(`never steps down at ${ms} ms`, () => {
      expect(firstStepAt(createWoodsGovernor(), 60_000, ms)).toBeUndefined();
    });
  }
  for (const ms of [51, 55, 60, 80, 120, 200, 249, 300]) {
    it(`steps down at ${ms} ms within about three seconds`, () => {
      const at = firstStepAt(createWoodsGovernor(), 60_000, ms);
      expect(at).toBeDefined();
      // The average starts at the first interval, so a steady frame above
      // the line is slow from the start: two counted seconds, plus one
      // ignored first frame when it is longer than `gapMs`.
      expect(at).toBeGreaterThanOrEqual(WOODS_GOVERNOR.slowS * 1000);
      expect(at).toBeLessThan(3_000);
    });
  }
});

/**
 * The step-up across steady frame times, after a thinning and its rest:
 * under `fastMs` (36 ms) the woods come back, a 30 Hz cap (33.3 ms)
 * included; between that and the 50 ms line the thinned share holds.
 */
describe("the step-up across steady frame times", () => {
  const thinnedAndRested = (): { governor: WoodsGovernor; at: number } => {
    const governor = createWoodsGovernor();
    // 60 ms at full, 20 ms at half: one step, and no slow time left over to
    // add a second verdict while the average decays to the swept value.
    const at =
      burst(governor, 0, 3_000, (share) => (share === 1 ? 60 : 20)) +
      WOODS_GOVERNOR.restS * 1000;
    expect(governor.state().share).toBe(0.5);
    return { governor, at };
  };
  for (const ms of [16.7, 25, 1000 / 30, 35]) {
    it(`gives the woods back at ${ms.toFixed(1)} ms`, () => {
      const { governor, at } = thinnedAndRested();
      burst(governor, at, 30_000, ms);
      expect(governor.state().share).toBe(1);
    });
  }
  for (const ms of [37, 40, 45, 49]) {
    it(`keeps the thinned share at ${ms} ms`, () => {
      const { governor, at } = thinnedAndRested();
      burst(governor, at, 60_000, ms);
      expect(governor.state().share).toBe(0.5);
    });
  }
});

/**
 * A device at 300 ms a frame or more still deserves fewer woods when they
 * are its cost. Each such frame credits only `gapMs` to the verdict, but the
 * average keeps the whole frame, so the worthwhile test sees what thinning
 * saved. Frame time here is `full * (1 - w + w * share)`: the woods are `w`
 * of the frame, so the half rung saves `w / 2`. From `w` 0.3 (15 percent
 * saved, the `worthwhile` line, which is what reverses the verdict) the
 * woods thin to a quarter, swept at 0.35-0.8; at `w` 0.2 (10 percent saved)
 * they come back and rest. Each rung is judged by its own frames (the
 * average starts afresh at a step), so at eight counted frames a verdict
 * the smoothing has no lag to hide the saving in. Swept over 150-2000 ms.
 */
describe("slow devices across frame times and woods shares", () => {
  const run = (full: number, w: number) => {
    const governor = createWoodsGovernor();
    let at = 0;
    let quarterAt: number | undefined;
    governor.frame(at, true);
    while (at < 600_000) {
      at += full * (1 - w + w * governor.state().share);
      governor.frame(at, true);
      if (quarterAt === undefined && governor.state().share === 0.25) {
        quarterAt = at;
      }
    }
    return { state: governor.state(), quarterAt };
  };
  // An upper bound on the time to the quarter: two verdicts of `slowS`, each
  // frame crediting at most `gapMs` (or its own length when shorter) and
  // lasting at most `full`, plus the first frame ignored as a lone gap, the
  // frame after the step to the half (it counts toward nothing; the one
  // after the step to the quarter comes once the quarter is reached) and one
  // frame of rounding.
  const boundMs = (full: number): number =>
    ((2 * WOODS_GOVERNOR.slowS * 1000) / Math.min(full, WOODS_GOVERNOR.gapMs) +
      3) *
    full;
  for (const full of [150, 300, 400, 600, 1000, 2000]) {
    for (const w of [0.35, 0.5, 0.65, 0.8]) {
      it(`reaches the fewest woods at ${full} ms with woods ${w * 100} % of the frame`, () => {
        const { state, quarterAt } = run(full, w);
        expect(state).toMatchObject({ share: 0.25, mode: "thinned" });
        expect(quarterAt ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(
          boundMs(full),
        );
      });
    }
    it(`gives the woods back and rests at ${full} ms when they are 20 % of the frame`, () => {
      expect(run(full, 0.2).state).toMatchObject({ share: 1, mode: "resting" });
    });
  }
});

/**
 * The half rung after a purchase: full woods at `full` ms step to half, half
 * runs 45 ms for a minute (bought), then the device slows to a flat `later`
 * ms whatever the woods (heat, a heavier scene elsewhere). The half steps on
 * to a quarter; the quarter is judged against the full woods' baseline, so
 * it stays while `later` is under `(1 - worthwhile)` of `full` and gives the
 * woods back with a rest above it. That line is what reverses each verdict;
 * pairs within 1.5 ms of it are left out of the sweep. Swept over `full`
 * 60-150 ms, `later` 52-65 ms, and 30 and 120 s at the later frame time.
 */
describe("the half rung's later slowdown across baselines", () => {
  for (const seconds of [30, 120]) {
    for (const full of [60, 65, 70, 80, 100, 150]) {
      for (const later of [52, 55, 58, 60, 65]) {
        const line = full * (1 - WOODS_GOVERNOR.worthwhile);
        if (Math.abs(later - line) < 1.5) continue;
        const pays = later < line;
        it(`full ${full}, later ${later} for ${seconds} s: ${pays ? "stays at a quarter" : "full and resting"}`, () => {
          const governor = createWoodsGovernor();
          let at = 0;
          governor.frame(at, true);
          while (governor.state().share === 1 && at < 60_000) {
            at += full;
            governor.frame(at, true);
          }
          expect(governor.state().share).toBe(0.5);
          at = burst(governor, at, 60_000, 45);
          burst(governor, at, seconds * 1000, later);
          expect(governor.state()).toMatchObject(
            pays
              ? { share: 0.25, mode: "thinned" }
              : { share: 1, mode: "resting" },
          );
        });
      }
    }
  }
});

/**
 * Two hitches in a row on a device at or under the line: the first is a
 * lone gap and ignored, the second enters the average at most `spikeLimit`
 * times the average and credits only `gapMs` to the slow seconds. So the
 * frames after it bring the average back under the line before two slow
 * seconds are reached, whatever the hitch's length, on a fast device, a
 * 30 Hz cap (33.3 ms), a 25 Hz cap (40 ms) and devices just under the line
 * (45-49 ms), where a thinned share would never get back under `fastMs`.
 * Swept over second hitches of 0.4 s to an hour. What reverses it: a limit
 * of 16 times the average (or none, when an inflated average's decay at
 * 45-49 ms fills the two slow seconds).
 */
describe("two long frames in a row on a device at or under the line", () => {
  for (const device of [16.7, 1000 / 30, 40, 45, 47, 49]) {
    for (const second of [400, 1_900, 10_000, 60_000, 600_000, 3_600_000]) {
      it(`does not thin at ${device.toFixed(1)} ms after hitches of 300 ms and ${second} ms`, () => {
        const governor = createWoodsGovernor();
        let at = burst(governor, 0, 5_000, device);
        at += 300;
        governor.frame(at, true);
        at += second;
        governor.frame(at, true);
        const end = at + 30_000;
        let thinned = false;
        while (at < end) {
          at += device;
          governor.frame(at, true);
          if (governor.state().share < 1) thinned = true;
        }
        expect(thinned).toBe(false);
        expect(governor.state()).toMatchObject({ share: 1, mode: "full" });
      });
    }
  }
});

/**
 * A pair of long frames before the first verdict on a device whose woods are
 * cheap (5-10 % of a 55-70 ms frame, so a half saves under 15 % and stays
 * over the line): the pair must not lift the baseline the worthwhile test
 * judges against, or the useless thinning would look worthwhile and stay
 * for good. Swept over second hitches of 0.4-30 s at 0.5 and 1 s into the
 * burst. What reverses it: cheaper woods' frames under the line (52 ms with
 * woods at 10 % thins to 49.4 ms, under 50, which is a real purchase), and a
 * pair from 1.25 s on, inside the first verdict's window, which lifts the
 * baseline itself (the accepted limit the sidecar names).
 */
describe("a long-frame pair before the first verdict on cheap woods", () => {
  for (const full of [55, 60, 70]) {
    for (const w of [0.05, 0.1]) {
      it(`gives the woods back at ${full} ms with woods ${w * 100} % of the frame`, () => {
        for (const second of [400, 1_000, 5_000, 30_000]) {
          for (const pairAt of [250, 500, 750, 1_000]) {
            const governor = createWoodsGovernor();
            let at = 0;
            let injected = 0;
            governor.frame(at, true);
            while (at < 900_000) {
              let ms: number;
              if (at >= pairAt && injected === 0) {
                injected = 1;
                ms = 300;
              } else if (injected === 1) {
                injected = 2;
                ms = second;
              } else {
                ms = full * (1 - w + w * governor.state().share);
              }
              at += ms;
              governor.frame(at, true);
            }
            expect(
              governor.state().share,
              `second ${second} ms at ${pairAt} ms`,
            ).toBe(1);
          }
        }
      });
    }
  }
});

/**
 * The frame right after a step is the step's own (the woods re-sort their
 * draw order), so it counts toward nothing: a fresh average does not start
 * at it, and it cannot change a verdict. Swept over full-woods frames of
 * 60-100 ms, a half at 60-84 % of the full frame (woods proportional to the
 * share), and one post-step frame of 80-250 ms: every verdict after 30 s is
 * the one without that frame. And on slow devices (300-2000 ms, woods at 35 %
 * of the frame) a post-step frame 10 or 50 % longer still lets them reach
 * the quarter. What reverses it: counting that frame, which with eight
 * counted frames a verdict carries about 43 % of a fresh average.
 */
describe("the frame right after a step", () => {
  const run = (
    frameMs: (share: number, sinceStep: number) => number,
    durationMs: number,
  ) => {
    const governor = createWoodsGovernor();
    let at = 0;
    let share = 1;
    let sinceStep = Number.POSITIVE_INFINITY;
    governor.frame(at, true);
    while (at < durationMs) {
      at += frameMs(share, sinceStep);
      sinceStep += 1;
      governor.frame(at, true);
      if (governor.state().share !== share) {
        share = governor.state().share;
        sinceStep = 0;
      }
    }
    return governor.state();
  };
  for (const full of [60, 70, 80, 100]) {
    it(`changes no verdict at ${full} ms`, () => {
      for (const half of [0.6, 0.7, 0.8, 0.84]) {
        const byShare = (share: number): number =>
          full * (share === 1 ? 1 : share === 0.5 ? half : 1.5 * half - 0.5);
        const clean = run((share) => byShare(share), 30_000);
        for (const post of [80, 120, 160, 200, 250]) {
          expect(
            run(
              (share, since) => (since === 0 ? post : byShare(share)),
              30_000,
            ),
            `half ${half}, post-step ${post} ms`,
          ).toEqual(
            expect.objectContaining({ share: clean.share, mode: clean.mode }),
          );
        }
      }
    });
    it(`changes no verdict with two long post-step frames at ${full} ms`, () => {
      for (const half of [0.6, 0.7, 0.8, 0.84]) {
        const byShare = (share: number): number =>
          full * (share === 1 ? 1 : share === 0.5 ? half : 1.5 * half - 0.5);
        const clean = run((share) => byShare(share), 60_000);
        for (const longer of [1.1, 1.5, 2, 3, 5]) {
          expect(
            run(
              (share, since) =>
                since < 2 ? byShare(share) * longer : byShare(share),
              60_000,
            ),
            `half ${half}, two post-step frames x${longer}`,
          ).toEqual(
            expect.objectContaining({ share: clean.share, mode: clean.mode }),
          );
        }
      }
    });
  }
  for (const full of [300, 600, 1000, 2000]) {
    it(`lets a slow device at ${full} ms reach the quarter with longer post-step frames`, () => {
      for (const longer of [1.1, 1.5]) {
        const state = run((share, since) => {
          const ms = full * (0.65 + 0.35 * share);
          return since === 0 ? ms * longer : ms;
        }, 600_000);
        expect(state, `post-step x${longer}`).toMatchObject({
          share: 0.25,
          mode: "thinned",
        });
      }
    });
  }
});

/**
 * After a step the fresh average is seeded at the smaller of its first two
 * counted frames, not at the median of three as at the session's start. A
 * slow device (300-2000 ms, eight counted frames a verdict) whose half sits
 * just over the worthwhile line (87-93 % of the full woods' frame, the
 * quarter at 70 %) and whose first counted frame at the half is short
 * (0.7-0.8 times; the re-sort's frames settling) starts the half's average
 * at that frame, so the half's verdict reads under the line and the woods
 * step on to the quarter. Without the short frame the same device rests at
 * full woods, which shows the case sits at the line. What reverses it: a
 * seed of three after a step, whose median drops the short frame and sends
 * every one of these cases to full woods for a rest; the seed length after a
 * step is otherwise pinned by no test here.
 */
describe("the seed after a step is its first two counted frames", () => {
  const run = (full: number, half: number, short: number) => {
    const governor = createWoodsGovernor();
    const byShare = (share: number): number =>
      full * (share === 1 ? 1 : share === 0.5 ? half : 0.7);
    let at = 0;
    let share = 1;
    let sinceStep = Number.POSITIVE_INFINITY;
    let rested = false;
    governor.frame(at, true);
    while (at < 600_000) {
      // 0 is the step's own frame (skipped); 1 is the first counted one.
      const ms = byShare(share);
      at += share === 0.5 && sinceStep === 1 ? ms * short : ms;
      sinceStep += 1;
      governor.frame(at, true);
      const state = governor.state();
      rested ||= state.mode === "resting";
      if (state.share !== share) {
        share = state.share;
        sinceStep = 0;
      }
    }
    return { state: governor.state(), rested };
  };
  for (const full of [300, 600, 1000, 2000]) {
    it(`steps on to the quarter at ${full} ms with a short first frame at the half`, () => {
      for (const half of [0.87, 0.9, 0.93]) {
        expect(run(full, half, 1).rested, `half ${half} unseeded`).toBe(true);
        for (const short of [0.7, 0.8]) {
          const { state, rested } = run(full, half, short);
          expect(rested, `half ${half}, first frame x${short}`).toBe(false);
          expect(state).toMatchObject({ share: 0.25, mode: "thinned" });
        }
      }
    });
  }
});

/**
 * A quarter that is fast climbs back to the half once the rest allows it;
 * when the half is slow again it steps back to the quarter, never through
 * the full woods: the half was re-entered from a rung that bought its time.
 * Full at 60 or 80 ms, half at 45 for a minute, then a district where the
 * half runs 55-90 ms, the quarter 20-34 ms and the full woods 1.4 times the
 * half, for 20 minutes. What reverses it: judging the re-entered half
 * against the old full-woods baseline, which sends most of these cases to
 * full woods for a 300 s rest.
 */
describe("a quarter that climbs back to a slow half", () => {
  for (const full of [60, 80]) {
    for (const half of [55, 70, 90]) {
      it(`never returns to full woods: full ${full}, later half ${half} ms`, () => {
        for (const quarter of [20, 30, 34]) {
          const governor = createWoodsGovernor();
          let at = 0;
          let stepped = false;
          let backToFull = false;
          governor.frame(at, true);
          while (at < 1_260_000) {
            const share = governor.state().share;
            at +=
              at < 60_000
                ? share === 1
                  ? full
                  : share === 0.5
                    ? 45
                    : 30
                : share === 1
                  ? half * 1.4
                  : share === 0.5
                    ? half
                    : quarter;
            governor.frame(at, true);
            const now = governor.state().share;
            if (now < 1) stepped = true;
            else if (stepped) backToFull = true;
          }
          expect(stepped).toBe(true);
          expect(backToFull, `quarter ${quarter} ms`).toBe(false);
        }
      });
    }
  }
});

/**
 * The session's average is seeded at the median of its first three counted
 * frames, so a hitch there is not the start the spike limit defends. A pair
 * of hitches (300 ms, then 0.26-60 s) in the first chained intervals of a
 * session, after none, one or two of the device's own frames, on devices at
 * 16.7-49 ms never thins: the first hitch is a lone gap and ignored, the
 * second is one of three counted frames. What reverses it: starting at the
 * first counted frame alone, which thins a 45 ms device from a second frame
 * of 400 ms, 40 ms from 2 s and 33.3 ms from 5 s, and the half never comes
 * back (it sits above `fastMs`).
 */
describe("a long-frame pair at the start of a session", () => {
  for (const device of [16.7, 25, 1000 / 30, 40, 45, 49]) {
    it(`does not thin at ${device.toFixed(1)} ms`, () => {
      for (const second of [
        260, 400, 1_000, 2_000, 5_000, 10_000, 30_000, 60_000,
      ]) {
        for (const lead of [0, 1, 2]) {
          const governor = createWoodsGovernor();
          let at = 0;
          governor.frame(at, true);
          for (let i = 0; i < lead; i += 1) {
            at += device;
            governor.frame(at, true);
          }
          at += 300;
          governor.frame(at, true);
          at += second;
          governor.frame(at, true);
          const end = at + 120_000;
          let thinned = false;
          while (at < end) {
            at += device;
            governor.frame(at, true);
            if (governor.state().share < 1) thinned = true;
          }
          expect(thinned, `second frame ${second} ms after ${lead}`).toBe(
            false,
          );
        }
      }
    });
  }
});

/**
 * One long frame (2.5-3.5 times the device's, under `gapMs`) as the first
 * counted frame of a session, on a device just under the line (48-49.5 ms,
 * the woods 30 % of the frame), then the device's own frame or one up to
 * 10 % longer (jitter): the median of the first three counted frames is the
 * second, so the device keeps its full woods. What reverses it: seeding at
 * the first frame (or at the second only when it is `spikeLimit` times
 * shorter), which keeps the long frame as the seed; its decay holds the
 * average over 50 ms for the two slow seconds at 49 and 49.5 ms, and the
 * half (above `fastMs`) never comes back.
 */
describe("a single long first counted frame on a near-line device", () => {
  for (const device of [48, 49, 49.5]) {
    it(`does not thin at ${device} ms`, () => {
      for (const first of [2.5, 3, 3.5]) {
        for (const next of [1, 1.05, 1.1]) {
          const governor = createWoodsGovernor();
          let at = 0;
          let i = 0;
          let thinned = false;
          governor.frame(at, true);
          while (at < 120_000) {
            const ms = device * (0.7 + 0.3 * governor.state().share);
            at += i === 0 ? device * first : i === 1 ? ms * next : ms;
            i += 1;
            governor.frame(at, true);
            if (governor.state().share < 1) thinned = true;
          }
          expect(thinned, `first frame x${first}, next x${next}`).toBe(false);
        }
      }
    });
  }
});

/**
 * A short second counted frame on a slow device must not become its
 * full-woods baseline. At 300-2000 ms a frame the first interval is a lone
 * gap and ignored, so the second counted frame is the third interval; here
 * it is 0.45-0.85 times the device's frame (natural jitter on a slow phone).
 * The median of the first three counted frames is the device's own frame,
 * so thinning that pays (woods 35-80 % of the frame) reaches the quarter
 * without a rest. What reverses it: seeding at the smaller of the first two
 * (the rule after a step) or the smallest of three, which takes the short
 * frame as the baseline, judges the half worthless and rests 300 s at full
 * woods (82-92 of 144 jittered cases at 0.7).
 */
describe("a short second counted frame on a slow device", () => {
  for (const full of [300, 600, 1000, 2000]) {
    it(`reaches the quarter without a rest at ${full} ms`, () => {
      for (const w of [0.35, 0.5, 0.8]) {
        for (const short of [0.45, 0.5, 0.7, 0.85]) {
          const governor = createWoodsGovernor();
          let at = 0;
          let i = 0;
          let rested = false;
          governor.frame(at, true);
          while (at < 600_000) {
            const ms = full * (1 - w + w * governor.state().share);
            at += i === 2 ? ms * short : ms;
            i += 1;
            governor.frame(at, true);
            rested ||= governor.state().mode === "resting";
          }
          expect(rested, `woods ${w * 100} %, second frame x${short}`).toBe(
            false,
          );
          expect(governor.state().share).toBe(0.25);
        }
      }
    });
  }
});

/**
 * The same pair right after a step, from the second, third or fourth
 * interval on (the first is the step's own and skipped): a half that pays
 * (full 55-80 ms, the half at 35-48 ms) keeps paying; it never goes back to
 * full woods for a rest. Swept over second hitches of 0.4-30 s. What
 * reverses it: a fresh average starting at the 300 ms frame alone, which
 * sent 30 of these 48 to full woods with a 300 s rest.
 */
describe("a long-frame pair right after a step", () => {
  /** Whether the governor ever rests when the pair starts `offset` intervals after the step to the half. */
  const restsAfterPair = (
    full: number,
    half: number,
    second: number,
    offset: number,
  ): boolean => {
    const byShare = (share: number): number =>
      share === 1 ? full : share === 0.5 ? half : half * 0.8;
    const governor = createWoodsGovernor();
    let at = 0;
    let frames = 0;
    let stepAt = Number.POSITIVE_INFINITY;
    let pairAt = Number.POSITIVE_INFINITY;
    let share = 1;
    let rested = false;
    governor.frame(at, true);
    while (at < 120_000) {
      if (share === 0.5 && pairAt === Number.POSITIVE_INFINITY) {
        pairAt = stepAt + offset;
      }
      const pair = [300, second][frames - pairAt];
      at += pair ?? byShare(share);
      frames += 1;
      governor.frame(at, true);
      const state = governor.state();
      rested ||= state.mode === "resting";
      if (state.share !== share) {
        share = state.share;
        stepAt = frames;
      }
    }
    return rested;
  };
  for (const full of [55, 60, 80]) {
    it(`keeps a half that pays at ${full} ms`, () => {
      for (const half of [35, 40, 45, 48]) {
        for (const second of [400, 1_000, 5_000, 30_000]) {
          for (const offset of [1, 2, 3]) {
            expect(
              restsAfterPair(full, half, second, offset),
              `half ${half} ms, second ${second} ms at ${offset}`,
            ).toBe(false);
          }
        }
      }
    });
  }
});

/**
 * A regular stutter whose mean is well over the line (every 2nd-4th frame
 * 120-245 ms on a 16.7 or 25 ms device, a mean of 60 ms or more) thins: the
 * spike limit must not hide it. What reverses it: a limit of 3 times the
 * average, which leaves a 16.7 ms device with every 4th frame at 200 or
 * 245 ms (a mean of 63 and 74 ms) at full woods for good.
 */
describe("a regular stutter over the line", () => {
  for (const device of [16.7, 25]) {
    it(`thins at ${device} ms with long frames every 2-4 frames`, () => {
      for (const every of [2, 3, 4]) {
        for (const long of [120, 200, 245]) {
          const mean = (device * (every - 1) + long) / every;
          if (mean < 60) continue;
          const governor = createWoodsGovernor();
          let at = 0;
          let i = 0;
          let thinned = false;
          governor.frame(at, true);
          while (at < 60_000 && !thinned) {
            at += i++ % every === every - 1 ? long : device;
            governor.frame(at, true);
            thinned = governor.state().share < 1;
          }
          expect(thinned, `every ${every}, ${long} ms`).toBe(true);
        }
      }
    });
  }
});

/**
 * A 60 Hz device near the line mixes 33.3 and 50 ms frames (vsyncs; a mean
 * of 44-49 ms with the woods at 30 % of it). Its first counted frame is a
 * long warm-up (6-14 vsyncs) and its second a dropped vsync (66.7 ms), so
 * neither is the device's own. The session's average starts at the median
 * of its first three counted frames, the 66.7 ms one, which decays under
 * the line before two slow seconds pass. What reverses it: seeding at the
 * first frame (a single long frame that the spike limit then defends) thins
 * 49 ms from 6 vsyncs, 48 ms from 10 and 47 ms from 14. An open limit: a
 * mean of 49.5 ms still thins under the median, from every first frame here.
 */
describe("a dropped vsync after a long first counted frame near the line", () => {
  const vsync = 1000 / 60;
  /** 33.3 and 50 ms frames whose running mean follows the woods drawn. */
  const mix = (mean: number) => {
    let error = 0;
    return (share: number): number => {
      const target = mean * (0.7 + 0.3 * share);
      const next = error + target > 2.5 * vsync ? 3 * vsync : 2 * vsync;
      error += target - next;
      return next;
    };
  };
  for (const mean of [44, 46, 47, 48, 49]) {
    it(`does not thin at a mean of ${mean} ms`, () => {
      for (const first of [6, 8, 10, 12, 14]) {
        const governor = createWoodsGovernor();
        const next = mix(mean);
        let at = 0;
        let i = 0;
        let thinned = false;
        governor.frame(at, true);
        while (at < 300_000) {
          const share = governor.state().share;
          at += i === 0 ? first * vsync : i === 1 ? 4 * vsync : next(share);
          i += 1;
          governor.frame(at, true);
          if (governor.state().share < 1) thinned = true;
        }
        expect(thinned, `first frame ${first} vsyncs`).toBe(false);
      }
    });
  }
});

/**
 * A two-frame warm-up on a device near the line (40-49 ms, the woods 30 % of
 * the frame): the first counted frame 2-4 times the device's, the second
 * 1.25-2 times. The median of the first three counted frames is the second
 * one, which decays under the line in time. What reverses it: seeding at the
 * first frame, or at the second only when it is near the line, which thins
 * 48 ms from a 4 times first frame and 49 ms from 3 times. An open limit:
 * at 49 ms a second frame twice as long, and at 49.5 ms one 1.5 times as
 * long, are themselves the median and thin.
 */
describe("a two-frame warm-up near the line", () => {
  const thins = (device: number, first: number, second: number): boolean => {
    const governor = createWoodsGovernor();
    let at = 0;
    let i = 0;
    let thinned = false;
    governor.frame(at, true);
    while (at < 300_000) {
      const ms = device * (0.7 + 0.3 * governor.state().share);
      at += i === 0 ? device * first : i === 1 ? device * second : ms;
      i += 1;
      governor.frame(at, true);
      if (governor.state().share < 1) thinned = true;
    }
    return thinned;
  };
  for (const device of [40, 44, 46, 47, 48, 49]) {
    it(`does not thin at ${device} ms`, () => {
      for (const first of [2, 3, 4]) {
        for (const second of device < 49 ? [1.25, 1.5, 2] : [1.25, 1.5]) {
          expect(
            thins(device, first, second),
            `first x${first}, second x${second}`,
          ).toBe(false);
        }
      }
    });
  }
});

/**
 * One short counted frame among a 100-200 ms device's first three (the
 * first, second or third; 0.3-0.7 times the device's frame, or a flat
 * 55 ms) is not its full-woods baseline: the median of the three is the
 * device's own frame, so thinning that pays (woods 35-80 % of the frame)
 * reaches the quarter without a rest. What reverses it: a short second frame
 * near the line starting the average again (it rests at 100-200 ms with the
 * woods at 35-50 %), and seeding at the first frame alone (a short first
 * frame rests there too).
 */
describe("a short counted frame among a 100-200 ms device's first three", () => {
  for (const full of [100, 120, 150, 200]) {
    it(`reaches the quarter without a rest at ${full} ms`, () => {
      for (const w of [0.35, 0.5, 0.8]) {
        for (const position of [0, 1, 2]) {
          for (const short of [0.3, 0.4, 0.5, 0.7]
            .map((x) => x * full)
            .concat(55)) {
            const governor = createWoodsGovernor();
            let at = 0;
            let i = 0;
            let rested = false;
            governor.frame(at, true);
            while (at < 600_000) {
              const ms = full * (1 - w + w * governor.state().share);
              at += i === position ? short : ms;
              i += 1;
              governor.frame(at, true);
              rested ||= governor.state().mode === "resting";
            }
            expect(
              rested,
              `woods ${w * 100} %, frame ${position + 1} at ${short} ms`,
            ).toBe(false);
            expect(governor.state().share).toBe(0.25);
          }
        }
      }
    });
  }
});

/**
 * A pair of hitches at a session's start on a device over the line whose
 * woods are cheap (100-150 ms, the woods 5-10 % of the frame, so a half
 * saves under 15 %): the first hitch (300 ms) is a lone gap and ignored, the
 * second (0.5-2 s) is a counted frame, and it must not become the full-woods
 * baseline, or the useless thinning would look worthwhile and stay. The
 * median of the first three counted frames is the device's own, so the woods
 * come back in full. What reverses it: seeding at the first counted frame
 * (or the largest of three), which keeps the woods thinned at 100-150 ms
 * when the pair comes first; reseeding only on a frame `spikeLimit` times
 * shorter misses the 150 ms device after a 500 ms hitch.
 */
describe("a hitch pair at a session's start on cheap woods over the line", () => {
  for (const full of [100, 120, 150]) {
    it(`ends at full woods at ${full} ms`, () => {
      for (const w of [0.05, 0.1]) {
        for (const second of [500, 1_000, 2_000]) {
          for (const lead of [0, 1, 2]) {
            const governor = createWoodsGovernor();
            const start = [
              ...Array.from({ length: lead }, () => full),
              300,
              second,
            ];
            let at = 0;
            let i = 0;
            governor.frame(at, true);
            while (at < 900_000) {
              const ms = full * (1 - w + w * governor.state().share);
              at += start[i] ?? ms;
              i += 1;
              governor.frame(at, true);
            }
            expect(
              governor.state().share,
              `woods ${w * 100} %, hitch ${second} ms after ${lead}`,
            ).toBe(1);
          }
        }
      }
    });
  }
});

/**
 * A ladder may begin with a step that cuts one cost and raises another (the
 * forests' first step makes the ring of crowns smaller, and the trees that
 * leave it become stand-ins). On a device bound by the cost it raises that
 * step buys nothing, and judging it would bring everything back for a rest
 * and never reach the rungs that cut every cost. So the worthwhile test
 * speaks first at `judgeRung`.
 */
describe("the first judged rung", () => {
  const run = (
    frameMs: readonly number[],
    judgeRung: number,
    seconds = 60,
  ): { path: number[]; rested: boolean } => {
    const governor = createLadderGovernor({
      rungs: frameMs.length,
      judgeRung,
    });
    let at = 0;
    governor.frame(at, false);
    const path = [0];
    let rested = false;
    while (at < seconds * 1000) {
      at += frameMs[governor.state().rung] ?? Number.NaN;
      governor.frame(at, true);
      const { rung, mode } = governor.state();
      rested ||= mode === "resting";
      if (rung !== path.at(-1)) path.push(rung);
    }
    return { path, rested };
  };

  it("passes over a step that made the frame longer, and rests there when that step is judged", () => {
    const frameMs = [80, 92, 70, 60, 45];
    expect(run(frameMs, 2)).toEqual({ path: [0, 1, 2, 3, 4], rested: false });
    expect(run(frameMs, 1)).toEqual({ path: [0, 1, 0], rested: true });
  });

  // The rung above the first judged one is a baseline too: 72 ms is under
  // 15 % better than the full forests' 80, but the thinning took it there
  // from 95, so the trees are what the device pays for.
  it("judges the first judged rung against the rung before it as well", () => {
    expect(run([80, 95, 72, 45], 2)).toEqual({
      path: [0, 1, 2, 3],
      rested: false,
    });
  });

  // The test still does its work one rung later: a frame that no rung
  // shortens gets its trees back and rests.
  it("still brings the full forests back when no rung buys time", () => {
    expect(run([80, 80, 80, 80], 2)).toEqual({
      path: [0, 1, 2, 0],
      rested: true,
    });
  });

  it("judges at the last rung of a ladder that ends before it", () => {
    expect(run([80, 80], 2)).toEqual({ path: [0, 1, 0], rested: true });
  });

  // Rung 0 is what the others are judged against, so it cannot be judged.
  it("throws RangeError for a first judged rung that is not a whole number of at least 1", () => {
    for (const judgeRung of [0, -1, 1.5, Number.NaN]) {
      expect(() => createLadderGovernor({ judgeRung })).toThrow(RangeError);
    }
  });
});
