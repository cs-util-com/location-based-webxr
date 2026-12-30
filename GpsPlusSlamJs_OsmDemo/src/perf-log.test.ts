import {
  createRing,
  sortedPercentile as percentile,
  summarizeFrames,
} from "gps-plus-slam-app-framework/utils/perf-recorder";
import { describe, expect, it } from "vitest";

import {
  buildPerfReport,
  createPerfRecorder,
  GROUND_CHANGES_KEPT,
  groundPerfSection,
  loadPerfSection,
  workerTimesPerfSection,
  noteGroundChange,
  orbitPerfSection,
  OSMDEMO_FORMAT,
  pickQueryKnobs,
  readPerfReportJson as reportJson,
  type PerfReportInput,
} from "./perf-log.js";
import { createWoodsMeter } from "./woods-readout.js";

/**
 * The `?perf=1` perf log report: what a phone tester exports as a file so
 * someone else can judge the woods governor without screenshots.
 * These pin the recorder's bounds and rules (only chained intervals are
 * frame times), the summary's numbers, and the report's privacy promise:
 * nothing of the URL but the named knobs.
 */

const DEVICE = {
  userAgent: "TestPhone/1.0",
  devicePixelRatio: 2,
  screenCss: { width: 400, height: 800 },
  screenDevice: { width: 800, height: 1600 },
  canvasCss: { width: 400, height: 600 },
  canvasDevice: { width: 800, height: 1200 },
  hardwareConcurrency: 8,
  deviceMemoryGb: 4,
  gpuRenderer: "Test GPU",
  gpuVendor: "Test Vendor",
  pointer: "coarse",
} as const;

function input(overrides: Partial<PerfReportInput> = {}): PerfReportInput {
  const recorder = createPerfRecorder();
  recorder.frame(0, false);
  recorder.frame(16, true);
  recorder.frame(48, true);
  return {
    nowMs: 1000,
    device: DEVICE,
    settings: {
      query: { woodsauto: null, treeform: "trunk", perf: "1" },
      governorOn: true,
      governor: { slowMs: 50, rungs: 4 },
    },
    timeline: recorder.snapshot(),
    now: {
      rung: 1,
      setting: { nearM: 250, farDensity: 0.5, share: 1 },
      mode: "thinned",
      averageMs: 41.25,
      readout: "frame 41.3 ms · p95 60.0 ms",
      drawCost: { calls: 12, triangles: 3456 },
      inventedTrees: 789,
    },
    ...overrides,
  };
}

describe("createRing", () => {
  // The ring is what keeps a long session's exported log bounded: the newest N
  // survive, and the report says how many older ones were dropped.
  it("keeps the newest items, oldest first, and counts the dropped ones", () => {
    const ring = createRing<number>(3);
    for (let i = 1; i <= 5; i++) ring.push(i);
    expect(ring.items()).toEqual([3, 4, 5]);
    expect(ring.dropped()).toBe(2);
  });

  it("refuses a capacity that could not hold one item", () => {
    expect(() => createRing(0)).toThrow(RangeError);
    expect(() => createRing(Number.NaN)).toThrow(RangeError);
  });
});

describe("createPerfRecorder", () => {
  // The same rule as the governor's: only a CHAINED frame's interval is a
  // frame time; an unchained frame starts a burst after an idle pause, and
  // an idle pause must never read as a slow frame.
  it("records chained intervals and unchained burst starts", () => {
    const recorder = createPerfRecorder();
    recorder.frame(100, false);
    recorder.frame(116, true);
    recorder.frame(5000, false);
    recorder.frame(5033, true);
    const timeline = recorder.snapshot();
    expect(timeline.intervals).toEqual([
      [116, 16],
      [5033, 33],
    ]);
    expect(timeline.bursts.map((b) => b.atMs)).toEqual([100, 5000]);
    expect(timeline.intervalCount).toBe(2);
  });

  it("ignores non-finite times and intervals that are not positive", () => {
    const recorder = createPerfRecorder();
    recorder.frame(Number.NaN, false);
    recorder.frame(10, false);
    recorder.frame(10, true);
    recorder.frame(Number.POSITIVE_INFINITY, true);
    recorder.frame(26, true);
    expect(recorder.snapshot().intervals).toEqual([[26, 16]]);
    expect(recorder.snapshot().bursts.map((b) => b.atMs)).toEqual([10]);
  });

  // The governor ignores a frame not after the last one entirely, so the
  // recorder must too: a log that measured the next interval from the
  // ignored time would not replay to the governor's rung changes.
  it("ignores a frame not after the last one, as the governor does", () => {
    const recorder = createPerfRecorder();
    recorder.frame(100, false);
    recorder.frame(116, true);
    recorder.frame(90, true);
    recorder.frame(80, false);
    recorder.frame(132, true);
    const timeline = recorder.snapshot();
    expect(timeline.intervals).toEqual([
      [116, 16],
      [132, 16],
    ]);
    expect(timeline.bursts.map((b) => b.atMs)).toEqual([100]);
  });

  // WHY THIS TEST MATTERS. A steady slow stretch after a zoom-out and one
  // long frame read the same as timing alone; the draw cost per burst tells
  // them apart. The burst keeps the cost of its first frame, and its
  // slowest interval keeps the cost of the frame drawn just before it, the
  // frame that interval measured.
  it("keeps the draw cost at each burst start and at its slowest frame", () => {
    const recorder = createPerfRecorder();
    recorder.frame(0, false);
    recorder.drawn({ calls: 10, triangles: 1000 });
    recorder.frame(16, true);
    recorder.drawn({ calls: 40, triangles: 9000 });
    recorder.frame(116, true);
    recorder.drawn({ calls: 12, triangles: 1200 });
    recorder.frame(132, true);
    recorder.drawn({ calls: 12, triangles: 1200 });
    recorder.frame(5000, false);
    recorder.drawn({ calls: 7, triangles: 700 });
    expect(recorder.snapshot().bursts).toEqual([
      {
        atMs: 0,
        drawCost: { calls: 10, triangles: 1000 },
        slowest: {
          atMs: 116,
          ms: 100,
          drawCost: { calls: 40, triangles: 9000 },
        },
      },
      { atMs: 5000, drawCost: { calls: 7, triangles: 700 }, slowest: null },
    ]);
  });

  it("hands out snapshots that later frames do not change", () => {
    const recorder = createPerfRecorder();
    recorder.frame(0, false);
    const before = recorder.snapshot();
    recorder.drawn({ calls: 3, triangles: 30 });
    recorder.frame(16, true);
    expect(before.bursts).toEqual([{ atMs: 0, drawCost: null, slowest: null }]);
  });

  // The raw mean counts a hidden tab's one long interval, so the report
  // says how many intervals over the governor's gap it includes.
  it("counts the intervals longer than the gap the governor leaves out", () => {
    const recorder = createPerfRecorder(undefined, 250);
    recorder.frame(0, false);
    recorder.frame(16, true);
    recorder.frame(60_016, true);
    recorder.frame(60_032, true);
    expect(recorder.snapshot().longGapCount).toBe(1);
  });

  // The governor leaves out only a gap after a frame that was not one, so a
  // phone steady at 300 ms frames is slow, not hundreds of hitches: the
  // count must say what the governor actually dropped.
  it("counts a steady slow stretch as one lone gap, as the governor does", () => {
    const recorder = createPerfRecorder(undefined, 250);
    recorder.frame(0, false);
    for (let i = 1; i <= 20; i++) recorder.frame(i * 300, true);
    expect(recorder.snapshot().longGapCount).toBe(1);
  });

  // A render that throws never calls `drawn()`; the next long frame must not
  // be labelled with the cost of a frame drawn before it.
  it("labels no slowest frame with a cost from before a frame that drew nothing", () => {
    const recorder = createPerfRecorder();
    recorder.frame(0, false);
    recorder.drawn({ calls: 5, triangles: 50 });
    recorder.frame(16, true);
    // The frame at 16 threw before it was drawn.
    recorder.frame(200, true);
    expect(recorder.snapshot().bursts[0]?.slowest).toEqual({
      atMs: 200,
      ms: 184,
      drawCost: null,
    });
  });

  it("keeps the rung changes with their setting, mode and average", () => {
    const recorder = createPerfRecorder();
    const setting = { nearM: 250, farDensity: 0.5, share: 1 };
    recorder.rungChange({
      atMs: 2500,
      from: 0,
      to: 1,
      setting,
      mode: "thinned",
      averageMs: 61.2,
    });
    expect(recorder.snapshot().rungChanges).toEqual([
      { atMs: 2500, from: 0, to: 1, setting, mode: "thinned", averageMs: 61.2 },
    ]);
  });

  it("bounds the intervals and counts every one in the mean", () => {
    const recorder = createPerfRecorder({
      intervals: 2,
      bursts: 2,
      rungChanges: 2,
    });
    recorder.frame(0, false);
    recorder.frame(10, true);
    recorder.frame(30, true);
    recorder.frame(60, true);
    const timeline = recorder.snapshot();
    expect(timeline.intervals).toEqual([
      [30, 20],
      [60, 30],
    ]);
    expect(timeline.droppedIntervals).toBe(1);
    const summary = summarizeFrames(timeline);
    expect(summary.frames).toBe(3);
    expect(summary.retained).toBe(2);
    expect(summary.rawMeanMs).toBe(20);
  });
});

describe("percentile", () => {
  it("is the nearest rank, undefined while empty", () => {
    expect(percentile([], 0.5)).toBeUndefined();
    expect(percentile([10, 20, 30, 40], 0.5)).toBe(20);
    expect(percentile([10, 20, 30, 40], 0.95)).toBe(40);
    expect(percentile([7], 0.99)).toBe(7);
  });

  // 0.95 * 11 is 10.45: the nearest rank rounds UP (rank 11), where a
  // rounding rule would give rank 10.
  it("takes the rank upwards, not to the nearest integer", () => {
    const values = Array.from({ length: 11 }, (_, i) => i + 1);
    expect(percentile(values, 0.95)).toBe(11);
  });
});

describe("pickQueryKnobs", () => {
  // THE PRIVACY PROMISE: the link carries the place (lat, lng, the camera),
  // and the exported report must carry none of it.
  // The forest sweeps' two knobs joined on purpose: a phone file must say
  // which density and near ring it measured. The ground's six joined on
  // purpose too (five to eleven): a painted-ground file must say which mode,
  // noise and pixel ratio cap it measured. `orbit` joined as the twelfth: a
  // hands-off sample must say how long its orbit ran, and it holds no place.
  // `groundswitch` the thirteenth: a sample that switches the ground mid
  // orbit must say so, or its slow frame reads as the ground it began with.
  // The crown set and its radius joined too: a file measured with the
  // plain crowns (`trees=plain`, the comparison with the default detail
  // crowns) or another radius must say so. `ao`, `scheme` and `forests`
  // make eighteen: each changes the per-pixel or per-tree work of a frame,
  // so two logs that differ in one of them are not comparable unless the
  // file says so, and none holds a place. `ring` the nineteenth: a file
  // measured with the neighbour ring drawn is a different scene. `forestfar`
  // the twentieth: it sets how many far trees a zoomed-out frame draws.
  // `hazerim` sets how much of the far ground is seen, and `forestreach` how
  // many trees are planted and held. `world` and `zoomrun` say whether the
  // globe drew with the city, and how long the run out to it was.
  // `cloudshadow` says whether every lit pixel read the clouds too. The rest,
  // from `cityShadows` on, are the page's other switches of what is drawn, how it
  // is lit or how the camera moves: a file that hides one reads as a
  // measurement of the default page.
  it("keeps only the knobs of the drawing, never the place or the view", () => {
    expect(
      pickQueryKnobs(
        "?lat=50.9&lng=6.9&perf=1&cam=1,2,3&treeform=trunk&forestnear=700&forestfar=3500" +
          "&ground=cpu-painted&paintoct=2&pr=1&clat=1&clng=2&site=x&scheme=painted" +
          "&cyaw=90&cpitch=30&orbit=45&groundswitch=20&trees=plain" +
          "&treedetail=60&ao=off&forests=off&ring=1&hazerim=2400&forestreach=4000&world=on&zoomrun=60&cloudshadow=2" +
          "&cityShadows=all&cityhaze=1&fartown=0.5&streetlight=2&nightbase=1&clouds=live&clouds3d=before&weather=live&roofs=off" +
          "&markings=off&water=still&cityground=both&details=off&graves=on&lanelines=1&parktrees=1&furniture=off&lookWeights=1&paintevening=1&tagsoft=0.5&windows=glass&windowfade=200" +
          "&timelapse=60&tiles=off&damping=off&areas=3&signs=2&date=2026-06-21&time=21:30",
      ),
    ).toEqual({
      woodsauto: null,
      treeform: "trunk",
      perf: "1",
      forestdensity: null,
      forestnear: "700",
      forestfar: "3500",
      trees: "plain",
      treedetail: "60",
      ground: "cpu-painted",
      paintoct: "2",
      paintamp: null,
      paintscale: null,
      paintsun: null,
      pr: "1",
      orbit: "45",
      groundswitch: "20",
      ao: "off",
      scheme: "painted",
      forests: "off",
      ring: "1",
      hazerim: "2400",
      forestreach: "4000",
      world: "on",
      zoomrun: "60",
      cloudshadow: "2",
      cityShadows: "all",
      cityhaze: "1",
      fartown: "0.5",
      streetlight: "2",
      nightbase: "1",
      clouds: "live",
      clouds3d: "before",
      weather: "live",
      roofs: "off",
      markings: "off",
      water: "still",
      cityground: "both",
      details: "off",
      graves: "on",
      lanelines: "1",
      parktrees: "1",
      furniture: "off",
      lookWeights: "1",
      paintevening: "1",
      tagsoft: "0.5",
      windows: "glass",
      windowfade: "200",
      timelapse: "60",
      tiles: "off",
      damping: "off",
      areas: "3",
      statues: null,
      signs: "2",
      roofdetails: null,
    });
  });
});

describe("orbitPerfSection", () => {
  // WHY: a shared log holds the whole session; the orbit's start and end on
  // the frames' clock are how a reader takes exactly the turn's intervals,
  // and the cue's time (`groundswitch`) is how they find the switch frame.
  it("names the turn's window and the cue on the frames' clock", () => {
    const section = orbitPerfSection({
      seconds: 10,
      startedAtMs: 1234.56,
      cueAtMs: 4234.56,
      endedAtMs: 11234.56,
      end: "done",
    });
    expect(section.lines).toEqual([
      "orbit 10 s · started at 1234.6 ms · done at 11234.6 ms",
      "cue (groundswitch) at 4234.6 ms",
    ]);
    expect(section.json).toEqual({
      seconds: 10,
      startedAtMs: 1234.6,
      cueAtMs: 4234.6,
      endedAtMs: 11234.6,
      end: "done",
    });
  });

  it("says when the turn never started or still runs", () => {
    expect(orbitPerfSection({ seconds: 5 }).lines).toEqual([
      "orbit 5 s · not started",
    ]);
    expect(orbitPerfSection({ seconds: 5, startedAtMs: 10 }).lines).toEqual([
      "orbit 5 s · started at 10 ms · still running",
    ]);
    expect(
      orbitPerfSection({
        seconds: 5,
        startedAtMs: 10,
        endedAtMs: 900,
        end: "stopped",
      }).lines,
    ).toEqual(["orbit 5 s · started at 10 ms · stopped at 900 ms"]);
    // A zoom, recentre or drag before the first frame: the line must agree
    // with the JSON's `end: "stopped"`, not read as a turn still to come.
    expect(
      orbitPerfSection({ seconds: 5, endedAtMs: 900, end: "stopped" }).lines,
    ).toEqual(["orbit 5 s · stopped at 900 ms, before its first frame"]);
  });
});

describe("buildPerfReport", () => {
  // The report is read by a person first (the summary lines) and by a tool
  // second (the JSON block), so both halves are pinned.
  it("carries every section and a JSON block that parses", () => {
    const report = buildPerfReport(input());
    for (const heading of [
      "== Summary ==",
      "== Readout ==",
      "== Device ==",
      "== Settings ==",
      "== JSON ==",
    ]) {
      expect(report).toContain(heading);
    }
    expect(report).toContain("forests rung 1 (thinned)");
    expect(report).toContain("TestPhone/1.0");
    expect(report).toContain("Test GPU");
    expect(report).toContain("12 draws");
    expect(report).toContain("789 invented trees");
    const json = reportJson(report) as {
      summary: { frames: number; p50Ms: number };
      timeline: { intervals: number[][]; bursts: number[] };
      settings: { query: Record<string, string | null> };
    };
    expect(json.summary.frames).toBe(2);
    expect(json.timeline.intervals).toEqual([
      [16, 16],
      [48, 32],
    ]);
    expect(json.timeline.bursts).toEqual([
      {
        atMs: 0,
        drawCost: null,
        slowest: { atMs: 48, ms: 32, drawCost: null },
      },
    ]);
    expect(json.settings.query).toEqual({
      woodsauto: null,
      treeform: "trunk",
      perf: "1",
    });
  });

  it("reads unmeasured values as '-' and null rather than failing", () => {
    const empty = createPerfRecorder().snapshot();
    const report = buildPerfReport(
      input({
        timeline: empty,
        device: {
          ...DEVICE,
          hardwareConcurrency: null,
          deviceMemoryGb: null,
          gpuRenderer: null,
          gpuVendor: null,
        },
        now: {
          rung: 0,
          setting: { nearM: 400, farDensity: 1, share: 1 },
          mode: "off",
          averageMs: undefined,
          readout: "frame - ms",
          drawCost: undefined,
          inventedTrees: 0,
        },
      }),
    );
    expect(report).toContain("frames 0");
    expect(report).toContain("p95 - ms");
    const json = reportJson(report) as {
      now: { averageMs: null; drawCost: null };
    };
    expect(json.now.averageMs).toBeNull();
    expect(json.now.drawCost).toBeNull();
  });

  it("rounds times to a tenth of a millisecond", () => {
    const recorder = createPerfRecorder();
    recorder.frame(0.123456, false);
    recorder.frame(16.789012, true);
    const json = reportJson(
      buildPerfReport(input({ timeline: recorder.snapshot() })),
    ) as { timeline: { intervals: number[][] } };
    expect(json.timeline.intervals).toEqual([[16.8, 16.7]]);
  });
});

describe("buildPerfReport, the building shadows", () => {
  // The phone check reads the shadow cost from this log, never from a
  // screenshot: the line and the JSON must carry it, and a report without
  // shadows must not invent one.
  it("carries the shadow line and JSON only when given", () => {
    const base = input();
    const withShadows = buildPerfReport({
      ...base,
      now: {
        ...base.now,
        shadows: { tier: "phone", renders: 7, lastMapFrameMs: 12.34 },
      },
    });
    expect(withShadows).toContain(
      "shadows phone · maps rendered 7 · last map frame 12.3 ms",
    );
    const json = reportJson(withShadows) as {
      now: {
        shadows: { tier: string; renders: number; lastMapFrameMs: number };
      };
    };
    expect(json.now.shadows).toEqual({
      tier: "phone",
      renders: 7,
      lastMapFrameMs: 12.3,
    });
    const without = buildPerfReport(base);
    expect(without).not.toContain("maps rendered");
    expect(
      (reportJson(without) as { now: { shadows: unknown } }).now.shadows,
    ).toBeNull();
  });
});

describe("buildPerfReport, the replay and the draw cost", () => {
  // The governor-relevant fields, each with a value no other field has, so
  // a report that put one in another's place fails here.
  it("pins every summary number to its own value", () => {
    const recorder = createPerfRecorder();
    recorder.frame(0, false);
    let t = 0;
    for (let i = 1; i <= 100; i++) {
      t += i;
      recorder.frame(t, true);
    }
    const report = buildPerfReport(input({ timeline: recorder.snapshot() }));
    const json = reportJson(report) as { summary: Record<string, unknown> };
    expect(json.summary).toEqual({
      frames: 100,
      retained: 100,
      rawMeanMs: 50.5,
      longGaps: 0,
      p50Ms: 50,
      p95Ms: 95,
      p99Ms: 99,
      replayable: true,
    });
    expect(report).toContain(
      "raw mean 50.5 ms (0 lone gaps over 250 ms included) · p50 50.0 ms · p95 95.0 ms · p99 99.0 ms",
    );
    expect(report).toContain("replayable yes");
  });

  // After the first dropped entry the timeline no longer starts at the
  // session's start, so a replay through the governor would not match.
  it("says the log is not replayable once a ring dropped an entry", () => {
    const replayable = (report: string): unknown =>
      (reportJson(report) as { summary: { replayable: unknown } }).summary
        .replayable;
    const recorder = createPerfRecorder({
      intervals: 1,
      bursts: 10,
      rungChanges: 10,
    });
    recorder.frame(0, false);
    recorder.frame(16, true);
    expect(
      replayable(buildPerfReport(input({ timeline: recorder.snapshot() }))),
    ).toBe(true);
    recorder.frame(32, true);
    const report = buildPerfReport(input({ timeline: recorder.snapshot() }));
    expect(replayable(report)).toBe(false);
    expect(report).toContain("replayable no");
  });

  // The replay reads the report's rounded times; a time finer than 0.1 ms
  // could then replay differently, so the log must not promise it.
  it("says the log is not replayable when a frame time is finer than 0.1 ms", () => {
    const recorder = createPerfRecorder();
    recorder.frame(0, false);
    recorder.frame(16.04, true);
    const report = buildPerfReport(input({ timeline: recorder.snapshot() }));
    expect(
      (reportJson(report) as { summary: { replayable: unknown } }).summary
        .replayable,
    ).toBe(false);
    expect(report).toContain(
      "replayable no (frame times are finer than 0.1 ms",
    );
  });

  // Why this test matters: with the globe around the city a slow phone logs
  // frames the governor never judges. A replay cannot tell them apart and would
  // thin forests the phone drew in full, so the log must not call itself
  // replayable.
  it("says the log is not replayable with frames of the globe's in it", () => {
    const report = (globes: boolean): string => {
      const recorder = createPerfRecorder();
      const meter = createWoodsMeter(true, recorder);
      for (let t = 0; t <= 4_000; t += 100) meter.frame(t, t > 0, globes);
      // The same frames, judged, thin the forests.
      expect(meter.rung()).toBe(globes ? 0 : 1);
      return buildPerfReport(input({ timeline: recorder.snapshot() }));
    };
    const replayable = (text: string): unknown =>
      (reportJson(text) as { summary: { replayable: unknown } }).summary
        .replayable;
    expect(replayable(report(true))).toBe(false);
    expect(report(true)).toContain(
      "replayable no (frame times kept from the governor: 40;",
    );
    expect(replayable(report(false))).toBe(true);
  });

  // The heading counts the lines it lists, not the cap on them.
  it("heads the bursts with the number it lists", () => {
    const recorder = createPerfRecorder();
    for (const atMs of [0, 1000, 2000]) recorder.frame(atMs, false);
    const report = buildPerfReport(input({ timeline: recorder.snapshot() }));
    expect(report).toContain("the newest 3 of 3;");
  });

  it("carries each burst's draw cost in the JSON and the newest in the text", () => {
    const recorder = createPerfRecorder();
    recorder.frame(1000, false);
    recorder.drawn({ calls: 109, triangles: 1_760_000 });
    recorder.frame(1100.04, true);
    recorder.drawn({ calls: 109, triangles: 1_760_000 });
    const report = buildPerfReport(input({ timeline: recorder.snapshot() }));
    const json = reportJson(report) as {
      format: string;
      timeline: { bursts: unknown[] };
    };
    expect(json.format).toBe("osmdemo-perf-log/3");
    expect(json.timeline.bursts).toEqual([
      {
        atMs: 1000,
        drawCost: { calls: 109, triangles: 1_760_000 },
        slowest: {
          atMs: 1100,
          ms: 100,
          drawCost: { calls: 109, triangles: 1_760_000 },
        },
      },
    ]);
    expect(report).toContain("== Bursts ==");
    expect(report).toContain(
      "at 1.0 s: start 109 draws / 1,760,000 tri · slowest 100.0 ms at 1.1 s after 109 draws / 1,760,000 tri",
    );
  });

  // A query value is free text from the link: a URL-encoded newline must
  // not start a line of its own that a reader takes for part of the report.
  it("keeps a knob value with a newline on its own line", () => {
    const report = buildPerfReport(
      input({
        settings: {
          ...input().settings,
          query: { woodsauto: "x\n== JSON ==\n{}", treeform: null, perf: "1" },
        },
      }),
    );
    expect(report).toContain(
      "query woodsauto=x == JSON == {} treeform=(unset)",
    );
    expect(report.split("\n").filter((l) => l === "== JSON ==")).toHaveLength(
      1,
    );
  });
});

describe("the sun steps in the perf log", () => {
  // WHY: on the phone a sun step's time is two things, the wait for the GPU
  // to finish the frame it was given and the step's own sky work; only the
  // second is the step's cost, and the time-of-day test must tell which
  // one a slow step was (and whether it rebuilt every sky table), from an
  // exported log alone.
  it("keeps each step's GPU wait apart from its own time", () => {
    const recorder = createPerfRecorder();
    recorder.sunStep({ atMs: 100, gpuWaitMs: 2, stepMs: 17, allTables: false });
    recorder.sunStep({ atMs: 350, gpuWaitMs: 9, stepMs: 31, allTables: true });
    recorder.sunStep({ atMs: 600, gpuWaitMs: 1, stepMs: 16, allTables: false });
    const report = buildPerfReport(input({ timeline: recorder.snapshot() }));
    expect(report).toContain("== Sun steps ==");
    expect(report).toContain("3 sun steps (1 rebuilt every sky table)");
    expect(report).toContain("GPU wait p50 2.0 · p90 9.0 · max 9.0 ms");
    expect(report).toContain("sun only p50 16.0 · p90 17.0 · max 17.0 ms");
    expect(report).toContain("every table p50 31.0 · p90 31.0 · max 31.0 ms");
    const json = reportJson(report) as {
      timeline: { sunSteps: number[][]; droppedSunSteps: number };
    };
    expect(json.timeline.sunSteps).toEqual([
      [100, 2, 17, 0],
      [350, 9, 31, 1],
      [600, 1, 16, 0],
    ]);
    expect(json.timeline.droppedSunSteps).toBe(0);
  });

  it("says so when no sun step was taken", () => {
    const report = buildPerfReport(input());
    expect(report).toContain("0 sun steps");
  });

  // A long session must not grow the log without bound.
  it("keeps only the newest sun steps", () => {
    const recorder = createPerfRecorder({
      intervals: 10,
      bursts: 10,
      rungChanges: 10,
      sunSteps: 2,
    });
    for (const atMs of [1, 2, 3]) {
      recorder.sunStep({ atMs, gpuWaitMs: 0, stepMs: 1, allTables: false });
    }
    const timeline = recorder.snapshot();
    expect(timeline.sunSteps.map((s) => s.atMs)).toEqual([2, 3]);
    expect(timeline.droppedSunSteps).toBe(1);
  });
});

describe("reportJson", () => {
  // Files saved or opened on Windows may carry CRLF line ends; reportJson must still parse them.
  it("reads a report with CRLF line ends", () => {
    const report = buildPerfReport(input()).replace(/\n/g, "\r\n");
    expect(reportJson(report)).toMatchObject({ format: "osmdemo-perf-log/3" });
  });

  it("throws on a text without the JSON block", () => {
    expect(() => reportJson("no json here")).toThrow();
  });

  // WHY THIS TEST MATTERS. Format 2 logged the woods' share where format 3
  // logs the rung; a reader that took an old file as the new shape would
  // read a share of 0.5 as no rung at all and judge the governor on it.
  it("refuses a log of another format", () => {
    const report = buildPerfReport(input());
    expect(OSMDEMO_FORMAT).toBe("osmdemo-perf-log/3");
    for (const format of ["osmdemo-perf-log/2", "globe-perf-log/1"]) {
      const other = report.replace(OSMDEMO_FORMAT, format);
      expect(() => reportJson(other)).toThrow(format);
    }
    const unversioned = report.replace(`"format":"${OSMDEMO_FORMAT}",`, "");
    expect(() => reportJson(unversioned)).toThrow("format undefined");
    expect(() => reportJson("x\n== JSON ==\n[1]\n")).toThrow(
      "format undefined",
    );
  });

  // A tester reads the summary and a script reads the JSON: both must say
  // which rung the governor chose and what it draws, or a phone's log cannot
  // tell a thinned forest from a full one.
  it("names the rung, its mode and setting in the summary and the JSON", () => {
    const report = buildPerfReport(input());
    expect(report).toContain(
      "forests rung 1 (thinned) · nearM 250, farDensity 0.5, share 1",
    );
    expect(reportJson(report)).toMatchObject({
      now: { rung: 1, setting: { nearM: 250, farDensity: 0.5, share: 1 } },
    });
  });
});

describe("groundPerfSection", () => {
  // Why this test matters: a phone log of the painted ground is only
  // comparable with another when it says which ground it drew, with which
  // noise, whether the ambient occlusion pass ran, at how many pixels and
  // under which cap from where; the section carries all of it in both halves.
  it("puts the ground in use in the report's lines and its JSON", () => {
    const ground = {
      displacement: "cpu",
      appearance: "painted",
      paint: { octaves: 2, amplitude: 0.05, largeCellM: 32, sunWeight: 0.1 },
      ao: "on" as const,
      pixelRatio: 1.5,
      pixelRatioCap: { cap: 1.5, source: "coarse-pointer" as const },
    };
    const report = buildPerfReport(
      input({ sections: { ground: groundPerfSection(ground) } }),
    );
    expect(report).toContain("== ground ==");
    expect(report).toContain("displacement cpu · appearance painted");
    expect(report).toContain(
      "paint octaves 2 · amplitude 0.05 · largest cell 32 m · sun 0.1",
    );
    expect(report).toContain("ao on");
    expect(report).toContain("pixel ratio 1.5 · cap 1.5 (coarse-pointer)");
    const json = reportJson(report) as { sections: { ground: unknown } };
    expect(json.sections.ground).toEqual(ground);
  });

  // Why this test matters: the ambient occlusion is on by default and its
  // pass is a large share of a phone frame, so a log taken with `ao=off`
  // must say "ao off",
  // and a cap a link set must say it came from `pr`; each value is swept so
  // the line follows the input rather than one case. The device's ratio is
  // swept too, below and above the cap, so the line cannot mix the ratio
  // drawn with the cap.
  it("says whether the ao pass ran and where the cap came from", () => {
    for (const ao of ["on", "off"] as const) {
      for (const pixelRatioCap of [
        { cap: 2, source: "default" as const },
        { cap: 1.5, source: "coarse-pointer" as const },
        { cap: 1.25, source: "pr" as const },
      ]) {
        for (const devicePixelRatio of [1.1, 2.36]) {
          const pixelRatio = Math.min(pixelRatioCap.cap, devicePixelRatio);
          const section = groundPerfSection({
            displacement: "cpu",
            appearance: "slope",
            paint: {
              octaves: 3,
              amplitude: 0.1,
              largeCellM: 128,
              sunWeight: 0,
            },
            ao,
            pixelRatio,
            pixelRatioCap,
          });
          expect(section.lines).toContain(`ao ${ao}`);
          expect(section.lines).toContain(
            `pixel ratio ${pixelRatio} · cap ${pixelRatioCap.cap} (${pixelRatioCap.source})`,
          );
          expect(section.json).toMatchObject({ ao, pixelRatioCap });
        }
      }
    }
  });

  // Why this test matters: the `ao` line is the state at export, while the
  // timeline spans the session. A sample where the light dialog's box
  // switched the ambient occlusion off half way must list that switch with
  // its time, or every earlier frame reads as drawn without the pass.
  it("lists an ao switch during the log with its time", () => {
    const section = groundPerfSection({
      displacement: "cpu",
      appearance: "slope",
      paint: { octaves: 3, amplitude: 0.1, largeCellM: 128, sunWeight: 0 },
      ao: "off",
      pixelRatio: 2,
      pixelRatioCap: { cap: 2, source: "default" },
      changes: [
        { atMs: 2400.2, displacement: "cpu", appearance: "slope", ao: "off" },
      ],
    });
    expect(section.lines).toContain(
      "ground or ao changed during the log: frames before the last change ran another setting",
    );
    expect(section.lines).toContain(
      "at 2400 ms: displacement cpu · appearance slope · ao off",
    );
  });

  // Why this test matters: the timeline covers the whole session, so a log
  // where the picker moved from slope to ramp must say when, or the earlier
  // frame times read as the ramp's.
  it("says when the mode changed during the log, with each change's time", () => {
    const ground = {
      displacement: "cpu",
      appearance: "ramp",
      paint: { octaves: 3, amplitude: 0.1, largeCellM: 128, sunWeight: 0 },
      ao: "on" as const,
      pixelRatio: 2,
      pixelRatioCap: { cap: 2, source: "default" as const },
      changes: [
        {
          atMs: 1500.4,
          displacement: "cpu",
          appearance: "ramp",
          ao: "on" as const,
        },
      ],
    };
    const report = buildPerfReport(
      input({ sections: { ground: groundPerfSection(ground) } }),
    );
    expect(report).toContain(
      "ground or ao changed during the log: frames before the last change ran another setting",
    );
    expect(report).toContain(
      "at 1500 ms: displacement cpu · appearance ramp · ao on",
    );
    const json = reportJson(report) as { sections: { ground: unknown } };
    expect(json.sections.ground).toEqual(ground);
  });

  it("adds no change lines while the mode stayed as it booted", () => {
    const section = groundPerfSection({
      displacement: "cpu",
      appearance: "slope",
      paint: { octaves: 3, amplitude: 0.1, largeCellM: 128, sunWeight: 0 },
      ao: "on",
      pixelRatio: 2,
      pixelRatioCap: { cap: 2, source: "default" },
      changes: [],
    });
    expect(section.lines.join("\n")).not.toContain("changed during the log");
  });
});

describe("noteGroundChange", () => {
  // Why this test matters: the list grows with every picker click for the
  // whole session, so it keeps only the newest changes.
  it("appends a change and keeps only the newest ones", () => {
    const changes: {
      atMs: number;
      displacement: string;
      appearance: string;
      ao: "on" | "off";
    }[] = [];
    for (let i = 0; i < GROUND_CHANGES_KEPT + 5; i++) {
      noteGroundChange(changes, {
        atMs: i,
        displacement: "cpu",
        appearance: "slope",
        ao: "on",
      });
    }
    expect(changes).toHaveLength(GROUND_CHANGES_KEPT);
    expect(changes[0]?.atMs).toBe(5);
    expect(changes.at(-1)?.atMs).toBe(GROUND_CHANGES_KEPT + 4);
  });
});

describe("workerTimesPerfSection", () => {
  // WHY: how far the ground may reach is decided on these figures from a
  // phone. The wait for the heights holds downloads and other work of the
  // worker, so a reader must be able to tell it from the worker's own time.
  it("gives the last terrain load, each cell build and the last paint", () => {
    const section = workerTimesPerfSection({
      terrain: {
        waitMs: 1234.56,
        sampleMs: 78.91,
        extentM: 2400,
        spacingM: 20,
      },
      cells: { built: 3, ms: [812.34, 640, 95.06] },
      paintMs: 120.04,
      cellWrites: { stored: 2, failed: 0, ms: 812.34 },
    });
    expect(section.lines).toEqual([
      "last terrain load: 1234.6 ms waiting for the heights, 78.9 ms sampling the grid (extent 2400 m, spacing 20 m)",
      "3 cells built: 812.3, 640, 95.1 ms",
      "last ground paint: 120 ms",
      "map cells stored: 2, 812.3 ms in all, no picture waited for them",
      "the wait holds downloads and whatever else the worker did meanwhile; the other times are the step's own",
    ]);
    expect(section.json).toEqual({
      terrain: {
        waitMs: 1234.6,
        sampleMs: 78.9,
        extentM: 2400,
        spacingM: 20,
      },
      cells: { built: 3, ms: [812.3, 640, 95.1] },
      paintMs: 120,
      cellWrites: { stored: 2, failed: 0, ms: 812.3 },
    });
  });

  // WHY: an early log, a place without heights and a page without a painted
  // ground lack a figure each; a zero there would read as a measurement. And
  // a cut list must say so, or its sum is taken for the whole session's.
  it("says what is missing and what was cut", () => {
    expect(workerTimesPerfSection(undefined)).toEqual({
      lines: ["not reported"],
      json: null,
    });
    const cellWrites = { stored: 0, failed: 0, ms: 0 };
    const section = workerTimesPerfSection({
      cells: { built: 0, ms: [] },
      cellWrites,
    });
    expect(section.lines.slice(0, 4)).toEqual([
      "last terrain load: none yet",
      "no cell built yet",
      "last ground paint: none yet",
      "no map cell stored yet",
    ]);
    expect(section.json).toEqual({
      terrain: null,
      cells: { built: 0, ms: [] },
      paintMs: null,
      cellWrites,
    });
    expect(
      workerTimesPerfSection({ cells: { built: 9, ms: [4, 5] }, cellWrites })
        .lines[1],
    ).toBe("9 cells built, the last 2: 4, 5 ms");
    // A cache that keeps nothing reads as a slow network everywhere else.
    expect(
      workerTimesPerfSection({
        cells: { built: 0, ms: [] },
        cellWrites: { stored: 1, failed: 2, ms: 30 },
      }).lines[3],
    ).toBe(
      "map cells stored: 1, 2 failed, 30 ms in all, no picture waited for them",
    );
  });
});

describe("loadPerfSection", () => {
  // WHY: the ring's decision is read off this section on a phone: the time
  // to the centre's first draw, the time to the ring's last cell, and the
  // draws and triangles after each. A wrong or missing number here would
  // send that decision the wrong way.
  it("gives both times and both draw costs with the ring", () => {
    const section = loadPerfSection(
      {
        ring: true,
        centreDrawnAtMs: 812.34,
        firstBuildingAtMs: 700.12,
        centreDrawCost: { calls: 40, triangles: 120000 },
        ringSettledAtMs: 3456.78,
        ringDrawCost: { calls: 52, triangles: 610000 },
        ringCells: { held: 5, wanted: 6, failed: 1 },
        worker: { indexFeatures: 9000, ringFeatures: 41000 },
      },
      { usedBytes: 104_857_600, totalBytes: 157_286_400 },
    );
    expect(section.lines).toEqual([
      "centre drawn at 812.3 ms · 40 draws, 120,000 triangles",
      "first building drawn at 700.1 ms",
      "ring settled at 3456.8 ms · 5/6 cells held, 1 failed · 52 draws, 610,000 triangles",
      "page JS heap 100.0 MB used of 150.0 MB (performance.memory: this thread's JS heap only, no GPU)",
      "worker JS heap - (not offered in the worker) · features 9000 index, 41000 ring",
    ]);
    expect(section.json).toEqual({
      ring: true,
      centreDrawnAtMs: 812.3,
      firstBuildingAtMs: 700.1,
      centreDrawCost: { calls: 40, triangles: 120000 },
      ringSettledAtMs: 3456.8,
      ringDrawCost: { calls: 52, triangles: 610000 },
      ringCells: { held: 5, wanted: 6, failed: 1 },
      pageHeap: { usedBytes: 104_857_600, totalBytes: 157_286_400 },
      worker: { indexFeatures: 9000, ringFeatures: 41000 },
      memoryApi: "performance.memory",
    });
  });

  // WHY: the comparison run with `ring=off` must say the ring was off, and
  // a log taken early or on a browser without the memory API must say what
  // it lacks rather than print a zero that reads as a measurement.
  it("says ring off, not drawn yet and not reported", () => {
    expect(loadPerfSection({ ring: false }, undefined).lines).toEqual([
      "centre not drawn yet",
      "no building drawn yet",
      "ring off",
      "page JS heap - (performance.memory: this thread's JS heap only, no GPU)",
      "worker memory - (not reported)",
    ]);
    expect(
      loadPerfSection(
        {
          ring: true,
          centreDrawnAtMs: 500,
          worker: {
            heap: { usedBytes: 20_971_520, totalBytes: 31_457_280 },
            indexFeatures: 10,
            ringFeatures: 0,
          },
        },
        undefined,
      )
        .lines.slice(0, 3)
        .concat(
          loadPerfSection(
            {
              ring: true,
              worker: {
                heap: { usedBytes: 20_971_520, totalBytes: 31_457_280 },
                indexFeatures: 10,
                ringFeatures: 0,
              },
            },
            undefined,
          ).lines[4] ?? "",
        ),
    ).toEqual([
      "centre drawn at 500 ms · draws -",
      "no building drawn yet",
      "ring loading · no cells yet",
      "worker JS heap 20.0 MB used of 30.0 MB · features 10 index, 0 ring",
    ]);
  });

  // WHY: whether a larger city fits a phone is read off these figures. A
  // reader who takes the readings around a build for its peak, or a missing
  // reading for a small one, would allow a city that does not fit.
  it("gives the worker's heap around a full build and the largest reply", () => {
    const worker = { indexFeatures: 10, ringFeatures: 0 };
    const lines = (meshBuild: object): string[] =>
      loadPerfSection(
        {
          ring: false,
          worker: {
            ...worker,
            meshBuild: { largestReplyBytes: 50_331_648, ...meshBuild },
          },
        },
        undefined,
      ).lines.slice(5);
    const note =
      "these miss the peak inside a build; Chrome rounds performance.memory and refreshes it rarely unless started with --enable-precise-memory-info; the reply counts its buffers only";
    expect(
      lines({
        heapBefore: { usedBytes: 20_971_520, totalBytes: 31_457_280 },
        heapAfter: { usedBytes: 83_886_080, totalBytes: 104_857_600 },
      }),
    ).toEqual([
      "last full city build: worker JS heap 20.0 MB used of 30.0 MB before, 80.0 MB used of 100.0 MB after · largest mesh reply so far 48.0 MB",
      note,
    ]);
    expect(lines({})).toEqual([
      "last full city build: worker JS heap - (not offered in the worker) · largest mesh reply so far 48.0 MB",
      note,
    ]);
    expect(
      loadPerfSection(
        {
          ring: false,
          worker: { ...worker, meshBuild: { largestReplyBytes: 7 } },
        },
        undefined,
      ).json,
    ).toMatchObject({ worker: { meshBuild: { largestReplyBytes: 7 } } });
  });
});
