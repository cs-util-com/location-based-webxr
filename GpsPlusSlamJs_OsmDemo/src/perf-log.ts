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
  buildPerfReport,
  createPerfRecorder as createFrameworkPerfRecorder,
  createRing,
  reportJson,
  sortedPercentile,
  summarizeFrames,
  type PerfLogLimits,
  type PerfRecorder,
  type PerfReportInput,
} from "gps-plus-slam-app-framework/utils/perf-recorder";
import { WOODS_GOVERNOR } from "osm-h3/three";

export {
  buildPerfReport,
  createRing,
  reportJson,
  sortedPercentile as percentile,
  summarizeFrames,
  type PerfLogLimits,
  type PerfRecorder,
  type PerfReportInput,
};

/** Create a perf recorder defaulting to the woods governor's gap threshold. */
export function createPerfRecorder(
  limits?: PerfLogLimits,
  gapMs: number = WOODS_GOVERNOR.gapMs,
): PerfRecorder {
  return createFrameworkPerfRecorder(limits, gapMs);
}

const KNOBS = ["woodsauto", "treeform", "perf"] as const;

export type QueryKnobs = Readonly<
  Record<(typeof KNOBS)[number], string | null>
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
