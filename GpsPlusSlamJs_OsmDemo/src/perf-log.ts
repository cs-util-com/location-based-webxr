/**
 * OsmDemo's `?perf=1` perf log: wires the framework's `perf-recorder.ts` to
 * the woods governor's gap threshold and restricts URL query capture to the
 * page's knobs ({@link QUERY_KNOBS}). The camera's heading and tilt stay
 * out: with the place dropped they say little, but a view is not a knob. The
 * ground in use is its own section ({@link groundPerfSection}), and so is the
 * orbit's window ({@link orbitPerfSection}).
 *
 * PRIVATE BY CONSTRUCTION. Nothing here sees a location, a camera position,
 * a tile or a cell: `pickQueryKnobs` drops every other query key.
 *
 * @see perf-log.ts.md
 */

import {
  buildPerfReport as buildFrameworkPerfReport,
  createPerfRecorder as createFrameworkPerfRecorder,
  reportJson,
  type PerfLogLimits,
  type PerfRecorder,
  type PerfReportInput as FrameworkPerfReportInput,
  type PerfSection,
} from "gps-plus-slam-app-framework/utils/perf-recorder";
import type { DrawCost } from "gps-plus-slam-app-framework/utils/draw-cost";
import { WOODS_GOVERNOR } from "osm-h3/three";

import type { PixelRatioCap } from "./url-state.js";
import { mb, type HeapMemory } from "./forest-perf.js";
import type { WorkerStepTimes } from "./worker/protocol.js";

export type { PerfRecorder };

const OSMDEMO_TITLE = "OsmDemo perf log (woods governor)";
/**
 * The query keys a report keeps: those that change what is drawn, how it is
 * lit or how the camera moves, so two logs that differ in one of them are not
 * comparable. An ALLOW list: a key that names the place, the view or the time
 * of the visit never joins it. `perf-log-link-keys.test.ts` fails on a key
 * the page reads that is neither here nor in its list of left-out keys.
 */
const QUERY_KNOBS = [
  "woodsauto",
  "treeform",
  "perf",
  "forestdensity",
  "forestnear",
  "forestfar",
  "forestreach",
  "trees",
  "treedetail",
  "ground",
  "paintoct",
  "paintamp",
  "paintscale",
  "paintsun",
  "pr",
  "orbit",
  "groundswitch",
  "ao",
  "scheme",
  "forests",
  "ring",
  "hazerim",
  "world",
  "zoomrun",
  "cloudshadow",
  "cityShadows",
  "cityhaze",
  "fartown",
  "streetlight",
  "nightbase",
  "clouds",
  "clouds3d",
  "weather",
  "roofs",
  "markings",
  "water",
  "cityground",
  "details",
  "graves",
  "lanelines",
  "parktrees",
  "furniture",
  "lookWeights",
  "paintevening",
  "tagsoft",
  "windows",
  "windowfade",
  "timelapse",
  "tiles",
  "damping",
  "areas",
  "statues",
  "signs",
  "roofdetails",
] as const;

const OSMDEMO_PRIVACY_NOTE = `Contains no location, camera position, tile or cell ids; of the URL only these knobs: ${QUERY_KNOBS.join(", ")}.`;

/**
 * The JSON's shape version: 3 logs the governor's rung and its forest
 * setting (2 logged the woods' share).
 */
export const OSMDEMO_FORMAT = "osmdemo-perf-log/3";

export type PerfReportInput = Omit<
  FrameworkPerfReportInput,
  "title" | "privacyNote" | "format"
>;

/** Build an OsmDemo perf report with OsmDemo's header, privacy note and format tag. */
export function buildPerfReport(input: PerfReportInput): string {
  return buildFrameworkPerfReport({
    ...input,
    title: OSMDEMO_TITLE,
    privacyNote: OSMDEMO_PRIVACY_NOTE,
    format: OSMDEMO_FORMAT,
  });
}

/**
 * The JSON block of an OsmDemo perf log, checked to be this format: a log
 * of another version has another shape (format 2 has `share`, not `rung`),
 * and reading it as this one would give wrong numbers without an error.
 * Throws when there is no JSON block, it is broken, or its format differs.
 */
export function readPerfReportJson(report: string): unknown {
  const json = reportJson(report);
  const format =
    typeof json === "object" && json !== null && "format" in json
      ? json.format
      : undefined;
  if (format !== OSMDEMO_FORMAT) {
    throw new Error(
      `not an ${OSMDEMO_FORMAT} perf log: format ${String(format)}`,
    );
  }
  return json;
}

/** Create a perf recorder defaulting to the woods governor's gap threshold. */
export function createPerfRecorder(
  limits?: PerfLogLimits,
  gapMs: number = WOODS_GOVERNOR.gapMs,
): PerfRecorder {
  return createFrameworkPerfRecorder(limits, gapMs);
}

export type QueryKnobs = Readonly<
  Record<(typeof QUERY_KNOBS)[number], string | null>
>;

/**
 * The knobs ({@link QUERY_KNOBS}) from a query string, and nothing else:
 * the link also carries the place and the camera, which the report must
 * never contain.
 */
export function pickQueryKnobs(search: string): QueryKnobs {
  const params = new URLSearchParams(search);
  return Object.fromEntries(
    QUERY_KNOBS.map((key) => [key, params.get(key)]),
  ) as Record<(typeof QUERY_KNOBS)[number], string | null>;
}

/**
 * The hands-off orbit's marks, on the frames' clock (`performance.now()`,
 * as the intervals and bursts): a shared log spans the session, so these
 * say which intervals the turn drew.
 */
export interface OrbitMarks {
  /** The turn's length the link asked for (`orbit`). */
  readonly seconds: number;
  /** Its first frame's time; absent while it has drawn none. */
  readonly startedAtMs?: number;
  /** When its cue (`groundswitch`) ran; absent when it has not. */
  readonly cueAtMs?: number;
  /** Its last frame's time (`done`) or when the user took the camera. */
  readonly endedAtMs?: number;
  readonly end?: "done" | "stopped";
}

/** A time on the report's 0.1 ms grid. */
function tenthMs(ms: number): number {
  return Math.round(ms * 10) / 10;
}

/**
 * The report's `orbit` section: the turn's start and end and its cue's time,
 * so a reader takes exactly the turn's intervals and finds the switch frame.
 */
export function orbitPerfSection(marks: OrbitMarks): PerfSection {
  const json: Record<string, number | string> = { seconds: marks.seconds };
  if (marks.startedAtMs !== undefined) {
    json["startedAtMs"] = tenthMs(marks.startedAtMs);
  }
  if (marks.cueAtMs !== undefined) json["cueAtMs"] = tenthMs(marks.cueAtMs);
  if (marks.endedAtMs !== undefined) {
    json["endedAtMs"] = tenthMs(marks.endedAtMs);
  }
  if (marks.end !== undefined) json["end"] = marks.end;
  const head = `orbit ${marks.seconds} s`;
  const ended =
    marks.end === undefined || marks.endedAtMs === undefined
      ? undefined
      : `${marks.end} at ${tenthMs(marks.endedAtMs)} ms`;
  // A stop before the first frame (a zoom or drag before it was drawn) has
  // an end and no start; the line says so, as the JSON does.
  const turn =
    marks.startedAtMs === undefined
      ? `${head} · ${ended === undefined ? "not started" : `${ended}, before its first frame`}`
      : `${head} · started at ${tenthMs(marks.startedAtMs)} ms · ${ended ?? "still running"}`;
  return {
    lines: [
      turn,
      ...(marks.cueAtMs === undefined
        ? []
        : [`cue (groundswitch) at ${tenthMs(marks.cueAtMs)} ms`]),
    ],
    json,
  };
}

/** A JS heap as the browser reports it (`performance.memory`). */
type LoadHeap = Pick<HeapMemory, "usedBytes" | "totalBytes">;

/**
 * The load's marks, on the frames' clock (`performance.now()`, so a time is
 * also the time since the page started): when the centre cell first drew,
 * and, unless `ring=off`, when its neighbour ring settled, each with the
 * draw cost of the first frame after it. Comparing the two costs is the
 * ring's price in draws and triangles at the camera the log was taken from.
 */
export interface LoadMarks {
  /** Whether the neighbour ring is drawn this session (off with `ring=off`). */
  readonly ring: boolean;
  /** The frame that first drew the centre cell. */
  readonly centreDrawnAtMs?: number;
  /** The first frame with a building of the city in it. */
  readonly firstBuildingAtMs?: number;
  /** The first frame's cost after the centre drew. */
  readonly centreDrawCost?: DrawCost;
  /** The frame that drew the ring once every wanted cell was held or failed. */
  readonly ringSettledAtMs?: number;
  /** The first frame's cost after the ring settled. */
  readonly ringDrawCost?: DrawCost;
  /** The ring's latest cells: held of wanted, and failed. */
  readonly ringCells?: {
    readonly held: number;
    readonly wanted: number;
    readonly failed: number;
  };
  /** The worker's latest memory report (sent with `perf=1` only). */
  readonly worker?: {
    readonly heap?: LoadHeap;
    readonly indexFeatures: number;
    readonly ringFeatures: number;
    /** The last full city build's, once one ran. */
    readonly meshBuild?: {
      readonly heapBefore?: LoadHeap;
      readonly heapAfter?: LoadHeap;
      readonly largestReplyBytes: number;
    };
  };
  /** The worker's step times, sent with its memory; a section of their own. */
  readonly stepTimes?: WorkerStepTimes;
}

const costLine = (cost: DrawCost | undefined): string =>
  cost === undefined
    ? "draws -"
    : `${cost.calls} draws, ${cost.triangles.toLocaleString("en-US")} triangles`;

const heapText = (heap: LoadHeap | undefined): string =>
  heap === undefined
    ? "-"
    : `${mb(heap.usedBytes)} MB used of ${mb(heap.totalBytes)} MB`;

/**
 * The report's `load` section: the time to the centre's first draw and to
 * the ring's last cell, the draw cost after each, and the memory the page
 * and the worker can see.
 *
 * WHAT THE MEMORY LINES MISS, said in the log itself: `performance.memory`
 * is Chrome's and counts one thread's JS heap only, never GPU buffers or
 * decoded images; the worker may not offer it at all. Readings around a build
 * miss the peak inside it. The cross-thread
 * `measureUserAgentSpecificMemory` needs a cross-origin isolated page, which
 * this one is not, so it is not used. The feature counts are the proxy that
 * every browser gives.
 */
export function loadPerfSection(
  marks: LoadMarks,
  pageHeap: LoadHeap | undefined,
): PerfSection {
  const worker = marks.worker;
  return {
    lines: [
      marks.centreDrawnAtMs === undefined
        ? "centre not drawn yet"
        : `centre drawn at ${tenthMs(marks.centreDrawnAtMs)} ms · ${costLine(marks.centreDrawCost)}`,
      marks.firstBuildingAtMs === undefined
        ? "no building drawn yet"
        : `first building drawn at ${tenthMs(marks.firstBuildingAtMs)} ms`,
      ringLine(marks),
      `page JS heap ${heapText(pageHeap)} (performance.memory: this thread's JS heap only, no GPU)`,
      worker === undefined
        ? "worker memory - (not reported)"
        : `worker JS heap ${worker.heap === undefined ? "- (not offered in the worker)" : heapText(worker.heap)} · features ${worker.indexFeatures} index, ${worker.ringFeatures} ring`,
      ...(worker?.meshBuild === undefined ? [] : buildLines(worker.meshBuild)),
    ],
    json: {
      ...definedMarks(marks),
      pageHeap: pageHeap ?? null,
      worker: worker ?? null,
      memoryApi: "performance.memory",
    },
  };
}

/**
 * The report's `workerTimes` section: the last terrain load, each cell build
 * and the last ground paint, as the worker clocked them (`worker-times.ts`),
 * and the map cells it stored.
 */
export function workerTimesPerfSection(
  times: WorkerStepTimes | undefined,
): PerfSection {
  if (times === undefined) return { lines: ["not reported"], json: null };
  const { terrain, paintMs, waterMs, nearMs } = times;
  const cells = { built: times.cells.built, ms: times.cells.ms.map(tenthMs) };
  const paint = paintMs === undefined ? null : tenthMs(paintMs);
  const water = waterMs === undefined ? {} : { waterMs: tenthMs(waterMs) };
  const near = nearMs === undefined ? {} : { nearMs: tenthMs(nearMs) };
  const cellWrites = {
    ...times.cellWrites,
    ms: tenthMs(times.cellWrites.ms),
  };
  const load =
    terrain === undefined
      ? null
      : {
          ...terrain,
          waitMs: tenthMs(terrain.waitMs),
          sampleMs: tenthMs(terrain.sampleMs),
        };
  return {
    lines: [
      load === null
        ? "last terrain load: none yet"
        : `last terrain load: ${load.waitMs} ms waiting for the heights, ${load.sampleMs} ms sampling the grid (extent ${load.extentM} m, spacing ${load.spacingM} m)`,
      cellTimesLine(cells),
      paint === null
        ? "last ground paint: none yet"
        : `last ground paint: ${paint} ms`,
      cellWritesLine(cellWrites),
      "the wait holds downloads and whatever else the worker did meanwhile; the other times are the step's own",
    ],
    json: {
      terrain: load,
      cells,
      paintMs: paint,
      ...water,
      ...near,
      cellWrites,
    },
  };
}

/** The map cells' cache writes, which run after the pictures that need them. */
function cellWritesLine({
  stored,
  failed,
  ms,
}: WorkerStepTimes["cellWrites"]): string {
  if (stored + failed === 0) return "no map cell stored yet";
  const lost = failed > 0 ? `, ${failed} failed` : "";
  return `map cells stored: ${stored}${lost}, ${ms} ms in all, no picture waited for them`;
}

/** Every cell build's time, or the newest ones' when the list was cut. */
function cellTimesLine({ built, ms }: WorkerStepTimes["cells"]): string {
  if (built === 0) return "no cell built yet";
  const cut = ms.length < built ? `, the last ${ms.length}` : "";
  return `${built} ${built === 1 ? "cell" : "cells"} built${cut}: ${ms.join(", ")} ms`;
}

/** The last full build's memory, and what these figures leave out. */
function buildLines(
  build: NonNullable<NonNullable<LoadMarks["worker"]>["meshBuild"]>,
): string[] {
  const { heapBefore, heapAfter } = build;
  const heap =
    heapBefore === undefined && heapAfter === undefined
      ? "- (not offered in the worker)"
      : `${heapText(heapBefore)} before, ${heapText(heapAfter)} after`;
  return [
    `last full city build: worker JS heap ${heap} · largest mesh reply so far ${mb(build.largestReplyBytes)} MB`,
    "these miss the peak inside a build; Chrome rounds performance.memory and refreshes it rarely unless started with --enable-precise-memory-info; the reply counts its buffers only",
  ];
}

/** The ring's line: off, loading, or settled with its time and cost. */
function ringLine(marks: LoadMarks): string {
  if (!marks.ring) return "ring off";
  const cells = marks.ringCells;
  const cellText =
    cells === undefined
      ? "no cells yet"
      : `${cells.held}/${cells.wanted} cells held, ${cells.failed} failed`;
  return marks.ringSettledAtMs === undefined
    ? `ring loading · ${cellText}`
    : `ring settled at ${tenthMs(marks.ringSettledAtMs)} ms · ${cellText} · ${costLine(marks.ringDrawCost)}`;
}

/** The marks for the JSON: times on the 0.1 ms grid, absent ones left out. */
function definedMarks(marks: LoadMarks): Record<string, unknown> {
  const json: Record<string, unknown> = { ring: marks.ring };
  if (marks.centreDrawnAtMs !== undefined) {
    json["centreDrawnAtMs"] = tenthMs(marks.centreDrawnAtMs);
  }
  if (marks.firstBuildingAtMs !== undefined) {
    json["firstBuildingAtMs"] = tenthMs(marks.firstBuildingAtMs);
  }
  if (marks.centreDrawCost !== undefined) {
    json["centreDrawCost"] = marks.centreDrawCost;
  }
  if (marks.ringSettledAtMs !== undefined) {
    json["ringSettledAtMs"] = tenthMs(marks.ringSettledAtMs);
  }
  if (marks.ringDrawCost !== undefined)
    json["ringDrawCost"] = marks.ringDrawCost;
  if (marks.ringCells !== undefined) json["ringCells"] = marks.ringCells;
  return json;
}

/** The ground a report was taken with. */
export interface GroundInUse {
  /** Whether the ground is drawn: `cpu`, or `none`. */
  readonly displacement: string;
  /** How it is coloured: `plain`, `slope`, `ramp` or `painted`. */
  readonly appearance: string;
  /** The paint's settings as the uniforms hold them (used when painted). */
  readonly paint: {
    readonly octaves: number;
    readonly amplitude: number;
    readonly largeCellM: number;
    readonly sunWeight: number;
  };
  /**
   * Whether the ambient occlusion pass runs: off while the globe draws the
   * frames, else on by default and off with `ao=off` or the light dialog's box.
   */
  readonly ao: "on" | "off";
  /** The renderer's pixel ratio now, after the cap. */
  readonly pixelRatio: number;
  /** The cap that was applied and where it came from (`pr`, pointer, default). */
  readonly pixelRatioCap: PixelRatioCap;
  /**
   * Each switch of the picker or the light dialog's AO box since boot,
   * oldest first (the newest `GROUND_CHANGES_KEPT`). The timeline covers the
   * whole session while `ao` and the mode above are the state at export, so
   * these say which frames ran which ground and which AO.
   */
  readonly changes?: readonly GroundChange[];
}

/**
 * One switch of the ground or the AO: when (`performance.now()`, as the
 * frames) and the whole state after it, so a switch of one names the other.
 */
export interface GroundChange {
  readonly atMs: number;
  readonly displacement: string;
  readonly appearance: string;
  readonly ao: "on" | "off";
}

/** How many ground changes a session keeps for its log. */
export const GROUND_CHANGES_KEPT = 16;

/** Appends a ground change, dropping the oldest past `GROUND_CHANGES_KEPT`. */
export function noteGroundChange(
  changes: GroundChange[],
  change: GroundChange,
): void {
  changes.push(change);
  if (changes.length > GROUND_CHANGES_KEPT) changes.shift();
}

function changeLines(changes: readonly GroundChange[]): string[] {
  if (changes.length === 0) return [];
  return [
    "ground or ao changed during the log: frames before the last change ran another setting",
    ...changes.map(
      (c) =>
        `at ${Math.round(c.atMs)} ms: displacement ${c.displacement} · appearance ${c.appearance} · ao ${c.ao}`,
    ),
  ];
}

/**
 * The report's `ground` section: the displacement and appearance (together
 * the picker's mode), the paint's settings, whether the ambient occlusion
 * pass ran, the pixel ratio with its cap and the cap's source, and each
 * switch of the ground or the AO during the log, so a phone log says which
 * ground and how many pixels its frame times paid for.
 */
export function groundPerfSection(ground: GroundInUse): PerfSection {
  const { paint, pixelRatioCap } = ground;
  return {
    lines: [
      `displacement ${ground.displacement} · appearance ${ground.appearance}`,
      `paint octaves ${paint.octaves} · amplitude ${paint.amplitude} · largest cell ${paint.largeCellM} m · sun ${paint.sunWeight}`,
      `ao ${ground.ao}`,
      `pixel ratio ${ground.pixelRatio} · cap ${pixelRatioCap.cap} (${pixelRatioCap.source})`,
      ...changeLines(ground.changes ?? []),
    ],
    json: ground,
  };
}
