// Why this test matters: CI is to run only the packages a change can reach,
// so a selection that is too narrow lets a red package through on a green
// run. Each case pins one kind of change against the real workspace, the real
// root cascade and the real CI matrix, so a new package, a new dependency or
// a moved stage shows up here as a changed selection, not as a silent gap.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { PROJECTS } from '../test-timing/projects.mjs';
import { workspacePackages } from '../test-changed/workspace-tree.mjs';
import { CI_JOBS } from './jobs.mjs';
import {
  affected,
  affectedSince,
  changedPathsArgs,
  ciForcesWholeSet,
  ciMatrix,
  ciScope,
  describeAffected,
  githubOutput,
  packageStages,
  parseChangedPaths,
  scopeFromEnv,
  stepSummary,
} from './affected.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const packages = workspacePackages(ROOT);
const stageOf = packageStages(PROJECTS, packages);

/** @param {string[]} changed */
const run = (changed) => affected({ changed, packages, stageOf, jobs: CI_JOBS });

/** @param {ReturnType<typeof affected>} result @returns {Record<string, string[]>} */
const jobMap = (result) => Object.fromEntries(result.jobs.map((j) => [j.job, j.scripts]));

const ALL_JOB_NAMES = ['deadcode', ...CI_JOBS.map((e) => e.job)];
const TOUR_LANES = ['tour-dom-1', 'tour-dom-2', 'tour-webgl-1', 'tour-webgl-2', 'tour-webgl-3', 'tour-webgl-4', 'tour-webgl-5'];
const OSM_DEMO_LANES = ['osm-demo-1', 'osm-demo-2', 'osm-demo-3', 'osm-demo-4'];

describe('affected: one case per kind of change', () => {
  // Why the tour viewer: its unit tests read the recorder's source by path
  // (recorder-walk-folders.test.ts), so a recorder-only change can red them
  // without any manifest edge between the two. Only its unit-test stage: no
  // browser spec of it reads the recorder, so its lanes carry no signal.
  it('a recorder-only change runs the recorder stage, the tour viewer stage that reads its source, and the two checks', () => {
    const result = run(['GpsPlusSlamJs_RecorderApp/src/app.ts']);
    expect(result.mode).toBe('packages');
    expect(result.packages).toEqual(['GpsPlusSlamJs_RecorderApp']);
    expect(result.readers).toEqual(['GpsPlusSlamJs_TourViewer']);
    expect(jobMap(result)).toEqual({
      deadcode: ['check:deadcode'],
      libraries: ['test:repo-config'],
      'design-system-and-apps': ['test:recorder'],
      'static-unit': ['test:tour'],
    });
  });

  // Why: the tour viewer's unit tests read the physics demo's sample
  // recording fixture by path, so a change to that fixture can red them.
  it('a physics demo change runs the tour viewer stage that reads its fixture, not its lanes', () => {
    const result = run(['GpsPlusSlamJs_PhysicsDemo/playwright-tests/fixtures/sample-recording.zip']);
    expect(result.readers).toEqual(['GpsPlusSlamJs_TourViewer']);
    expect(jobMap(result)['static-unit']).toEqual(['test:tour']);
    for (const lane of TOUR_LANES) expect(jobMap(result)[lane], lane).toBeUndefined();
  });

  // Why: a reader the closure already holds runs whole (its lanes too), so
  // naming it as a reader would print a narrower reason than the one that
  // selected it.
  it('names no reader when the change reaches the reader anyway', () => {
    const result = run(['GpsPlusSlamJs_RecorderApp/src/app.ts', 'GpsPlusSlamJs_TourViewer/src/app.ts']);
    expect(result.readers).toEqual([]);
    expect(result.packages).toContain('GpsPlusSlamJs_TourViewer');
  });

  it('a framework change runs every package that depends on it, the design system that serves it and the start page that takes its error reports', () => {
    const result = run(['GpsPlusSlamJs_AppFramework/src/index.ts']);
    expect(result.packages).toEqual([
      'GpsPlusSlamJs_AnchorStarter',
      'GpsPlusSlamJs_AppFramework',
      'GpsPlusSlamJs_DesignSystem',
      'GpsPlusSlamJs_Globe',
      'GpsPlusSlamJs_Landing',
      'GpsPlusSlamJs_MinimalExample',
      'GpsPlusSlamJs_OsmDemo',
      'GpsPlusSlamJs_PhysicsDemo',
      'GpsPlusSlamJs_QrTrackingDemo',
      'GpsPlusSlamJs_RecorderApp',
      'GpsPlusSlamJs_TourViewer',
      'GpsPlusSlamJs_WayfindingHudDemo',
    ]);
    const jobs = jobMap(result);
    expect(jobs.libraries).toEqual(['test:repo-config', 'test:framework', 'test:globe']);
    expect(jobs['design-system-and-apps']).toEqual([
      'test:design-system',
      'test:recorder',
      'test:starter',
      'test:example',
      'test:qr-demo',
      'test:landing',
      'test:physics',
      'test:wayfinding',
    ]);
    // Both gates must survive selection when both packages depend on the change.
    expect(jobs['static-unit']).toEqual(['test:osm-demo', 'test:tour']);
    for (const lane of [...TOUR_LANES, ...OSM_DEMO_LANES]) {
      expect(jobs[lane], lane).toBeDefined();
    }
  });

  it('an Osm change runs its dependents, their lanes, and the design system that serves the Osm source', () => {
    const result = run(['GpsPlusSlamJs_Osm/src/model/way.ts']);
    expect(result.packages).toEqual([
      'GpsPlusSlamJs_DesignSystem',
      'GpsPlusSlamJs_Osm',
      'GpsPlusSlamJs_OsmDemo',
      'GpsPlusSlamJs_OsmTiles',
      'GpsPlusSlamJs_RecorderApp',
      'GpsPlusSlamJs_TourViewer',
    ]);
    const jobs = jobMap(result);
    expect(jobs.libraries).toEqual(['test:repo-config', 'test:osm', 'test:osm-tiles']);
    expect(jobs['design-system-and-apps']).toEqual(['test:design-system', 'test:recorder']);
    expect(Object.keys(jobs)).toEqual(expect.arrayContaining([...TOUR_LANES, ...OSM_DEMO_LANES]));
  });

  // Why the recorder: its browser test of a scan's whole way opens the Tour
  // Viewer's splat page, so whatever runs the Tour Viewer runs it too.
  it('an EditorKit change runs the Tour Viewer, whose editor e2e is the kit\'s only browser check, and the recorder', () => {
    const result = run(['GpsPlusSlamJs_EditorKit/src/panel.ts']);
    expect(result.packages).toEqual(['GpsPlusSlamJs_EditorKit', 'GpsPlusSlamJs_RecorderApp', 'GpsPlusSlamJs_TourViewer']);
    const jobs = jobMap(result);
    expect(jobs.libraries).toEqual(['test:repo-config', 'test:editor-kit']);
    expect(jobs['design-system-and-apps']).toEqual(['test:recorder']);
    expect(Object.keys(jobs).sort()).toEqual(['deadcode', 'libraries', 'static-unit', 'design-system-and-apps', ...TOUR_LANES].sort());
  });

  it('a Globe change runs the Tour Viewer and the map demo that depend on it and the design system that serves it', () => {
    const result = run(['GpsPlusSlamJs_Globe/src/globe-surface.ts']);
    expect(result.packages).toEqual(['GpsPlusSlamJs_DesignSystem', 'GpsPlusSlamJs_Globe', 'GpsPlusSlamJs_OsmDemo', 'GpsPlusSlamJs_RecorderApp', 'GpsPlusSlamJs_TourViewer']);
    expect(jobMap(result)['design-system-and-apps']).toEqual(['test:design-system', 'test:recorder']);
  });

  it('doc-only markdown runs its package stage, whose format check reads it, and no dependent or lane', () => {
    const result = run(['GpsPlusSlamJs_TourViewer/README.md', 'GpsPlusSlamJs_AppFramework/src/core/thing.ts.md']);
    expect(result.packages).toEqual([]);
    expect(result.docsOnly).toEqual(['GpsPlusSlamJs_AppFramework', 'GpsPlusSlamJs_TourViewer']);
    expect(jobMap(result)).toEqual({
      deadcode: ['check:deadcode'],
      libraries: ['test:repo-config', 'test:framework'],
      'static-unit': ['test:tour'],
    });
  });

  it('a narrowed root file runs only the checks that always run', () => {
    const result = run(['tests/repo-config/agent-rules.test.js', 'README.md']);
    expect(result.mode).toBe('packages');
    expect(result.rootFiles).toEqual(['README.md', 'tests/repo-config/agent-rules.test.js']);
    expect(jobMap(result)).toEqual({ deadcode: ['check:deadcode'], libraries: ['test:repo-config'] });
  });

  it('the lockfile forces the whole set', () => {
    const result = run(['GpsPlusSlamJs_RecorderApp/src/app.ts', 'pnpm-lock.yaml']);
    expect(result.mode).toBe('all');
    expect(result.reason).toBe('pnpm-lock.yaml');
    expect(result.jobs.map((j) => j.job)).toEqual(ALL_JOB_NAMES);
  });

  // Locally `.github/**` is narrowed, which is right for a local gate; on CI
  // a workflow change changes the run itself, so it runs everything.
  it('a workflow change forces the whole set on CI, though the local gate narrows it', () => {
    expect(ciForcesWholeSet('.github/workflows/ci.yml')).toBe(true);
    const result = run(['.github/workflows/ci.yml']);
    expect(result.mode).toBe('all');
    expect(result.reason).toBe('.github/workflows/ci.yml');
  });

  it('a path under scripts/ forces the whole set, markdown included', () => {
    for (const p of ['scripts/e2e/tier.mjs', 'scripts/test-changed/select.mjs.md']) {
      const result = run([p]);
      expect(result.mode, p).toBe('all');
      expect(result.reason, p).toBe(p);
    }
  });

  it('an unknown root path forces the whole set and names the first path that did', () => {
    const result = run(['GpsPlusSlamJs_RecorderApp/src/app.ts', 'some-new-root-file.txt', 'pnpm-lock.yaml']);
    expect(result.mode).toBe('all');
    expect(result.reason).toBe('some-new-root-file.txt');
  });

  // The reason is the first path in the diff that forced the whole set,
  // whether the local rule or the CI overlay forced it.
  it('names the first forcing path, local rule or CI overlay alike', () => {
    // The local rule narrows a workflow, so only the overlay forces it.
    expect(run(['.github/workflows/ci.yml', 'pnpm-lock.yaml']).reason).toBe('.github/workflows/ci.yml');
    expect(run(['pnpm-lock.yaml', '.github/workflows/ci.yml']).reason).toBe('pnpm-lock.yaml');
  });

  it('an empty diff runs only the checks that always run', () => {
    const result = run([]);
    expect(result.mode).toBe('packages');
    expect(result.packages).toEqual([]);
    expect(jobMap(result)).toEqual({ deadcode: ['check:deadcode'], libraries: ['test:repo-config'] });
  });

  it('a .github file outside the workflows keeps the local narrowing', () => {
    const result = run(['.github/claude-review-guidelines.md']);
    expect(result.mode).toBe('packages');
    expect(result.rootFiles).toEqual(['.github/claude-review-guidelines.md']);
  });
});

describe('the git diff the CLI reads', () => {
  // A rename lists only its new path unless renames are off, so a file moved
  // out of a package would not select that package. `-z` keeps a path with
  // non-ASCII characters unquoted, so it still names its package; the base
  // comes after --end-of-options, so it is never read as an option.
  it('lists both sides of a rename, verbatim, with the base never read as an option', () => {
    expect(changedPathsArgs('abc123')).toEqual(['diff', '--name-only', '-z', '--no-renames', '--end-of-options', 'abc123', 'HEAD', '--']);
    expect(changedPathsArgs('m^1', 'm')).toEqual(['diff', '--name-only', '-z', '--no-renames', '--end-of-options', 'm^1', 'm', '--']);
  });

  it('splits the NUL-separated paths as they are, dropping only the empty record', () => {
    expect(parseChangedPaths('GpsPlusSlamJs_RecorderApp/src/caf\u00e9.ts\0notes.ts.md \0')).toEqual([
      'GpsPlusSlamJs_RecorderApp/src/caf\u00e9.ts',
      'notes.ts.md ',
    ]);
    expect(parseChangedPaths('')).toEqual([]);
  });

  // A base the runner cannot read (not fetched, or not a commit) would turn
  // the run red; it is unknown what changed, so the whole set runs.
  it('runs the whole set when the diff cannot be read', () => {
    const result = affectedSince({
      base: 'abc123',
      readChanged: () => {
        throw new Error('fatal: bad revision');
      },
      packages,
      stageOf,
      jobs: CI_JOBS,
    });
    expect(result.mode).toBe('all');
    expect(result.reason).toBe('the diff against abc123 (unreadable)');
    expect(result.jobs.map((j) => j.job)).toEqual(ALL_JOB_NAMES);
  });

  // Why this test matters: the whole set is built where a path forces it and
  // where the diff cannot be read. A field one of them drops or fills
  // differently gives the step summary's JSON two shapes for one answer,
  // and a reader comparing runs would count them as different selections.
  it('answers the same whole set, reason aside, whether a path forced it or the diff was unreadable', () => {
    const unreadable = affectedSince({
      base: 'abc123',
      readChanged: () => {
        throw new Error('fatal: bad revision');
      },
      packages,
      stageOf,
      jobs: CI_JOBS,
    });
    const forced = run(['pnpm-lock.yaml']);
    expect({ ...unreadable, reason: null }).toStrictEqual({ ...forced, reason: null });
  });

  it('selects from the diff it reads', () => {
    const result = affectedSince({ base: 'abc123', readChanged: () => ['GpsPlusSlamJs_RecorderApp/src/app.ts'], packages, stageOf, jobs: CI_JOBS });
    expect(result).toEqual(run(['GpsPlusSlamJs_RecorderApp/src/app.ts']));
  });
});

describe('what the run prints', () => {
  it('names what changed and what would run, in one line', () => {
    const line = describeAffected(run(['GpsPlusSlamJs_EditorKit/src/panel.ts']), 'abc123');
    expect(line).toBe(
      'ci-affected: vs abc123 - changed GpsPlusSlamJs_EditorKit; with dependents and served packages GpsPlusSlamJs_EditorKit, GpsPlusSlamJs_RecorderApp, GpsPlusSlamJs_TourViewer => would run 11 of 15 jobs: deadcode, libraries (test:repo-config, test:editor-kit), design-system-and-apps (test:recorder), static-unit (test:tour), tour-dom-1, tour-dom-2, tour-webgl-1, tour-webgl-2, tour-webgl-3, tour-webgl-4, tour-webgl-5'
    );
  });

  // Why: a reader runs a stage no changed package explains; the line says why.
  it('names the packages whose unit tests read a changed one', () => {
    const line = describeAffected(run(['GpsPlusSlamJs_RecorderApp/src/app.ts']), 'abc123');
    expect(line).toBe(
      'ci-affected: vs abc123 - changed GpsPlusSlamJs_RecorderApp; with dependents and served packages GpsPlusSlamJs_RecorderApp; unit tests that read them in GpsPlusSlamJs_TourViewer => would run 4 of 15 jobs: deadcode, libraries (test:repo-config), design-system-and-apps (test:recorder), static-unit (test:tour)'
    );
  });

  it('names the first path that forced the whole set', () => {
    const line = describeAffected(run(['pnpm-lock.yaml']), 'abc123');
    expect(line).toBe('ci-affected: vs abc123 - pnpm-lock.yaml forces the whole set => would run 15 of 15 jobs');
  });

  it('says so when no package changed', () => {
    const line = describeAffected(run(['README.md']), 'abc123');
    expect(line).toBe(
      'ci-affected: vs abc123 - root files (1): README.md => would run 2 of 15 jobs: deadcode, libraries (test:repo-config)'
    );
  });

  it('writes the scope, the line and the JSON to the step summary', () => {
    const result = run(['GpsPlusSlamJs_RecorderApp/src/app.ts']);
    const md = stepSummary(result, 'abc123', 'affected');
    expect(md.split('\n')[0]).toBe('### CI selector: scope affected, the run tests the selection below');
    expect(stepSummary(result, 'abc123', 'all').split('\n')[0]).toBe(
      '### CI selector: scope all, the run tests every job; the selection below is printed only'
    );
    expect(md).toContain(describeAffected(result, 'abc123'));
    const json = md.split('```json\n')[1].split('\n```')[0];
    expect(JSON.parse(json)).toEqual({ base: 'abc123', ...result });
  });
});

// Why this test matters: the scope decides whether a run tests only the
// selection or every job. Each event below is a promise: a merge needs the
// full-ci run, which must test everything; the nightly run and a push to
// main must test everything; only the per-push runs of a pull request and a
// branch's pr-tier dispatch may narrow. A wrong answer on any of the
// whole-set events lets a red package reach main on a green run.
describe('ciScope: which runs test only the selection', () => {
  /** @param {Partial<Parameters<typeof ciScope>[0]>} over */
  const scope = (over) => ciScope({ event: '', action: '', fullCiLabel: false, tier: '', scope: '', ...over });

  it('narrows the per-push runs of a pull request', () => {
    expect(scope({ event: 'pull_request', action: 'opened' })).toBe('affected');
    expect(scope({ event: 'pull_request', action: 'synchronize' })).toBe('affected');
  });

  it('tests everything on a pull request labelled full-ci, the label run and every later push', () => {
    expect(scope({ event: 'pull_request', action: 'labeled', fullCiLabel: true })).toBe('all');
    expect(scope({ event: 'pull_request', action: 'synchronize', fullCiLabel: true })).toBe('all');
    expect(scope({ event: 'pull_request', action: 'opened', fullCiLabel: true })).toBe('all');
  });

  it('tests everything on any other pull request action', () => {
    expect(scope({ event: 'pull_request', action: 'reopened' })).toBe('all');
    expect(scope({ event: 'pull_request', action: '' })).toBe('all');
  });

  // A newer push to main cancels the older push's run, and a push run diffs
  // against the previous tip only: a narrowed run of push B would leave out
  // what push A changed, so A's packages would never be tested on main.
  it('tests everything on a push, whatever else it carries', () => {
    expect(scope({ event: 'push' })).toBe('all');
    expect(scope({ event: 'push', tier: 'pr', action: 'synchronize' })).toBe('all');
  });

  it('narrows a dispatch of the pr tier and tests everything on the full tier, the nightly run included', () => {
    expect(scope({ event: 'workflow_dispatch', tier: 'pr' })).toBe('affected');
    expect(scope({ event: 'workflow_dispatch', tier: 'full' })).toBe('all');
    expect(scope({ event: 'workflow_dispatch', tier: '' })).toBe('all');
  });

  it("follows a dispatch's explicit scope input, and derives it from the tier on auto", () => {
    expect(scope({ event: 'workflow_dispatch', tier: 'pr', scope: 'all' })).toBe('all');
    expect(scope({ event: 'workflow_dispatch', tier: 'full', scope: 'affected' })).toBe('affected');
    expect(scope({ event: 'workflow_dispatch', tier: 'pr', scope: 'auto' })).toBe('affected');
    expect(scope({ event: 'workflow_dispatch', tier: 'full', scope: 'auto' })).toBe('all');
  });

  it('tests everything on an event it does not know', () => {
    expect(scope({ event: 'schedule' })).toBe('all');
    expect(scope({ event: 'merge_group', action: 'synchronize' })).toBe('all');
  });

  it('refuses a scope input it does not know, rather than guess', () => {
    expect(() => scope({ event: 'workflow_dispatch', tier: 'pr', scope: 'some' })).toThrow(/scope/);
  });
});

// Why this test matters: the matrix is what the test job runs. An entry it
// drops is a package CI no longer tests; a script it keeps that the
// selection left out costs a runner; a limit, lane or report it loses
// changes how a job ends. So the narrowed entries are the matrix entries
// themselves, with only the script list cut.
describe('ciMatrix: the test job runs the selection, or every entry', () => {
  /** @param {{ include: import('./jobs.mjs').CiJob[] }} matrix */
  const byJob = (matrix) => Object.fromEntries(matrix.include.map((e) => [e.job, e]));
  const full = Object.fromEntries(CI_JOBS.map((e) => [e.job, e]));

  it('runs every matrix entry, unchanged, on scope all', () => {
    expect(ciMatrix(run(['GpsPlusSlamJs_RecorderApp/src/app.ts']), 'all', CI_JOBS)).toEqual({ include: [...CI_JOBS] });
  });

  it('runs the selected entries with the selected scripts on scope affected, every other field kept', () => {
    const matrix = ciMatrix(run(['GpsPlusSlamJs_QrTrackingDemo/src/app.ts']), 'affected', CI_JOBS);
    expect(matrix.include.map((e) => e.job)).toEqual(['libraries', 'design-system-and-apps']);
    expect(byJob(matrix).libraries).toEqual({ ...full.libraries, scripts: 'test:repo-config' });
    expect(byJob(matrix)['design-system-and-apps']).toEqual({ ...full['design-system-and-apps'], scripts: 'test:qr-demo' });
  });

  // A shared job must preserve its skip switch while dropping the unrelated gate.
  it('runs only the OsmDemo gate in the shared job for an OsmDemo change', () => {
    const matrix = ciMatrix(run(['GpsPlusSlamJs_OsmDemo/src/main.ts']), 'affected', CI_JOBS);
    expect(byJob(matrix)['static-unit']).toEqual({ ...full['static-unit'], scripts: 'test:osm-demo' });
  });

  // An editor change needs the whole browser lane and only the tour gate.
  it('keeps a laned entry whole', () => {
    const matrix = ciMatrix(run(['GpsPlusSlamJs_EditorKit/src/panel.ts']), 'affected', CI_JOBS);
    expect(byJob(matrix)['tour-webgl-1']).toEqual(full['tour-webgl-1']);
    expect(byJob(matrix)['static-unit']).toEqual({ ...full['static-unit'], scripts: 'test:tour' });
  });

  it('runs every entry when the selection is the whole set', () => {
    expect(ciMatrix(run(['pnpm-lock.yaml']), 'affected', CI_JOBS)).toEqual({ include: [...CI_JOBS] });
  });

  // `deadcode` is a job of its own beside the matrix and runs on every run.
  it('never puts the dead-code job into the matrix, and can be empty', () => {
    const onlyDeadcode = { ...run([]), jobs: [{ job: 'deadcode', scripts: ['check:deadcode'] }] };
    expect(ciMatrix(onlyDeadcode, 'affected', CI_JOBS)).toEqual({ include: [] });
  });

  it('refuses a scope it does not know', () => {
    // @ts-expect-error: the wrong value is the point
    expect(() => ciMatrix(run([]), 'some', CI_JOBS)).toThrow(/scope/);
  });
});

// Why this test matters: the select job hands these lines to the test job
// through GITHUB_OUTPUT. A value split over two lines is cut at the first,
// so the matrix must be one line of JSON; and `empty` is what lets the result
// job accept a test job that was skipped, so it must say true only for a
// matrix with no entry.
describe('githubOutput: what the select job hands on', () => {
  it('writes the scope, the matrix as one JSON line, and whether it is empty', () => {
    const matrix = ciMatrix(run(['pnpm-lock.yaml']), 'all', CI_JOBS);
    const lines = githubOutput('all', matrix).split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe('scope=all');
    expect(JSON.parse(lines[1].replace(/^matrix=/, ''))).toEqual(matrix);
    expect(lines[2]).toBe('empty=false');
    expect(lines[3]).toBe('');
  });

  it('says empty for a matrix with no entry', () => {
    expect(githubOutput('affected', { include: [] })).toBe('scope=affected\nmatrix={"include":[]}\nempty=true\n');
  });
});

// Why: the CLI reads the scope rule's inputs from the step's env; one
// function does it, so the workflow guard (ci-jobs.test.js) tests the reader
// the CLI runs.
describe('scopeFromEnv', () => {
  it('reads the event, the action, the label, the tier and the scope input', () => {
    expect(scopeFromEnv({ CI_EVENT: 'pull_request', CI_ACTION: 'opened', CI_FULL_CI_LABEL: 'false' })).toBe('affected');
    expect(scopeFromEnv({ CI_EVENT: 'pull_request', CI_ACTION: 'opened', CI_FULL_CI_LABEL: 'true' })).toBe('all');
    expect(scopeFromEnv({ CI_EVENT: 'workflow_dispatch', CI_TIER: 'pr' })).toBe('affected');
    expect(scopeFromEnv({ CI_EVENT: 'workflow_dispatch', CI_TIER: 'pr', CI_SCOPE: 'all' })).toBe('all');
  });

  it('runs everything on an empty env, and throws on an unknown scope', () => {
    expect(scopeFromEnv({})).toBe('all');
    expect(() => scopeFromEnv({ CI_SCOPE: 'some' })).toThrow();
  });
});

// Why: a package CI cannot map to a stage would run nothing, so the selector
// falls back to the whole set; these cases pin both ways it can get there.
describe('a package without a CI stage forces the whole set', () => {
  it('when the change selects it', () => {
    const { GpsPlusSlamJs_RecorderApp: _dropped, ...without } = stageOf;
    const result = affected({ changed: ['GpsPlusSlamJs_RecorderApp/src/app.ts'], packages, stageOf: without, jobs: CI_JOBS });
    expect(result.mode).toBe('all');
    expect(result.reason).toBe('GpsPlusSlamJs_RecorderApp (no CI stage)');
  });

  it('when it reads a selected package', () => {
    const { GpsPlusSlamJs_TourViewer: _dropped, ...without } = stageOf;
    const result = affected({ changed: ['GpsPlusSlamJs_RecorderApp/src/app.ts'], packages, stageOf: without, jobs: CI_JOBS });
    expect(result.mode).toBe('all');
    expect(result.reason).toBe('GpsPlusSlamJs_TourViewer (reader with no CI stage)');
  });
});
