/**
 * Bounded frame-time perf recorder and report builder.
 *
 * Keeps a session's timeline (chained frame intervals, burst starts with
 * their draw cost and slowest frame, quality rung changes, the governor's
 * fresh starts, and sun steps)
 * and builds a human-and-machine-readable report with a trailing JSON line.
 *
 * Pure: no DOM, no renderer, no location. Callers feed frame timestamps,
 * draw costs, device facts, and their own query knobs.
 *
 * @see perf-recorder.ts.md
 */

import { describeDrawCost, type DrawCost } from './draw-cost.js';
import type { PerfDevice } from './perf-device.js';
import { percentileOfSorted } from './percentile.js';

/** Default interval gap (ms) above which a lone interval is counted as a gap. */
const DEFAULT_PERF_GAP_MS = 250;

/** How many entries each timeline keeps before dropping the oldest. */
const PERF_LOG_LIMITS = Object.freeze({
  intervals: 3000,
  bursts: 1000,
  rungChanges: 500,
  sunSteps: 1000,
  startOvers: 100,
});

/** The rings the limits may leave out; they then get the default above. */
type OptionalRing = 'sunSteps' | 'startOvers';

/** The rings' sizes. */
export type PerfLogLimits = Readonly<
  Record<Exclude<keyof typeof PERF_LOG_LIMITS, OptionalRing>, number> &
    Partial<Record<OptionalRing, number>>
>;

/** A ring of the newest `capacity` items, with a count of those dropped. */
export interface Ring<T> {
  push(item: T): void;
  /** The kept items, oldest first (a copy). */
  items(): T[];
  dropped(): number;
}

export function createRing<T>(capacity: number): Ring<T> {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new RangeError(
      `ring capacity must be a positive integer: ${capacity}`
    );
  }
  const slots: T[] = [];
  let start = 0;
  let dropped = 0;
  return {
    push(item) {
      if (slots.length < capacity) {
        slots.push(item);
        return;
      }
      slots[start] = item;
      start = (start + 1) % capacity;
      dropped += 1;
    },
    items: () => [...slots.slice(start), ...slots.slice(0, start)],
    dropped: () => dropped,
  };
}

/** A quality setting as numbers by name (e.g. a forest rung's radius). */
type PerfSetting = Readonly<Record<string, number>>;

/**
 * One move of the quality governor's rung, the setting it moved to, and the
 * governor's state just after it.
 */
interface RungChange {
  readonly atMs: number;
  readonly from: number;
  readonly to: number;
  readonly setting: PerfSetting;
  readonly mode: string;
  readonly averageMs: number | undefined;
}

/** A burst's slowest chained interval, with the frame drawn before it. */
interface SlowestFrame {
  /** When the interval ended (ms from page start). */
  readonly atMs: number;
  readonly ms: number;
  /** The cost of the frame drawn just before, the frame it measured. */
  readonly drawCost: DrawCost | null;
}

/** One burst: its first frame and, once it has one, its slowest interval. */
interface PerfBurst {
  readonly atMs: number;
  /** What the burst's first frame drew; null until it was drawn. */
  readonly drawCost: DrawCost | null;
  readonly slowest: SlowestFrame | null;
}

/**
 * One sun step, timed. A sky readback waits for the GPU to finish everything
 * it was given before, so the caller first waits for that with a 1x1 readback
 * of its own and times the two apart: `gpuWaitMs` is the wait for the frame in
 * flight, `stepMs` is the step's own work (the sky tables, their readback, the
 * bake, the copies), and `allTables` is whether it rebuilt every sky table.
 */
interface SunStepTiming {
  /** When the step started (ms from page start). */
  readonly atMs: number;
  readonly gpuWaitMs: number;
  readonly stepMs: number;
  /** Whether the step rebuilt every sky table (a new haze visibility). */
  readonly allTables: boolean;
}

/** The recorder's content: times are ms from page start (rAF timestamps). */
export interface PerfTimeline {
  /** `[atMs, intervalMs]` of the newest chained intervals, oldest first. */
  readonly intervals: readonly (readonly [number, number])[];
  readonly droppedIntervals: number;
  /** Every chained interval since load, kept or dropped. */
  readonly intervalCount: number;
  /** The sum of every chained interval since load (for the raw mean). */
  readonly intervalSumMs: number;
  /**
   * The intervals since load the governor was kept from judging, kept or
   * dropped (`frame` with `judged` false). The intervals do not say which.
   */
  readonly unjudgedIntervals: number;
  /**
   * The intervals since load the governor leaves out, kept or dropped: one
   * longer than `gapMs` after one that was not.
   */
  readonly longGapCount: number;
  /** The governor's gap: one interval longer says nothing of the device. */
  readonly gapMs: number;
  /** The newest bursts: each starts with an unchained frame after a pause. */
  readonly bursts: readonly PerfBurst[];
  readonly droppedBursts: number;
  readonly rungChanges: readonly RungChange[];
  readonly droppedRungChanges: number;
  /**
   * Where the governor started over, oldest first: each the time of the last
   * frame before it, null before the first frame. It acts on the frame after.
   */
  readonly startOvers: readonly (number | null)[];
  readonly droppedStartOvers: number;
  /** The newest sun steps, oldest first. */
  readonly sunSteps: readonly SunStepTiming[];
  readonly droppedSunSteps: number;
}

export interface PerfRecorder {
  /**
   * One frame at `atMs`, before it is drawn; `chained` when it was requested
   * from within the frame before. `judged` (default true) is false when the
   * governor does not get this interval, as something else than what it
   * governs took part in the frame: it is recorded, and counted as unjudged.
   */
  frame(atMs: number, chained: boolean, judged?: boolean): void;
  /** What the frame just drawn cost (`renderer.info.render` after the render). */
  drawn(cost: DrawCost): void;
  rungChange(change: RungChange): void;
  /** The governor starts over at the next frame. */
  startOver(): void;
  /** One sun step, timed (`SunStepTiming`). */
  sunStep(timing: SunStepTiming): void;
  snapshot(): PerfTimeline;
}

interface OpenBurst {
  atMs: number;
  drawCost: DrawCost | null;
  slowest: SlowestFrame | null;
}

const copyBurst = (burst: OpenBurst): PerfBurst => ({
  atMs: burst.atMs,
  drawCost: burst.drawCost,
  slowest: burst.slowest,
});

export function createPerfRecorder(
  limits: PerfLogLimits = PERF_LOG_LIMITS,
  gapMs: number = DEFAULT_PERF_GAP_MS
): PerfRecorder {
  const intervals = createRing<readonly [number, number]>(limits.intervals);
  const bursts = createRing<OpenBurst>(limits.bursts);
  const rungChanges = createRing<RungChange>(limits.rungChanges);
  const sunSteps = createRing<SunStepTiming>(
    limits.sunSteps ?? PERF_LOG_LIMITS.sunSteps
  );
  const startOvers = createRing<number | null>(
    limits.startOvers ?? PERF_LOG_LIMITS.startOvers
  );
  let lastMs: number | undefined;
  let lastCost: DrawCost | null = null;
  let current: OpenBurst | undefined;
  let count = 0;
  let sum = 0;
  let unjudged = 0;
  let longGaps = 0;
  let gapBefore = false;

  const interval = (atMs: number, ms: number): void => {
    intervals.push([atMs, ms]);
    count += 1;
    sum += ms;
    // A gap is left out only when the interval before it was not one, so a
    // steady slow stretch counts once, not per frame.
    const gap = ms > gapMs;
    if (gap && !gapBefore) longGaps += 1;
    gapBefore = gap;
    if (current !== undefined && ms > (current.slowest?.ms ?? 0)) {
      current.slowest = { atMs, ms, drawCost: lastCost };
    }
  };

  return {
    frame(atMs, chained, judged = true) {
      if (!Number.isFinite(atMs)) return;
      // A frame not after the last is ignored whole, so the next interval is
      // measured from the same frame as the governor uses.
      if (lastMs !== undefined && !(atMs > lastMs)) return;
      const before = lastMs;
      lastMs = atMs;
      // Only a chained frame's interval is a frame time; an unchained one
      // follows an idle pause and starts a burst.
      if (!chained || before === undefined) {
        current = { atMs, drawCost: null, slowest: null };
        bursts.push(current);
      } else {
        interval(atMs, atMs - before);
        if (!judged) unjudged += 1;
      }
      // The cost read above was the frame before this one. Cleared, so a
      // render that throws before `drawn()` leaves no older frame's cost
      // to be read as this one's.
      lastCost = null;
    },
    drawn(cost) {
      lastCost = { calls: cost.calls, triangles: cost.triangles };
      if (current !== undefined && current.drawCost === null) {
        current.drawCost = lastCost;
      }
    },
    rungChange(change) {
      rungChanges.push({ ...change, setting: { ...change.setting } });
    },
    startOver() {
      startOvers.push(lastMs ?? null);
    },
    sunStep(timing) {
      sunSteps.push({ ...timing });
    },
    snapshot: () => ({
      intervals: intervals.items(),
      droppedIntervals: intervals.dropped(),
      intervalCount: count,
      intervalSumMs: sum,
      unjudgedIntervals: unjudged,
      longGapCount: longGaps,
      gapMs,
      bursts: bursts.items().map(copyBurst),
      droppedBursts: bursts.dropped(),
      rungChanges: rungChanges.items(),
      droppedRungChanges: rungChanges.dropped(),
      startOvers: startOvers.items(),
      droppedStartOvers: startOvers.dropped(),
      sunSteps: sunSteps.items(),
      droppedSunSteps: sunSteps.dropped(),
    }),
  };
}

/**
 * The nearest-rank `q` quantile of an ascending list, undefined if empty:
 * delegates to `percentileOfSorted`.
 */
export function sortedPercentile(
  sortedAsc: readonly number[],
  q: number
): number | undefined {
  return sortedAsc.length === 0 ? undefined : percentileOfSorted(sortedAsc, q);
}

export interface FrameSummary {
  /** Every chained interval since load. */
  readonly frames: number;
  /** The intervals still in the ring, which the percentiles read. */
  readonly retained: number;
  /**
   * The mean of every interval since load, RAW: lone gaps the governor
   * leaves out (a tab coming back) are in it, `longGaps` says how many.
   */
  readonly rawMeanMs: number | undefined;
  /**
   * Intervals since load the governor leaves out as lone gaps: longer than
   * its `gapMs`, after one that was not.
   */
  readonly longGaps: number;
  readonly p50Ms: number | undefined;
  readonly p95Ms: number | undefined;
  readonly p99Ms: number | undefined;
  /**
   * Whether the timeline is whole since load, so replaying it through the
   * governor gives its rung changes: false after any ring dropped one,
   * false when the governor was on and kept from judging an interval, which
   * the replay would judge, and false when a frame time is finer than the
   * report's 0.1 ms, since the replay reads the rounded times and could then
   * differ.
   */
  readonly replayable: boolean;
}

/** Whether the report's 0.1 ms rounding leaves a time exactly as it was. */
const onGrid = (atMs: number): boolean => Math.round(atMs * 10) / 10 === atMs;

/** Whether a ring dropped an entry, so the timeline misses its beginning. */
const droppedAny = (timeline: PerfTimeline): boolean =>
  timeline.droppedIntervals +
    timeline.droppedBursts +
    timeline.droppedRungChanges +
    timeline.droppedStartOvers >
  0;

/** The summary; `governorOn`: whether the governor judged the frames. */
export function summarizeFrames(
  timeline: PerfTimeline,
  governorOn = true
): FrameSummary {
  const sorted = timeline.intervals.map(([, ms]) => ms).sort((a, b) => a - b);
  return {
    frames: timeline.intervalCount,
    retained: sorted.length,
    rawMeanMs:
      timeline.intervalCount > 0
        ? timeline.intervalSumMs / timeline.intervalCount
        : undefined,
    longGaps: timeline.longGapCount,
    p50Ms: sortedPercentile(sorted, 0.5),
    p95Ms: sortedPercentile(sorted, 0.95),
    p99Ms: sortedPercentile(sorted, 0.99),
    replayable:
      !droppedAny(timeline) &&
      !(governorOn && timeline.unjudgedIntervals > 0) &&
      timeline.intervals.every(([atMs]) => onGrid(atMs)) &&
      timeline.bursts.every((burst) => onGrid(burst.atMs)),
  };
}

/** An app's own section of a report: human lines and its JSON. */
export interface PerfSection {
  /** One line each; a line break inside one is flattened. */
  readonly lines: readonly string[];
  readonly json: unknown;
}

export interface PerfReportInput {
  /** Report title line (first line of the report). */
  readonly title: string;
  /** Privacy statement line below the title, describing what this caller filters. */
  readonly privacyNote: string;
  /** Format identifier in the JSON block (e.g. `"osmdemo-perf-log/3"`). */
  readonly format: string;
  /** When the report is taken, ms from page start. */
  readonly nowMs: number;
  readonly device: PerfDevice;
  readonly settings: {
    readonly query: Readonly<Record<string, string | null>>;
    /** Whether the governor may thin the forests. */
    readonly governorOn: boolean;
    /** The governor's constants. */
    readonly governor: unknown;
  };
  readonly timeline: PerfTimeline;
  readonly now: {
    /** The governor's rung, 0 the full quality. */
    readonly rung: number;
    /** What the rung draws. */
    readonly setting: PerfSetting;
    readonly mode: string;
    readonly averageMs: number | undefined;
    /** The readout line as shown. */
    readonly readout: string;
    readonly drawCost: DrawCost | undefined;
    readonly inventedTrees: number;
    /** The building shadows: the tier, map renders, the last map frame. */
    readonly shadows?: {
      readonly tier: string;
      readonly renders: number;
      readonly lastMapFrameMs: number | undefined;
    };
  };
  /**
   * The app's own sections by name (OsmDemo's `forests`), printed after the
   * readout as `== name ==` and kept in the JSON under `sections`.
   */
  readonly sections?: Readonly<Record<string, PerfSection>>;
}

const JSON_HEADING = '== JSON ==';

/** A time to a tenth of a millisecond; null for an unknown or non-finite one. */
const tenth = (value: number | undefined): number | null =>
  value === undefined || !Number.isFinite(value)
    ? null
    : Math.round(value * 10) / 10;

const ms = (value: number | undefined): string =>
  value === undefined || !Number.isFinite(value) ? '-' : value.toFixed(1);

/** One line of free text: a user agent or GPU name cannot break the layout. */
const line = (text: string | null): string =>
  text === null ? '-' : text.replace(/[\r\n\t]+/g, ' ');

const size = (value: PerfDevice['screenCss']): string =>
  value === null ? '-' : `${value.width}x${value.height}`;

/** A setting in words: `nearM 250, farDensity 0.5`. */
const settingText = (setting: PerfSetting): string =>
  Object.entries(setting)
    .map(([name, value]) => `${line(name)} ${value}`)
    .join(', ');

/** A draw cost in words, `-` when unmeasured or nothing drawn. */
const costText = (cost: DrawCost | null | undefined): string =>
  describeDrawCost(cost ?? undefined) || '-';

const seconds = (atMs: number): string => `${(atMs / 1000).toFixed(1)} s`;

/** How many of the newest bursts the human section lists. */
const BURST_LINES = 10;

function burstLine(burst: PerfBurst): string {
  const start = `at ${seconds(burst.atMs)}: start ${costText(burst.drawCost)}`;
  const slow = burst.slowest;
  return slow === null
    ? `${start} · no chained frame`
    : `${start} · slowest ${ms(slow.ms)} ms at ${seconds(slow.atMs)} after ${costText(slow.drawCost)}`;
}

const burstJson = (burst: PerfBurst): unknown => ({
  atMs: tenth(burst.atMs),
  drawCost: burst.drawCost,
  slowest:
    burst.slowest === null
      ? null
      : {
          atMs: tenth(burst.slowest.atMs),
          ms: tenth(burst.slowest.ms),
          drawCost: burst.slowest.drawCost,
        },
});

/** Whether the log replays through the governor, and if not, why. */
function replayLine(input: PerfReportInput, summary: FrameSummary): string {
  const { timeline, settings } = input;
  if (summary.replayable) {
    return 'replayable yes (the timeline is whole since load)';
  }
  if (droppedAny(timeline)) {
    return 'replayable no (a ring dropped its oldest entries)';
  }
  if (settings.governorOn && timeline.unjudgedIntervals > 0) {
    return `replayable no (${timeline.unjudgedIntervals} frame times were kept from the governor, a replay would judge them)`;
  }
  return 'replayable no (frame times are finer than 0.1 ms, so a replay is within the rounding)';
}

function summaryLines(input: PerfReportInput, summary: FrameSummary): string[] {
  const { timeline, now } = input;
  return [
    '== Summary ==',
    `taken at ${ms(input.nowMs)} ms after page start`,
    `frames ${summary.frames} chained (${summary.retained} kept, ${timeline.droppedIntervals} dropped)` +
      ` · raw mean ${ms(summary.rawMeanMs)} ms (${summary.longGaps} lone gaps over ${timeline.gapMs} ms included)` +
      ` · p50 ${ms(summary.p50Ms)} ms · p95 ${ms(summary.p95Ms)} ms · p99 ${ms(summary.p99Ms)} ms`,
    `bursts ${timeline.bursts.length + timeline.droppedBursts}` +
      ` · rung changes ${timeline.rungChanges.length + timeline.droppedRungChanges}`,
    replayLine(input, summary),
    `forests rung ${now.rung} (${now.mode}) · ${settingText(now.setting)} · governor average ${ms(now.averageMs)} ms`,
    ...(now.shadows === undefined
      ? []
      : [
          `shadows ${now.shadows.tier} · maps rendered ${now.shadows.renders} · last map frame ${ms(now.shadows.lastMapFrameMs)} ms`,
        ]),
  ];
}

/** p50, p90 and max of a list of times, in words. */
function spread(times: readonly number[]): string {
  const sorted = [...times].sort((a, b) => a - b);
  return `p50 ${ms(sortedPercentile(sorted, 0.5))} · p90 ${ms(sortedPercentile(sorted, 0.9))} · max ${ms(sorted.at(-1))} ms`;
}

/**
 * The sun steps' section: how many, the GPU wait before them, and their
 * own time split by whether they rebuilt every sky table.
 */
function sunStepLines(timeline: PerfTimeline): string[] {
  const steps = timeline.sunSteps;
  const total = steps.length + timeline.droppedSunSteps;
  const all = steps.filter((s) => s.allTables);
  const sunOnly = steps.filter((s) => !s.allTables);
  return [
    '== Sun steps ==',
    `${total} sun steps (${all.length} rebuilt every sky table) · ${steps.length} kept`,
    ...(steps.length === 0
      ? []
      : [
          `GPU wait ${spread(steps.map((s) => s.gpuWaitMs))}`,
          `sun only ${spread(sunOnly.map((s) => s.stepMs))}`,
          `every table ${spread(all.map((s) => s.stepMs))}`,
        ]),
  ];
}

function deviceLines(device: PerfDevice): string[] {
  return [
    '== Device ==',
    `user agent ${line(device.userAgent)}`,
    `dpr ${device.devicePixelRatio}` +
      ` · screen ${size(device.screenCss)} CSS (${size(device.screenDevice)} device)` +
      ` · canvas ${size(device.canvasCss)} CSS (${size(device.canvasDevice)} device)`,
    `cores ${device.hardwareConcurrency ?? '-'}` +
      ` · memory ${device.deviceMemoryGb === null ? '-' : `${device.deviceMemoryGb} GB`}` +
      ` · pointer ${device.pointer}`,
    `gpu ${line(device.gpuRenderer)} · vendor ${line(device.gpuVendor)}`,
  ];
}

/** The knobs as `name=value`; a value is free text, so it is one line. */
const queryText = (query: Readonly<Record<string, string | null>>): string =>
  Object.entries(query)
    .map(
      ([knob, value]) => `${knob}=${value === null ? '(unset)' : line(value)}`
    )
    .join(' ');

/**
 * The report: a few human lines per section (summary, readout, the app's
 * own sections, the newest bursts, sun steps, device, settings), then the whole of it, timeline
 * included, as one JSON line after `== JSON ==`, the last section, so
 * `reportJson` can always find it.
 */
export function buildPerfReport(input: PerfReportInput): string {
  const { device, settings, timeline, now } = input;
  const summary = summarizeFrames(timeline, settings.governorOn);
  const cost = costText(now.drawCost);
  const json = {
    format: input.format,
    nowMs: tenth(input.nowMs),
    summary: {
      frames: summary.frames,
      retained: summary.retained,
      rawMeanMs: tenth(summary.rawMeanMs),
      longGaps: summary.longGaps,
      p50Ms: tenth(summary.p50Ms),
      p95Ms: tenth(summary.p95Ms),
      p99Ms: tenth(summary.p99Ms),
      replayable: summary.replayable,
    },
    now: {
      rung: now.rung,
      setting: now.setting,
      mode: now.mode,
      averageMs: tenth(now.averageMs),
      readout: now.readout,
      drawCost: now.drawCost ?? null,
      inventedTrees: now.inventedTrees,
      shadows:
        now.shadows === undefined
          ? null
          : {
              tier: now.shadows.tier,
              renders: now.shadows.renders,
              lastMapFrameMs: tenth(now.shadows.lastMapFrameMs),
            },
    },
    sections: Object.fromEntries(
      Object.entries(input.sections ?? {}).map(([name, section]) => [
        name,
        section.json,
      ])
    ),
    device,
    settings,
    timeline: {
      intervals: timeline.intervals.map(([atMs, interval]) => [
        tenth(atMs),
        tenth(interval),
      ]),
      droppedIntervals: timeline.droppedIntervals,
      unjudgedIntervals: timeline.unjudgedIntervals,
      bursts: timeline.bursts.map(burstJson),
      droppedBursts: timeline.droppedBursts,
      rungChanges: timeline.rungChanges.map((change) => ({
        atMs: tenth(change.atMs),
        from: change.from,
        to: change.to,
        setting: change.setting,
        mode: change.mode,
        averageMs: tenth(change.averageMs),
      })),
      droppedRungChanges: timeline.droppedRungChanges,
      startOvers: timeline.startOvers.map((atMs) => tenth(atMs ?? undefined)),
      droppedStartOvers: timeline.droppedStartOvers,
      sunSteps: timeline.sunSteps.map((s) => [
        tenth(s.atMs),
        tenth(s.gpuWaitMs),
        tenth(s.stepMs),
        s.allTables ? 1 : 0,
      ]),
      droppedSunSteps: timeline.droppedSunSteps,
    },
  };
  return [
    input.title,
    input.privacyNote,
    '',
    ...summaryLines(input, summary),
    '',
    '== Readout ==',
    line(now.readout),
    `${cost === '-' ? 'draw cost -' : cost} · ${now.inventedTrees.toLocaleString('en-US')} invented trees`,
    '',
    ...Object.entries(input.sections ?? {}).flatMap(([name, section]) => [
      `== ${line(name)} ==`,
      ...section.lines.map(line),
      '',
    ]),
    '== Bursts ==',
    `the newest ${Math.min(BURST_LINES, timeline.bursts.length)} of ${timeline.bursts.length + timeline.droppedBursts}; the JSON has every kept one`,
    ...timeline.bursts.slice(-BURST_LINES).map(burstLine),
    '',
    ...sunStepLines(timeline),
    '',
    ...deviceLines(device),
    '',
    '== Settings ==',
    `query ${queryText(settings.query)}`,
    `governor ${settings.governorOn ? 'on' : 'off'} · constants ${JSON.stringify(settings.governor)}`,
    '',
    JSON_HEADING,
    JSON.stringify(json),
    '',
  ].join('\n');
}

/**
 * The JSON block of a report; throws when there is none or it is broken.
 * CRLF line ends read as LF. It checks no format version: a reader that
 * relies on the shape checks `format` itself first (OsmDemo's
 * `readPerfReportJson`).
 */
export function reportJson(report: string): unknown {
  const text = report.replace(/\r\n/g, '\n');
  const marker = `\n${JSON_HEADING}\n`;
  const at = text.lastIndexOf(marker);
  if (at < 0) throw new Error('not a perf log: no JSON block');
  const rest = text.slice(at + marker.length);
  const end = rest.indexOf('\n');
  return JSON.parse(end < 0 ? rest : rest.slice(0, end)) as unknown;
}
