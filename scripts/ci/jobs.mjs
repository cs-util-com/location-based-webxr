// The CI test matrix (`.github/workflows/ci.yml`, job `test`): the select job
// reads it through the selector (affected.mjs) and hands the test job every
// entry or the selection, so this module is the one copy of the matrix.
// `tests/repo-config/ci-jobs.test.js` holds it to the root cascade.
//
// e2e_limit, in minutes per Playwright process, ends a hung browser run as a
// red run that keeps its log and report: a job cancelled at its timeout keeps
// neither. A hang that prints nothing meets the stage watchdog first (20 min
// of silence), which interrupts Playwright so it still writes its report
// (JSON in every package); this limit catches the run that keeps printing.
// Each is about twice the slowest of 8 green full runs (Run step,
// 2026-11-05): Tour page tests 25 of 13.2 min, Tour 3D 45 of 20.3, the design
// system 25 of 12.8, which also fits a test timing out on all 3 attempts
// (9 min); the OsmDemo lanes are sized below. Each leaves 25 min of the job
// (30 on the Tour 3D lanes; design-system-and-apps runs several packages, and
// its own sum is below) for setup (20 of them the browser install's limit),
// earlier stages and the upload. A worker that stopped answering takes 5
// more, Playwright's wait before it force-kills one: the Tour 3D lanes have
// that room, the page and OsmDemo lanes only when setup took under about 17
// min. A green process coming near its limit reverses the value. In a job of
// several packages one hang in its fastest package fits; two can outrun it.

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
  // About 7 min (CI runs of 2026-11-04).
  {
    job: 'libraries',
    scripts: 'test:repo-config test:framework test:osm test:globe test:editor-kit test:site-worker test:osm-tiles',
    timeout: 30,
  },
  // About 22 min: the design system (about 11.5 min, nearly all of it e2e)
  // and the apps (about 10.5 min) in one job, which keeps the run at 11 jobs
  // beside the Tour Viewer's two page-test lanes. Its limit of 75 leaves room
  // for one hang: the e2e limit is per Playwright process, so a hang in its
  // fastest package costs the most. Setup 21 + the slowest run step without
  // that package 20.5 + the e2e limit 25 + a blocked worker 5 + the upload 1
  // = 72.5 min, under 75. At 50 the same hang ran into the job limit and was
  // cancelled with no Playwright report. Two hangs in one job can still
  // outrun it.
  {
    job: 'design-system-and-apps',
    scripts:
      'test:design-system test:recorder test:starter test:example test:qr-demo test:landing test:physics test:wayfinding',
    browsers: true,
    report: 'GpsPlusSlamJs_*/test-results*\nGpsPlusSlamJs_DesignSystem/3d/test-results/\n',
    e2e_limit: 25,
    timeout: 75,
  },
  // Both packages run their browser specs in lanes. Sharing the remaining
  // checks (1-2 min and 6-7 min) keeps the full run at 15 jobs. The selector
  // can still run either gate alone.
  { job: 'static-unit', scripts: 'test:osm-demo test:tour', skip_browser: '1', timeout: 30 },
  // Four OsmDemo lanes of about 10 min each on a fast runner. Nine past full
  // runs ran at 1.0 to 1.98x, four of them about 1.97x, and that 1.97x speed
  // sets the limits: lane 1 (626 s) takes about 1240 s (20.7 min), so 30 min
  // (55 min job limit) keeps room for a test timing out on all 3 attempts
  // (9 min). Lanes 2-4 (574-606 s, about 19-20 min at 1.97x) keep 25 / 50,
  // which fits at least one timed-out attempt at that speed, not all 3. At the
  // 2.3x runner spread seen on the Tour Viewer's lanes below, green runs still
  // fit (about 24 min for lane 1 and 22-23 min for lanes 2-4), though three
  // timed-out attempts no longer fit in 30.
  laneJob('osm-demo-1', OSM_DEMO, 'osm-1', 30, 55),
  laneJob('osm-demo-2', OSM_DEMO, 'osm-2', 25, 50),
  laneJob('osm-demo-3', OSM_DEMO, 'osm-3', 25, 50),
  laneJob('osm-demo-4', OSM_DEMO, 'osm-4', 25, 50),
  // The Tour Viewer's browser specs: the page tests in two lanes (one worker
  // each on CI; the whole set took about 28 min in one) and five 3D lanes
  // (four until 2026-11-19: on a slow runner one lane of about 29 min took 45
  // and met its limit; runners of one run differed up to 2.3 times in speed,
  // so each lane holds about 21 min of tests by the 2026-11-19 full run). The
  // 2026-11-04 CI runs had lane 1 at about 35 min (about 55 when its clouds
  // spec is retried) and lanes 2-4 at about 26-32 min, before a second round
  // of test cuts shortened them; the lanes are balanced from a local full run
  // since. The 3D lanes keep a 75 min limit: 60 would cancel lane 1 on its
  // first clouds retry.
  laneJob('tour-dom-1', TOUR, 'dom-1', 25, 50),
  laneJob('tour-dom-2', TOUR, 'dom-2', 25, 50),
  laneJob('tour-webgl-1', TOUR, 'webgl-1', 45, 75),
  laneJob('tour-webgl-2', TOUR, 'webgl-2', 45, 75),
  laneJob('tour-webgl-3', TOUR, 'webgl-3', 45, 75),
  laneJob('tour-webgl-4', TOUR, 'webgl-4', 45, 75),
  laneJob('tour-webgl-5', TOUR, 'webgl-5', 45, 75),
]);
