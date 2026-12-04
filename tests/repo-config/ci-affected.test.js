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
//   reader's unit-test stage only, so it counts for no Playwright file. Only
//   that `..` spelling is seen: a read resolved from the repo root
//   (`new URL('GpsPlusSlamJs_X/...', rootUrl)`) is not, and needs an edge
//   added by hand. A helper under src/ that a Playwright spec imports and
//   that reads a peer passes as a unit-test read here, yet runs in the
//   browser stages: it needs a dependency or a served edge, not a read edge;
// - a change to the workflows, a local action or scripts/ changes the run itself;
// - a job no single package reaches would never run once selection is on.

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
  // `../GpsPlusSlamJs_X` and `join(here, '..', 'GpsPlusSlamJs_X')`, by the whole name.
  const PEER = /\.\.(?:\/|['"]\s*,\s*['"])(GpsPlusSlamJs_[A-Za-z0-9]+)/g;

  it('finds a peer by relative path and by path segments, by its whole name', () => {
    const peers = (/** @type {string} */ text) => [...text.matchAll(PEER)].map((m) => m[1]);
    expect(peers(`import x from '../GpsPlusSlamJs_Globe/src/a.js';`)).toEqual(['GpsPlusSlamJs_Globe']);
    expect(peers(`join(here, "..", "GpsPlusSlamJs_Osm3D", "src")`)).toEqual(['GpsPlusSlamJs_Osm3D']);
    expect(peers(`path.join(root, '..' , 'GpsPlusSlamJs_Osm')`)).toEqual(['GpsPlusSlamJs_Osm']);
  });
  // Every tracked code file, tests included: a test that reads another
  // package's files by path breaks on a change there, and runs only when
  // the selector links the two.
  const CODE = /\.(?:[cm]?js|ts|json)$/;
  const isPlaywright = (/** @type {string} */ rel) =>
    rel.split('/').includes('playwright-tests') || /(?:^|\/)playwright\.config\.[a-z]+$/.test(rel);

  it.each(packages.map((p) => [p.dir, p]))('%s', (_dir, pkg) => {
    const byName = new Map(packages.map((p) => [p.dir, p.name]));
    for (const file of trackedFiles(`${pkg.dir}/*`)) {
      const rel = file.slice(pkg.dir.length + 1);
      if (!CODE.test(rel)) continue;
      for (const [, peer] of readTracked(file).matchAll(PEER)) {
        if (peer === pkg.dir || !byName.has(peer)) continue;
        const linked =
          pkg.deps.includes(byName.get(peer)) ||
          CI_SERVED_BY[peer] === pkg.dir ||
          (!isPlaywright(rel) && (CI_READ_BY[peer] ?? []).includes(pkg.dir));
        expect(linked, `${file} reads ../${peer}`).toBe(true);
      }
    }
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
