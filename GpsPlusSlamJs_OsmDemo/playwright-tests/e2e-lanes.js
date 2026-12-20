// @ts-check
import { laneSpecs } from "../../scripts/e2e/project-runs.mjs";

/**
 * The OsmDemo browser suite's CI lanes: which GitHub job runs each spec file.
 * One job ran the whole suite serially for about 27 minutes, the longest job
 * of a run; the lanes run in parallel, one job each, chosen by the `E2E_LANE`
 * environment variable as the Tour Viewer's are (`laneSpecs` in
 * `scripts/e2e/project-runs.mjs`, which refuses an unknown or empty lane).
 * The config narrows `testMatch` to the lane's files; with no lane set every
 * spec runs, as before. A repo-config test holds the table to the spec files
 * on disk, and every lane to at least one `@pr` test.
 *
 * Whole spec files, not Playwright's `--shard`: that cuts the test list into
 * equal counts even though the tests differ widely in duration.
 */

/**
 * Estimated seconds from past reports of 15 lane jobs, scaled to a fast
 * runner. The lanes total 626, 574, 606 and 574 s. OsmDemo's own runs read
 * 1.0 to 1.98x (four of nine around 1.97x), which sets the limits in
 * `scripts/ci/jobs.mjs` (30 min for lane 1 at about 20.7 min plus 9 min for
 * three timed-out attempts; 25 min for lanes 2-4 at 19-20 min). At the 2.3x
 * runner spread taken from the Tour Viewer's lanes, green runs still fit
 * (about 24 min for lane 1 and 22 to 23 min for lanes 2-4), though three
 * timed-out attempts no longer fit in 30. Rebalance using the uploaded JSON
 * reports when the durations change.
 *
 * @type {Readonly<Record<string, 1 | 2 | 3 | 4>>}
 */
export const SPECS = {
  "scene-3d.spec.js": 1, // 626
  "boot-and-shell.spec.js": 2, // 422
  "woods-perf.spec.js": 2, // 149
  "looks-programs.spec.js": 2, // 3
  "data-and-caching.spec.js": 3, // 274
  "map-and-cells.spec.js": 3, // 207
  "city-shadows.spec.js": 3, // 65
  "loading-visibility.spec.js": 3, // 60
  "layers-and-ground.spec.js": 4, // 228
  "hud-layout.spec.js": 4, // 208
  "scene-frame.spec.js": 4, // 138
};

/** The lanes, one CI job each (`.github/workflows/ci.yml`). */
export const LANES = /** @type {const} */ ([
  "osm-1",
  "osm-2",
  "osm-3",
  "osm-4",
]);

/**
 * The spec file names of one lane, in table order.
 *
 * @param {string} lane - one of `LANES`
 * @returns {string[]}
 * @throws {RangeError} on a lane `LANES` does not name
 */
export function specsOfLane(lane) {
  if (!(/** @type {readonly string[]} */ (LANES).includes(lane))) {
    throw new RangeError(
      `unknown e2e lane "${lane}"; known: ${LANES.join(", ")}`,
    );
  }
  const n = Number(lane.slice("osm-".length));
  return Object.keys(SPECS).filter((name) => SPECS[name] === n);
}

/** @param {string} s */
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The config's `testMatch` for the lane `E2E_LANE` names, or every
 * `*.spec.js` / `*.spec.mjs` file when none is set: the files the lane table
 * must name (`tests/repo-config/e2e-pr-tier.test.js`), not Playwright's
 * default, which would also run a `*.spec.ts` or `*.test.js` that no lane
 * runs in CI.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {RegExp[]}
 * @throws {RangeError} from `laneSpecs`, so a stale lane stops the run
 */
export function laneTestMatch(env) {
  const specs = laneSpecs(env, { LANES, specsOfLane });
  if (specs === null) return [/\.spec\.m?js$/];
  return specs.map((name) => new RegExp(`(^|[\\\\/])${escapeRegExp(name)}$`));
}
