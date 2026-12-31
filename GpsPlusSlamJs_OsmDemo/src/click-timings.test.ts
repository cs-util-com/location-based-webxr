/**
 * `click-timings.ts` — the reconciliation, and the arithmetic that must not lie.
 *
 * Why these tests matter: this module is the timing correctness gate. No
 * conclusion may be drawn from a breakdown that does not add up, and the only
 * way that rule has teeth is if the residual is DERIVED from a separately
 * measured whole rather than back-filled to make the sum close. Every
 * assertion here is about a way the arithmetic could quietly close a gap that
 * is really there.
 *
 * Being a pure function is what makes it testable at all: the composition can
 * be driven with exact numbers, complementing the source-level seeded-clock
 * tests where a fake clock can charge `response.text()` but not `JSON.parse`.
 *
 * @see click-timings.ts.md
 */

import { describe, it, expect } from "vitest";
import {
  composeClickTimings,
  describeClickTimings,
  composeClickSummary,
  describeClickSummary,
  type ClickTimingInput,
  type ClickTimings,
} from "./click-timings.js";
import { ZERO_STAGE_TIMINGS } from "./snapshot-timings-fixture.js";

/** A pass where every stage costs a distinct, recognisable amount. */
const INPUT: ClickTimingInput = {
  radius: 2,
  pipeline: {
    ...ZERO_STAGE_TIMINGS,
    transportMs: 400,
    decodeMs: 100,
    parseMs: 200,
    probeMs: 50,
    slotWaitMs: 10,
    joinedMs: 0,
    fetchMs: 800,
    // ONE TILE (`tilesFetched: 1`), so the busiest worker's total IS this
    // tile's own span: 10 + 400 + 100 + 200 + 50 + 0 = 760. With the
    // merge's 40 that accounts for the whole 800 ms loop, which is what makes
    // this fixture a reconciling pass.
    fetchCriticalPathMs: 760,
    mergeMs: 40,
    scoreMs: 300,
    deriveMs: 100,
    pipelineMs: 1200,
    tilesFetched: 1,
    tilesHeld: 1,
    tilesFromNetwork: 1,
  },
  worker: {
    terrainWaitMs: 500,
    meshMs: 250,
    prefetchMs: 0,
    queueMs: 0,
    // Pipeline stages sum to 1200, plus 750 of worker stages = 1950. A worker
    // total of 1960 leaves a 10 ms residual: small, deliberate, and inside the
    // tolerance, so this fixture is a RECONCILING pass.
    workerTotalMs: 1960,
  },
  roundTripMs: 2200,
  stepDrawMs: 0,
  drawMs: 50,
};

describe("composeClickTimings reconciles against a measured whole", () => {
  it("computes the wall clock and residual from INDEPENDENT expectations", () => {
    // REWRITTEN AFTER REVIEW, because the first version was circular: it read
    // `wallMs` and the stage list off the RESULT and asserted
    // `residualMs === wallMs - Σstages` — which is the implementation's own two
    // lines compared against themselves, and passes for any wrong or
    // incomplete stage list. Every number below is derived from `INPUT`
    // instead, so the test can disagree with the code.
    const t = composeClickTimings(INPUT);

    expect(t.wallMs).toBe(INPUT.roundTripMs + INPUT.drawMs);
    expect(t.residualMs).toBeCloseTo(10, 6);
    expect(t.reconciles).toBe(true);
  });

  it("reports the draw of a step without adding it to the pass", () => {
    // WHY: that time lies inside the round trip. Added to the whole or to the
    // sum of the stages, the pass reads longer than it was, or its parts
    // exceed it and the line calls itself untrustworthy.
    const t = composeClickTimings({ ...INPUT, stepDrawMs: 700 });
    expect(t.wallMs).toBe(INPUT.roundTripMs + INPUT.drawMs);
    expect(t.residualMs).toBeCloseTo(10, 6);
    expect(t.reconciles).toBe(true);
    expect(describeClickTimings(t)).toContain("step-draw 700 ms");
    expect(describeClickTimings(composeClickTimings(INPUT))).not.toContain(
      "step-draw",
    );
  });

  it("derives the BOUNDARY term rather than timestamping across the worker", () => {
    // `performance.now()` in a dedicated worker is relative to the WORKER's
    // timeOrigin, so subtracting a worker timestamp from a page one yields an
    // offset rather than a duration. The boundary term is therefore the round
    // trip minus the queue wait minus
    // what the worker says it spent — durations, each measured wholly on
    // one side.
    //
    // FIFTH TAUTOLOGY RETIRED (r504 review). This asserted 240 against the
    // shared fixture, whose `queueMs` is 0 — so it held whether or not the
    // implementation subtracted the queue at all, and deleting `- queueMs`
    // left it green. That clause is the headline of the commit that introduced
    // it: the split that reassigns the largest term in the only line ever
    // observed. The property test cannot cover it either, because `queue`
    // appears in the stage list and in `rawBoundaryMs` with opposite signs, so
    // the residual identity is invariant to the split.
    //
    // "A zero in a fixture hides a missing term perfectly" — the sibling
    // test's own words, and the fixture's own zero is what hid this one.
    const t = composeClickTimings({
      ...INPUT,
      worker: { ...INPUT.worker, queueMs: 40 },
    });
    const boundary = t.stages.find((s) => s.name === "boundary");
    const queue = t.stages.find((s) => s.name === "queue");

    // 2200 round trip − 40 queued − 1960 in the worker.
    expect(boundary?.ms).toBe(200);
    expect(queue?.ms).toBe(40);
  });

  it("refuses to reconcile a pass whose producer reported a negative stage", () => {
    // r504 REVIEW. The clamps are right — a negative stage would make the sum
    // close by CANCELLING — but they were silently right: after clamping, a
    // negative input is indistinguishable from a genuine zero, so the total
    // added up, `reconciles` said true, and the line printed a confident
    // ranking built on a stage whose producer contradicted its own clock.
    //
    // `reconciles` already refused the DERIVED negative (`rawBoundaryMs`).
    // This is the same rule applied to the MEASURED ones, which is what the
    // module's own argument demands.
    const t = composeClickTimings({
      ...INPUT,
      worker: { ...INPUT.worker, prefetchMs: -1 },
    });

    // Still clamped, so no cancellation…
    expect(t.stages.find((s) => s.name === "prefetch-queue")?.ms).toBe(0);
    // …but no longer silently trusted.
    expect(t.reconciles).toBe(false);
    expect(describeClickTimings(t)).toContain("DOES NOT RECONCILE");
  });

  it("keeps the zeros the plan calls load-bearing, and drops the ones that are noise", () => {
    // The two zeros that discriminate competing predictions: `parse` is
    // genuinely 0 on a cache hit, and `terrain-wait` is 0 on a widening ring
    // and non-zero on a new position. Dropping them would leave the line unable
    // to falsify the thing it exists to test — which the first version did.
    const warmRing3 = composeClickTimings({
      ...INPUT,
      radius: 3,
      pipeline: { ...INPUT.pipeline, parseMs: 0, probeMs: 0 },
      worker: { ...INPUT.worker, terrainWaitMs: 0, meshMs: 0 },
    });
    const line = describeClickTimings(warmRing3);

    expect(line).toContain("parse 0 ms");
    expect(line).toContain("terrain-wait 0 ms");
    expect(line).toContain("mesh 0 ms");
    // …while a zero sub-split of stages 1–2 is noise and stays out.
    expect(line).not.toContain("cache-probe");
  });

  it("makes the residual mean UNENUMERATED WORKER TIME, not vague leftover", () => {
    // Falls out of the algebra rather than being designed in, and it is worth
    // pinning because it makes the instrument sharper than "something is
    // missing": page time cancels, so a non-trivial residual points at the
    // worker handler specifically — which is precisely where the one stage this
    // plan's first draft missed (the terrain join) was hiding.
    // FIXTURE GIVES prefetch A NON-ZERO VALUE, which the first version did not
    // — and that is why it passed against an identity that omitted the term
    // entirely. `prefetchMs` was added to the stage list three commits before
    // this test was written and never added to the algebra here or in the three
    // documents that state it. A zero in a fixture hides a missing term
    // perfectly.
    const t = composeClickTimings({
      ...INPUT,
      worker: { ...INPUT.worker, prefetchMs: 7, workerTotalMs: 1967 },
    });
    const enumeratedInWorker =
      INPUT.pipeline.slotWaitMs +
      INPUT.pipeline.transportMs +
      INPUT.pipeline.decodeMs +
      INPUT.pipeline.parseMs +
      INPUT.pipeline.probeMs +
      INPUT.pipeline.joinedMs +
      INPUT.pipeline.mergeMs +
      INPUT.pipeline.scoreMs +
      INPUT.pipeline.deriveMs +
      INPUT.worker.terrainWaitMs +
      INPUT.worker.meshMs +
      7; // prefetch — the term the first version of this identity omitted

    expect(t.residualMs).toBeCloseTo(1967 - enumeratedInWorker, 6);
  });

  it("floors a negative boundary at zero and reports it as unreconciled", () => {
    // The realistic failure: clock skew or a worker that over-reports makes
    // `roundTrip - workerTotal` negative. A negative stage would make the
    // residual close by CANCELLING — the sum would look right while two
    // numbers were wrong — so it is clamped, and the breakdown is flagged so
    // nobody reads a ranking off it.
    const t = composeClickTimings({
      ...INPUT,
      roundTripMs: 1900,
      worker: { ...INPUT.worker, workerTotalMs: 2000 },
    });
    const boundary = t.stages.find((s) => s.name === "boundary");

    expect(boundary?.ms).toBe(0);
    expect(t.reconciles).toBe(false);
  });

  it("computes shares against the WALL CLOCK, not against the sum of stages", () => {
    // If shares were computed against the sum they would always total 100 %,
    // and a breakdown missing a third of the click would look complete. Against
    // the wall clock, a missing stage shows up as shares that do not reach 100.
    const t = composeClickTimings(INPUT);
    // COUNTED STAGES ONLY, and the exclusion is load-bearing rather than
    // bookkeeping: the six per-tile stages are a SPLIT of the fetch loop, so
    // adding them to the loop's own entry counts that time twice. They are sums
    // over tiles that overlap in time, which is why they cannot be part of any
    // identity against a wall clock.
    const totalShare = t.stages.reduce(
      (sum, s) => (s.counted ? sum + s.share : sum),
      0,
    );

    expect(totalShare).toBeLessThan(1);
    expect(totalShare + t.residualShare).toBeCloseTo(1, 6);
  });

  it("splits the fetch loop without double-counting it", () => {
    // The other half of the rule above. On a ONE-TILE pass the split and the
    // loop agree exactly, which is what makes this change safe for every
    // measurement taken before concurrency existed: nothing that was already
    // correct moves.
    const t = composeClickTimings(INPUT);
    const perTile = ["slot-wait", "fetch", "decode", "parse", "cache-probe"];
    const splitSum = t.stages
      .filter((s) => perTile.includes(s.name))
      .reduce((sum, s) => sum + s.ms, 0);
    const loop = t.stages.find((s) => s.name === "fetch-loop");

    expect(loop?.ms).toBe(760);
    expect(splitSum).toBe(760);
    // …and not one of the split stages may enter the total.
    expect(t.stages.filter((s) => s.counted).map((s) => s.name)).not.toContain(
      "fetch",
    );
  });

  it("flags a breakdown that does not add up rather than hiding it", () => {
    // No conclusion may be drawn from a breakdown that does not reconcile.
    // That is only enforceable if the object says so itself. A LARGER ROUND
    // TRIP WOULD NOT DO IT, and finding that out sharpened the test: transfer
    // is DERIVED as `roundTrip - workerTotal`, so extra page-side time is
    // attributed to transfer by construction and the sum still closes. A real
    // gap is worker time that no worker stage claims — which is exactly the
    // shape of an unenumerated stage inside the handler.
    const wild = composeClickTimings({
      ...INPUT,
      roundTripMs: 4000,
      worker: { ...INPUT.worker, workerTotalMs: 3000 },
    });

    expect(wild.reconciles).toBe(false);
    expect(wild.residualMs).toBeGreaterThan(1000);
  });

  it("treats a small residual as reconciled, because measurement is not free", () => {
    // The instrument itself costs a handful of `performance.now()` calls, and
    // the stages do not abut perfectly. A tolerance is honest; a zero tolerance
    // would cry wolf on every click and get ignored, which is worse than not
    // checking.
    const t = composeClickTimings(INPUT);
    expect(t.reconciles).toBe(true);
  });

  it("never distributes the residual across the stages", () => {
    // Named separately because it is the tempting fix when a breakdown does
    // not close, and it destroys the signal this instrument is built to
    // produce: where the unmeasured time is. VARIED VIA `workerTotalMs`, not
    // `roundTripMs` — the first version raised the round trip, which cannot
    // move any of the stages it checked because they are verbatim
    // pass-throughs, and omitted `boundary`, the one stage that DOES change
    // under that input. It was the very defect the commit that introduced it
    // congratulated itself on catching, two tests later.
    const withGap = composeClickTimings({
      ...INPUT,
      worker: { ...INPUT.worker, workerTotalMs: 3000 },
      roundTripMs: 4000,
    });
    const baseline = composeClickTimings(INPUT);

    expect(withGap.residualMs).toBeGreaterThan(baseline.residualMs + 500);
    for (const name of [
      "fetch",
      "parse",
      "merge",
      "score",
      "derive",
      "mesh",
      "terrain-wait",
      "draw",
    ]) {
      const before = baseline.stages.find((s) => s.name === name)?.ms;
      const after = withGap.stages.find((s) => s.name === name)?.ms;
      expect(after, `${name} absorbed part of the residual`).toBe(before);
    }
  });

  it("does NOT reconcile a negative residual — over-counting is not better than under", () => {
    // `Math.abs` was the first version and it was wrong: stages summing to MORE
    // than the wall clock means something is double-counted, which is exactly
    // as untrustworthy as something missing. It read `reconciles: true` for a
    // −1.9 % residual.
    const over = composeClickTimings({
      ...INPUT,
      worker: { ...INPUT.worker, workerTotalMs: 1000 },
    });

    expect(over.residualMs).toBeLessThan(-100);
    expect(over.reconciles).toBe(false);
  });

  it("does NOT reconcile a pass that measured nothing at all", () => {
    // Silence must not read as measured: an all-zero pass summed to an
    // all-zero whole and declared itself reconciled. An instrument that
    // measured nothing has not verified anything.
    const nothing = composeClickTimings({
      radius: 2,
      pipeline: ZERO_STAGE_TIMINGS,
      worker: {
        terrainWaitMs: 0,
        meshMs: 0,
        prefetchMs: 0,
        workerTotalMs: 0,
        queueMs: 0,
      },
      roundTripMs: 0,
      stepDrawMs: 0,
      drawMs: 0,
    });

    expect(nothing.reconciles).toBe(false);
  });

  it("surfaces the fetch-loop mini-residual the plan promised", () => {
    // `fetchMs` minus the per-tile parts exposes unattributed loop overhead,
    // including any cache-probe gap.
    const t = composeClickTimings(INPUT);

    // 800 ms loop; parts inside it sum to 10+400+100+200+20+30+0+40 = 800.
    expect(t.fetchUnattributedMs).toBe(0);

    const leaky = composeClickTimings({
      ...INPUT,
      pipeline: { ...INPUT.pipeline, fetchMs: 950 },
    });
    expect(leaky.fetchUnattributedMs).toBe(150);
  });

  it("keeps the radius, because the three passes are not three of the same thing", () => {
    // Stages 6 and 7 are near-zero on passes 2 and 3 by design — the terrain is
    // already there and the mesh is already built. A per-click sum would hide
    // exactly that, so every line carries the ring it belongs to.
    expect(composeClickTimings({ ...INPUT, radius: 4 }).radius).toBe(4);
  });
});

describe("describeClickTimings is readable at a glance", () => {
  it("leads with the wall clock and gives every stage its share", () => {
    // A stage number without its denominator is uninformative and easy to
    // emit by accident.
    const line = describeClickTimings(composeClickTimings(INPUT));

    expect(line).toContain("ring 2");
    expect(line).toContain("2250 ms");
    expect(line).toMatch(/fetch \d+ ms \(\d+ %\)/);
    expect(line).toMatch(/parse \d+ ms \(\d+ %\)/);
  });

  it("always prints the residual, even when it is small", () => {
    // The residual is where an unenumerated stage hides, so it is not
    // conditional on being interesting. A line that omits it when small trains
    // the reader to stop looking for it.
    expect(describeClickTimings(composeClickTimings(INPUT))).toContain(
      "residual",
    );
  });

  it("says loudly when the parts do not add up", () => {
    // Otherwise the one output that must never be quietly wrong is quietly
    // wrong: a ranking read off a non-reconciling breakdown is a wrong answer
    // delivered with a decimal point.
    const line = describeClickTimings(
      composeClickTimings({
        ...INPUT,
        roundTripMs: 4000,
        worker: { ...INPUT.worker, workerTotalMs: 3000 },
      }),
    );
    expect(line).toContain("DOES NOT RECONCILE");
  });

  it("names how the tiles were served, so a warm click is not read as cold", () => {
    // The single most likely misreading of this line. "fetch 20 ms" means
    // something entirely different on a cache hit than on a network fetch,
    // which matters when reading warm-path timings.
    const line = describeClickTimings(composeClickTimings(INPUT));
    expect(line).toContain("1 net");
  });

  it("flags unmeasured tiles rather than letting them read as free", () => {
    const line = describeClickTimings(
      composeClickTimings({
        ...INPUT,
        pipeline: { ...INPUT.pipeline, tilesUnmeasured: 2 },
      }),
    );
    expect(line).toContain("2 unmeasured");
  });
});

/**
 * The page-side half — untested until the r504 review pointed at it.
 *
 * Why these matter: `composeClickSummary` exists BECAUSE the per-ring residual
 * is structurally blind to page time (the algebra cancels it), so this is the
 * only output in the whole instrument that can ever surface a page-side stage
 * nobody enumerated. It shipped with no test at all — not in this file, not in
 * the property file, and not in the e2e, whose console filter keys on
 * `"click ring "` and never sees the summary line.
 *
 * That is the same shape as the tautologies this branch has been retiring: an
 * output whose correctness nothing could contradict.
 */
describe("composeClickSummary — the whole click, page-side", () => {
  const ring = (wallMs: number): ClickTimings =>
    composeClickTimings({ ...INPUT, roundTripMs: wallMs - INPUT.drawMs });

  it("attributes the gap between the click and its rings to the page", () => {
    // The normal case, and the one the summary was added for: the cycle spends
    // time outside every ring (the `fetchStarted` dispatch and its subscriber
    // renders, the per-ring layer reads, the gaps between passes), and no
    // ring's residual can see any of it.
    const s = composeClickSummary(3000, [ring(1000), ring(900)]);

    expect(s.rings).toBe(2);
    expect(s.ringSumMs).toBe(1900);
    expect(s.pageResidualMs).toBe(1100);
    expect(s.clickMs).toBe(3000);
  });

  it("clamps rather than reporting a negative page residual", () => {
    // Rings summing to MORE than the click is not "negative page time", it is
    // a broken clock — and a negative here would make a later sum close by
    // cancelling, which is the exact failure the per-stage clamps exist to
    // prevent. Clamped, it reads as zero and the ring sum still shows the
    // overrun.
    const s = composeClickSummary(1000, [ring(800), ring(700)]);

    expect(s.ringSumMs).toBe(1500);
    expect(s.pageResidualMs).toBe(0);
  });

  it("survives a zero-length click without dividing by it", () => {
    // `describeClickSummary` computes a share against `clickMs`. A click that
    // measured nothing must print, not produce NaN% — the line is always-on,
    // so a throw here would take out the console output for a whole session.
    const line = describeClickSummary(composeClickSummary(0, []));

    expect(line).toContain("0 ring(s)");
    expect(line).not.toContain("NaN");
  });

  it("names the page residual in the printed line", () => {
    // The term is introduced by this line and nowhere else, so if it stops
    // being printed the gap it represents becomes invisible again.
    const line = describeClickSummary(composeClickSummary(3000, [ring(1000)]));

    expect(line).toContain("click TOTAL");
    expect(line).toContain("page-residual");
  });
});

describe("pipelineUnattributedMs — the second anchor", () => {
  it("subtracts only the stages that run OUTSIDE the fetch loop", () => {
    // The one thing a reader could get wrong here, pinned: `mergeMs` runs
    // INSIDE `fetchMs` and must not be subtracted again. Adding `p.mergeMs` to
    // the subtraction is the obvious-looking "fix" and would double-count;
    // without this assertion nothing would object.
    const p = INPUT.pipeline;
    const t = composeClickTimings(INPUT);

    expect(t.pipelineUnattributedMs).toBe(
      p.pipelineMs - (p.fetchMs + p.scoreMs + p.deriveMs),
    );
  });

  it("clamps a negative anchor gap AND refuses to reconcile it", () => {
    // `pipelineMs` is an independent wall clock, so parts summing past it is
    // possible under a skewed clock and means over-attribution, not negative
    // time.
    //
    // THE SECOND ASSERTION IS THE ONE THE FIRST VERSION MISSED. This test
    // constructed exactly the case the file calls "something is double-counted,
    // which is no more trustworthy than something missing" — parts summing to
    // 1200 against a 100 ms wall clock — and asserted only the clamp. The pass
    // still printed as RECONCILED, because `pipelineMs` touches neither `wallMs`
    // nor the stage sum, so nothing in the predicate could see it. The
    // headline of the rule says "ANY CLAMP AT ALL"; it covered the stage list
    // only.
    const t = composeClickTimings({
      ...INPUT,
      pipeline: { ...INPUT.pipeline, pipelineMs: 100 },
    });

    expect(t.pipelineUnattributedMs).toBe(0);
    expect(t.reconciles).toBe(false);
  });

  it("reconciles a pass whose tiles OVERLAPPED in time", () => {
    // THE DEFECT THIS ARITHMETIC WAS CHANGED FOR. Since 2026-09-20 the loop
    // fetches two tiles at once, and every per-tile term is a SUM over tiles.
    // Two 700 ms tiles therefore contribute 1400 to the parts and about 700 to
    // `fetchMs` — so the old reconciliation (add the parts, subtract from the
    // whole) went negative and marked the click untrustworthy. It marked EVERY
    // multi-tile click untrustworthy, which is precisely the case the pool was
    // built for and precisely the case the instrument then could not describe.
    //
    // Here: two tiles ran side by side, each 700 ms of components, so the sums
    // are doubled but the busiest worker only ever spent 700. With the merge's
    // 40 that accounts for the 760 ms loop, and the click reconciles.
    const overlapping = composeClickTimings({
      ...INPUT,
      pipeline: {
        ...INPUT.pipeline,
        tilesFetched: 2,
        // Doubled: these are sums over two tiles.
        slotWaitMs: 20,
        transportMs: 800,
        decodeMs: 200,
        parseMs: 400,
        probeMs: 100,
        joinedMs: 0,
        // But the two ran CONCURRENTLY, so the loop took one tile's worth.
        fetchCriticalPathMs: 720,
        mergeMs: 40,
        fetchMs: 760,
        pipelineMs: 1160,
      },
      worker: { ...INPUT.worker, workerTotalMs: 1920 },
    });

    expect(overlapping.fetchUnattributedMs).toBe(0);
    expect(overlapping.reconciles).toBe(true);
  });

  it("refuses to reconcile a negative FETCH anchor gap too", () => {
    // The other mini-residual, and the other clamp site. `fetchMs` smaller than
    // the critical path plus the merge inside it means the loop's own clock
    // disagrees with the source's — the one thing overlapping tiles cannot
    // explain away, since the critical path is a lower bound on the loop.
    const t = composeClickTimings({
      ...INPUT,
      pipeline: { ...INPUT.pipeline, fetchMs: 1 },
    });

    expect(t.fetchUnattributedMs).toBe(0);
    expect(t.reconciles).toBe(false);
  });
});

describe("the feature count on the click line", () => {
  /**
   * Why these tests matter: this is the ONE measurement the perf ledger says
   * would settle the unexplained 1.5 s / 9.5 s gap between what a build
   * extrapolates to and what a slow click actually costs. The recipe was
   * written down on 2026-08-15 and never implemented: surface the merged-feature count beside
   * `tilesHeld`, then click as `tilesHeld` climbs 1 -> 7 and record
   * `(tilesHeld, featuresHeld, meshMs)`.
   *
   * Without it, `tilesHeld` alone cannot distinguish "seven small tiles" from
   * "seven dense ones", which is exactly the ambiguity the two competing
   * explanations turn on - a latent quadratic the branch merely exposed, versus
   * code that genuinely got slower.
   */
  it("carries the merged-feature count through composition", () => {
    const t = composeClickTimings({
      ...INPUT,
      pipeline: { ...INPUT.pipeline, tilesHeld: 7, featuresHeld: 84_000 },
    });
    expect(t.featuresHeld).toBe(84_000);
  });

  it("prints it beside the tiles held, where the reader is already looking", () => {
    const line = describeClickTimings(
      composeClickTimings({
        ...INPUT,
        pipeline: { ...INPUT.pipeline, tilesHeld: 7, featuresHeld: 84_000 },
      }),
    );
    expect(line).toContain("7 held");
    expect(line).toContain("84000 features");
  });

  it("prints a zero count rather than dropping it", () => {
    // Absent and zero are different facts everywhere else in this type, and a
    // dropped zero would read as "the instrument is not there" on exactly the
    // empty-pass case where that is worth knowing.
    const line = describeClickTimings(
      composeClickTimings({
        ...INPUT,
        pipeline: { ...INPUT.pipeline, tilesHeld: 0, featuresHeld: 0 },
      }),
    );
    expect(line).toContain("0 features");
  });
});
