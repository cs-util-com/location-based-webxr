// What a change-based CI run runs: the changed packages, every package that
// depends on them, every package that serves them, and the CI matrix entries
// (scripts/ci/jobs.mjs) that hold their root stages. A pure core plus a thin
// CLI; the `select` job in ci.yml prints the selection on every run and hands
// the test job its matrix: the selection on a run whose scope is `affected`
// (ciScope), every entry otherwise.
//
// It starts from the local gate's selection (scripts/test-changed/select.mjs)
// and changes one rule for CI: `.github/workflows/**`, `.github/actions/**`
// and every path under `scripts/` run the whole set. Locally `.github/**` and
// root markdown are narrowed, which is right for a gate that runs on a
// developer's machine; on CI a workflow, action or script change changes the
// run itself. The overlay
// lives here so the local rule stays as it is.
//
// Every module this imports uses Node built-ins only, so the job needs a
// checkout and Node, not `pnpm install`.

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { SERVED_BY, docOnlyDirs, isPackageDocMarkdown, selectPackages } from '../test-changed/select.mjs';
import { workspacePackages } from '../test-changed/workspace-tree.mjs';
import { PROJECTS } from '../test-timing/projects.mjs';
import { CI_JOBS } from './jobs.mjs';

const DESIGN_SYSTEM = 'GpsPlusSlamJs_DesignSystem';

/** The job that always runs beside the matrix, and the matrix script that always runs. */
const DEADCODE = Object.freeze({ job: 'deadcode', scripts: Object.freeze(['check:deadcode']) });
const ALWAYS_SCRIPT = 'test:repo-config';

/**
 * Served edges on CI: a package whose source another package's pages load
 * by path, mapped to that package. The local gate's edges, plus every
 * package folder the design system's dev server serves
 * (`GpsPlusSlamJs_DesignSystem/serve-routes.mjs`): the local gate leaves the
 * framework, Osm and OsmDemo out to keep the design system's browser suite
 * off every framework commit, but on CI that suite is one more stage in a
 * parallel job, and a served source it does not run is a page nobody checks.
 * Several servers of one package stand in a list.
 *
 * @type {Readonly<Record<string, string | readonly string[]>>}
 */
export const CI_SERVED_BY = Object.freeze({
  ...SERVED_BY,
  // The start page serves the framework's error reports from its source.
  GpsPlusSlamJs_AppFramework: Object.freeze([DESIGN_SYSTEM, 'GpsPlusSlamJs_Landing']),
  GpsPlusSlamJs_Osm: DESIGN_SYSTEM,
  GpsPlusSlamJs_OsmDemo: DESIGN_SYSTEM,
  // The recorder's splat-scan-path.spec.js goes on from its page to /splat/.
  // This way round a change to either app runs that spec for one more stage;
  // the spec in the Tour Viewer would cost each recorder change seven lanes.
  GpsPlusSlamJs_TourViewer: 'GpsPlusSlamJs_RecorderApp',
});

/**
 * Read edges on CI: a package whose files another package's unit tests read
 * by relative path, mapped to those readers. No manifest declares such a
 * read, so a change to the read package runs each reader's root stage (its
 * static checks and unit tests): not its browser lanes, which no such read
 * reaches, and not its dependents, which do not read the package.
 * `tests/repo-config/ci-affected.test.js` fails on a code file that reads a
 * peer through no dependency, served edge or entry here, on such a read by a
 * file the Playwright stages load, and on a reader whose root stage sits in a
 * matrix entry that runs browser stages.
 * - RecorderApp: TourViewer's recorder-walk-folders.test.ts walks the
 *   recorder's source for its zip contributors.
 * - PhysicsDemo: TourViewer's creator-finish and capture-geo-join tests
 *   read its sample recording fixture.
 *
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const CI_READ_BY = Object.freeze({
  GpsPlusSlamJs_RecorderApp: Object.freeze(['GpsPlusSlamJs_TourViewer']),
  GpsPlusSlamJs_PhysicsDemo: Object.freeze(['GpsPlusSlamJs_TourViewer']),
});

/**
 * Package folders the design system serves that are deliberately NOT a CI
 * served edge, each with its reason. `tests/repo-config/ci-affected.test.js`
 * fails on a served folder that is in neither map.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const SERVED_EXEMPT = Object.freeze({});

/**
 * @typedef {{
 *   mode: 'all' | 'packages',
 *   reason: string | null,
 *   changed: string[],
 *   docsOnly: string[],
 *   readers: string[],
 *   rootFiles: string[],
 *   packages: string[],
 *   jobs: { job: string, scripts: string[] }[],
 * }} Affected
 * `reason`: the first path that forced the whole set (null otherwise);
 * `changed`: package dirs with a changed file that is not doc markdown;
 * `docsOnly`: package dirs whose only change is doc markdown and that are
 * not selected otherwise; `readers`: packages not selected whose unit
 * tests read a selected one (CI_READ_BY), run by their root stage only;
 * `rootFiles`: narrowed root paths; `packages`: the
 * changed packages with their dependents and servers (every package on the
 * whole set); `jobs`: `deadcode` first, then the matrix entries in matrix
 * order, each with the scripts it would run.
 */

/** @param {string} p */
const normalize = (p) => p.replaceAll('\\', '/');

/** @param {{ scripts: string }} entry */
const scriptList = (entry) => entry.scripts.trim().split(/\s+/);

/**
 * Whether CI runs the whole set for this path whatever the local gate says.
 *
 * @param {string} p - repo-relative path, either slash style
 * @returns {boolean}
 */
export function ciForcesWholeSet(p) {
  const path_ = normalize(p);
  return ['.github/workflows/', '.github/actions/', 'scripts/'].some((prefix) => path_.startsWith(prefix));
}

/**
 * Each package's root cascade stage: the root stage that runs
 * `pnpm --filter <name> test`.
 *
 * @param {readonly { dir: string, stages: readonly { name: string, command: string }[] }[]} projects - PROJECTS of projects.mjs
 * @param {readonly { dir: string, name: string }[]} packages
 * @returns {Record<string, string>} package dir -> stage name; a package without one is absent
 */
export function packageStages(projects, packages) {
  const root = projects.find((p) => p.dir === '.');
  /** @type {Record<string, string>} */
  const out = {};
  for (const pkg of packages) {
    const stage = root?.stages.find((s) => s.command === `pnpm --filter ${pkg.name} test`);
    if (stage) out[pkg.dir] = stage.name;
  }
  return out;
}

/**
 * The seed packages with every package that depends on one of them (any
 * dependency field) and every package that serves one, to a fixed point.
 *
 * @param {Iterable<string>} seed - package dirs
 * @param {readonly { dir: string, name: string, deps: readonly string[] }[]} packages
 * @returns {Set<string>}
 */
function closure(seed, packages) {
  const dirOf = new Map(packages.map((p) => [p.name, p.dir]));
  const dirs = new Set(packages.map((p) => p.dir));
  const set = new Set(seed);
  let grew = true;
  while (grew) {
    grew = false;
    for (const pkg of packages) {
      if (!set.has(pkg.dir) && pkg.deps.some((name) => set.has(dirOf.get(name) ?? ''))) {
        set.add(pkg.dir);
        grew = true;
      }
    }
    for (const [served, servers] of Object.entries(CI_SERVED_BY)) {
      for (const server of [servers].flat()) {
        if (set.has(served) && dirs.has(server) && !set.has(server)) {
          set.add(server);
          grew = true;
        }
      }
    }
  }
  return set;
}

/**
 * @param {readonly import('./jobs.mjs').CiJob[]} jobs
 * @returns {{ job: string, scripts: string[] }[]}
 */
const everyJob = (jobs) => [{ ...DEADCODE, scripts: [...DEADCODE.scripts] }, ...jobs.map((e) => ({ job: e.job, scripts: scriptList(e) }))];

/**
 * The whole set: every package and every job, for the reason given. The one
 * builder of it, so every path that answers it gives the same shape.
 *
 * @param {string} reason
 * @param {readonly { dir: string }[]} packages
 * @param {readonly import('./jobs.mjs').CiJob[]} jobs
 * @returns {Affected}
 */
const wholeSet = (reason, packages, jobs) => ({
  mode: 'all',
  reason,
  changed: [],
  docsOnly: [],
  readers: [],
  rootFiles: [],
  packages: packages.map((p) => p.dir).sort(),
  jobs: everyJob(jobs),
});

/**
 * @param {object} input
 * @param {readonly string[]} input.changed - repo-relative changed paths
 * @param {readonly { dir: string, name: string, deps: readonly string[] }[]} input.packages - workspacePackages()
 * @param {Readonly<Record<string, string>>} input.stageOf - packageStages()
 * @param {readonly import('./jobs.mjs').CiJob[]} input.jobs - CI_JOBS
 * @returns {Affected}
 */
export function affected({ changed, packages, stageOf, jobs }) {
  const dirs = packages.map((p) => p.dir);
  const paths = changed.map(normalize).filter((p) => p !== '');
  /** @param {string} reason @returns {Affected} */
  const whole = (reason) => wholeSet(reason, packages, jobs);

  // The reason is the first path in the diff that forced the whole set:
  // selectPackages stops at the first path it cannot narrow, and the CI
  // overlay may have hit an earlier one.
  const selection = selectPackages({ trackedChanges: paths, untracked: [], packageDirs: dirs });
  const ciForced = paths.findIndex(ciForcesWholeSet);
  if (selection.mode === 'all') {
    const localForced = paths.indexOf(selection.reason);
    return whole(ciForced >= 0 && ciForced < localForced ? paths[ciForced] : selection.reason);
  }
  if (ciForced >= 0) return whole(paths[ciForced]);

  const direct = selection.packages.filter((d) => paths.some((p) => p.startsWith(`${d}/`) && !isPackageDocMarkdown(p)));
  const selected = closure(selection.packages, packages);
  const docsOnly = docOnlyDirs(selection.docsOnly ?? []).filter((d) => !selected.has(d));
  const known = new Set(dirs);
  const readers = [
    ...new Set(Object.entries(CI_READ_BY).flatMap(([read, by]) => (selected.has(read) ? by : []))),
  ]
    .filter((d) => known.has(d) && !selected.has(d))
    .sort();

  // A package CI cannot map to a stage would run nothing: run everything.
  const laned = new Set(jobs.flatMap((e) => (e.dir ? [e.dir] : [])));
  for (const d of [...selected, ...docsOnly].sort()) {
    if (!stageOf[d] && !laned.has(d)) return whole(`${d} (no CI stage)`);
  }
  // A reader runs by its root stage alone, so it needs one.
  for (const d of readers) {
    if (!stageOf[d]) return whole(`${d} (reader with no CI stage)`);
  }

  const stages = new Set([...selected, ...docsOnly, ...readers].map((d) => stageOf[d]));
  /** @type {{ job: string, scripts: string[] }[]} */
  const picked = [{ ...DEADCODE, scripts: [...DEADCODE.scripts] }];
  for (const entry of jobs) {
    const scripts = scriptList(entry);
    if (entry.dir) {
      if (selected.has(entry.dir)) picked.push({ job: entry.job, scripts });
      continue;
    }
    const kept = scripts.filter((s) => s === ALWAYS_SCRIPT || stages.has(s));
    if (kept.length > 0) picked.push({ job: entry.job, scripts: kept });
  }
  return {
    mode: 'packages',
    reason: null,
    changed: direct,
    docsOnly,
    readers,
    rootFiles: selection.rootFiles ?? [],
    packages: [...selected].sort(),
    jobs: picked,
  };
}

/**
 * One line in the shape of the local gate's `describeRun`: what changed and
 * what would run.
 *
 * @param {Affected} result
 * @param {string} base
 * @param {readonly import('./jobs.mjs').CiJob[]} [jobs]
 * @returns {string}
 */
export function describeAffected(result, base, jobs = CI_JOBS) {
  const total = jobs.length + 1;
  if (result.mode === 'all') {
    return `ci-affected: vs ${base} - ${result.reason} forces the whole set => would run ${result.jobs.length} of ${total} jobs`;
  }
  /** @type {string[]} */
  const seen = [];
  if (result.changed.length > 0) seen.push(`changed ${result.changed.join(', ')}`);
  if (result.packages.length > 0) seen.push(`with dependents and served packages ${result.packages.join(', ')}`);
  if (result.rootFiles.length > 0) {
    const shown = result.rootFiles.slice(0, 3).join(', ');
    seen.push(`root files (${result.rootFiles.length}): ${shown}${result.rootFiles.length > 3 ? ', ...' : ''}`);
  }
  if (result.readers.length > 0) seen.push(`unit tests that read them in ${result.readers.join(', ')}`);
  if (result.docsOnly.length > 0) seen.push(`doc-only markdown in ${result.docsOnly.join(', ')}`);
  const multi = new Set(jobs.filter((e) => scriptList(e).length > 1).map((e) => e.job));
  const runs = result.jobs.map((j) => (multi.has(j.job) ? `${j.job} (${j.scripts.join(', ')})` : j.job));
  return `ci-affected: vs ${base} - ${seen.length > 0 ? seen.join('; ') : 'no package changes'} => would run ${result.jobs.length} of ${total} jobs: ${runs.join(', ')}`;
}

/**
 * The Markdown the `select` job appends to the run's step summary.
 *
 * @param {Affected} result
 * @param {string} base
 * @param {Scope} scope
 * @returns {string}
 */
export function stepSummary(result, base, scope) {
  return [
    scope === 'affected'
      ? '### CI selector: scope affected, the run tests the selection below'
      : '### CI selector: scope all, the run tests every job; the selection below is printed only',
    '',
    describeAffected(result, base),
    '',
    '```json',
    JSON.stringify({ base, ...result }),
    '```',
    '',
  ].join('\n');
}

/** @typedef {'affected' | 'all'} Scope */

/** The pull request actions whose runs may narrow: a new head to test. */
const NARROWING_ACTIONS = Object.freeze(['opened', 'synchronize']);

/**
 * Whether a run tests only the selection (`affected`) or every job (`all`).
 * Only the per-push runs of a pull request without the full-ci label and a
 * dispatch of the pr tier narrow. Everything else tests every job: the
 * full-ci run a merge needs, every later push of a labelled pull request, a
 * dispatch of the full tier (the nightly run), and a push to main, whose
 * diff reaches back to the previous tip only, so a run that a newer push
 * cancelled would leave its packages untested on main. An event this does
 * not know tests every job too.
 *
 * @param {object} run
 * @param {string} run.event - github.event_name
 * @param {string} run.action - github.event.action ('' when the event has none)
 * @param {boolean} run.fullCiLabel - whether the pull request carries full-ci
 * @param {string} run.tier - a dispatch's tier input ('' elsewhere)
 * @param {string} run.scope - a dispatch's scope input: '' or 'auto' follow the rule above
 * @returns {Scope}
 * @throws {Error} on a scope input other than '', auto, affected and all
 */
export function ciScope({ event, action, fullCiLabel, tier, scope }) {
  if (scope === 'affected' || scope === 'all') return scope;
  if (scope !== '' && scope !== 'auto') throw new Error(`ci-affected: unknown scope input "${scope}" (auto, affected or all)`);
  if (event === 'pull_request') return !fullCiLabel && NARROWING_ACTIONS.includes(action) ? 'affected' : 'all';
  if (event === 'workflow_dispatch') return tier === 'pr' ? 'affected' : 'all';
  return 'all';
}

/**
 * The test job's matrix: every entry of `jobs` on scope `all` or a whole-set
 * selection; otherwise the entries the selection picked, each with only the
 * scripts it picked, every other field as it is. `deadcode` is a job of its
 * own and never an entry. The include list may be empty.
 *
 * @param {Affected} result
 * @param {Scope} scope
 * @param {readonly import('./jobs.mjs').CiJob[]} jobs
 * @returns {{ include: import('./jobs.mjs').CiJob[] }}
 * @throws {Error} on a scope other than affected and all
 */
export function ciMatrix(result, scope, jobs) {
  if (scope !== 'affected' && scope !== 'all') throw new Error(`ci-affected: unknown scope "${scope}"`);
  if (scope === 'all' || result.mode === 'all') return { include: [...jobs] };
  const picked = new Map(result.jobs.map((j) => [j.job, j.scripts]));
  /** @type {import('./jobs.mjs').CiJob[]} */
  const include = [];
  for (const entry of jobs) {
    const scripts = picked.get(entry.job);
    if (scripts && scripts.length > 0) include.push({ ...entry, scripts: scripts.join(' ') });
  }
  return { include };
}

/**
 * The lines the `select` job appends to GITHUB_OUTPUT: the scope, the matrix
 * as one line of JSON (a value on two lines would be cut at the first), and
 * whether the matrix has no entry.
 *
 * @param {Scope} scope
 * @param {{ include: readonly object[] }} matrix
 * @returns {string}
 */
export function githubOutput(scope, matrix) {
  return `scope=${scope}\nmatrix=${JSON.stringify(matrix)}\nempty=${matrix.include.length === 0}\n`;
}

/**
 * The selection for the diff between `base` and HEAD. A diff that cannot be
 * read (a base the runner has not fetched, or not a commit) runs the whole
 * set: what changed is unknown, and a red selector would turn the run red.
 *
 * @param {object} input
 * @param {string} input.base
 * @param {(base: string) => string[]} input.readChanged - the changed paths; throws when git cannot read them
 * @param {readonly { dir: string, name: string, deps: readonly string[] }[]} input.packages
 * @param {Readonly<Record<string, string>>} input.stageOf
 * @param {readonly import('./jobs.mjs').CiJob[]} input.jobs
 * @returns {Affected}
 */
export function affectedSince({ base, readChanged, packages, stageOf, jobs }) {
  /** @type {string[]} */
  let changed;
  try {
    changed = readChanged(base);
  } catch {
    return wholeSet(`the diff against ${base} (unreadable)`, packages, jobs);
  }
  return affected({ changed, packages, stageOf, jobs });
}

/**
 * `git` arguments listing the paths changed between `base` and `head`.
 * Renames are listed as a delete and an add, so a file moved out of a
 * package still selects it; `-z` prints each path verbatim (git quotes a
 * non-ASCII path otherwise); `--end-of-options` keeps a base that starts
 * with `-` from being read as an option.
 *
 * @param {string} base
 * @param {string} [head]
 * @returns {string[]}
 */
export function changedPathsArgs(base, head = 'HEAD') {
  return ['diff', '--name-only', '-z', '--no-renames', '--end-of-options', base, head, '--'];
}

/**
 * The paths of a `git diff -z` listing, as they are: split on NUL, with only
 * the empty record after the last NUL dropped.
 *
 * @param {string} stdout
 * @returns {string[]}
 */
export function parseChangedPaths(stdout) {
  return stdout.split('\0').filter((p) => p !== '');
}

/**
 * The scope of this run from the select step's env: the one reader of the
 * variable names `.github/workflows/ci.yml` sets (`CI_EVENT`, `CI_ACTION`,
 * `CI_FULL_CI_LABEL`, `CI_TIER`, `CI_SCOPE`); tests/repo-config/ci-jobs.test.js
 * feeds it the workflow's own keys.
 *
 * @param {Readonly<Record<string, string | undefined>>} env
 * @returns {Scope}
 * @throws on a scope input other than '', 'auto', 'affected' or 'all'
 */
export function scopeFromEnv(env) {
  return ciScope({
    event: env.CI_EVENT ?? '',
    action: env.CI_ACTION ?? '',
    fullCiLabel: env.CI_FULL_CI_LABEL === 'true',
    tier: env.CI_TIER ?? '',
    scope: env.CI_SCOPE ?? '',
  });
}

const USAGE = 'usage: node scripts/ci/affected.mjs [--base <commit>] [--step-summary] [--github-output]';

/** @param {string[]} argv */
function main(argv) {
  let base = 'HEAD^';
  let summary = false;
  let output = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base' && argv[i + 1]) base = argv[++i];
    else if (argv[i] === '--step-summary') summary = true;
    else if (argv[i] === '--github-output') output = true;
    else {
      console.error(USAGE);
      return 2;
    }
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const readChanged = (/** @type {string} */ from) =>
    parseChangedPaths(execFileSync('git', changedPathsArgs(from), { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }));
  const packages = workspacePackages(root);
  const env = process.env;
  /** @type {Scope} */
  let scope;
  try {
    scope = scopeFromEnv(env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
  const result = affectedSince({ base, readChanged, packages, stageOf: packageStages(PROJECTS, packages), jobs: CI_JOBS });
  const matrix = ciMatrix(result, scope, CI_JOBS);
  console.log(describeAffected(result, base));
  console.log(`ci-affected: scope ${scope} => the test job runs ${matrix.include.length} of ${CI_JOBS.length} matrix entries`);
  console.log(JSON.stringify({ base, scope, ...result }));
  if (summary) {
    const file = env.GITHUB_STEP_SUMMARY;
    if (file) appendFileSync(file, stepSummary(result, base, scope));
    else console.error('ci-affected: --step-summary given but GITHUB_STEP_SUMMARY is not set; printed only');
  }
  if (output) {
    const file = env.GITHUB_OUTPUT;
    if (!file) {
      console.error('ci-affected: --github-output given but GITHUB_OUTPUT is not set');
      return 2;
    }
    appendFileSync(file, githubOutput(scope, matrix));
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
