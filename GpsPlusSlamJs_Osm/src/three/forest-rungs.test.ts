import { describe, expect, it } from "vitest";

import { FOREST_FAR_M } from "./forest-renderer.js";
import { FOREST_RUNGS, forestRung } from "./forest-rungs.js";
import { createWoodsGovernor, WOODS_GOVERNOR } from "./woods-governor.js";

/**
 * The forests' rung ladder: what the woods governor's rung index means for
 * the forest renderer. Every step must cut a comparable share of the trees
 * each ring draws, or a phone whose forest cost sits in the ring a step
 * barely touches would see the step buy nothing, and the governor would
 * rest at full forests for five minutes and never try the lower rungs.
 */

type Rung = (typeof FOREST_RUNGS)[number];

/**
 * Trees drawn per ring relative to rung 0, for an even wood around the eye:
 * the near ring holds the disc inside `nearM`, the stand-ins the annulus out
 * to `farM`, so the trees between a smaller `nearM` and rung 0's join the
 * stand-ins. Stand-ins draw `farDensity x share` of theirs, the near ring
 * `share` of its own.
 */
function treesDrawn(rung: Rung): { near: number; standIns: number } {
  const full = FOREST_RUNGS[0];
  const far = FOREST_FAR_M ** 2;
  return {
    near: (rung.nearM ** 2 * rung.share) / (full.nearM ** 2 * full.share),
    standIns:
      ((far - rung.nearM ** 2) * rung.farDensity * rung.share) /
      ((far - full.nearM ** 2) * full.farDensity * full.share),
  };
}

describe("FOREST_RUNGS", () => {
  // The four settings are the swept ladder: the governor's sweeps and the
  // cuts per ring below rest on these exact values, so a changed value must
  // fail here and send its author to re-run them.
  it("is the ladder from full forests to the fewest", () => {
    expect(FOREST_RUNGS).toEqual([
      { nearM: 400, farDensity: 1, share: 1 },
      { nearM: 250, farDensity: 0.5, share: 1 },
      { nearM: 250, farDensity: 0.5, share: 0.5 },
      { nearM: 250, farDensity: 0.25, share: 0.25 },
    ]);
    expect(Object.isFrozen(FOREST_RUNGS)).toBe(true);
    expect(FOREST_RUNGS.every((rung) => Object.isFrozen(rung))).toBe(true);
  });

  // The governor moves an index over a ladder of its own default length;
  // a rung past this ladder's end would have no setting.
  it("has as many rungs as the governor's default ladder", () => {
    expect(FOREST_RUNGS).toHaveLength(WOODS_GOVERNOR.rungs);
  });

  // Never no forest: a slow phone gets fewer trees, not none.
  it("is monotone and never reaches no forest", () => {
    for (const key of ["nearM", "farDensity", "share"] as const) {
      const values = FOREST_RUNGS.map((rung) => rung[key]);
      expect(values).toEqual([...values].sort((a, b) => b - a));
    }
    const last = FOREST_RUNGS.at(-1);
    expect(last?.farDensity).toBeGreaterThan(0);
    expect(last?.share).toBeGreaterThan(0);
  });

  // WHY THIS TEST MATTERS. A step that leaves one ring nearly as it was buys
  // nothing on a phone bound by that ring. Counted on trees drawn per ring,
  // with the near-ring trees that become stand-ins counted as stand-ins:
  // every step cuts at least 45 % of each ring. The stand-in ring's first
  // step cuts 49.2 %, not 50 %, because the trees between 250 and 400 m join
  // it as the near ring shrinks.
  it("cuts at least 45 % of the trees drawn in each ring at every step", () => {
    expect(FOREST_RUNGS.map((rung) => rung.farDensity * rung.share)).toEqual([
      1, 0.5, 0.25, 0.0625,
    ]);
    const drawn = FOREST_RUNGS.map(treesDrawn);
    expect(drawn.map((d) => d.near)).toEqual([
      1, 0.390625, 0.1953125, 0.09765625,
    ]);
    const cuts = drawn.slice(1).map((after, i) => {
      const before = drawn[i] ?? after;
      return {
        near: 1 - after.near / before.near,
        standIns: 1 - after.standIns / before.standIns,
      };
    });
    expect(cuts[0]?.standIns).toBeCloseTo(0.492, 3);
    expect(cuts[0]?.near).toBeCloseTo(0.609, 3);
    for (const cut of cuts) {
      expect(cut.near).toBeGreaterThanOrEqual(0.45);
      expect(cut.standIns).toBeGreaterThanOrEqual(0.45);
    }
  });
});

describe("forestRung", () => {
  // The view applies what `forestRung` returns; rung 0 must be the full
  // forests themselves, and the last rung the fewest, not a copy or a guess.
  it("gives the setting of a rung", () => {
    expect(forestRung(0)).toBe(FOREST_RUNGS[0]);
    expect(forestRung(3)).toEqual({
      nearM: 250,
      farDensity: 0.25,
      share: 0.25,
    });
  });

  // `forestRung` runs inside the meter's frame on the render path: an index
  // off the ladder must fail loudly, not hand `undefined` on as a setting.
  it("throws RangeError for a rung off the ladder", () => {
    for (const rung of [-1, 4, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => forestRung(rung)).toThrow(RangeError);
    }
  });
});

/**
 * A simulated device: the frame is `base` plus the forest's cost, which is
 * `forest` ms at rung 0 and scales with the trees drawn in the ring that
 * bounds it (`standIns` share of the cost in the stand-ins, the rest near).
 */
function frameAt(
  full: number,
  forestShare: number,
  standIns: number,
): (rung: number) => number {
  const forest = full * forestShare;
  return (rung) => {
    const drawn = treesDrawn(forestRung(rung));
    return (
      full -
      forest +
      forest * (standIns * drawn.standIns + (1 - standIns) * drawn.near)
    );
  };
}

/** Feeds `seconds` of chained frames through a fresh default governor. */
function settle(
  frame: (rung: number) => number,
  seconds = 120,
): { rung: number; rested: boolean; path: number[] } {
  const governor = createWoodsGovernor();
  let at = 0;
  governor.frame(at, false);
  const path = [0];
  let rested = false;
  while (at < seconds * 1000) {
    at += frame(governor.state().rung);
    governor.frame(at, true);
    const { rung, mode } = governor.state();
    if (mode === "resting") rested = true;
    if (rung !== path.at(-1)) path.push(rung);
  }
  return { rung: governor.state().rung, rested, path };
}

/** The rung a device should end at: the first under the line, else the last. */
function expectedRung(frame: (rung: number) => number): number {
  const under = FOREST_RUNGS.findIndex(
    (_, rung) => rung > 0 && frame(rung) <= WOODS_GOVERNOR.slowMs,
  );
  return under < 0 ? FOREST_RUNGS.length - 1 : under;
}

const FULL_MS = [55, 60, 70, 80, 90, 100, 110, 120];

describe("the governor on the forest ladder", () => {
  // The default ladder, rung by rung: a device over the line at every rung,
  // each step buying more than 15 % against the full forests, takes one rung
  // per verdict and stays at the last. (A frame that stays at 60 ms whatever
  // the rung is the worthwhile test's case: the forests come back and rest.)
  it("walks down one rung per verdict while every rung is over the line, and stops at the bottom", () => {
    const steps: { rung: number; atMs: number }[] = [];
    const governor = createWoodsGovernor();
    const frameMs = [120, 100, 80, 60];
    let at = 0;
    governor.frame(at, false);
    while (at < 60_000) {
      at += frameMs[governor.state().rung] ?? 0;
      governor.frame(at, true);
      const { rung } = governor.state();
      if (rung !== (steps.at(-1)?.rung ?? 0)) steps.push({ rung, atMs: at });
    }
    expect(steps.map((step) => step.rung)).toEqual([1, 2, 3]);
    const apart = steps
      .slice(1)
      .map((step, i) => step.atMs - (steps[i]?.atMs ?? 0));
    for (const ms of apart) {
      expect(ms).toBeGreaterThanOrEqual(WOODS_GOVERNOR.slowS * 1000);
    }
    expect(governor.state()).toMatchObject({ rung: 3, mode: "thinned" });
  });

  // WHY THESE TESTS MATTER (the rest-at-full failure the ladder exists to
  // avoid). A phone bound by the stand-ins, by the near crowns, or by both,
  // with the forest 31-80 % of a 55-120 ms frame, steps down without ever
  // resting at full forests, to the first rung under the line or the last.
  // At 30 % a stand-in-bound phone is just under the line: its first step
  // cuts 49.2 % of the stand-ins, 14.8 % of the frame, and the worthwhile
  // rule (15 %) rests it, the accepted limit the governor's sidecar records.
  for (const [kind, standIns] of [
    ["stand-in-bound", 1],
    ["near-bound", 0],
    ["mixed", 0.5],
  ] as const) {
    it(`steps a ${kind} device down without a rest, past rung 1 while rung 1 is over the line`, () => {
      const wrong: string[] = [];
      let pastOne = 0;
      for (const full of FULL_MS) {
        for (const forest of [0.31, 0.4, 0.5, 0.6, 0.7, 0.8]) {
          const frame = frameAt(full, forest, standIns);
          const got = settle(frame);
          const want = expectedRung(frame);
          if (want >= 2) pastOne += 1;
          if (got.rested || got.rung !== want) {
            wrong.push(`${full} ms, forest ${forest}: ${got.path.join(">")}`);
          }
        }
      }
      expect(wrong).toEqual([]);
      expect(pastOne).toBeGreaterThan(0);
    });
  }

  // WHY THIS TEST MATTERS. The docs give the forest share under which a
  // stand-in-bound phone rests at full forests; it follows from the first
  // step's stand-in cut and the 15 % worthwhile rule (rest while share x cut
  // < 0.15), with steady frames seeding the averages exactly and the
  // hand-off at `nearM`. The rule only judges a second slow verdict, so the
  // edge holds for a device still over the line at rung 1 (from 60 ms here;
  // at 55 ms rung 1 is under it and simply stays). Pinned here so the
  // documented number and the governor on either side of it cannot drift
  // apart.
  it("rests a stand-in-bound device just under the 30.49 % edge and steps one just over it", () => {
    const first = treesDrawn(forestRung(1)).standIns;
    const edge = WOODS_GOVERNOR.worthwhile / (1 - first);
    expect(edge).toBeCloseTo(0.3049, 4);
    const slowAtOne = FULL_MS.filter(
      (full) => frameAt(full, edge, 1)(1) > WOODS_GOVERNOR.slowMs,
    );
    expect(slowAtOne).toHaveLength(FULL_MS.length - 1);
    const wrong: string[] = [];
    for (const full of slowAtOne) {
      if (!settle(frameAt(full, edge - 0.001, 1)).rested) {
        wrong.push(`${full} ms under the edge did not rest`);
      }
      if (settle(frameAt(full, edge + 0.001, 1)).rested) {
        wrong.push(`${full} ms over the edge rested`);
      }
    }
    expect(wrong).toEqual([]);
  });

  // The worthwhile test still does its job: forests at 10 % of the frame
  // are not what makes it slow, so they stay full and the step-down rests.
  it("rests at full forests when they are 10 % of the frame", () => {
    const wrong: string[] = [];
    for (const full of FULL_MS) {
      for (const standIns of [0, 0.5, 1]) {
        const got = settle(frameAt(full, 0.1, standIns));
        if (!got.rested || got.rung !== 0) {
          wrong.push(
            `${full} ms, stand-ins ${standIns}: ${got.path.join(">")}`,
          );
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});
