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
// The matrix lives in scripts/ci/jobs.mjs: the workflow builds the test job's
// matrix from the select job's output, so this file reads the module.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { scopeFromEnv } from '../../scripts/ci/affected.mjs';
import { CI_JOBS } from '../../scripts/ci/jobs.mjs';
import { PROJECTS } from '../../scripts/test-timing/projects.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const workflowText = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
const workflow = parse(workflowText);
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
/** @type {readonly import('../../scripts/ci/jobs.mjs').CiJob[]} */
const entries = CI_JOBS;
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

  // Why: the job module is the only copy of the matrix, so a key renamed
  // there reaches the workflow as an empty `matrix.<key>`: a report nobody
  // uploads, a lane nobody runs, and every guard here stays green.
  it('uses exactly the keys of the job module in the workflow', () => {
    const referenced = new Set([...workflowText.matchAll(/matrix\.(\w+)/g)].map((m) => m[1]));
    expect([...referenced].sort()).toEqual([...new Set(entries.flatMap(Object.keys))].sort());
  });

  it('gives every job a unique name', () => {
    const names = entries.map((e) => e.job);
    expect(new Set(names).size).toBe(names.length);
  });

  // Why: the select job builds the matrix from scripts/ci/jobs.mjs, the
  // module every guard here reads. A static matrix in the workflow would be
  // a second copy that these guards never see, so it must not come back.
  it('takes its matrix from the select job, which builds it from the job module', () => {
    expect(testJob.strategy.matrix).toBe('${{ fromJSON(needs.select.outputs.matrix) }}');
    expect([testJob.needs].flat()).toEqual(['select']);
  });

  // Why: GitHub refuses a matrix with no entry and fails the run, so an empty
  // selection skips the test job instead; the result job accepts that skip
  // only on the select job's word (scripts/ci/result.mjs).
  it('skips the test job only when the selection is empty', () => {
    expect(testJob.if).toBe("${{ needs.select.outputs.empty != 'true' }}");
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
    }
  });

  it('runs lanes of the laned packages only', () => {
    const dirs = LANED.map((p) => p.dir);
    expect(laneEntries.filter((e) => !dirs.includes(e.dir ?? '.'))).toEqual([]);
  });

  /** @param {{ scripts: string }} entry */
  const canSkipBrowser = (entry) => scriptList(entry).every((s) => GATES.includes(s));

  it.each(LANED)('runs the $dir gate without its browser stage, since the lanes run that', ({ gate }) => {
    const jobs = entries.filter((e) => scriptList(e).includes(gate));
    expect(jobs).toHaveLength(1);
    expect(jobs[0].skip_browser).toBe('1');
    expect(canSkipBrowser(jobs[0]), jobs[0].job).toBe(true);
  });

  // Why this test matters: the check below expects an empty filter result, so
  // a `canSkipBrowser` that returned true for everything would keep it green
  // even when a job mixes a non-laned gate (like the recorder's) with laned
  // gates and loses its browser run.
  it('refuses to skip browser stages on a job that runs a non-laned gate', () => {
    const recorderJob = entries.find((e) => scriptList(e).includes('test:recorder'));
    expect(recorderJob, 'the job running test:recorder').toBeDefined();
    expect(canSkipBrowser(recorderJob), recorderJob.job).toBe(false);
  });

  it('skips browser stages in no other job', () => {
    const others = entries.filter((e) => e.skip_browser && !canSkipBrowser(e));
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
    // Every need must have concluded "success", except a test job skipped
    // for an empty selection: a cancelled, timed-out or skipped job reads
    // red, not only a failed one (scripts/ci/result.mjs and its test).
    const step = resultJob.steps.find((s) => String(s.run ?? '').includes('scripts/ci/result.mjs'));
    expect(step?.run.trim()).toBe('node scripts/ci/result.mjs');
    expect(step?.env?.RESULTS).toBe('${{ toJSON(needs) }}');
  });

  // The result job checks out the one folder its script lives in and
  // installs nothing, so it adds seconds to a run, not minutes.
  it('checks out only the folder of its script and installs nothing', () => {
    const checkout = resultJob.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'));
    expect(checkout?.with?.['sparse-checkout']).toBe('scripts/ci');
    expect(checkout?.with?.['persist-credentials']).toBe(false);
    const run = resultJob.steps.map((s) => s.run ?? '').join('\n');
    expect(run).not.toMatch(/\binstall\b/);
    expect(resultJob.steps.some((s) => String(s.uses ?? '').startsWith('pnpm/'))).toBe(false);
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

  // Why this test matters: a caller and its called workflow must not share a
  // concurrency group (GitHub's reusable-workflow docs): the call would cancel
  // itself, so the full set never runs and the label reads cancelled, not red.
  // The group lives in ci.yml alone, which applies it in the label's call too.
  it('keeps the concurrency group out of the full-ci caller', () => {
    const label = parse(readFileSync(join(ROOT, '.github/workflows/ci-full-label.yml'), 'utf8'));
    expect(label).not.toHaveProperty('concurrency');
    for (const job of Object.values(label.jobs)) expect(job).not.toHaveProperty('concurrency');
  });
});

// Why: runs share about 20 concurrent job slots, so a run whose result nobody
// reads any more must end when a newer one replaces it, and a run somebody
// waits for must never be ended by one that checks less. Both follow from two
// expressions, and a wrong one shows only as a run cancelled later on. So the
// expressions are evaluated here, one row per kind of run.
describe('the concurrency group: a newer run ends only the run it replaces', () => {
  const { group, 'cancel-in-progress': cancel } = workflow.concurrency;
  const RUN_ID = 4242;
  const defaultTier = workflow.on.workflow_dispatch.inputs.tier.default;

  /**
   * Evaluates the `${{ }}` parts of a workflow value. The operators used here
   * mean the same in JavaScript; a missing property reads as empty in both
   * once every access is optional.
   * @param {string} text
   * @param {{ github: object, inputs: object }} context
   */
  const evaluate = (text, context) => {
    const format = (template, ...args) => template.replace(/\{(\d+)\}/g, (_, i) => String(args[i] ?? ''));
    const value = (expression) =>
      new Function('github', 'inputs', 'format', `return (${expression.replaceAll('.', '?.')});`)(
        context.github,
        context.inputs,
        format,
      );
    const whole = /^\$\{\{((?:(?!\}\}).)*)\}\}$/.exec(text);
    if (whole) return value(whole[1]);
    return text.replace(/\$\{\{(.*?)\}\}/g, (_, expression) => String(value(expression) ?? ''));
  };

  /** @param {{ event: string, ref: string, action?: string, label?: string, inputs?: object }} run */
  const concurrencyOf = ({ event, ref, action, label, inputs = {} }) => {
    const context = {
      github: { event_name: event, ref, run_id: RUN_ID, event: { action, label: label && { name: label } } },
      inputs,
    };
    return { group: evaluate(group, context), cancels: Boolean(evaluate(String(cancel), context)) };
  };
  /** A dispatch as GitHub starts it: an input left out has its default. */
  const dispatch = (branch, inputs = {}) =>
    concurrencyOf({ event: 'workflow_dispatch', ref: `refs/heads/${branch}`, inputs: { tier: defaultTier, ...inputs } });

  // Why: a pull request, the full-ci label and a push to main rest on these
  // exact values, so a change made for another kind of run must not move them.
  const PR = 'refs/pull/7/merge';
  it.each([
    ['a push to main', { event: 'push', ref: 'refs/heads/main' }, 'ci-push-main', true],
    ['an opened pull request', { event: 'pull_request', ref: PR, action: 'opened' }, `ci-${PR}`, false],
    ['a new commit on a pull request', { event: 'pull_request', ref: PR, action: 'synchronize' }, `ci-${PR}`, true],
    ['a reopened pull request', { event: 'pull_request', ref: PR, action: 'reopened' }, `ci-${PR}`, true],
    ['the full-ci label', { event: 'pull_request', ref: PR, action: 'labeled', label: 'full-ci' }, `ci-${PR}`, true],
    ['another label', { event: 'pull_request', ref: PR, action: 'labeled', label: 'docs' }, `ci-${PR}`, false],
  ])('keeps the group and the cancel value of %s', (_name, run, expectedGroup, cancels) => {
    expect(concurrencyOf(run)).toEqual({ group: expectedGroup, cancels });
  });

  // Why: with a group per run id, every push of a branch left the dispatched
  // run of the older state holding its job slots to the end.
  it.each(['pr', 'full'])('lets a newer dispatch of a branch cancel the older one of tier %s', (tier) => {
    const run = dispatch('topic', { tier });
    expect(run).toEqual({ group: `ci-dispatch-${tier}-refs/heads/topic`, cancels: true });
  });

  // Why: the full set checks more than the tier, so a tier run may not end it;
  // and one branch's run says nothing about another branch, main included.
  it('keeps the tiers, the branches, the pull requests and the push to main apart', () => {
    const groups = [
      dispatch('topic', { tier: 'pr' }),
      dispatch('topic', { tier: 'full' }),
      dispatch('other', { tier: 'pr' }),
      dispatch('other', { tier: 'full' }),
      dispatch('main', { tier: 'pr' }),
      dispatch('main', { tier: 'full' }),
      concurrencyOf({ event: 'push', ref: 'refs/heads/main' }),
      concurrencyOf({ event: 'pull_request', ref: PR, action: 'synchronize' }),
    ].map((run) => run.group);
    expect(new Set(groups).size).toBe(groups.length);
  });

  // Why: a dispatch without a tier runs the default one, so it replaces, and
  // is replaced by, a run that names that tier.
  it('puts a dispatch without a tier into the group of the default tier', () => {
    expect(defaultTier).toBe('full');
    expect(dispatch('topic')).toEqual(dispatch('topic', { tier: 'full' }));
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

  it('uploads the tables as an artifact, on main only', () => {
    expect(upload, 'the upload step').toBeDefined();
    expect(upload.uses).toMatch(/^actions\/upload-artifact@/);
    expect(upload.if).toContain("env.TIMING_RECORD_ON_RUNNER == '1'");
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
  it("wires each job's limit into the environment Playwright reads", () => {
    expect(testJob.env.E2E_GLOBAL_TIMEOUT_MIN).toBe('${{ matrix.e2e_limit }}');
  });

  // The minutes between the two limits (setup, upload, a blocked worker) are
  // ci.yml's to choose and are not restated here; a Playwright limit at or
  // above the job's could never end the run first.
  it('gives every browser job a limit below its job limit, and a report', () => {
    const browserJobs = entries.filter((e) => e.browsers);
    expect(browserJobs.length).toBeGreaterThanOrEqual(7);
    for (const entry of browserJobs) {
      expect(Number.isInteger(entry.e2e_limit), entry.job).toBe(true);
      expect(entry.e2e_limit, entry.job).toBeGreaterThan(0);
      expect(entry.e2e_limit, entry.job).toBeLessThan(entry.timeout);
      expect(entry.report, entry.job).toBeTruthy();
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
/**
 * Whether a dispatch line runs the full set on main and nothing else: the
 * command whole, with only the copy of its output for the summary after it.
 * @param {string} line
 */
const isMainFullDispatch = (line) =>
  line.trim().replace(/ 2>&1 \| tee "\$RUNNER_TEMP\/dispatch\.txt"$/, '') === 'gh workflow run ci.yml --ref main -f tier=full';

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
    expect(dispatches.filter(isMainFullDispatch)).toHaveLength(1);
    // One dispatch only: a second one on the same line already fails the
    // check above, but one on another line is a match of its own that the
    // filter drops, so this count is what catches it.
    expect(run.match(/gh workflow run/g)).toHaveLength(1);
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

  // Why this test matters: the dispatch line also carries the copy of its
  // output, so a check that cut it at the redirect would let arguments
  // placed after the redirect change the branch or the tier unseen.
  it.each([
    ['gh workflow run ci.yml --ref main -f tier=full 2>&1 | tee "$RUNNER_TEMP/dispatch.txt"', true],
    ['gh workflow run ci.yml --ref main -f tier=full 2>&1 --ref some-branch -f tier=pr | tee "$RUNNER_TEMP/dispatch.txt"', false],
    ['gh workflow run ci.yml --ref main -f tier=full | tee x --ref some-branch', false],
    ['gh workflow run ci.yml --ref some-branch -f tier=full 2>&1 | tee "$RUNNER_TEMP/dispatch.txt"', false],
  ])('accepts only the full set on main as the dispatch: %s', (line, ok) => {
    expect(isMainFullDispatch(line)).toBe(ok);
  });

  // Why this test matters: a change to the nightly workflow is otherwise
  // first tried at 01:30, by nobody watching. A hand start must stay a bare
  // trigger: an input could carry a branch or tier into the dispatch, and the
  // one dispatch above must remain the full set on main.
  it('can be started by hand, with no input that could change what it dispatches', () => {
    expect(Object.keys(nightly.on).sort()).toEqual(['schedule', 'workflow_dispatch']);
    expect(nightly.on.workflow_dispatch).toBeNull();
  });

  // Why this test matters: the dispatched run's actor is the Actions bot, so
  // a red nightly run notifies nobody, and the dispatch job itself only says
  // that a run was asked for. Its summary is where a reader finds the run.
  // The step waits for nothing: the full set takes about an hour, and a job
  // that waited would hold a runner slot for all of it. It runs after a
  // failed dispatch too, so the summary says that nothing was started.
  it('names the dispatched run in the summary, without waiting for it', () => {
    const steps = nightly.jobs.dispatch.steps;
    const dispatch = steps.find((s) => String(s.run ?? '').includes('gh workflow run'));
    // A pipe into tee hides gh's failure unless the shell sets pipefail,
    // which GitHub's `shell: bash` does and its default shell does not.
    expect(dispatch.shell).toBe('bash');
    expect(dispatch.run).toContain('| tee "$RUNNER_TEMP/dispatch.txt"');
    const summary = steps.at(-1);
    expect(summary).not.toBe(dispatch);
    expect(summary.if).toBe('${{ !cancelled() }}');
    expect(summary.run).toContain('"$RUNNER_TEMP/dispatch.txt"');
    expect(summary.run).toContain('actions/runs/');
    expect(summary.run).toContain('>> "$GITHUB_STEP_SUMMARY"');
    expect(summary.run).not.toMatch(/\bsleep\b|gh run (watch|view|list)/);
    // A failed dispatch is reported as one even when its output holds a run
    // URL, so the outcome is read before the URL.
    const failed = summary.run.indexOf('steps.dispatch.outcome');
    const named = summary.run.indexOf('[ -n "$url" ]');
    expect(failed).toBeGreaterThan(-1);
    expect(named).toBeGreaterThan(failed);
  });

  it("keeps the design system's measurement specs out of every run", () => {
    // DS_E2E_TIER=full adds hours of SwiftShader sweeps; they run by hand.
    expect(raw).not.toContain('DS_E2E_TIER');
  });
});

// Why: the select job decides what the test job runs. It must see the whole
// diff of every run, write where a reader looks, stay light enough not to
// count against the job slots, and hand the test job its matrix.
describe('the select job chooses what the test job runs', () => {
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
    expect(run).toContain('node scripts/ci/affected.mjs --base "$BASE" --step-summary --github-output');
  });

  /**
   * The `sh.exe` of Git for Windows, from `git --exec-path`.
   * @param {string} execPath
   * @returns {string}
   */
  const gitShPath = (execPath) =>
    posix.join(execPath.trim().replaceAll('\\', '/'), '..', '..', '..', 'usr', 'bin', 'sh.exe');

  /**
   * Runs a script under `sh -e`: the one on PATH, else the one beside Git.
   * Throws a message naming the cause when no sh starts or the script does
   * not end within the limit.
   * @param {string} script
   * @param {number} limitMs
   * @returns {string} stdout
   */
  const runSh = (script, limitMs) => {
    const run = (sh) => spawnSync(sh, ['-e', '-c', script], { encoding: 'utf8', timeout: limitMs });
    let out = run('sh');
    if (out.error?.code === 'ENOENT') {
      const git = spawnSync('git', ['--exec-path'], { encoding: 'utf8' });
      const sh = git.status === 0 ? gitShPath(git.stdout) : '';
      if (!sh || !existsSync(sh)) throw new Error('the select step needs a POSIX sh on PATH or beside Git');
      out = run(sh);
    }
    if (out.error?.code === 'ETIMEDOUT' || out.signal) {
      throw new Error(`the select step did not end within ${limitMs} ms (${out.error?.code ?? out.signal})`);
    }
    if (out.error) throw new Error(`the select step could not start sh: ${out.error.message}`);
    return out.stdout;
  };

  // Why this test matters: the fragments above pass in any order, so a
  // branch moved ahead of another (a push's previous tip before a pull
  // request's base) or dropped (the merge base of a dispatch) would leave
  // them green while the run diffs against the wrong commit and selects too
  // little. So the step's own shell runs here over one row per kind of run,
  // with `gh`, `git` and `node` as shell functions that answer from the row
  // and print what the selector is called with. It runs under `sh -e`:
  // GitHub runs it under `bash -e`, and the step uses only POSIX shell, so
  // both read it alike; `sh` also never finds WSL's bash on Windows. The
  // limit is 20 s, not 5: each `$(...)` of the step forks, which cost about
  // 200 ms on a loaded Windows machine (the table has about ten), against
  // milliseconds on Linux.
  describe('resolves the base in the documented order', { timeout: 20_000 }, () => {
    // Why: spawnSync blocks the event loop, so the vitest limit above cannot
    // end a step that hangs; the gate would stall instead of naming the test.
    it('ends a shell that blocks, with a message naming the cause', () => {
      expect(() => runSh('while :; do :; done', 300)).toThrow(/did not end within 300 ms/);
    });

    // Why: Git for Windows does not put its `sh` on PATH by default, while
    // every machine that runs this suite has git; its layout is
    // <git>/mingw64/libexec/git-core beside <git>/usr/bin/sh.exe.
    it('finds the sh beside Git from its exec path', () => {
      expect(gitShPath('C:/Program Files/Git/mingw64/libexec/git-core')).toBe('C:/Program Files/Git/usr/bin/sh.exe');
    });

    const step = steps.find((s) => String(s.run ?? '').includes('scripts/ci/affected.mjs'));
    const ZEROS = '0000000000000000000000000000000000000000';
    const STUBS = [
      'gh() { echo "gh $*" >&2; [ -n "$STUB_MERGE_BASE" ] && echo "$STUB_MERGE_BASE"; }',
      'git() {',
      '  case "$1 $2" in',
      '    "fetch --no-tags") for a; do FETCHED="$a"; done; case " $STUB_FETCHABLE " in *" $FETCHED "*) return 0;; esac; return 128;;',
      '    "rev-parse FETCH_HEAD") echo "fetched:$FETCHED";;',
      '    "rev-parse HEAD^") echo "parent";;',
      '    *) echo "unexpected git $*" >&2; return 99;;',
      '  esac',
      '}',
      'node() { echo "node $*"; }',
      '',
    ].join('\n');
    /** @typedef {{ event: string, base?: string, before?: string, mergeBase?: string, fetchable?: string }} Row */
    /**
     * One row's environment, then the step. Every row sets each variable the
     * step and the stubs read, so the rows run one after another in one
     * shell, without a subshell: a process per row, or a subshell per row,
     * cost seconds on Windows, where each fork is slow.
     * @param {string} script - the step's shell
     * @param {Row} row
     * @param {number} index
     */
    const rowShell = (script, row, index) => {
      const vars = {
        GITHUB_EVENT_NAME: row.event,
        GITHUB_REPOSITORY: 'org/repo',
        GITHUB_SHA: 'head-sha',
        BASE: row.base ?? '',
        BEFORE: row.before ?? '',
        STUB_MERGE_BASE: row.mergeBase ?? '',
        STUB_FETCHABLE: row.fetchable ?? 'pr-base input-base api-merge-base prev-tip',
      };
      const exports = Object.entries(vars).map(([k, v]) => `export ${k}='${v}'`).join('\n');
      return `echo "row ${index}"\n${exports}\nFETCHED=''\n${script}\n`;
    };
    /**
     * @param {string} script - the step's shell
     * @param {readonly Row[]} rows
     * @returns {{ base: string | undefined, gh: boolean }[]} per row
     */
    const basesFor = (script, rows) => {
      // `exec 2>&1`: the `gh` stub's note on stderr lands in its row.
      const all = `exec 2>&1\n${STUBS}${rows.map((row, i) => rowShell(script, row, i)).join('')}`;
      const parts = runSh(all, 15_000).split(/^row \d+$/m).slice(1);
      return rows.map((_row, i) => {
        const part = parts[i] ?? '';
        const base = /^node scripts\/ci\/affected\.mjs --base (\S+) --step-summary --github-output$/m.exec(part)?.[1];
        return { base, gh: part.includes('gh api') };
      });
    };
    /** @type {[string, Row, string, boolean][]} name, row, the base the selector gets, whether the API is asked */
    const TABLE = [
      ['a pull request takes its base, not the previous tip', { event: 'pull_request', base: 'pr-base', before: 'prev-tip' }, 'fetched:pr-base', false],
      ['a pull request whose base cannot be fetched passes it on as named', { event: 'pull_request', base: 'pr-base', before: 'prev-tip', fetchable: '' }, 'pr-base', false],
      ['a dispatch takes its base input', { event: 'workflow_dispatch', base: 'input-base', mergeBase: 'api-merge-base' }, 'fetched:input-base', false],
      ['a dispatch without input takes the merge base from the API', { event: 'workflow_dispatch', mergeBase: 'api-merge-base' }, 'fetched:api-merge-base', true],
      ['a dispatch the API does not answer gets a base git cannot read', { event: 'workflow_dispatch' }, 'merge-base-unavailable', true],
      ['a push takes its previous tip', { event: 'push', before: 'prev-tip' }, 'fetched:prev-tip', false],
      ['the first push of a branch takes the parent commit', { event: 'push', before: ZEROS }, 'parent', false],
    ];
    /** @param {string} script */
    const basesOf = (script) => {
      const bases = basesFor(script, TABLE.map(([, row]) => row));
      return TABLE.map(([name], i) => [name, bases[i]]);
    };
    const expected = TABLE.map(([name, , base, gh]) => [name, { base, gh }]);

    it('picks the base of each kind of run', () => {
      expect(step?.run, 'the select step').toBeDefined();
      expect(basesOf(step.run)).toEqual(expected);
    });

    // The table must tell a reordered or dropped branch apart, or the case
    // above would pass for one too. Each plant runs the one row it changes.
    /** @type {[string, (s: string) => string, number][]} the plant, and the TABLE row it changes */
    const PLANTS = [
      ['the push branch ahead of the pull request base', (s) => s.replace('if [ -z "$BASE" ] && [ -n "$BEFORE" ]', 'if [ -n "$BEFORE" ]'), 0],
      ['no merge base for a dispatch', (s) => s.replace(/if \[ -z "\$BASE" \] && \[ "\$GITHUB_EVENT_NAME" = workflow_dispatch \]; then\n[^\n]*\n\s*fi\n/, ''), 3],
      ['no previous tip for a push', (s) => s.replace(/if \[ -z "\$BASE" \] && \[ -n "\$BEFORE" \][^\n]*\n[^\n]*\n\s*fi\n/, ''), 5],
      ['no fetch of the base', (s) => s.replace(/elif git fetch[^\n]*\n[^\n]*\n/, ''), 0],
      ['no guard against the all-zero previous tip', (s) => s.replace(` && [ "$BEFORE" != ${ZEROS} ]`, ''), 6],
    ];
    // A planted step must still pick a base: one that only made the shell
    // die would differ from the table too, for the wrong reason.
    it.each(PLANTS)('tells apart a step with %s', (_name, plant, row) => {
      expect(step?.run, 'the select step').toBeDefined();
      const planted = plant(step.run);
      expect(planted).not.toBe(step.run);
      const [got] = basesFor(planted, [TABLE[row][1]]);
      expect(got.base, 'the planted step picked no base').toBeDefined();
      expect(got).not.toEqual(expected[row][1]);
    });
  });

  // Why: the scope rule (ciScope in scripts/ci/affected.mjs, unit-tested)
  // reads these values; a name wired wrong reads as empty, and an empty
  // event or label reads as a run that may narrow or one that may not, unseen.
  it('hands the scope rule the event, the action, the full-ci label, the tier and the scope input', () => {
    const step = steps.find((s) => String(s.run ?? '').includes('scripts/ci/affected.mjs'));
    expect(step?.env).toMatchObject({
      CI_EVENT: '${{ github.event_name }}',
      CI_ACTION: '${{ github.event.action }}',
      CI_FULL_CI_LABEL: "${{ contains(github.event.pull_request.labels.*.name, 'full-ci') }}",
      CI_TIER: '${{ inputs.tier }}',
      CI_SCOPE: '${{ inputs.scope }}',
    });
    // The same label test the browser tier reads, so the two never disagree.
    expect(String(testJob.env.E2E_TIER)).toContain("contains(github.event.pull_request.labels.*.name, 'full-ci')");
  });

  // Why: the selector's CLI reads the scope rule's inputs by these names; a
  // name renamed on one side only reads as empty there, and a labelled push
  // or a tier=pr dispatch would get the wrong scope with every test green.
  // The env is built from the step's own keys, each given the value its
  // expression would have in the run described.
  it('names the same variables the selector reads', () => {
    const step = steps.find((s) => String(s.run ?? '').includes('scripts/ci/affected.mjs'));
    /** @param {{ event: string, action?: string, label?: boolean, tier?: string, scope?: string }} run */
    const envFor = (run) =>
      Object.fromEntries(
        Object.entries(step?.env ?? {}).map(([key, expr]) => {
          const e = String(expr);
          if (e.includes('github.event_name')) return [key, run.event];
          if (e.includes('github.event.action')) return [key, run.action ?? ''];
          if (e.includes("'full-ci'")) return [key, String(run.label ?? false)];
          if (e.includes('inputs.tier')) return [key, run.tier ?? ''];
          if (e.includes('inputs.scope')) return [key, run.scope ?? ''];
          return [key, ''];
        })
      );
    expect(scopeFromEnv(envFor({ event: 'pull_request', action: 'synchronize' }))).toBe('affected');
    expect(scopeFromEnv(envFor({ event: 'pull_request', action: 'synchronize', label: true }))).toBe('all');
    expect(scopeFromEnv(envFor({ event: 'workflow_dispatch', tier: 'pr' }))).toBe('affected');
    expect(scopeFromEnv(envFor({ event: 'workflow_dispatch', tier: 'pr', scope: 'all' }))).toBe('all');
  });

  it('hands on its matrix, whether it is empty, and its scope', () => {
    expect(select.outputs).toEqual({
      matrix: '${{ steps.plan.outputs.matrix }}',
      empty: '${{ steps.plan.outputs.empty }}',
      scope: '${{ steps.plan.outputs.scope }}',
    });
    expect(steps.find((s) => s.id === 'plan')?.run).toContain('scripts/ci/affected.mjs');
  });

  it('lets a dispatch choose the scope, and follows the tier by default', () => {
    const input = workflow.on.workflow_dispatch.inputs.scope;
    expect(input.type).toBe('choice');
    expect(input.options).toEqual(['auto', 'affected', 'all']);
    expect(input.default).toBe('auto');
  });

  it('installs nothing and ends within minutes', () => {
    expect(select['timeout-minutes']).toBeGreaterThan(0);
    expect(select['timeout-minutes']).toBeLessThanOrEqual(5);
    expect(run).not.toMatch(/\binstall\b/);
    expect(steps.some((s) => String(s.uses ?? '').startsWith('pnpm/'))).toBe(false);
    expect(select.strategy).toBeUndefined();
  });

  // The dead-code check runs on every run and needs no selection, so it
  // starts at once instead of waiting for the select job.
  it('is needed by the test job and the result only', () => {
    const waiting = Object.entries(workflow.jobs)
      .filter(([, job]) => [job.needs ?? []].flat().includes(SELECT_JOB))
      .map(([id]) => id);
    expect(waiting.sort()).toEqual([RESULT_JOB, 'test'].sort());
  });
});
