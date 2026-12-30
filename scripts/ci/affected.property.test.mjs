// Why this test matters: the unit cases pin known changes; these properties
// pin the shape of the selection for any change. A selection that shrinks
// when a path is added, that leaves out a dependent of a selected package, or
// that names a job or script the matrix does not have would each let CI skip
// a package the change can break, and stay green.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { PROJECTS } from '../test-timing/projects.mjs';
import { workspacePackages } from '../test-changed/workspace-tree.mjs';
import { CI_JOBS } from './jobs.mjs';
import { CI_READ_BY, CI_SERVED_BY, affected, ciMatrix, packageStages } from './affected.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const packages = workspacePackages(ROOT);
const stageOf = packageStages(PROJECTS, packages);
const DIRS = packages.map((p) => p.dir);

/** @param {string[]} changed */
const run = (changed) => affected({ changed, packages, stageOf, jobs: CI_JOBS });

const segment = fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/);
const packagePath = fc
  .tuple(fc.constantFrom(...DIRS), fc.array(segment, { minLength: 0, maxLength: 2 }), segment, fc.constantFrom('.ts', '.js', '.md', '.json', '.ts.md'))
  .map(([dir, mid, base, ext]) => [dir, ...mid, `${base}${ext}`].join('/'));
const rootPath = fc.constantFrom(
  'README.md',
  'tests/repo-config/x.test.js',
  'knip.json',
  '.github/claude-review-guidelines.md',
  '.github/workflows/ci.yml',
  'scripts/ci/affected.mjs',
  'pnpm-lock.yaml',
  'package.json',
  'unknown.txt'
);
const changes = fc.array(fc.oneof({ weight: 5, arbitrary: packagePath }, { weight: 1, arbitrary: rootPath }), { maxLength: 8 });

/** @param {ReturnType<typeof run>} result @returns {Set<string>} job/script pairs */
const pairs = (result) => new Set(result.jobs.flatMap((j) => j.scripts.map((s) => `${j.job}:${s}`)));

describe('affected properties', () => {
  it('never runs less when a path is added', () => {
    fc.assert(
      fc.property(changes, changes, (a, b) => {
        const small = pairs(run(a));
        const large = pairs(run([...a, ...b]));
        for (const pair of small) expect(large.has(pair), pair).toBe(true);
      })
    );
  });

  it('selects every dependent, every server and every reader of a selected package, and runs each reader stage', () => {
    fc.assert(
      fc.property(changes, (changed) => {
        const result = run(changed);
        if (result.mode === 'all') return;
        const selected = new Set(result.packages);
        for (const pkg of packages) {
          const dependsOnSelected = packages.some((dep) => selected.has(dep.dir) && pkg.deps.includes(dep.name));
          if (dependsOnSelected) expect(selected.has(pkg.dir), pkg.dir).toBe(true);
        }
        for (const [served, servers] of Object.entries(CI_SERVED_BY)) {
          for (const server of [servers].flat()) {
            if (selected.has(served)) expect(selected.has(server), `${served} -> ${server}`).toBe(true);
          }
        }
        // A reader counts only when its root stage is in the run: a name in
        // `readers` whose stage no job runs tests nothing.
        const reading = new Set(result.readers);
        const running = new Set(result.jobs.flatMap((j) => j.scripts));
        for (const [read, readers] of Object.entries(CI_READ_BY)) {
          for (const reader of readers) {
            if (!selected.has(read)) continue;
            expect(selected.has(reader) || reading.has(reader), `${read} read by ${reader}`).toBe(true);
            if (!reading.has(reader)) continue;
            expect(running.has(stageOf[reader]), `${reader} stage ${stageOf[reader]}`).toBe(true);
          }
        }
      })
    );
  });

  it('names only matrix jobs and their own scripts, in matrix order, and always the two checks', () => {
    fc.assert(
      fc.property(changes, (changed) => {
        const result = run(changed);
        const names = result.jobs.map((j) => j.job);
        expect(names[0]).toBe('deadcode');
        const byName = new Map(CI_JOBS.map((e) => [e.job, e.scripts.trim().split(/\s+/)]));
        const order = CI_JOBS.map((e) => e.job);
        expect(names.slice(1)).toEqual(order.filter((n) => names.includes(n)));
        for (const job of result.jobs.slice(1)) {
          const all = byName.get(job.job) ?? [];
          expect(job.scripts).toEqual(all.filter((s) => job.scripts.includes(s)));
        }
        expect(result.jobs.find((j) => j.job === 'libraries')?.scripts).toContain('test:repo-config');
      })
    );
  });

  it('does not depend on the order of the changed paths', () => {
    fc.assert(
      fc.property(changes, (changed) => {
        const forward = run(changed);
        const backward = run([...changed].reverse());
        expect(backward.jobs).toEqual(forward.jobs);
        expect(backward.packages).toEqual(forward.packages);
        expect(backward.mode).toBe(forward.mode);
      })
    );
  });

  // Why: the matrix is what the test job runs, so on scope affected it must
  // hold exactly the selected matrix jobs and scripts: one more costs a
  // runner, one less is a package the change can break that CI never tests.
  it('makes the matrix of scope affected exactly the selected jobs and scripts', () => {
    fc.assert(
      fc.property(changes, (changed) => {
        const result = run(changed);
        const matrix = ciMatrix(result, 'affected', CI_JOBS);
        const fromMatrix = new Set(matrix.include.flatMap((e) => e.scripts.split(' ').map((s) => `${e.job}:${s}`)));
        const selected = pairs(result);
        selected.delete('deadcode:check:deadcode');
        expect([...fromMatrix].sort()).toEqual([...selected].sort());
      })
    );
  });

  // Why: test:repo-config runs on every selection, so the matrix is never
  // empty and the test job never skips for that reason. The skip path (the
  // test job's `if`, the result job's one exception) stays as the guard for
  // the day that changes, since GitHub fails a run whose matrix has no entry;
  // this property says it is unreachable today, and fails when it no longer is.
  it('never builds an empty matrix of scope affected', () => {
    fc.assert(
      fc.property(changes, (changed) => {
        expect(ciMatrix(run(changed), 'affected', CI_JOBS).include.length).toBeGreaterThan(0);
      })
    );
  });
});
