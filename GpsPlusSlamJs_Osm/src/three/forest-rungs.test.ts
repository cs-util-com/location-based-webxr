import { describe, expect, it } from "vitest";

import { FOREST_DETAIL_M, FOREST_FAR_M } from "./forest-renderer.js";
import { FOREST_RUNGS, forestRung } from "./forest-rungs.js";
import {
  createWoodsGovernor,
  WOODS_GOVERNOR,
  type WoodsGovernorMode,
} from "./woods-governor.js";

/**
 * The forests' rung ladder: what the woods governor's rung index means for
 * the forest renderer. From the first rung the governor judges, every step
 * must cut a comparable share of the trees each ring draws, or a phone whose
 * forest cost sits in the ring a step barely touches would see the step buy
 * nothing, and the governor would rest at full forests for five minutes and
 * never try the lower rungs. The step above it is for the costs that the
 * wide ring of crowns brought, its vertices and its draws.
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

/** One cost of drawing the forests at a rung, in units of its own. */
type Cost = (rung: Rung) => number;

/** A zoom-16 tile's side at 50 degrees, m. */
const TILE_M = 390;
/** The close ring a rung draws. */
const detailM = (rung: Rung) =>
  Math.min(FOREST_DETAIL_M, rung.detailM ?? Infinity, rung.nearM);
/** Tiles with their box inside `radiusM` of the eye, give or take one. */
const tilesWithin = (radiusM: number) =>
  (Math.PI * (radiusM + TILE_M / 2) ** 2) / TILE_M ** 2;

/**
 * What one frame costs at a rung, for an even wood around the eye.
 * - `standIns` and `near`: the trees drawn in each ring.
 * - `vertices`: the near tiles' trees (picked out to 1.25 `nearM`) in mid
 *   crowns of 60 triangles, the close ones 40 triangles more, and the four
 *   corners of every held tree's stand-in, which no rung changes.
 * - `draws`: two crown forms a near tile, two more where it is split, and
 *   the stand-ins' dozen batches, which no rung changes.
 * - `sort`: the trees in the tiles the close ring's edge crosses.
 */
const COSTS = {
  standIns: (rung) => treesDrawn(rung).standIns,
  near: (rung) => treesDrawn(rung).near,
  vertices: (rung) =>
    rung.share *
      ((1.25 * rung.nearM) ** 2 * 60 * 3 + detailM(rung) ** 2 * 40 * 3) +
    FOREST_FAR_M ** 2 * 4,
  draws: (rung) =>
    2 * tilesWithin(1.25 * rung.nearM) +
    2 * tilesWithin(1.25 * detailM(rung)) +
    12,
  sort: (rung) =>
    rung.share *
    ((1.2 * detailM(rung) + TILE_M / 2) ** 2 -
      Math.max(0, 0.8 * detailM(rung) - TILE_M / 2) ** 2),
} satisfies Record<string, Cost>;

/** The share of `cost` the step from the rung before `to` cuts. */
const cutBy = (cost: Cost, to: number) =>
  1 - cost(forestRung(to)) / cost(forestRung(to - 1));

describe("FOREST_RUNGS", () => {
  // The settings are the swept ladder: the governor's sweeps and the cuts
  // below rest on these exact values, so a changed value must fail here and
  // send its author to re-run them.
  it("is the ladder from full forests to the fewest", () => {
    expect(FOREST_RUNGS).toEqual([
      { nearM: 1440, farDensity: 1, share: 1 },
      { nearM: 400, detailM: 300, farDensity: 1, share: 1 },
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

  // WHY THIS TEST MATTERS. The governor's worthwhile test must not speak at
  // a rung that draws more of something: it would rest a phone bound by that
  // at full forests. Its first judged rung is the first with fewer stand-ins
  // than the rung before.
  it("is first judged at the first rung that draws fewer stand-ins", () => {
    const first = FOREST_RUNGS.findIndex(
      (_, rung) => rung > 0 && cutBy(COSTS.standIns, rung) > 0,
    );
    expect(WOODS_GOVERNOR.judgeRung).toBe(first);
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

  // WHY THIS TEST MATTERS. A judged step that leaves one ring nearly as it
  // was buys nothing on a phone bound by that ring. Counted on trees drawn
  // per ring, with the near-ring trees that become stand-ins counted as
  // stand-ins: every step from the first judged rung on cuts at least 45 %
  // of each ring. The stand-in ring's first such step cuts 49.6 %, not 50 %,
  // because the trees between 250 and 400 m join it as the near ring
  // shrinks.
  it("cuts at least 45 % of the trees drawn in each ring at every judged step", () => {
    expect(FOREST_RUNGS.map((rung) => rung.farDensity * rung.share)).toEqual([
      1, 1, 0.5, 0.25, 0.0625,
    ]);
    const judged = FOREST_RUNGS.map((_, rung) => rung).slice(
      WOODS_GOVERNOR.judgeRung,
    );
    expect(judged).toEqual([2, 3, 4]);
    for (const rung of judged) {
      expect(cutBy(COSTS.near, rung)).toBeGreaterThanOrEqual(0.45);
      expect(cutBy(COSTS.standIns, rung)).toBeGreaterThanOrEqual(0.45);
    }
    expect(cutBy(COSTS.near, 2)).toBeCloseTo(0.609, 3);
    expect(cutBy(COSTS.standIns, 2)).toBeCloseTo(0.496, 3);
  });

  // WHY THIS TEST MATTERS. The first step is the one a phone takes that
  // cannot hold the wide ring of crowns, so it has to take away what that
  // ring costs: its crowns' vertices, its draws and its sorting. What it
  // cannot cut are the stand-ins, which the trees leaving the ring join; that
  // is why the governor does not judge it.
  it("cuts at least 45 % of the near trees, vertices, draws and sorting at the first step, and no stand-ins", () => {
    for (const name of ["near", "vertices", "draws", "sort"] as const) {
      expect(cutBy(COSTS[name], 1), name).toBeGreaterThanOrEqual(0.45);
    }
    expect(cutBy(COSTS.standIns, 1)).toBeCloseTo(-0.188, 3);
    // Against the full forests the first judged rung still draws fewer.
    expect(treesDrawn(forestRung(2)).standIns).toBeCloseTo(0.599, 3);
  });
});

describe("forestRung", () => {
  // The view applies what `forestRung` returns; rung 0 must be the full
  // forests themselves, and the last rung the fewest, not a copy or a guess.
  it("gives the setting of a rung", () => {
    expect(forestRung(0)).toBe(FOREST_RUNGS[0]);
    expect(forestRung(4)).toEqual({
      nearM: 250,
      farDensity: 0.25,
      share: 0.25,
    });
  });

  // `forestRung` runs inside the meter's frame on the render path: an index
  // off the ladder must fail loudly, not hand `undefined` on as a setting.
  it("throws RangeError for a rung off the ladder", () => {
    for (const rung of [-1, 5, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => forestRung(rung)).toThrow(RangeError);
    }
  });
});

/**
 * A simulated device: the frame is `base` plus the forest's cost, which is
 * `forest` ms at rung 0 and scales with the costs that bind it, each with
 * its share in `bound` (the shares sum to 1).
 */
function frameAt(
  full: number,
  forestShare: number,
  bound: Partial<Record<keyof typeof COSTS, number>>,
): (rung: number) => number {
  const forest = full * forestShare;
  const perRung = FOREST_RUNGS.map((rung) => {
    let cost = 0;
    for (const [name, part] of Object.entries(bound)) {
      const of: Cost = COSTS[name as keyof typeof COSTS];
      cost += (part * of(rung)) / of(forestRung(0));
    }
    return full - forest + forest * cost;
  });
  return (rung) => perRung[rung] ?? Number.NaN;
}

/** Where a device went, and how often it came back to a rung it had left. */
interface Walk {
  readonly rung: number;
  readonly mode: WoodsGovernorMode;
  /** Whether it ever rested at the full forests. */
  readonly rested: boolean;
  readonly path: number[];
  /** How often the rung changed in each hour. */
  readonly changes: readonly number[];
  /** When it last changed, ms. */
  readonly lastAtMs: number;
}

/**
 * Feeds `seconds` of chained frames through a fresh default governor. The
 * default is an hour: a rung left for being slow is tried again after five
 * minutes at the earliest, so a shorter run cannot see a device go back and
 * forth.
 */
function settle(
  frame: (rung: number, atMs: number) => number,
  { seconds = 3600, settledMs }: { seconds?: number; settledMs?: number } = {},
): Walk {
  const governor = createWoodsGovernor();
  let at = 0;
  let waiting = settledMs !== undefined;
  governor.frame(at, false);
  const path = [0];
  const changes = new Array<number>(Math.ceil(seconds / 3600)).fill(0);
  let lastAtMs = 0;
  let rested = false;
  while (at < seconds * 1000) {
    if (waiting && at >= (settledMs ?? 0)) {
      waiting = false;
      governor.startOver();
    }
    at += frame(governor.state().rung, at);
    governor.frame(at, true);
    const { rung, mode } = governor.state();
    if (mode === "resting") rested = true;
    if (rung !== path.at(-1)) {
      path.push(rung);
      const hour = Math.min(changes.length - 1, Math.floor(at / 3_600_000));
      changes[hour] = (changes[hour] ?? 0) + 1;
      lastAtMs = at;
    }
  }
  return {
    rung: governor.state().rung,
    mode: governor.state().mode,
    rested,
    path,
    changes,
    lastAtMs,
  };
}

/** The rung a device should end at: the first under the line, else the last. */
function expectedRung(frame: (rung: number) => number): number {
  const under = FOREST_RUNGS.findIndex(
    (_, rung) => rung > 0 && frame(rung) <= WOODS_GOVERNOR.slowMs,
  );
  return under < 0 ? FOREST_RUNGS.length - 1 : under;
}

const FULL_MS = [55, 60, 70, 80, 90, 100, 110, 120];

/** What binds a device: one cost of the forests, or two. */
const KINDS = [
  ["stand-in-bound", { standIns: 1 }],
  ["near-bound", { near: 1 }],
  ["mixed", { standIns: 0.5, near: 0.5 }],
  ["vertex-bound", { vertices: 1 }],
  ["draw-bound", { draws: 1 }],
  ["sort-bound", { sort: 1 }],
  ["vertex- and stand-in-bound", { vertices: 0.5, standIns: 0.5 }],
] as const;

describe("the governor on the forest ladder", () => {
  // The default ladder, rung by rung: a device over the line at every rung,
  // each step buying more than 15 % against the full forests, takes one rung
  // per verdict and stays at the last. (A frame that stays at 60 ms whatever
  // the rung is the worthwhile test's case: the forests come back and rest.)
  it("walks down one rung per verdict while every rung is over the line, and stops at the bottom", () => {
    const steps: { rung: number; atMs: number }[] = [];
    const governor = createWoodsGovernor();
    const frameMs = [140, 120, 100, 80, 60];
    let at = 0;
    governor.frame(at, false);
    while (at < 60_000) {
      at += frameMs[governor.state().rung] ?? 0;
      governor.frame(at, true);
      const { rung } = governor.state();
      if (rung !== (steps.at(-1)?.rung ?? 0)) steps.push({ rung, atMs: at });
    }
    expect(steps.map((step) => step.rung)).toEqual([1, 2, 3, 4]);
    const apart = steps
      .slice(1)
      .map((step, i) => step.atMs - (steps[i]?.atMs ?? 0));
    for (const ms of apart) {
      expect(ms).toBeGreaterThanOrEqual(WOODS_GOVERNOR.slowS * 1000);
    }
    expect(governor.state()).toMatchObject({ rung: 4, mode: "thinned" });
  });

  // WHY THESE TESTS MATTER (the rest-at-full failure the ladder exists to
  // avoid). A phone bound by any one cost of the forests, or by two, with
  // the forest 31-80 % of a 55-120 ms frame, steps down without ever resting
  // at full forests, to the first rung under the line or the last. Judged at
  // rung 1 instead, every stand-in-bound phone of these rests there.
  for (const [kind, bound] of KINDS) {
    it(`steps a ${kind} device down without a rest, past rung 1 while rung 1 is over the line`, () => {
      const wrong: string[] = [];
      let pastOne = 0;
      for (const full of FULL_MS) {
        for (const forest of [0.31, 0.4, 0.5, 0.6, 0.7, 0.8]) {
          const frame = frameAt(full, forest, bound);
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

  // WHY THESE TESTS MATTER. A phone whose load does not change learns nothing
  // new from another try, so each is only a change to look at: with a fixed
  // rest of five minutes these change up to 36 times in every hour. The rest
  // grows instead, so the tries thin out, whether the forests are what makes
  // the phone slow or not. They never end: see the causes that pass, below.
  for (const [kind, bound] of KINDS) {
    it(`changes a steady ${kind} device ever more rarely`, () => {
      const most = [0, 0, 0];
      for (const full of FULL_MS) {
        for (const forest of [0.1, 0.2, 0.31, 0.5, 0.8]) {
          const { changes } = settle(frameAt(full, forest, bound), {
            seconds: 3 * 3600,
          });
          changes.forEach((count, hour) => {
            most[hour] = Math.max(most[hour] ?? 0, count);
          });
        }
      }
      expect(most[0]).toBeGreaterThan(0);
      expect(most[0]).toBeLessThanOrEqual(12);
      expect(most[2]).toBeLessThanOrEqual(6);
    });
  }

  /** `ms` more or other frames in some spans (s), the device's otherwise. */
  const during = (
    spans: readonly (readonly [from: number, seconds: number])[],
    slow: (rung: number) => number,
    device: (rung: number, atMs: number) => number,
  ) => {
    return (rung: number, atMs: number) =>
      spans.some(
        ([from, seconds]) =>
          atMs >= from * 1000 && atMs < (from + seconds) * 1000,
      )
        ? slow(rung)
        : device(rung, atMs);
  };

  // WHY: slow frames that have nothing to do with the forests (a new place
  // loading) look like a thinning that bought nothing. However often that
  // happened, a phone the first step does help must get back to it, or it
  // stays at slow frames for as long as the page is open.
  it("gets back to the rung that helps after slow frames from elsewhere, twice", () => {
    const device = (rung: number) => [60, 48.75][rung] ?? 40;
    const walk = settle(
      during(
        [
          [400, 8],
          [1200, 8],
        ],
        (rung) => device(rung) + 60,
        device,
      ),
      { seconds: 4000 },
    );
    // Both spans brought the full forests back.
    expect(walk.path).toEqual([0, 1, 2, 0, 1, 2, 0, 1]);
    expect(walk).toMatchObject({ rung: 1, mode: "thinned" });
    expect(walk.lastAtMs).toBeLessThanOrEqual(1_208_000 + 660_000);
  });

  // WHY: the same with the loads first. Two thinnings that bought nothing
  // say nothing about the dense forest the phone comes to later.
  it("thins for a forest that is slow after two loads that were not its doing", () => {
    for (const full of [80, 100]) {
      const device = frameAt(full, 0.5, { near: 1 });
      const walk = settle(
        // 30 ms a frame after the loads, until the forest comes into view.
        during(
          [
            [0, 8],
            [400, 8],
          ],
          () => 120,
          (rung, atMs) => (atMs < 600_000 ? 30 : device(rung)),
        ),
        { seconds: 2000 },
      );
      expect(walk.path.slice(0, 7), `${full} ms`).toEqual([
        0, 1, 2, 0, 1, 2, 0,
      ]);
      expect(walk, `${full} ms`).toMatchObject({
        rung: expectedRung(device),
        mode: "thinned",
      });
      expect(walk.lastAtMs, `${full} ms`).toBeLessThanOrEqual(1_030_000);
    }
  });

  // WHY: the mirror case. A fast phone that loads pushed down must get its
  // forests back once they are over, however many there were; one rung that
  // was never returned to would hold back all above it.
  it("gives a fast device its full forests back after three loads", () => {
    const walk = settle(
      during(
        [
          [0, 2.5],
          [400, 2.5],
          [800, 2.5],
        ],
        () => 120,
        () => 20,
      ),
      { seconds: 2000 },
    );
    expect(walk.path.slice(0, 5)).toEqual([0, 1, 0, 1, 2]);
    expect(walk).toMatchObject({ rung: 0, mode: "full" });
    expect(walk.lastAtMs).toBeLessThanOrEqual(802_500 + 660_000);
  });

  // WHY THIS TEST MATTERS. The docs give the forest share under which a
  // stand-in-bound phone rests at full forests; it follows from the first
  // judged step's stand-in cut and the 15 % worthwhile rule (rest while
  // share x cut < 0.15, the share and the cut both taken at rung 1), with
  // steady frames seeding the averages exactly and the hand-off at `nearM`.
  // At rung 1 that is 30.24 % of the frame, which is 26.7 % of the shorter
  // frame at rung 0, where the wide ring keeps trees out of the stand-ins.
  // Pinned here so the documented number and the governor on either side of
  // it cannot drift apart.
  it("rests a stand-in-bound device just under the 30.24 % edge and steps one just over it", () => {
    const edge = WOODS_GOVERNOR.worthwhile / cutBy(COSTS.standIns, 2);
    expect(edge).toBeCloseTo(0.3024, 4);
    const atOne = treesDrawn(forestRung(1)).standIns;
    /** The share of rung 0's frame that is `share` of rung 1's. */
    const atFull = (share: number) => share / (atOne - share * (atOne - 1));
    expect(atFull(edge)).toBeCloseTo(0.267, 3);
    const wrong: string[] = [];
    const fast: number[] = [];
    for (const full of FULL_MS) {
      const under = frameAt(full, atFull(edge - 0.001), { standIns: 1 });
      const over = frameAt(full, atFull(edge + 0.001), { standIns: 1 });
      // The rule judges a slow verdict at the first judged rung only: a
      // device that this rung brings under the line stays there unjudged.
      if (over(2) <= WOODS_GOVERNOR.slowMs) {
        fast.push(full);
        continue;
      }
      if (!settle(under).rested) {
        wrong.push(`${full} ms under the edge did not rest`);
      }
      if (settle(over).rested) {
        wrong.push(`${full} ms over the edge rested`);
      }
    }
    expect(wrong).toEqual([]);
    expect(fast).toEqual([55]);
  });

  // The worthwhile test still does its job: forests at 10 % of the frame
  // are not what makes it slow, so they stay full and the step-down rests.
  // The one other end is a phone just over the line that a rung up to the
  // first judged one brings under it: it has what it needs, no slow verdict
  // is left to judge, and it stays there.
  it("rests at full forests when they are 10 % of the frame, unless a rung up to the judged one is fast enough", () => {
    const wrong: string[] = [];
    const fast: string[] = [];
    for (const full of FULL_MS) {
      for (const bound of [
        { near: 1 },
        { near: 0.5, standIns: 0.5 },
        { standIns: 1 },
        { vertices: 1 },
      ]) {
        const frame = frameAt(full, 0.1, bound);
        const got = settle(frame);
        const want = expectedRung(frame);
        const fastEnough =
          want <= WOODS_GOVERNOR.judgeRung &&
          frame(want) <= WOODS_GOVERNOR.slowMs;
        if (fastEnough) fast.push(`${full} ms, ${JSON.stringify(bound)}`);
        const right = fastEnough
          ? !got.rested && got.rung === want
          : got.rested && got.rung === 0;
        if (!right) {
          wrong.push(
            `${full} ms, ${JSON.stringify(bound)}: ${got.path.join(">")}`,
          );
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(fast).toEqual(['55 ms, {"near":1}']);
  });

  // WHY THIS TEST MATTERS. A page's frames are slow while it loads, whatever
  // the phone. Once the load is over the phone must be where it would be had
  // it never loaded: the fast ones at the full forests at once, not after
  // the five minutes a slow rung is remembered, and the ones between the two
  // lines (36 to 50 ms) not below them for good. Swept over loads of 2.5 to
  // 120 s at 120 ms a frame whatever the rung, or with the forest its half.
  it("leaves no trace of a slow load once the page has settled", () => {
    const loads = [2.5, 5, 8, 30, 120].flatMap((loadS) => [
      { loadS, scales: false },
      { loadS, scales: true },
    ]);
    const devices = [20, 25, 33.3, 40, 45, 49, 55, 60].flatMap((ms) =>
      KINDS.map(([kind, bound]) => ({ ms, kind, bound })),
    );
    const wrong: string[] = [];
    for (const { loadS, scales } of loads) {
      for (const { ms, kind, bound } of devices) {
        const device = frameAt(ms, 0.5, bound);
        const loading = scales ? frameAt(120, 0.5, bound) : () => 120;
        const settledMs = loadS * 1000;
        const got = settle(
          (rung, atMs) => (atMs < settledMs ? loading(rung) : device(rung)),
          { settledMs, seconds: loadS + 20 },
        );
        const fast = ms <= WOODS_GOVERNOR.slowMs;
        const want = fast ? 0 : expectedRung(device);
        if (got.rung !== want || got.mode !== (fast ? "full" : "thinned")) {
          wrong.push(`${loadS} s, ${ms} ms ${kind}: ${got.path.join(">")}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});
