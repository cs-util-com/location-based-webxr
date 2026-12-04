// The CI test matrix (`.github/workflows/ci.yml`, job `test`) as a module, so
// the CI selector (affected.mjs) maps a change to the same jobs CI runs.
// ci.yml keeps its own static copy, and `tests/repo-config/ci-jobs.test.js`
// holds the two equal: the reasons for each limit and lane are commented
// there, in the workflow.

/**
 * @typedef {{
 *   job: string,
 *   scripts: string,
 *   dir?: string,
 *   lane?: string,
 *   skip_browser?: string,
 *   browsers?: boolean,
 *   report?: string,
 *   e2e_limit?: number,
 *   timeout: number,
 * }} CiJob
 * `scripts` is space-separated, as the workflow's run step reads it; `dir`
 * is where they run (the root when absent); `lane` is a browser lane of the
 * package in `dir`.
 */

/**
 * One browser lane of a laned package.
 *
 * @param {string} job
 * @param {string} dir
 * @param {string} lane
 * @param {number} e2eLimit
 * @param {number} timeout
 * @returns {CiJob}
 */
function laneJob(job, dir, lane, e2eLimit, timeout) {
  return {
    job,
    dir,
    scripts: 'test:e2e',
    lane,
    browsers: true,
    report: `${dir}/test-results/`,
    e2e_limit: e2eLimit,
    timeout,
  };
}

const OSM_DEMO = 'GpsPlusSlamJs_OsmDemo';
const TOUR = 'GpsPlusSlamJs_TourViewer';

/** @type {readonly CiJob[]} */
export const CI_JOBS = Object.freeze([
  {
    job: 'libraries',
    scripts: 'test:repo-config test:framework test:osm test:globe test:editor-kit test:site-worker test:osm-tiles',
    timeout: 30,
  },
  {
    job: 'design-system-and-apps',
    scripts:
      'test:design-system test:recorder test:starter test:example test:qr-demo test:landing test:physics test:wayfinding',
    browsers: true,
    report: 'GpsPlusSlamJs_*/test-results*\nGpsPlusSlamJs_DesignSystem/3d/test-results/\n',
    e2e_limit: 25,
    timeout: 75,
  },
  { job: 'osm-demo-static-unit', scripts: 'test:osm-demo', skip_browser: '1', timeout: 30 },
  laneJob('osm-demo-1', OSM_DEMO, 'osm-1', 30, 55),
  laneJob('osm-demo-2', OSM_DEMO, 'osm-2', 25, 50),
  laneJob('osm-demo-3', OSM_DEMO, 'osm-3', 25, 50),
  { job: 'tour-static-unit', scripts: 'test:tour', skip_browser: '1', timeout: 30 },
  laneJob('tour-dom-1', TOUR, 'dom-1', 25, 50),
  laneJob('tour-dom-2', TOUR, 'dom-2', 25, 50),
  laneJob('tour-webgl-1', TOUR, 'webgl-1', 45, 75),
  laneJob('tour-webgl-2', TOUR, 'webgl-2', 45, 75),
  laneJob('tour-webgl-3', TOUR, 'webgl-3', 45, 75),
  laneJob('tour-webgl-4', TOUR, 'webgl-4', 45, 75),
  laneJob('tour-webgl-5', TOUR, 'webgl-5', 45, 75),
]);
