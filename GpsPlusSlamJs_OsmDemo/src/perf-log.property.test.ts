import fc from "fast-check";
import {
  createRing,
  sortedPercentile as percentile,
  summarizeFrames,
} from "gps-plus-slam-app-framework/utils/perf-recorder";
import {
  createWoodsGovernor,
  FOREST_RUNGS,
  forestRung,
  WOODS_GOVERNOR,
} from "osm-h3/three";
import { describe, expect, it } from "vitest";

import {
  buildPerfReport,
  createPerfRecorder,
  pickQueryKnobs,
  readPerfReportJson as reportJson,
  type PerfRecorder,
  type PerfReportInput,
} from "./perf-log.js";
import { createWoodsMeter } from "./woods-readout.js";

/**
 * Properties of the `?perf=1` log: the bounds that keep a long session's
 * exported report compact, the order of the percentiles a reader compares, the
 * privacy promise for any link, and that the JSON block always parses.
 */

const frames = fc.array(
  fc.tuple(
    fc.oneof(
      fc.double({ min: 0, max: 1e7, noNaN: true }),
      fc.constant(Number.NaN),
      fc.constant(Number.POSITIVE_INFINITY),
    ),
    fc.boolean(),
  ),
  { maxLength: 400 },
);

/** Runs of frames: an opening frame after `gap`, then `count` chained ones. */
interface Segment {
  /** The governor starts over before the opening frame. */
  readonly startOver: boolean;
  readonly gap: number;
  readonly chained: boolean;
  readonly count: number;
  readonly ms: number;
}

const segments: fc.Arbitrary<Segment[]> = fc.array(
  fc.record({
    startOver: fc.boolean(),
    // An idle pause of 400 s outlasts the governor's rests.
    gap: fc.oneof(fc.integer({ min: 0, max: 300 }), fc.constant(400_000)),
    chained: fc.boolean(),
    count: fc.integer({ min: 0, max: 60 }),
    // Fast, slow, past the gap, and not after the last frame.
    ms: fc.oneof(
      fc.integer({ min: 5, max: 40 }),
      fc.integer({ min: 40, max: 400 }),
      fc.integer({ min: -3, max: 0 }),
    ),
  }),
  { maxLength: 25 },
);

/** Slow until a step down, a long idle pause, then fast long enough to step up. */
const DOWN_AND_UP: Segment[] = [
  { startOver: false, gap: 0, chained: false, count: 25, ms: 100 },
  { startOver: false, gap: 400_000, chained: false, count: 0, ms: 16 },
  ...Array.from({ length: 15 }, () => ({
    startOver: false,
    gap: 16,
    chained: true,
    count: 60,
    ms: 16,
  })),
];

/** Thinned, and back at the full forests because the governor starts over. */
const DOWN_AND_STARTED_OVER: Segment[] = [
  { startOver: false, gap: 0, chained: false, count: 30, ms: 100 },
  { startOver: true, gap: 100, chained: true, count: 5, ms: 100 },
];

/** The frame after the fresh start has the time of the one before it. */
const STARTED_OVER_AT_AN_IGNORED_FRAME: Segment[] = [
  { startOver: false, gap: 0, chained: false, count: 0, ms: 0 },
  { startOver: true, gap: 0, chained: false, count: 10, ms: 223 },
];

interface ReplayJson {
  readonly summary: { readonly replayable: boolean };
  readonly settings: { readonly governorOn: boolean };
  readonly timeline: {
    readonly intervals: readonly (readonly [number, number])[];
    readonly bursts: readonly { readonly atMs: number }[];
    readonly rungChanges: readonly unknown[];
    readonly startOvers: readonly (number | null)[];
  };
}

const tenth = (value: number | undefined): number | null =>
  value === undefined ? null : Math.round(value * 10) / 10;

/** The rung changes a fresh governor makes on the report's frames. */
function replay(json: ReplayJson): unknown[] {
  const frames = [
    ...json.timeline.bursts.map((burst) => [burst.atMs, false] as const),
    ...json.timeline.intervals.map(([atMs]) => [atMs, true] as const),
  ].sort((a, b) => a[0] - b[0]);
  const governor = createWoodsGovernor({
    auto: json.settings.governorOn,
    rungs: FOREST_RUNGS.length,
  });
  let rung = governor.state().rung;
  const changes: unknown[] = [];
  const startOvers = [...json.timeline.startOvers];
  let last: number | null = null;
  for (const [atMs, chained] of frames) {
    // Each is logged with the frame before it and acts on the one after.
    while (startOvers.length > 0 && startOvers[0] === last) {
      startOvers.shift();
      governor.startOver();
    }
    last = atMs;
    governor.frame(atMs, chained);
    const state = governor.state();
    if (state.rung === rung) continue;
    changes.push({
      atMs,
      from: rung,
      to: state.rung,
      setting: forestRung(state.rung),
      mode: state.mode,
      averageMs: tenth(state.averageMs),
    });
    rung = state.rung;
  }
  return changes;
}

function replayInput(
  auto: boolean,
  recorder: PerfRecorder,
  settings: Partial<PerfReportInput["settings"]> = {},
): PerfReportInput {
  return {
    nowMs: 1,
    device: {
      userAgent: "UA",
      devicePixelRatio: 1,
      screenCss: null,
      screenDevice: null,
      canvasCss: null,
      canvasDevice: null,
      hardwareConcurrency: null,
      deviceMemoryGb: null,
      gpuRenderer: null,
      gpuVendor: null,
      pointer: "unknown",
    },
    settings: {
      query: { woodsauto: null, treeform: null, perf: "1" },
      governorOn: auto,
      governor: WOODS_GOVERNOR,
      ...settings,
    },
    timeline: recorder.snapshot(),
    now: {
      rung: 0,
      setting: { ...forestRung(0) },
      mode: "off",
      averageMs: undefined,
      readout: "",
      drawCost: undefined,
      inventedTrees: 0,
    },
  };
}

describe("perf log properties", () => {
  // A ring that grew past its bound would make a long phone session's report
  // grow unbounded, which is the failure this whole buffer exists to avoid.
  it("a ring never holds more than its capacity, and counts every push", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 50 }),
        fc.array(fc.integer(), { maxLength: 200 }),
        (capacity, values) => {
          const ring = createRing<number>(capacity);
          for (const value of values) ring.push(value);
          expect(ring.items().length).toBeLessThanOrEqual(capacity);
          expect(ring.items().length + ring.dropped()).toBe(values.length);
          expect(ring.items()).toEqual(values.slice(-capacity));
        },
      ),
    );
  });

  it("the recorder's intervals stay bounded, positive and finite", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 30 }), frames, (cap, seq) => {
        const recorder = createPerfRecorder({
          intervals: cap,
          bursts: cap,
          rungChanges: cap,
        });
        for (const [atMs, chained] of seq) recorder.frame(atMs, chained);
        const timeline = recorder.snapshot();
        expect(timeline.intervals.length).toBeLessThanOrEqual(cap);
        expect(timeline.bursts.length).toBeLessThanOrEqual(cap);
        expect(timeline.intervals.length + timeline.droppedIntervals).toBe(
          timeline.intervalCount,
        );
        for (const [atMs, ms] of timeline.intervals) {
          expect(Number.isFinite(atMs)).toBe(true);
          expect(ms).toBeGreaterThan(0);
        }
      }),
    );
  });

  // A reader compares p50, p95 and p99; out of order they would say nothing.
  it("the percentiles are monotone and inside the range", () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0.001, max: 1e4, noNaN: true }), {
          minLength: 1,
          maxLength: 300,
        }),
        (values) => {
          const sorted = [...values].sort((a, b) => a - b);
          const p50 = percentile(sorted, 0.5) ?? Number.NaN;
          const p95 = percentile(sorted, 0.95) ?? Number.NaN;
          const p99 = percentile(sorted, 0.99) ?? Number.NaN;
          expect(sorted[0]).toBeLessThanOrEqual(p50);
          expect(p50).toBeLessThanOrEqual(p95);
          expect(p95).toBeLessThanOrEqual(p99);
          expect(p99).toBeLessThanOrEqual(sorted.at(-1) ?? Number.NaN);
        },
      ),
    );
  });

  it("the summary's percentiles are monotone for any frame sequence", () => {
    fc.assert(
      fc.property(frames, (seq) => {
        const recorder = createPerfRecorder();
        for (const [atMs, chained] of seq) recorder.frame(atMs, chained);
        const summary = summarizeFrames(recorder.snapshot());
        const { retained, p50Ms, p95Ms, p99Ms } = summary;
        // Unmeasured exactly while nothing is kept, and ordered otherwise.
        expect(p50Ms === undefined).toBe(retained === 0);
        expect((p50Ms ?? 0) <= (p95Ms ?? 0)).toBe(true);
        expect((p95Ms ?? 0) <= (p99Ms ?? 0)).toBe(true);
      }),
    );
  });

  // THE PRIVACY PROMISE, at its source: whatever the link carries, the
  // knobs read from it are exactly the named ones. Kept beside the
  // sentinel property below: a further key added to `QueryKnobs` would reach
  // the report as a knob, and only a check of the key set notices that.
  it("reads exactly the knobs from any query", () => {
    fc.assert(
      fc.property(
        fc.dictionary(fc.string(), fc.string(), { maxKeys: 8 }),
        (params) => {
          const knobs = pickQueryKnobs(
            `?${new URLSearchParams(params).toString()}`,
          );
          expect(Object.keys(knobs).sort()).toEqual([
            "ao",
            "areas",
            "cityShadows",
            "cityground",
            "cityhaze",
            "clouds",
            "clouds3d",
            "cloudshadow",
            "damping",
            "details",
            "fartown",
            "forestdensity",
            "forestfar",
            "forestnear",
            "forestreach",
            "forests",
            "furniture",
            "graves",
            "ground",
            "groundswitch",
            "hazerim",
            "lanelines",
            "lookWeights",
            "markings",
            "nightbase",
            "orbit",
            "paintamp",
            "paintevening",
            "paintoct",
            "paintscale",
            "paintsun",
            "parktrees",
            "perf",
            "pr",
            "ring",
            "roofdetails",
            "roofs",
            "scheme",
            "signs",
            "statues",
            "streetlight",
            "tagsoft",
            "tiles",
            "timelapse",
            "treedetail",
            "treeform",
            "trees",
            "water",
            "weather",
            "windowfade",
            "windows",
            "woodsauto",
            "world",
            "zoomrun",
          ]);
        },
      ),
    );
  });

  // THE PRIVACY PROMISE, end to end: a value the link carries under any
  // other key (the place, the camera) never reaches the built report.
  it("a value under any other query key never reaches the report", () => {
    const sentinel = "Z7Q-sentinel-place";
    fc.assert(
      fc.property(
        fc.dictionary(fc.string(), fc.string(), { maxKeys: 8 }),
        (params) => {
          const query = new URLSearchParams(params);
          query.append("where", sentinel);
          const report = buildPerfReport(
            replayInput(false, createPerfRecorder(), {
              query: pickQueryKnobs(`?${query.toString()}`),
            }),
          );
          expect(report).not.toContain(sentinel);
        },
      ),
    );
  });

  // WHY THIS TEST MATTERS. The log exists so the governor can be judged
  // from a phone without the phone: replaying its frames through a fresh
  // governor (with the logged auto setting) must give exactly the logged
  // rung changes, setting, mode and average included. A report that dropped
  // or reordered a frame, or mislabelled a rung change, would replay
  // differently, and so would one that left out where the governor started
  // over. The replay reads only the frame times, so it does not
  // check the logged interval lengths (the unit tests pin those). Times are
  // whole milliseconds so the report's tenth-of-a-millisecond rounding is
  // exact.
  it("replaying the report through the governor gives its rung changes", () => {
    fc.assert(
      fc.property(fc.boolean(), segments, (auto, segs) => {
        const recorder = createPerfRecorder();
        const meter = createWoodsMeter(auto, recorder);
        let t = 0;
        for (const seg of segs) {
          if (seg.startOver) meter.startOver();
          t += seg.gap;
          meter.frame(t, seg.chained);
          for (let i = 0; i < seg.count; i++) {
            t += seg.ms;
            meter.frame(t, true);
          }
        }
        const json = reportJson(
          buildPerfReport(replayInput(auto, recorder)),
        ) as ReplayJson;
        expect(json.summary.replayable).toBe(true);
        expect(replay(json)).toEqual(json.timeline.rungChanges);
      }),
      {
        examples: [
          [true, DOWN_AND_UP],
          [true, DOWN_AND_STARTED_OVER],
          [true, STARTED_OVER_AT_AN_IGNORED_FRAME],
        ],
      },
    );
  });

  it("the report's JSON block always parses", () => {
    fc.assert(
      fc.property(
        frames,
        fc.string(),
        fc.option(fc.double(), { nil: undefined }),
        (seq, text, averageMs) => {
          const recorder = createPerfRecorder();
          for (const [atMs, chained] of seq) recorder.frame(atMs, chained);
          const report = buildPerfReport({
            nowMs: 1,
            device: {
              userAgent: text,
              devicePixelRatio: 1,
              screenCss: null,
              screenDevice: null,
              canvasCss: null,
              canvasDevice: null,
              hardwareConcurrency: null,
              deviceMemoryGb: null,
              gpuRenderer: text,
              gpuVendor: null,
              pointer: "unknown",
            },
            settings: {
              query: { woodsauto: text, treeform: null, perf: "1" },
              governorOn: false,
              governor: {},
            },
            timeline: recorder.snapshot(),
            now: {
              rung: 0,
              setting: { ...forestRung(0) },
              mode: "off",
              averageMs,
              readout: text,
              drawCost: undefined,
              inventedTrees: 0,
            },
          });
          expect(() => reportJson(report)).not.toThrow();
        },
      ),
    );
  });
});
