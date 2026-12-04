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
  describeAffected,
  packageStages,
  parseChangedPaths,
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
const OSM_DEMO_LANES = ['osm-demo-1', 'osm-demo-2', 'osm-demo-3'];

describe('affected: one case per kind of change', () => {
  it('a recorder-only change runs the recorder stage and the two checks that always run', () => {
    const result = run(['GpsPlusSlamJs_RecorderApp/src/app.ts']);
    expect(result.mode).toBe('packages');
    expect(result.packages).toEqual(['GpsPlusSlamJs_RecorderApp']);
    expect(jobMap(result)).toEqual({
      deadcode: ['check:deadcode'],
      libraries: ['test:repo-config'],
      'design-system-and-apps': ['test:recorder'],
    });
  });

  it('a framework change runs every package that depends on it, and the design system that serves it', () => {
    const result = run(['GpsPlusSlamJs_AppFramework/src/index.ts']);
    expect(result.packages).toEqual([
      'GpsPlusSlamJs_AnchorStarter',
      'GpsPlusSlamJs_AppFramework',
      'GpsPlusSlamJs_DesignSystem',
      'GpsPlusSlamJs_Globe',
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
      'test:physics',
      'test:wayfinding',
    ]);
    for (const lane of [...TOUR_LANES, ...OSM_DEMO_LANES, 'tour-static-unit', 'osm-demo-static-unit']) {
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
      'GpsPlusSlamJs_TourViewer',
    ]);
    const jobs = jobMap(result);
    expect(jobs.libraries).toEqual(['test:repo-config', 'test:osm', 'test:osm-tiles']);
    expect(jobs['design-system-and-apps']).toEqual(['test:design-system']);
    expect(Object.keys(jobs)).toEqual(expect.arrayContaining([...TOUR_LANES, ...OSM_DEMO_LANES]));
  });

  it('an EditorKit change runs the Tour Viewer, whose editor e2e is the kit\'s only browser check', () => {
    const result = run(['GpsPlusSlamJs_EditorKit/src/panel.ts']);
    expect(result.packages).toEqual(['GpsPlusSlamJs_EditorKit', 'GpsPlusSlamJs_TourViewer']);
    const jobs = jobMap(result);
    expect(jobs.libraries).toEqual(['test:repo-config', 'test:editor-kit']);
    expect(jobs['design-system-and-apps']).toBeUndefined();
    expect(Object.keys(jobs).sort()).toEqual(['deadcode', 'libraries', 'tour-static-unit', ...TOUR_LANES].sort());
  });

  it('a Globe change runs the Tour Viewer that depends on it and the design system that serves it', () => {
    const result = run(['GpsPlusSlamJs_Globe/src/globe-surface.ts']);
    expect(result.packages).toEqual(['GpsPlusSlamJs_DesignSystem', 'GpsPlusSlamJs_Globe', 'GpsPlusSlamJs_TourViewer']);
    expect(jobMap(result)['design-system-and-apps']).toEqual(['test:design-system']);
  });

  it('doc-only markdown runs its package stage, whose format check reads it, and no dependent or lane', () => {
    const result = run(['GpsPlusSlamJs_TourViewer/README.md', 'GpsPlusSlamJs_AppFramework/src/core/thing.ts.md']);
    expect(result.packages).toEqual([]);
    expect(result.docsOnly).toEqual(['GpsPlusSlamJs_AppFramework', 'GpsPlusSlamJs_TourViewer']);
    expect(jobMap(result)).toEqual({
      deadcode: ['check:deadcode'],
      libraries: ['test:repo-config', 'test:framework'],
      'tour-static-unit': ['test:tour'],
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
      'ci-affected: vs abc123 - changed GpsPlusSlamJs_EditorKit; with dependents and served packages GpsPlusSlamJs_EditorKit, GpsPlusSlamJs_TourViewer => would run 10 of 15 jobs: deadcode, libraries (test:repo-config, test:editor-kit), tour-static-unit, tour-dom-1, tour-dom-2, tour-webgl-1, tour-webgl-2, tour-webgl-3, tour-webgl-4, tour-webgl-5'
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

  it('writes the line and the JSON to the step summary', () => {
    const result = run(['GpsPlusSlamJs_RecorderApp/src/app.ts']);
    const md = stepSummary(result, 'abc123');
    expect(md).toContain(describeAffected(result, 'abc123'));
    const json = md.split('```json\n')[1].split('\n```')[0];
    expect(JSON.parse(json)).toEqual({ base: 'abc123', ...result });
  });
});
