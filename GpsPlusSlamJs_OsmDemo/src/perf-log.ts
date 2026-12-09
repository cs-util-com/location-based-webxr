/**
 * OsmDemo's `?perf=1` perf log: wires the framework's `perf-recorder.ts` to
 * the woods governor's gap threshold and restricts URL query capture to the
 * five OsmDemo knobs (`woodsauto`, `treeform`, `perf`, `forestdensity`,
 * `forestnear`).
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
} from "gps-plus-slam-app-framework/utils/perf-recorder";
import { WOODS_GOVERNOR } from "osm-h3/three";

export type { PerfRecorder };

const OSMDEMO_TITLE = "OsmDemo perf log (woods governor)";
const OSMDEMO_PRIVACY_NOTE =
  "Contains no location, camera position, tile or cell ids; of the URL only the woodsauto, treeform, perf, forestdensity and forestnear knobs.";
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
  Record<
    "woodsauto" | "treeform" | "perf" | "forestdensity" | "forestnear",
    string | null
  >
>;

/**
 * The woods and forest knobs from a query string, and nothing else: the link also
 * carries the place and the camera, which the report must never contain.
 */
export function pickQueryKnobs(search: string): QueryKnobs {
  const params = new URLSearchParams(search);
  return {
    woodsauto: params.get("woodsauto"),
    treeform: params.get("treeform"),
    perf: params.get("perf"),
    forestdensity: params.get("forestdensity"),
    forestnear: params.get("forestnear"),
  };
}
