// Why this test matters: the replay's counts are the evidence for switching
// the selection on, so a miscount (a doc-only change counted as "no package",
// a whole-set run counted by its package list) would argue for a cut the
// history does not support.
import { describe, expect, it } from 'vitest';

import { firstMainLine, formatReplay, mergeListArgs, summarizeReplay } from './affected-replay.mjs';

/** @param {Partial<import('./affected.mjs').Affected>} over */
const result = (over) => ({
  mode: 'packages',
  reason: null,
  changed: [],
  docsOnly: [],
  rootFiles: [],
  packages: [],
  jobs: [{ job: 'deadcode', scripts: ['check:deadcode'] }],
  ...over,
});

describe('summarizeReplay', () => {
  it('counts whole-set runs, runs with no package, doc-only runs and the closure sizes', () => {
    const summary = summarizeReplay([
      result({ mode: 'all', reason: 'pnpm-lock.yaml', packages: ['A', 'B', 'C'] }),
      result({ mode: 'all', reason: 'pnpm-lock.yaml', packages: ['A', 'B', 'C'] }),
      result({ mode: 'all', reason: 'scripts/x.mjs', packages: ['A', 'B', 'C'] }),
      result({}),
      result({ docsOnly: ['A'] }),
      result({ packages: ['A'] }),
      result({ packages: ['A', 'B'], docsOnly: ['C'] }),
      result({ packages: ['B'] }),
    ]);
    expect(summary).toEqual({
      merges: 8,
      whole: 3,
      none: 1,
      docsOnly: 1,
      packageRuns: 3,
      closureSizes: { 1: 2, 2: 1 },
      wholeReasons: { 'pnpm-lock.yaml': 2, 'scripts/x.mjs': 1 },
    });
  });

  it('prints one line per count', () => {
    const text = formatReplay(
      { merges: 2, whole: 1, none: 0, docsOnly: 0, packageRuns: 1, closureSizes: { 3: 1 }, wholeReasons: { 'pnpm-lock.yaml': 1 } },
      'origin2/main'
    );
    expect(text.split('\n')).toEqual([
      'ci-affected replay: the last 2 merges into origin2/main',
      '- whole set: 1 (pnpm-lock.yaml 1)',
      '- no package: 0',
      '- doc-only markdown: 0',
      '- package selections: 1, closure sizes 3: 1',
    ]);
  });
});

describe('the merges the replay reads', () => {
  // First parent only: the merges into main, not the merges inside a branch.
  // The ref comes after --end-of-options, so it is never read as an option.
  it('lists the newest merges on the first-parent line', () => {
    expect(mergeListArgs('origin2/main', 80)).toEqual([
      'log',
      '--merges',
      '--first-parent',
      '--format=%H',
      '-n',
      '80',
      '--end-of-options',
      'origin2/main',
    ]);
  });
});

describe('the main line the replay reads by default', () => {
  // The GitHub remote is origin2 in some clones and origin in others.
  it('takes the first main line this clone resolves', () => {
    expect(firstMainLine((ref) => ref === 'origin/main' || ref === 'main')).toBe('origin/main');
    expect(firstMainLine(() => false)).toBeNull();
  });
});
