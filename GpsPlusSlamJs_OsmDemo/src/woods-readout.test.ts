import { describe, expect, it } from "vitest";

import {
  FOREST_DETAIL_M,
  FOREST_DRAW_M,
  FOREST_FAR_M,
  FOREST_NEAR_M,
  FOREST_RUNGS,
} from "osm-h3/three";

import {
  createFrameWindow,
  createWoodsMeter,
  describeWoodsReadout,
  forestSetting,
  readWoodsKnobs,
} from "./woods-readout.js";
import { createPerfRecorder } from "./perf-log.js";

/**
 * The woods governor's link knobs and its `?perf=1` readout: what a tester
 * reads on a phone to learn whether the trees push it over 50 ms, which rung
 * and setting it settles at, and whether the worthwhile test fires. The knobs are
 * read-only boot overrides; the readout's numbers are pure so the sentence
 * can be pinned without a GPU.
 */
describe("readWoodsKnobs", () => {
  // Active only on a phone (a coarse pointer), and switchable off for a
  // measurement with `woodsauto=off`.
  it("runs the governor on a coarse pointer unless the link says woodsauto=off", () => {
    expect(readWoodsKnobs("", true).auto).toBe(true);
    expect(readWoodsKnobs("", false).auto).toBe(false);
    expect(readWoodsKnobs("?woodsauto=off", true).auto).toBe(false);
    expect(readWoodsKnobs("?woodsauto=on", true).auto).toBe(true);
  });

  // WHY THIS TEST MATTERS. A street tree has a bare trunk, so a computer draws
  // it; a phone keeps the crowns alone, a third of the near triangles and one
  // draw instead of four, until its frame time with trunks is measured. The
  // link picks either form on either device, and any other value opens the
  // default, as an old or mistyped link should.
  it("draws trunks on a computer and crowns alone on a phone, unless the link names the form", () => {
    const form = (search: string, coarse: boolean) =>
      readWoodsKnobs(search, coarse).treeForm;
    expect(form("", false)).toBe("trunk");
    expect(form("", true)).toBe("crown");
    expect(form("?treeform=trunk", true)).toBe("trunk");
    expect(form("?treeform=crown", false)).toBe("crown");
    expect(form("?treeform=palm", false)).toBe("trunk");
    expect(form("?treeform=palm", true)).toBe("crown");
  });

  it("shows the readout only for perf=1", () => {
    expect(readWoodsKnobs("", false).perf).toBe(false);
    expect(readWoodsKnobs("?perf=1", false).perf).toBe(true);
    expect(readWoodsKnobs("?perf=0", false).perf).toBe(false);
    expect(readWoodsKnobs("?lat=1&perf=1&lng=2", false).perf).toBe(true);
  });
  // WHY THIS TEST MATTERS. The phone sweeps (30, 60 and 120 trees a
  // hectare; a near ring of 250, 400 and 700 m) run from a link, without a
  // build. A mistyped value must open the defaults, not a forest of zero
  // trees or a near ring the renderer rejects.
  it("reads forestdensity and forestnear, and falls back on any value out of range", () => {
    expect(readWoodsKnobs("", false).forestDensityPerHa).toBeUndefined();
    expect(readWoodsKnobs("?forestdensity=120", false).forestDensityPerHa).toBe(
      120,
    );
    expect(
      readWoodsKnobs("?forestdensity=0", false).forestDensityPerHa,
    ).toBeUndefined();
    expect(
      readWoodsKnobs("?forestdensity=5000", false).forestDensityPerHa,
    ).toBeUndefined();
    expect(
      readWoodsKnobs("?forestdensity=lots", false).forestDensityPerHa,
    ).toBeUndefined();
    expect(readWoodsKnobs("", false).forestNearM).toBe(FOREST_NEAR_M);
    expect(readWoodsKnobs("?forestnear=700", false).forestNearM).toBe(700);
    expect(readWoodsKnobs("?forestnear=10", false).forestNearM).toBe(
      FOREST_NEAR_M,
    );
    expect(readWoodsKnobs("?forestnear=99999", false).forestNearM).toBe(
      FOREST_NEAR_M,
    );
  });

  // WHY: the shortest near ring is 50 m; a value just under it (a typo of
  // 50) must open the default ring like any other out-of-range value, and
  // 50 itself is a valid sweep.
  it("takes a forestnear of 50 m and refuses anything under it", () => {
    expect(readWoodsKnobs("?forestnear=50", false).forestNearM).toBe(50);
    expect(readWoodsKnobs("?forestnear=49.5", false).forestNearM).toBe(
      FOREST_NEAR_M,
    );
  });

  // WHY THIS TEST MATTERS. The distance at which the far trees end is
  // compared on a phone from a link. An edge inside the near ring makes the
  // renderer throw at boot, and `forestnear` reaches up to 2500 m, so that is
  // the smallest edge a link may ask for. A wider default tile radius must not
  // move it: links with an edge of 2500 m are in use.
  it("reads forestfar from 2500 m to 10 km, and falls back on any other value", () => {
    const farOf = (search: string) => readWoodsKnobs(search, false).forestFarM;
    expect(farOf("")).toBe(FOREST_DRAW_M);
    expect(farOf("?forestfar=3500")).toBe(3500);
    expect(farOf("?forestfar=2500")).toBe(2500);
    expect(farOf("?forestfar=10000")).toBe(10_000);
    for (const bad of ["2499", "10001", "", "far", "-4800", "Infinity"]) {
      expect(farOf(`?forestfar=${bad}`), bad).toBe(FOREST_DRAW_M);
    }
  });

  // WHY THIS TEST MATTERS. How far out the woods are planted is compared on a
  // phone from a link. Below 2500 m a near ring could be wider than the
  // planted ground; past 4800 m the tiles no longer fit the worker's cache
  // and stand beyond the far trees' edge. Both must open the default.
  it("reads forestreach from 2500 to 4800 m, and falls back on any other value", () => {
    const reachOf = (search: string) =>
      readWoodsKnobs(search, false).forestReachM;
    expect(FOREST_FAR_M).toBe(3500);
    expect(reachOf("")).toBe(FOREST_FAR_M);
    expect(reachOf("?forestreach=2500")).toBe(2500);
    expect(reachOf("?forestreach=4000")).toBe(4000);
    expect(reachOf("?forestreach=4800")).toBe(4800);
    for (const bad of ["2499", "4801", "", "wide", "-3500", "Infinity"]) {
      expect(reachOf(`?forestreach=${bad}`), bad).toBe(FOREST_FAR_M);
    }
  });

  // WHY: a longer drawing edge brings no more tiles, so a near or close ring
  // wider than the smallest tile radius could ask for crowns no tile can give.
  it("keeps forestnear and treedetail within 2500 m whatever forestfar and forestreach say", () => {
    const knobs = readWoodsKnobs(
      "?forestfar=6000&forestreach=4800&forestnear=3000&treedetail=3000",
      false,
    );
    expect(knobs.forestNearM).toBe(FOREST_NEAR_M);
    expect(knobs.forestDetailM).toBe(FOREST_DETAIL_M);
  });
});

describe("readWoodsKnobs crown set", () => {
  // WHY THIS TEST MATTERS. The detail crowns are the default look: a link
  // without `trees` draws them, only the exact `trees=plain` turns them off
  // for a comparison, and any other value (an old or mistyped link) opens
  // the default rather than the plain crowns.
  it("draws the detail crowns unless trees=plain", () => {
    expect(readWoodsKnobs("", false).forestCrowns).toBe("detail");
    expect(readWoodsKnobs("?trees=plain", false).forestCrowns).toBe("plain");
    expect(readWoodsKnobs("?trees=detail", false).forestCrowns).toBe("detail");
    expect(readWoodsKnobs("?trees=fancy", false).forestCrowns).toBe("detail");
    expect(readWoodsKnobs("?trees=", false).forestCrowns).toBe("detail");
  });

  // WHY THIS TEST MATTERS. The detail radius is swept on a phone (60, 120
  // and 200 m) from a link; a value the renderer would reject must open the
  // default radius, not throw at boot.
  it("reads treedetail and falls back on any value out of range", () => {
    expect(readWoodsKnobs("", false).forestDetailM).toBe(FOREST_DETAIL_M);
    expect(readWoodsKnobs("?treedetail=60", false).forestDetailM).toBe(60);
    expect(readWoodsKnobs("?treedetail=10", false).forestDetailM).toBe(10);
    expect(readWoodsKnobs("?treedetail=9", false).forestDetailM).toBe(
      FOREST_DETAIL_M,
    );
    expect(readWoodsKnobs("?treedetail=99999", false).forestDetailM).toBe(
      FOREST_DETAIL_M,
    );
    expect(readWoodsKnobs("?treedetail=near", false).forestDetailM).toBe(
      FOREST_DETAIL_M,
    );
  });
});

describe("forestSetting", () => {
  // WHY THIS TEST MATTERS. `forestnear` is the full forests' near ring; the
  // lower rungs must still shrink it, or a 700 m sweep would never step down
  // to the 400 and 250 m rings the ladder's savings were measured with. The
  // first step's own close ring goes with it, whatever caps the near ring.
  it("puts the forestnear radius on rung 0 and caps the lower rungs' rings at it", () => {
    expect(forestSetting(0, FOREST_NEAR_M)).toEqual(FOREST_RUNGS[0]);
    expect(forestSetting(0, 700)).toEqual({ ...FOREST_RUNGS[0], nearM: 700 });
    for (const rung of [1, 2, 3, 4]) {
      expect(forestSetting(rung, 700)).toEqual(FOREST_RUNGS[rung]);
      expect(forestSetting(rung, 200)).toEqual({
        ...FOREST_RUNGS[rung],
        nearM: 200,
      });
    }
    expect(forestSetting(1, 350)).toEqual({
      nearM: 350,
      detailM: 300,
      farDensity: 1,
      share: 1,
    });
  });
});

describe("createFrameWindow", () => {
  // The p95 the plan asks for is over the last 10 s of counted frames, so a
  // stall a minute ago no longer colours the reading.
  it("gives the 95th percentile of the intervals in the last ten seconds", () => {
    const window = createFrameWindow();
    expect(window.p95()).toBeUndefined();
    for (let i = 1; i <= 100; i++) window.add(i * 10, i);
    expect(window.p95()).toBe(95);
    // Twenty seconds later the old intervals have left the window.
    window.add(21_000, 7);
    expect(window.p95()).toBe(7);
  });

  it("ignores intervals that are not positive and finite", () => {
    const window = createFrameWindow();
    window.add(0, Number.NaN);
    window.add(1, -5);
    window.add(2, Number.POSITIVE_INFINITY);
    expect(window.p95()).toBeUndefined();
  });
});

describe("describeWoodsReadout", () => {
  // The line is what a tester reads on the phone: it must name the rung and
  // its setting, not only a number, so the reading needs no lookup table.
  it("says the frame time, the rung, its mode and setting, the invented trees and the cost", () => {
    expect(
      describeWoodsReadout({
        averageMs: 61.24,
        p95Ms: 88,
        rung: 1,
        setting: { nearM: 250, farDensity: 0.5, share: 1 },
        mode: "thinned",
        inventedTrees: 1234,
        drawCost: { calls: 120, triangles: 456789 },
      }),
    ).toBe(
      "frame 61.2 ms · p95 88.0 ms · forests rung 1 (thinned) · near 250 m, far 50 %, share 100 % · 1,234 invented trees · 120 draws / 456,789 tri",
    );
  });

  // Before the first counted frame there is no frame time to show, and a
  // zero would claim a frame that never happened.
  it("shows a dash before the first counted frame and drops an unmeasured cost", () => {
    expect(
      describeWoodsReadout({
        averageMs: undefined,
        p95Ms: undefined,
        rung: 0,
        setting: { nearM: 400, farDensity: 1, share: 1 },
        mode: "off",
        inventedTrees: 0,
        drawCost: undefined,
      }),
    ).toBe(
      "frame - ms · p95 - ms · forests rung 0 (off) · near 400 m, far 100 %, share 100 % · 0 invented trees",
    );
  });
});

describe("createWoodsMeter", () => {
  // WHY THIS TEST MATTERS. The view hands the meter each frame and applies a
  // rung only when it CHANGES: re-applying an unchanged one every frame
  // would re-sort the trunk form's trees on every drag frame, the cost the
  // 2 m re-sort rule exists to avoid. And the readout must count only chained
  // intervals, or an idle pause between drags reads as a slow frame.
  it("reports a new rung once, when the governor moves it", () => {
    const meter = createWoodsMeter(true);
    const changes: number[] = [];
    // 60 ms a frame at full forests, 40 ms a rung down: the step buys
    // time, so the governor keeps it (a steady 60 ms would go on and back).
    for (let t = 0; t <= 8_000; t += meter.rung() === 0 ? 60 : 40) {
      const rung = meter.frame(t, t > 0);
      if (rung !== undefined) changes.push(rung);
    }
    expect(changes).toEqual([1]);
    expect(meter.rung()).toBe(1);
    expect(meter.setting()).toBe(FOREST_RUNGS[1]);
  });

  // WHY THIS TEST MATTERS. The meter must run the governor on the forests'
  // own ladder: a shorter one stops above the last rung, a longer one steps
  // past it to a rung with no setting. And the step back to the full forests
  // returns rung 0, which the view must apply like any other rung: a falsy
  // check in place of `undefined` would keep the old woods thinned for good.
  it("walks the whole forest ladder down to its last rung and reports the way back to rung 0", () => {
    const meter = createWoodsMeter(true);
    const frameMs = [140, 120, 100, 80, 60];
    const down: number[] = [];
    let t = 0;
    meter.frame(t, false);
    while (t < 60_000) {
      t += frameMs[meter.rung()] ?? 60;
      const rung = meter.frame(t, true);
      if (rung !== undefined) down.push(rung);
    }
    expect(down).toEqual([1, 2, 3, 4]);
    expect(meter.setting()).toBe(FOREST_RUNGS[4]);
    // An idle pause past every rest, then fast frames: one rung up per 12 s.
    t += 400_000;
    meter.frame(t, false);
    const up: (number | undefined)[] = [];
    for (let i = 0; i < 60_000 / 16; i++) {
      t += 16;
      const rung = meter.frame(t, true);
      if (rung !== undefined) up.push(rung);
    }
    expect(up).toEqual([3, 2, 1, 0]);
    expect(meter.rung()).toBe(0);
    expect(meter.setting()).toBe(FOREST_RUNGS[0]);
  });

  // WHY THIS TEST MATTERS. A `forestnear` sweep must reach the renderer
  // through the meter: the setting it hands the view is the one drawn.
  it("hands the view the forestnear ring at rung 0", () => {
    expect(createWoodsMeter(false, undefined, 700).setting()).toEqual({
      ...FOREST_RUNGS[0],
      nearM: 700,
    });
  });

  it("never moves the share with auto off, and still reads the frame time", () => {
    const meter = createWoodsMeter(false);
    for (let t = 0; t <= 5_000; t += 60) {
      expect(meter.frame(t, t > 0)).toBeUndefined();
    }
    expect(meter.describe(0, undefined)).toMatch(
      /^frame 60\.0 ms · p95 60\.0 ms · forests rung 0 \(off\)/,
    );
  });

  it("leaves an idle pause out of the percentile", () => {
    const meter = createWoodsMeter(false);
    meter.frame(0, false);
    meter.frame(16, true);
    // Ten seconds idle, then a new burst: the first frame is not chained.
    meter.frame(10_016, false);
    meter.frame(10_032, true);
    expect(meter.describe(3, undefined)).toBe(
      "frame 16.0 ms · p95 16.0 ms · forests rung 0 (off) · near 1440 m, far 100 %, share 100 % · 3 invented trees",
    );
  });

  // WHY THIS TEST MATTERS. The `?perf=1` log is fed by the meter, so a rung
  // change reaches it with its setting and the governor's mode and average
  // at that moment, and the frames it records follow the same chained rule.
  it("feeds a perf recorder its frames and each rung change", () => {
    const recorder = createPerfRecorder();
    const meter = createWoodsMeter(true, recorder);
    for (let t = 0; t <= 8_000; t += meter.rung() === 0 ? 60 : 40) {
      meter.frame(t, t > 0);
    }
    const timeline = recorder.snapshot();
    expect(timeline.bursts.map((burst) => burst.atMs)).toEqual([0]);
    expect(timeline.intervalCount).toBeGreaterThan(100);
    expect(timeline.rungChanges).toHaveLength(1);
    const change = timeline.rungChanges[0];
    expect(change).toMatchObject({
      from: 0,
      to: 1,
      setting: { nearM: 400, detailM: 300, farDensity: 1, share: 1 },
      mode: "thinned",
    });
    expect(change?.averageMs).toBeGreaterThan(50);
    expect(meter.state()).toMatchObject({ rung: 1, mode: "thinned" });
  });

  // WHY THIS TEST MATTERS. A slow globe says nothing about the trees: a
  // governor that judges its frames thins the city's forests for nothing, or
  // rests for minutes because thinning did not help. The perf log still needs
  // every frame as it is, or the globe's slowness would be missing from it.
  it("judges no frame of the globe's, and records it as it was", () => {
    const recorder = createPerfRecorder();
    const meter = createWoodsMeter(true, recorder);
    let t = 0;
    meter.frame(t, false);
    while (t < 20_000) {
      expect(meter.frame((t += 100), true, true)).toBeUndefined();
    }
    expect(meter.state()).toEqual({
      rung: 0,
      mode: "full",
      averageMs: undefined,
    });
    expect(meter.describe(0, undefined)).toContain("p95 - ms");
    expect(recorder.snapshot()).toMatchObject({
      intervalCount: 200,
      bursts: [{ atMs: 0 }],
    });
    // The city by itself again: its slow frames count from the first.
    const cityFrom = t;
    while (meter.rung() === 0 && t < cityFrom + 10_000) {
      meter.frame((t += 100), true);
    }
    expect(meter.rung()).toBe(1);
  });

  // WHY: a page's loading frames are slow on every phone. The view applies a
  // rung only when `frame` returns it, so the fresh start has to come back
  // through the next frame, also an unchained one: the page may be at rest.
  it("returns rung 0 with the next frame after it starts over", () => {
    const recorder = createPerfRecorder();
    const meter = createWoodsMeter(true, recorder);
    let t = 0;
    meter.frame(t, false);
    while (meter.rung() === 0 && t < 10_000) meter.frame((t += 100), true);
    expect(meter.rung()).toBe(1);
    meter.startOver();
    expect(meter.rung()).toBe(1);
    expect(meter.frame(t + 5_000, false)).toBe(0);
    expect(meter.setting()).toBe(FOREST_RUNGS[0]);
    expect(recorder.snapshot().rungChanges.at(-1)).toMatchObject({
      from: 1,
      to: 0,
      mode: "full",
    });
    // At the full forests already, starting over moves nothing.
    meter.startOver();
    expect(meter.frame(t + 6_000, false)).toBeUndefined();
  });

  // WHY: the page asks for a frame on this answer. A missing one leaves a
  // resting page with thinned forests; a needless one costs a slow renderer
  // over a second, also where the governor is off.
  it("says whether the fresh start needs a frame: only while thinned", () => {
    expect(createWoodsMeter(false).startOver()).toBe(false);
    const meter = createWoodsMeter(true);
    expect(meter.startOver()).toBe(false);
    let t = 0;
    meter.frame(t, false);
    while (meter.rung() === 0 && t < 10_000) meter.frame((t += 100), true);
    expect(meter.rung()).toBe(1);
    expect(meter.startOver()).toBe(true);
    meter.frame(t + 5_000, false);
    expect(meter.startOver()).toBe(false);
  });

  // A meter that recorded only step-downs would leave a log in which the
  // forests never come back: the step up must reach the recorder too.
  it("records a step down and the step back up", () => {
    const recorder = createPerfRecorder();
    const meter = createWoodsMeter(true, recorder);
    let t = 0;
    meter.frame(t, false);
    while (meter.rung() === 0 && t < 10_000) {
      t += 100;
      meter.frame(t, true);
    }
    // An idle pause longer than the rest, then fast frames for 13 s.
    t += 400_000;
    meter.frame(t, false);
    for (let i = 0; i < 13_000 / 16; i++) {
      t += 16;
      meter.frame(t, true);
    }
    expect(
      recorder.snapshot().rungChanges.map(({ from, to, mode }) => ({
        from,
        to,
        mode,
      })),
    ).toEqual([
      { from: 0, to: 1, mode: "thinned" },
      { from: 1, to: 0, mode: "full" },
    ]);
    expect(meter.rung()).toBe(0);
    expect(meter.setting()).toBe(FOREST_RUNGS[0]);
  });
});
