/**
 * OsmDemo's `?perf=1` perf log: wires the framework's `perf-recorder.ts` to
 * the woods governor's gap threshold and restricts URL query capture to the
 * three OsmDemo knobs (`woodsauto`, `treeform`, `perf`).
 *
 * PRIVATE BY CONSTRUCTION. Nothing here sees a location, a camera position,
 * a tile or a cell: `pickQueryKnobs` drops every other query key.
 *
 * @see perf-log.ts.md
 */

import {
  buildPerfReport as buildFrameworkPerfReport,
  createPerfRecorder as createFrameworkPerfRecorder,
  createRing,
  reportJson,
  sortedPercentile,
  summarizeFrames,
  type PerfLogLimits,
  type PerfRecorder,
  type PerfReportInput as FrameworkPerfReportInput,
} from "gps-plus-slam-app-framework/utils/perf-recorder";
import { WOODS_GOVERNOR } from "osm-h3/three";

export {
  createRing,
  reportJson,
  sortedPercentile as percentile,
  summarizeFrames,
  type PerfLogLimits,
  type PerfRecorder,
};

const OSMDEMO_TITLE = "OsmDemo perf log (woods governor)";
const OSMDEMO_PRIVACY_NOTE =
  "Contains no location, camera position, tile or cell ids; of the URL only the woodsauto, treeform and perf knobs.";
const OSMDEMO_FORMAT = "osmdemo-perf-log/2";

export type PerfReportInput = Omit<
  FrameworkPerfReportInput,
  "title" | "privacyNote" | "format"
> &
  Partial<Pick<FrameworkPerfReportInput, "title" | "privacyNote" | "format">>;

/** Build an OsmDemo perf report with OsmDemo's header, privacy note and format tag. */
export function buildPerfReport(input: PerfReportInput): string {
  return buildFrameworkPerfReport({
    ...input,
    title: input.title ?? OSMDEMO_TITLE,
    privacyNote: input.privacyNote ?? OSMDEMO_PRIVACY_NOTE,
    format: input.format ?? OSMDEMO_FORMAT,
  });
}

/** Create a perf recorder defaulting to the woods governor's gap threshold. */
export function createPerfRecorder(
  limits?: PerfLogLimits,
  gapMs: number = WOODS_GOVERNOR.gapMs,
): PerfRecorder {
  return createFrameworkPerfRecorder(limits, gapMs);
}

export type QueryKnobs = Readonly<
  Record<"woodsauto" | "treeform" | "perf", string | null>
>;

/**
 * The woods knobs from a query string, and nothing else: the link also
 * carries the place and the camera, which the report must never contain.
 */
export function pickQueryKnobs(search: string): QueryKnobs {
  const params = new URLSearchParams(search);
  return {
    woodsauto: params.get("woodsauto"),
    treeform: params.get("treeform"),
    perf: params.get("perf"),
  };
}
