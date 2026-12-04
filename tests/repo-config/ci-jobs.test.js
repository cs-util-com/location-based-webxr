// Repo-meta test: the CI workflow's job layout (.github/workflows/ci.yml).
//
// Why this test matters: one serial CI job took 3.4-4.1 h, and a red stage
// hid every package after it. So CI no longer runs the root cascade (`pnpm test`) in one serial job; it runs the
// same package gates in parallel jobs, and the Tour Viewer's and OsmDemo's
// browser specs in lanes chosen by `E2E_LANE`. A split like that fails silently in three ways,
// each of which leaves CI green while checking less:
// - a root cascade stage (a package gate) that no job runs, or that two run;
// - a lane that no job runs, or a job naming a lane its plan does not have
//   (the runner refuses that one, but only on CI);
// - a job without a time limit, which sits under GitHub's 6 h hard limit and
//   is cancelled with no report at all.
// A `.github/**` change is checked locally only by this file, so CI itself
// is the rest of the test; the first runs after a layout change are watched.

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { CI_JOBS } from '../../scripts/ci/jobs.mjs';
import { PROJECTS } from '../../scripts/test-timing/projects.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const workflow = parse(readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8'));
/** @param {string} file - repo-relative */
const load = (file) => import(pathToFileURL(join(ROOT, file)).href);
/**
 * The packages whose browser specs run in lanes: the folder, the root script
 * of its gate (run without the browser stage), and the plan naming its lanes.
 */
const LANED = [
  {
    dir: 'GpsPlusSlamJs_TourViewer',
    gate: 'test:tour',
    plan: await load('GpsPlusSlamJs_TourViewer/playwright-tests/e2e-plan.js'),
  },
  {
    dir: 'GpsPlusSlamJs_OsmDemo',
    gate: 'test:osm-demo',
    plan: await load('GpsPlusSlamJs_OsmDemo/playwright-tests/e2e-lanes.js'),
  },
];
const GATES = LANED.map((p) => p.gate);
const testJob = workflow.jobs.test;
const RESULT_JOB = 'ci-result';
const SELECT_JOB = 'select';
const resultJob = workflow.jobs[RESULT_JOB];
/** @type {{ job: string, dir?: string, scripts: string, lane?: string, skip_browser?: string, browsers?: boolean, report?: string, timeout: number }[]} */
const entries = testJob.strategy.matrix.include;
const rootStages = PROJECTS.find((p) => p.dir === '.').stages.map((s) => s.name);

/** @param {string} dir @returns {Record<string, string>} */
const scriptsOf = (dir) =>
  JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8')).scripts ?? {};

/** @param {{ scripts: string }} entry */
const scriptList = (entry) => entry.scripts.trim().split(/\s+/);

describe('the CI jobs run every root cascade stage exactly once', () => {
  it('runs each root package gate in exactly one job, and nothing at the root besides', () => {
    const atRoot = entries.filter((e) => (e.dir ?? '.') === '.').flatMap(scriptList);
    const expected = rootStages.filter((name) => name !== 'check:deadcode');
    expect([...atRoot].sort()).toEqual([...expected].sort());
  });

  it('runs the dead-code stage in the dedicated deadcode job', () => {
    expect(rootStages).toContain('check:deadcode');
    const runs = workflow.jobs.deadcode.steps.map((s) => s.run ?? '').join('\n');
    expect(runs).toContain('pnpm run check:deadcode');
  });

  it('names only scripts that exist where the job runs them', () => {
    for (const entry of entries) {
      const scripts = scriptsOf(entry.dir ?? '.');
      for (const name of scriptList(entry)) {
        expect(Object.hasOwn(scripts, name), `${entry.job}: ${entry.dir ?? '.'} has no "${name}"`).toBe(true);
      }
    }
  });

  it('gives every job a unique name', () => {
    const names = entries.map((e) => e.job);
    expect(new Set(names).size).toBe(names.length);
  });

  // Why: the CI selector (scripts/ci/affected.mjs) maps a change to these
  // entries through scripts/ci/jobs.mjs, so a matrix edit that skips the
  // module would have the selector print, and later run, a layout CI no
  // longer has.
  it('matches the job module the selector reads, entry for entry', () => {
    expect(entries).toEqual(CI_JOBS);
  });
});

describe('a laned package runs its static checks and unit tests once, and its browser specs in lanes', () => {
  const laneEntries = entries.filter((e) => e.lane !== undefined);

  it.each(LANED)('runs every lane of $dir in exactly one job, as its own e2e stage', ({ dir, plan }) => {
    const own = laneEntries.filter((e) => e.dir === dir);
    expect(own.map((e) => e.lane).sort()).toEqual([...plan.LANES].sort());
    for (const entry of own) {
      expect(entry.scripts, entry.job).toBe('test:e2e');
      expect(entry.browsers, entry.job).toBe(true);
      expect(entry.report, entry.job).toBe(`${dir}/test-results/`);
    }
  });

  it('runs lanes of the laned packages only', () => {
    const dirs = LANED.map((p) => p.dir);
    expect(laneEntries.filter((e) => !dirs.includes(e.dir ?? '.'))).toEqual([]);
  });

  it.each(LANED)('runs the $dir gate without its browser stage, since the lanes run that', ({ gate }) => {
    const jobs = entries.filter((e) => scriptList(e).includes(gate));
    expect(jobs).toHaveLength(1);
    expect(jobs[0].skip_browser).toBe('1');
    expect(scriptList(jobs[0])).toEqual([gate]);
  });

  it('skips browser stages in no other job', () => {
    const others = entries.filter((e) => e.skip_browser && !scriptList(e).some((s) => GATES.includes(s)));
    expect(others).toEqual([]);
  });

  it('wires the matrix lane and skip switch into the job environment', () => {
    expect(testJob.env.E2E_LANE).toBe('${{ matrix.lane }}');
    expect(testJob.env.GATE_SKIP_BROWSER_STAGES).toBe('${{ matrix.skip_browser }}');
  });
});

// Why these matter: the jobs run their scripts in one shell step that
// collects the exit codes, so that step alone decides whether a job is red;
// and with eleven jobs a branch rule cannot name each one, so a single
// result job is what a rule or a reader checks.
describe('a red script makes its job red, and one result job says whether all passed', () => {
  const runStep = testJob.steps.find((s) => String(s.name).startsWith('Run ${{ matrix.scripts }}'));

  it('runs every script, remembers a failure, and exits with it', () => {
    expect(runStep, 'the run step').toBeDefined();
    expect(runStep.run).toContain('|| rc=1');
    expect(runStep.run.trim().split('\n').at(-1).trim()).toBe('exit $rc');
  });

  it('never lets the run step pass on a failure or skip it', () => {
    expect(runStep).not.toHaveProperty('continue-on-error');
    expect(runStep).not.toHaveProperty('if');
    expect(testJob).not.toHaveProperty('continue-on-error');
  });

  // The result job runs after a failed or timed-out job (`!cancelled()` asks
  // whether the RUN was cancelled, not a job), so those still read red. In a
  // cancelled run it never takes a runner and reads cancelled: with
  // `always()` it ran there, saw cancelled needs and left a red `CI result`
  // on a pull request whose full-ci run had superseded the tier run, and it
  // kept that cancelled run waiting for a runner in the concurrency group
  // while the full run sat pending.
  it('has a result job that waits for every other job, runs unless the run was cancelled, and is red unless all succeeded', () => {
    expect(resultJob, RESULT_JOB).toBeDefined();
    expect(resultJob.name).toBe('CI result');
    const others = Object.keys(workflow.jobs).filter((id) => id !== RESULT_JOB);
    expect([...resultJob.needs].sort()).toEqual(others.sort());
    expect(resultJob.if).toBe('${{ !cancelled() }}');
    expect(resultJob['timeout-minutes']).toBeGreaterThan(0);
    const run = resultJob.steps.map((s) => s.run ?? '').join('\n');
    // Every need must have concluded "success": a cancelled, timed-out or
    // skipped job reads red, not only a failed one.
    expect(run).toContain('all(.value.result == "success")');
    expect(resultJob.steps.map((s) => s.env?.RESULTS)).toContain('${{ toJSON(needs) }}');
  });
});

describe('the workflow stays inside the free plan and never hangs', () => {
  // The result job is not counted: it starts only when the others are done,
  // so it never takes one of the shared concurrent job slots beside them.
  // 14 since OsmDemo's lanes (11 before), 15 since the Tour Viewer's fifth
  // 3D lane: one run leaves 5 of the 20 slots, so a second run beside it
  // starts 5 jobs and queues 10 until the first run's short jobs end. More
  // jobs per run trade queue time for wall clock.
  // The selector job is not counted either: it installs nothing and ends in
  // well under a minute, while the others are still installing, so it holds
  // a slot only at the start (its own test below keeps it that light).
  it('has between 8 and 15 jobs per run (20 concurrent jobs are shared by the organisation)', () => {
    const count = entries.length + Object.keys(workflow.jobs).filter((id) => ![RESULT_JOB, SELECT_JOB].includes(id)).length - 1;
    expect(count).toBeGreaterThanOrEqual(8);
    expect(count).toBeLessThanOrEqual(15);
  });

  it('gives every job a time limit well under the 6 h hard limit', () => {
    expect(workflow.jobs.deadcode['timeout-minutes']).toBeGreaterThan(0);
    expect(testJob['timeout-minutes']).toBe('${{ matrix.timeout }}');
    for (const entry of entries) {
      expect(Number.isInteger(entry.timeout), entry.job).toBe(true);
      expect(entry.timeout, entry.job).toBeGreaterThan(0);
      expect(entry.timeout, entry.job).toBeLessThanOrEqual(90);
    }
  });

  it('lets every job finish when another fails (one red no longer hides the rest)', () => {
    expect(testJob.strategy['fail-fast']).toBe(false);
  });

  // Pushes to main share one group, and a newer push cancels the older run,
  // running or pending: on main the tier compares against nothing, so the
  // newer run tests everything the older one would, and a red main is
  // bisected with one dispatch run instead. A dispatch (the nightly full set
  // included) groups by its run id, so it is never cancelled. GitHub keeps
  // only ONE pending run per group, so no other event may share a group.
  // A pull request groups by its ref under a fixed prefix, NOT
  // `github.workflow`: in the full-ci label's call of this workflow that would
  // name the calling workflow, a group of its own. Sharing the group is the
  // point: the full set contains everything the tier run checks, so the label
  // run cancels the pull request's still-running tier run, which would
  // otherwise hold about 14 of the account's 20 concurrent jobs for nothing. The
  // tier run's jobs and its `CI result` then show as cancelled on the pull
  // request, which is accepted.
  it('groups a pull request by its ref, every push to main in one group, and every other run by its run id', () => {
    expect(workflow.concurrency.group).toBe(
      "ci-${{ github.event_name == 'pull_request' && github.ref || github.event_name == 'push' && github.ref == 'refs/heads/main' && 'push-main' || github.run_id }}"
    );
    expect(workflow.concurrency.group).not.toContain('github.workflow');
  });

  // GitHub does not guarantee the order of runs in one group, and the newer
  // run cancels the older. The label is set seconds after the pull request is
  // opened, so the `opened` run may queue after the full-ci run: its payload
  // was taken before the label existed, so it would run only the tier and
  // cancel the full set. An `opened` run therefore never cancels a running
  // one (there is nothing older for it to supersede); it waits instead, and
  // then runs the whole tier after the full run, a rare waste of job slots.
  // Every other pull request event, the full-ci label's included, cancels the
  // older run, a push to main cancels the older push run, and no other event
  // cancels anything.
  //
  // A label event carries `github.event.label`; any label other than full-ci
  // never cancels, even if GitHub placed the called workflow in the group
  // before it evaluated the caller job's `if`. The check reads the label's
  // presence rather than the event's action, so this file still names no
  // label event (see the label test below).
  it('lets the full-ci run, later pushes and a newer push to main cancel the older run, but never the opened run or another label', () => {
    expect(workflow.concurrency['cancel-in-progress']).toBe(
      "${{ github.event_name == 'push' && github.ref == 'refs/heads/main' || github.event_name == 'pull_request' && github.event.action != 'opened' && (!github.event.label || github.event.label.name == 'full-ci') }}"
    );
  });

  // A caller and its called workflow must not share a concurrency group
  // (GitHub's reusable-workflow docs): the call would cancel itself. The group
  // lives in ci.yml alone, which applies it in the label's call too.
  it('keeps the concurrency group out of the full-ci caller', () => {
    const label = parse(readFileSync(join(ROOT, '.github/workflows/ci-full-label.yml'), 'utf8'));
    expect(label).not.toHaveProperty('concurrency');
    for (const job of Object.values(label.jobs)) expect(job).not.toHaveProperty('concurrency');
  });
});

// Why: a run on main is the only run that may produce timing numbers, and no
// run may write them back: a commit from CI onto main is what the gitignored
// tables exist to avoid.
describe('the timing tables of a run on main are an artifact, never a commit', () => {
  const upload = testJob.steps.find((s) => s.name === 'Upload the timing tables');

  it('asks for recording on main only', () => {
    expect(testJob.env.TIMING_RECORD_ON_RUNNER).toBe(
      "${{ github.ref == 'refs/heads/main' && '1' || '' }}",
    );
  });

  it('uploads the tables of the root and of every package, per job', () => {
    expect(upload, 'the upload step').toBeDefined();
    expect(upload.if).toContain("env.TIMING_RECORD_ON_RUNNER == '1'");
    expect(upload.with.name).toBe('test-timings-${{ matrix.job }}');
    expect(upload.with.path).toContain('docs/test-timings.md');
    expect(upload.with.path).toContain('GpsPlusSlamJs_*/docs/test-timings.md');
    // A job whose stages all ran as a tier records nothing: not a failure.
    expect(upload.with['if-no-files-found']).toBe('ignore');
  });

  it('gives the workflow no way to write to the repository', () => {
    const text = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    expect(text).not.toMatch(/git\s+push/);
    expect(workflow.permissions).toEqual({ contents: 'read' });
  });
});

// Why: a job cancelled at its time limit keeps no log, so a hung browser run
// used to leave nothing that says which test hung. Playwright's own limit ends
// the run earlier, as a normal red: the log stays and the report step runs.
describe('a hung browser run ends before its job does', () => {
  /**
   * What the job needs besides the Playwright run: setup up to SETUP_MIN, the
   * stages before the browser one up to 1.3 on OsmDemo, the upload about 1.
   * That leaves about 2 min spare, so a browser install at its limit still
   * ends with a report. A blocked worker (see BLOCKED_WORKER_MIN) in the same
   * run does not: the two together need setup under about 17 min.
   */
  const OUTSIDE_PLAYWRIGHT_MIN = 25;
  /** The browser install at its step limit, and about a minute for the rest. */
  const SETUP_MIN = 21;
  const UPLOAD_MIN = 1;
  /**
   * Playwright waits this long for a worker that no longer answers before it
   * force-kills it and ends the run (PWTEST_CHILD_PROCESS_TIMEOUT, default).
   */
  const BLOCKED_WORKER_MIN = 5;
  /**
   * Jobs that run several browser packages one after the other. The limit is
   * per Playwright process, so a hang in the fastest package costs the most:
   * every other package still runs its normal length, and that one takes the
   * limit in place of its own. Run step, 15 full runs of 2026-11-05/06: slowest
   * 20.9 min; the Starter or the QR demo, whole gates, about 0.4 min.
   */
  const MANY_BROWSER_PACKAGES = {
    'design-system-and-apps': { slowestRunMin: 20.9, fastestPackageMin: 0.4 },
  };

  it("wires each job's limit into the environment Playwright reads", () => {
    expect(testJob.env.E2E_GLOBAL_TIMEOUT_MIN).toBe('${{ matrix.e2e_limit }}');
  });

  it('gives every browser job a limit that leaves time for setup and upload, and a report', () => {
    const browserJobs = entries.filter((e) => e.browsers);
    expect(browserJobs.length).toBeGreaterThanOrEqual(7);
    for (const entry of browserJobs) {
      expect(Number.isInteger(entry.e2e_limit), entry.job).toBe(true);
      expect(entry.e2e_limit, entry.job).toBeGreaterThan(0);
      expect(entry.e2e_limit, entry.job).toBeLessThanOrEqual(
        entry.timeout - OUTSIDE_PLAYWRIGHT_MIN,
      );
      expect(entry.report, entry.job).toBeTruthy();
    }
  });

  // Why: `e2e_limit` alone cannot say whether one hang leaves a report in a job
  // of many packages. At a job limit of 50 the sum is 72.5 min, so the hang was
  // cancelled with no report; at 75 a green run step above about 23.4 min
  // reverses this. Two hung packages in one job still outrun it, which is
  // accepted: the first report is the one that names the problem.
  it('leaves room for one hang in the fastest package of a job with several', () => {
    const many = entries.filter((e) => e.browsers && scriptList(e).length > 1);
    expect(many.map((e) => e.job).sort()).toEqual(Object.keys(MANY_BROWSER_PACKAGES).sort());
    for (const entry of many) {
      const { slowestRunMin, fastestPackageMin } = MANY_BROWSER_PACKAGES[entry.job];
      const budget =
        SETUP_MIN + (slowestRunMin - fastestPackageMin) + entry.e2e_limit + BLOCKED_WORKER_MIN + UPLOAD_MIN;
      expect(budget, entry.job).toBeLessThanOrEqual(entry.timeout);
    }
  });

  // Why: the job's limit is the slowest way to find a hung installer, and it
  // cancels the job with no log (one install sat for 75 min). The browser
  // install is mostly apt: 20 s on a good mirror, but over 15 min on a slow one
  // (at most 15.8 min in about 500 green runs). The limit sits above that to
  // keep the slow green runs; a green one above 20 reverses it. It does not
  // save a stall: about 2 runs in 500 stalled in `apt update` (one sat for
  // 74.7 min), and such a run stays a rerun. It is not cut and retried: a slow
  // fetch is not a stall, and killing apt can leave dpkg interrupted.
  it('stops a hung install at a step limit, well before the job limit', () => {
    const installs = testJob.steps.filter((s) => /\binstall\b/.test(String(s.run ?? '')));
    expect(installs.map((s) => [s.name, s['timeout-minutes']])).toEqual([
      ['Install dependencies', 15],
      ['Install Playwright browsers', 20],
    ]);
  });

  // Why: an unreachable apt mirror fails the browser install in seconds
  // ("Connection failed", exit 100) before any test ran, and one day put about
  // a dozen jobs red that a rerun turned green. Such an attempt has ended by
  // itself, so trying again kills nothing (the loop never cuts a slow one, for
  // the reason above; the step limit still bounds them all): up to 3
  // attempts after a growing pause, each failure named in the log, red only
  // after the last. Plain shell, no action.
  it('tries the browser install again after a failed attempt, three times at most', () => {
    const install = testJob.steps.find((s) => s.name === 'Install Playwright browsers');
    const run = String(install.run);
    expect(install.uses).toBeUndefined();
    expect(run).toContain('for attempt in 1 2 3; do');
    expect(run).toContain('pnpm exec playwright install --with-deps chromium && exit 0');
    expect(run).toMatch(/sleep "\$pause"/);
    expect(run).toMatch(/::error::/);
    expect(run).not.toMatch(/\btimeout\b|\bkill\b/);
  });

  // Why: a run keeps a report only where its config writes one, and the design
  // system's wrote a list to the log alone.
  it('has the design system write the JSON report the job uploads', () => {
    const config = readFileSync(join(ROOT, 'GpsPlusSlamJs_DesignSystem/3d/playwright.config.mjs'), 'utf8');
    expect(config).toContain('["json", { outputFile: "../test-results/results.json" }]');
  });

  it("uploads the design system's own results, which sit a level deeper", () => {
    const job = entries.find((e) => e.job === 'design-system-and-apps');
    expect(job.report).toContain('GpsPlusSlamJs_DesignSystem/3d/test-results/');
    expect(job.report).toContain('GpsPlusSlamJs_*/test-results*');
  });

  it('gives no limit to a job that starts no browser', () => {
    expect(entries.filter((e) => !e.browsers && e.e2e_limit !== undefined)).toEqual([]);
  });

  it('uploads the report after a red run', () => {
    const report = testJob.steps.find((s) => s.name === 'Upload Playwright report');
    expect(report.if).toContain('!cancelled()');
  });
});

// Why: the per-PR tier runs the `@pr` tests only, so the full set is safe
// only while something still runs it. Each trigger below is one of those
// somethings, and each fails silently when it goes: CI stays green while
// testing less. The tier itself is chosen by E2E_TIER (scripts/e2e/tier.mjs).
describe('the browser tier: the tagged tests per pull request, the full set on schedule and on demand', () => {
  const tierExpr = String(testJob.env.E2E_TIER);
  const raw = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  const nightly = parse(readFileSync(join(ROOT, '.github/workflows/nightly-full.yml'), 'utf8'));

  it('runs on every push to a pull request, and the full set on one labelled full-ci', () => {
    expect(workflow.on.pull_request.types).toEqual(['opened', 'synchronize', 'reopened']);
    expect(tierExpr).toContain("contains(github.event.pull_request.labels.*.name, 'full-ci') && 'full'");
  });

  it('runs a dispatch at its tier input, the full set by default', () => {
    const input = workflow.on.workflow_dispatch.inputs.tier;
    expect(input.default).toBe('full');
    expect([...input.options].sort()).toEqual(['full', 'pr']);
    expect(tierExpr).toContain("github.event_name == 'workflow_dispatch' && inputs.tier");
  });

  it('runs the tier on a push to main too: the full-ci label runs the full set before a merge', () => {
    expect(tierExpr).not.toContain("'push'");
    expect(tierExpr.trim().endsWith("|| 'pr' }}")).toBe(true);
  });

  // Why: a branch without a pull request runs its browser checks by dispatch,
  // and that run is only worth its jobs when it selects what the pull request
  // would: without a base the tier silently drops the changed specs.
  it("gives the tier the pull request's base, or a dispatch's, and fetches that commit", () => {
    expect(testJob.env.E2E_TIER_BASE).toBe(
      '${{ github.event.pull_request.base.sha || inputs.base }}',
    );
    const input = workflow.on.workflow_dispatch.inputs.base;
    expect(input.type).toBe('string');
    expect(input.required).toBeFalsy();
    expect(input.default).toBe('');
    const fetch = testJob.steps.find((s) => String(s.run ?? '').includes('git fetch'));
    expect(fetch?.run).toContain('"$base"');
    expect(fetch?.if).toContain("env.E2E_TIER_BASE != ''");
    // Every dispatch, the full set included: the guard on added lines
    // (internal-references.test.js) needs the base whatever the tier.
    expect(fetch?.if).toContain("|| github.event_name == 'workflow_dispatch' }}");
  });

  it("defaults a dispatch's base to the merge base with main, read from the API", () => {
    // The checkout is shallow, so git itself cannot answer this here.
    const fetch = testJob.steps.find((s) => String(s.run ?? '').includes('git fetch'));
    expect(fetch?.run).toContain('compare/main...$GITHUB_SHA');
    expect(fetch?.run).toContain('.merge_base_commit.sha');
    expect(fetch?.env?.GH_TOKEN).toBe('${{ github.token }}');
    // A commit, whatever the input named: the tier diffs against one.
    expect(fetch?.run).toContain('git rev-parse FETCH_HEAD');
    expect(fetch?.run).toContain('$GITHUB_ENV');
  });

  // A label added to a pull request must start no CI job unless it is
  // full-ci: a skipped job is a check of the same name on the same commit,
  // and a skipped "Dead code" would sit over the red one before it. So this
  // workflow does not listen to labels at all; ci-full-label.yml does, and
  // calls it for full-ci only.
  it('starts no job on any other label, and runs the whole workflow on full-ci', () => {
    const label = parse(readFileSync(join(ROOT, '.github/workflows/ci-full-label.yml'), 'utf8'));
    expect(label.on.pull_request.types).toEqual(['labeled']);
    expect(Object.keys(label.jobs)).toHaveLength(1);
    const call = Object.values(label.jobs)[0];
    expect(call.if).toBe("${{ github.event.label.name == 'full-ci' }}");
    expect(call.uses).toBe('./.github/workflows/ci.yml');
    expect(workflow.on).toHaveProperty('workflow_call');
    expect(raw).not.toContain('labeled');
  });

  // Why this test matters: `main` deploys to production on every merge, so
  // the nightly full set must test `main`. A run on another branch (an old
  // plain rNNN branch, say) stays green while `main` is never tested in full,
  // and a regression that only the full set shows reaches production unseen.
  it('dispatches the full set nightly on main, the state that deploys', () => {
    expect(nightly.on.schedule).toHaveLength(1);
    expect(nightly.permissions.actions).toBe('write');
    expect(nightly.jobs.dispatch['timeout-minutes']).toBeGreaterThan(0);
    const run = nightly.jobs.dispatch.steps.map((s) => s.run ?? '').join('\n');
    const dispatches = run.match(/gh workflow run [^\n]*/g) ?? [];
    expect(dispatches).toEqual(['gh workflow run ci.yml --ref main -f tier=full']);
    // The job has no checkout, so `gh` needs the token and the repo from the
    // step's env; without them the dispatch fails and the night runs nothing.
    const step = nightly.jobs.dispatch.steps.find((s) =>
      String(s.run ?? '').includes('gh workflow run'),
    );
    expect(step?.env?.GH_TOKEN).toBe('${{ github.token }}');
    expect(step?.env?.GH_REPO).toBe('${{ github.repository }}');
    // No branch is picked from the remote's list: main is the only target.
    expect(run).not.toContain('ls-remote');
  });

  it("keeps the design system's measurement specs out of every run", () => {
    // DS_E2E_TIER=full adds hours of SwiftShader sweeps; they run by hand.
    expect(raw).not.toContain('DS_E2E_TIER');
  });
});

// Why: the selector job prints what a change-based selection would run, as
// the evidence for turning that selection on. It must see the whole diff of
// every run, write where a reader looks, stay light enough not to count
// against the job slots, and change no other job: every job still runs.
describe('the selector job prints what a change would run, and runs nothing else', () => {
  const select = workflow.jobs[SELECT_JOB];
  const steps = select?.steps ?? [];
  const run = steps.map((s) => s.run ?? '').join('\n');

  // A diff shorter than the change selects too little, the unsafe side: the
  // base is the one the tier step uses (a pull request's base, a dispatch's
  // input, else a dispatch's merge base with main), then a push's previous
  // tip, and the parent commit only when none of those exists.
  it('checks out the head and its parent, and diffs against the base the tier uses', () => {
    const checkout = steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'));
    expect(checkout?.with?.['fetch-depth']).toBe(2);
    expect(checkout?.with?.['persist-credentials']).toBe(false);
    const step = steps.find((s) => String(s.run ?? '').includes('scripts/ci/affected.mjs'));
    expect(step?.env?.BASE).toBe('${{ github.event.pull_request.base.sha || inputs.base }}');
    expect(step?.env?.BASE).toBe(workflow.jobs.test.env.E2E_TIER_BASE);
    expect(step?.env?.BEFORE).toBe('${{ github.event.before }}');
    expect(step?.env?.GH_TOKEN).toBe('${{ github.token }}');
    // A dispatch whose merge base the API does not answer gets a base git
    // cannot read, which prints the whole set, not the parent's short diff.
    expect(run).toContain(
      'gh api "repos/$GITHUB_REPOSITORY/compare/main...$GITHUB_SHA" --jq .merge_base_commit.sha) || BASE="merge-base-unavailable"'
    );
    expect(run).toContain('0000000000000000000000000000000000000000');
    expect(run).toContain('git fetch --no-tags --depth=1 origin "$BASE"');
    expect(run).toContain('BASE=$(git rev-parse FETCH_HEAD)');
    expect(run).toContain('BASE=$(git rev-parse HEAD^)');
    expect(run).toContain('node scripts/ci/affected.mjs --base "$BASE" --step-summary');
  });

  it('installs nothing and ends within minutes', () => {
    expect(select['timeout-minutes']).toBeGreaterThan(0);
    expect(select['timeout-minutes']).toBeLessThanOrEqual(5);
    expect(run).not.toMatch(/\binstall\b/);
    expect(steps.some((s) => String(s.uses ?? '').startsWith('pnpm/'))).toBe(false);
    expect(select.strategy).toBeUndefined();
  });

  it('is needed by no job but the result, so every job still runs', () => {
    for (const [id, job] of Object.entries(workflow.jobs)) {
      if (id === RESULT_JOB) continue;
      expect([job.needs ?? []].flat(), id).not.toContain(SELECT_JOB);
    }
  });
});
