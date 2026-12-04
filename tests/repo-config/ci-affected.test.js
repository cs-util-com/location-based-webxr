// Repo-meta test: the edges the CI selector (scripts/ci/affected.mjs) runs on.
//
// Why this test matters: the selector runs a package only when a change
// reaches it through an edge it knows: a manifest dependency, a served edge,
// or a root stage and a matrix entry. A package reached by an edge it does
// not know is skipped, and CI stays green over a break. Each guard below
// fails when the workspace gains such an edge, so the map is updated before
// the selection is trusted:
// - a package with no root stage or no matrix entry is never run;
// - a folder the design system serves by path is no manifest dependency;
// - a code file (tests included) reaching into `../GpsPlusSlamJs_<X>`
//   reads a package it may not declare; a read edge (CI_READ_BY) runs the
//   reader's unit-test stage only, so it counts for no file the Playwright
//   stages load: a file under playwright-tests/, a Playwright config, a
//   `*.spec.*` anywhere, and every file of the package one of them reaches
//   by relative import (a src/ helper a spec imports needs a dependency or a
//   served edge). Only that `..` spelling is seen: a read resolved from the
//   repo root (`new URL('GpsPlusSlamJs_X/...', rootUrl)`) is not, and needs
//   an edge added by hand; nor is an import by package name or alias;
// - a reader's root stage sits in a matrix entry that runs browser stages,
//   so a read edge would run the reader's browser specs too;
// - a change to the workflows, a local action or scripts/ changes the run itself;
// - a job no single package reaches would never run once selection is on.

import { posix } from 'node:path';

import { describe, expect, it } from 'vitest';

import { defaultRoutes } from '../../GpsPlusSlamJs_DesignSystem/serve-routes.mjs';
import { CI_JOBS } from '../../scripts/ci/jobs.mjs';
import {
  CI_READ_BY,
  CI_SERVED_BY,
  SERVED_EXEMPT,
  affected,
  ciForcesWholeSet,
  packageStages,
} from '../../scripts/ci/affected.mjs';
import { workspacePackages } from '../../scripts/test-changed/workspace-tree.mjs';
import { PROJECTS } from '../../scripts/test-timing/projects.mjs';
import { readTracked, repoRoot, trackedFiles } from './tracked-tree.js';

const packages = workspacePackages(repoRoot);
const rootStages = PROJECTS.find((p) => p.dir === '.').stages;
const stageOf = packageStages(PROJECTS, packages);
const DESIGN_SYSTEM = 'GpsPlusSlamJs_DesignSystem';

/** @param {string[]} changed */
const run = (changed) => affected({ changed, packages, stageOf, jobs: CI_JOBS });

/** @param {{ scripts: string }} entry */
const scriptList = (entry) => entry.scripts.trim().split(/\s+/);

// `../GpsPlusSlamJs_X` and `join(here, '..', 'GpsPlusSlamJs_X')`, by the whole name.
const PEER = /\.\.(?:\/|['"]\s*,\s*['"])(GpsPlusSlamJs_[A-Za-z0-9]+)/g;
/** @param {string} text */
const peersOf = (text) => [...text.matchAll(PEER)].map((m) => m[1]);

// Every tracked code file, tests included: a test that reads another
// package's files by path breaks on a change there, and runs only when
// the selector links the two.
const CODE = /\.(?:[cm]?js|ts|json)$/;

/**
 * A file the Playwright stages load: anything under playwright-tests/, a
 * Playwright config, and a spec named `*.spec.*` anywhere (the design system
 * keeps its 3d/ and labs/ specs beside their pages).
 *
 * @param {string} rel - a path inside a package
 */
const isPlaywright = (rel) =>
  rel.split('/').includes('playwright-tests') ||
  /(?:^|\/)playwright\.config\.[a-z]+$/.test(rel) ||
  /\.spec\.[cm]?[jt]s$/.test(rel);

// `from './x'`, `import './x'` and `import('./x')`: the relative imports only.
const RELATIVE_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.\.?\/[^'"]+)['"]/g;

/**
 * The file a relative import names, as TypeScript and Node resolve it: the
 * path itself, a `.js` spelling of a `.ts` file, or an extension or index
 * file added; null when none is tracked.
 *
 * @param {string} from - the importing file, repo-relative
 * @param {string} spec - the relative specifier
 * @param {ReadonlySet<string>} tracked
 * @returns {string | null}
 */
function resolveImport(from, spec, tracked) {
  const target = posix.normalize(posix.join(posix.dirname(from), spec));
  const stem = target.replace(/\.[cm]?js$/, '');
  const candidates = [
    target,
    `${stem}.ts`,
    `${stem}.mts`,
    `${target}.ts`,
    `${target}.js`,
    `${target}.mjs`,
    `${target}/index.ts`,
    `${target}/index.js`,
  ];
  return candidates.find((c) => tracked.has(c)) ?? null;
}

/**
 * The package's files the Playwright stages load: its Playwright files and
 * every file of the package they reach through relative imports, at any depth.
 *
 * @param {string} dir - the package dir
 * @param {readonly string[]} files - its tracked files, repo-relative
 * @param {(file: string) => string} read
 * @returns {Set<string>}
 */
function browserFiles(dir, files, read) {
  const tracked = new Set(files);
  const reached = new Set(files.filter((f) => CODE.test(f) && isPlaywright(f.slice(dir.length + 1))));
  const queue = [...reached];
  while (queue.length > 0) {
    const file = /** @type {string} */ (queue.pop());
    for (const [, spec] of read(file).matchAll(RELATIVE_IMPORT)) {
      const target = resolveImport(file, spec, tracked);
      if (target && target.startsWith(`${dir}/`) && CODE.test(target) && !reached.has(target)) {
        reached.add(target);
        queue.push(target);
      }
    }
  }
  return reached;
}

/**
 * Each read of a peer package by path that the selector does not link: by a
 * manifest dependency, a served edge, or (for a file outside the browser
 * stages) a read edge. A file a Playwright file imports runs in those stages
 * too, so a read edge counts for it no more than for the spec.
 *
 * @param {object} input
 * @param {{ dir: string }} input.pkg
 * @param {readonly string[]} input.files - the package's tracked files, repo-relative
 * @param {(file: string) => string} input.read
 * @param {ReadonlySet<string>} input.known - every package dir
 * @param {ReadonlySet<string>} input.depDirs - the dirs of the package's manifest dependencies
 * @param {Readonly<Record<string, string>>} input.servedBy - CI_SERVED_BY
 * @param {Readonly<Record<string, readonly string[]>>} input.readBy - CI_READ_BY
 * @returns {string[]} one line per unlinked read
 */
function unlinkedReads({ pkg, files, read, known, depDirs, servedBy, readBy }) {
  /** @type {string[]} */
  const found = [];
  const browser = browserFiles(pkg.dir, files, read);
  for (const file of files) {
    const rel = file.slice(pkg.dir.length + 1);
    if (!CODE.test(rel)) continue;
    for (const peer of peersOf(read(file))) {
      if (peer === pkg.dir || !known.has(peer)) continue;
      const linked =
        depDirs.has(peer) ||
        servedBy[peer] === pkg.dir ||
        (!browser.has(file) && (readBy[peer] ?? []).includes(pkg.dir));
      if (!linked) found.push(`${file} reads ../${peer}`);
    }
  }
  return found;
}

describe('every package is reachable by the selector', () => {
  it.each(packages.map((p) => [p.dir, p]))('%s has exactly one root stage and a matrix entry', (_dir, pkg) => {
    const stages = rootStages.filter((s) => s.command === `pnpm --filter ${pkg.name} test`);
    expect(stages.map((s) => s.name), pkg.dir).toHaveLength(1);
    const entries = CI_JOBS.filter((e) => e.dir === pkg.dir || scriptList(e).includes(stages[0].name));
    expect(entries.length, pkg.dir).toBeGreaterThan(0);
  });
});

describe('every folder the design system serves is a served edge', () => {
  it('maps each package folder in its routes to the design system, or names why not', () => {
    const served = new Set(
      defaultRoutes(repoRoot)
        .map((r) => r.dir.slice(repoRoot.length + 1).replaceAll('\\', '/').split('/')[0])
        .filter((dir) => dir !== DESIGN_SYSTEM)
    );
    expect(served.size).toBeGreaterThan(0);
    for (const dir of served) {
      if (SERVED_EXEMPT[dir]) continue;
      expect(CI_SERVED_BY[dir], dir).toBe(DESIGN_SYSTEM);
    }
    for (const [dir, reason] of Object.entries(SERVED_EXEMPT)) {
      expect(served.has(dir), dir).toBe(true);
      expect(reason.length, dir).toBeGreaterThan(20);
    }
  });
});

describe('code files read only packages the selector links', () => {
  it('finds a peer by relative path and by path segments, by its whole name', () => {
    expect(peersOf(`import x from '../GpsPlusSlamJs_Globe/src/a.js';`)).toEqual(['GpsPlusSlamJs_Globe']);
    expect(peersOf(`join(here, "..", "GpsPlusSlamJs_Osm3D", "src")`)).toEqual(['GpsPlusSlamJs_Osm3D']);
    expect(peersOf(`path.join(root, '..' , 'GpsPlusSlamJs_Osm')`)).toEqual(['GpsPlusSlamJs_Osm']);
  });

  // Why: a spec the folder rule misses runs in the browser stages yet passed
  // as a unit-test read; the design system keeps its specs beside its pages.
  it('counts a Playwright spec outside playwright-tests/ as a Playwright file', () => {
    expect(isPlaywright('3d/pages.fast.spec.mjs')).toBe(true);
    expect(isPlaywright('labs/globe/globe-look.smoke.spec.mjs')).toBe(true);
    expect(isPlaywright('playwright-tests/helpers/x.ts')).toBe(true);
    expect(isPlaywright('playwright.config.ts')).toBe(true);
    expect(isPlaywright('src/spec-format.ts')).toBe(false);
    expect(isPlaywright('src/a.test.ts')).toBe(false);
  });

  // Why: a read edge runs the reader's unit-test stage only, so a Playwright
  // file, or a src/ helper it imports, that reads a peer by path is a break no
  // run on that peer ever sees. Each case plants one such read.
  describe('a read reached from a Playwright file needs a dependency or a served edge', () => {
    /**
     * @param {Record<string, string>} files - path -> text
     * @param {Record<string, readonly string[]>} readBy
     */
    const fixture = (files, readBy) =>
      unlinkedReads({
        pkg: { dir: 'GpsPlusSlamJs_P', deps: [] },
        files: Object.keys(files),
        read: (file) => files[file],
        known: new Set(['GpsPlusSlamJs_P', 'GpsPlusSlamJs_Q']),
        depDirs: new Set(),
        servedBy: {},
        readBy,
      });
    const READ_EDGE = { GpsPlusSlamJs_Q: ['GpsPlusSlamJs_P'] };
    const HELPER = `export const dir = '../GpsPlusSlamJs_Q/fixtures';
`;

    it('accepts a read edge for a unit test', () => {
      expect(fixture({ 'GpsPlusSlamJs_P/src/a.test.ts': HELPER }, READ_EDGE)).toEqual([]);
    });

    it('rejects a read edge for a spec named *.spec.* outside playwright-tests/', () => {
      expect(fixture({ 'GpsPlusSlamJs_P/labs/a.smoke.spec.mjs': HELPER }, READ_EDGE)).toEqual([
        'GpsPlusSlamJs_P/labs/a.smoke.spec.mjs reads ../GpsPlusSlamJs_Q',
      ]);
    });

    it('rejects a read edge for a src/ helper a Playwright spec imports, through any depth of relative imports', () => {
      const files = {
        'GpsPlusSlamJs_P/playwright-tests/a.spec.ts': `import { b } from '../src/b.js';
`,
        'GpsPlusSlamJs_P/src/b.ts': `export { dir as b } from './helper';
`,
        'GpsPlusSlamJs_P/src/helper.ts': HELPER,
      };
      expect(fixture(files, READ_EDGE)).toEqual(['GpsPlusSlamJs_P/src/helper.ts reads ../GpsPlusSlamJs_Q']);
    });

    it('accepts the same helper when only unit tests import it', () => {
      const files = {
        'GpsPlusSlamJs_P/src/b.test.ts': `import { dir } from './helper.ts';
`,
        'GpsPlusSlamJs_P/src/helper.ts': HELPER,
      };
      expect(fixture(files, READ_EDGE)).toEqual([]);
    });

    it('rejects a read through no edge at all', () => {
      expect(fixture({ 'GpsPlusSlamJs_P/src/a.test.ts': HELPER }, {})).toEqual([
        'GpsPlusSlamJs_P/src/a.test.ts reads ../GpsPlusSlamJs_Q',
      ]);
    });
  });

  const known = new Set(packages.map((p) => p.dir));
  const dirOfName = new Map(packages.map((p) => [p.name, p.dir]));
  it.each(packages.map((p) => [p.dir, p]))('%s', (_dir, pkg) => {
    const found = unlinkedReads({
      pkg,
      files: trackedFiles(`${pkg.dir}/*`),
      read: readTracked,
      known,
      depDirs: new Set(pkg.deps.map((name) => dirOfName.get(name)).filter(Boolean)),
      servedBy: CI_SERVED_BY,
      readBy: CI_READ_BY,
    });
    expect(found).toEqual([]);
  });
});

/**
 * The readers (CI_READ_BY) whose root stage would run browser stages too: a
 * read edge runs the reader's root stage for its unit tests, so that stage
 * must sit only in matrix entries that skip browser stages.
 *
 * @param {Readonly<Record<string, readonly string[]>>} readBy
 * @param {Readonly<Record<string, string>>} stages - package dir -> root stage
 * @param {readonly import('../../scripts/ci/jobs.mjs').CiJob[]} jobs
 * @returns {string[]} reader dirs, sorted
 */
function readersWithBrowserStages(readBy, stages, jobs) {
  const readers = [...new Set(Object.values(readBy).flat())].sort();
  return readers.filter((reader) => {
    const holders = jobs.filter((e) => !e.dir && scriptList(e).includes(stages[reader]));
    return holders.length === 0 || holders.some((e) => e.skip_browser !== '1');
  });
}

// Why: a read edge stands for a unit-test read only. Were the reader's stage
// in an entry that runs browser stages, every change to the read package
// would run the reader's browser specs as well, and the selection would cost
// what a dependency costs while promising less.
describe("a reader's root stage skips browser stages", () => {
  it('holds for every read edge', () => {
    expect(Object.keys(CI_READ_BY).length).toBeGreaterThan(0);
    expect(readersWithBrowserStages(CI_READ_BY, stageOf, CI_JOBS)).toEqual([]);
  });

  it('flags a reader whose entry stops skipping browser stages', () => {
    const tour = stageOf.GpsPlusSlamJs_TourViewer;
    const planted = CI_JOBS.map((e) => (scriptList(e).includes(tour) ? { ...e, skip_browser: undefined } : e));
    expect(readersWithBrowserStages(CI_READ_BY, stageOf, planted)).toEqual(['GpsPlusSlamJs_TourViewer']);
  });

  it('flags a reader whose stage shares an entry with browser stages, and one with no stage in the matrix', () => {
    const readBy = { GpsPlusSlamJs_Osm: ['GpsPlusSlamJs_RecorderApp', 'GpsPlusSlamJs_Unknown'] };
    expect(readersWithBrowserStages(readBy, stageOf, CI_JOBS)).toEqual([
      'GpsPlusSlamJs_RecorderApp',
      'GpsPlusSlamJs_Unknown',
    ]);
  });
});

describe('a change to CI itself runs everything', () => {
  // An action a workflow uses changes the run as much as the workflow does.
  it('sends every workflow, every local action and every path under scripts/ to the whole set', () => {
    for (const p of [
      '.github/workflows/ci.yml',
      '.github/workflows/new.yml',
      '.github/actions/setup/action.yml',
      'scripts/ci/jobs.mjs',
      'scripts/a/b/c.md',
      'scripts/x.mjs',
    ]) {
      expect(ciForcesWholeSet(p), p).toBe(true);
      expect(run([p]).mode, p).toBe('all');
    }
    for (const p of ['.github/claude-review-guidelines.md', 'tests/repo-config/x.test.js', 'GpsPlusSlamJs_Osm/scripts/x.mjs']) {
      expect(ciForcesWholeSet(p), p).toBe(false);
    }
  });
});

describe('no job is unreachable', () => {
  it('runs every job and script of the matrix for some single package change', () => {
    const reached = new Set();
    for (const pkg of packages) {
      for (const job of run([`${pkg.dir}/src/x.ts`]).jobs) {
        for (const script of job.scripts) reached.add(`${job.job}:${script}`);
      }
    }
    const all = [
      'deadcode:check:deadcode',
      ...CI_JOBS.flatMap((e) => scriptList(e).map((s) => `${e.job}:${s}`)),
    ];
    expect([...reached].sort()).toEqual(all.sort());
  });
});
