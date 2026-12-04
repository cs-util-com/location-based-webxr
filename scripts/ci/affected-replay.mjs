// Replays the CI selector (affected.mjs) over the merges into a main line:
// for each of the newest merges, the files it brought in (its diff against
// its first parent) run through the selector with today's packages and
// matrix. The counts say how often a change-based CI run would have run the
// whole set, nothing beyond the always-run checks, or which closure sizes.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { MAIN_LINES } from '../test-changed/select.mjs';
import { workspacePackages } from '../test-changed/workspace-tree.mjs';
import { PROJECTS } from '../test-timing/projects.mjs';
import { affected, changedPathsArgs, packageStages, parseChangedPaths } from './affected.mjs';
import { CI_JOBS } from './jobs.mjs';

/**
 * The first of the local gate's `MAIN_LINES` this clone resolves, or null:
 * the GitHub remote is `origin2` in some clones and `origin` in others.
 *
 * @param {(ref: string) => boolean} resolves
 * @returns {string | null}
 */
export function firstMainLine(resolves) {
  return MAIN_LINES.find(resolves) ?? null;
}

/**
 * @typedef {{
 *   merges: number,
 *   whole: number,
 *   none: number,
 *   docsOnly: number,
 *   packageRuns: number,
 *   closureSizes: Record<number, number>,
 *   wholeReasons: Record<string, number>,
 * }} ReplaySummary
 * `none`: no package and no doc-only markdown (only the always-run checks);
 * `docsOnly`: doc-only markdown and no package; `packageRuns`: at least one
 * package, counted by the size of its closure in `closureSizes`.
 */

/**
 * @param {readonly import('./affected.mjs').Affected[]} results
 * @returns {ReplaySummary}
 */
export function summarizeReplay(results) {
  /** @type {ReplaySummary} */
  const summary = { merges: results.length, whole: 0, none: 0, docsOnly: 0, packageRuns: 0, closureSizes: {}, wholeReasons: {} };
  for (const r of results) {
    if (r.mode === 'all') {
      summary.whole++;
      const reason = r.reason ?? '';
      summary.wholeReasons[reason] = (summary.wholeReasons[reason] ?? 0) + 1;
    } else if (r.packages.length > 0) {
      summary.packageRuns++;
      summary.closureSizes[r.packages.length] = (summary.closureSizes[r.packages.length] ?? 0) + 1;
    } else if (r.docsOnly.length > 0) {
      summary.docsOnly++;
    } else {
      summary.none++;
    }
  }
  return summary;
}

/**
 * @param {ReplaySummary} s
 * @param {string} ref
 * @returns {string}
 */
export function formatReplay(s, ref) {
  const reasons = Object.entries(s.wholeReasons)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([reason, n]) => `${reason} ${n}`)
    .join(', ');
  const sizes = Object.entries(s.closureSizes)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([size, n]) => `${size}: ${n}`)
    .join(', ');
  return [
    `ci-affected replay: the last ${s.merges} merges into ${ref}`,
    `- whole set: ${s.whole}${reasons ? ` (${reasons})` : ''}`,
    `- no package: ${s.none}`,
    `- doc-only markdown: ${s.docsOnly}`,
    `- package selections: ${s.packageRuns}${sizes ? `, closure sizes ${sizes}` : ''}`,
  ].join('\n');
}

/**
 * `git` arguments listing the newest merges on the first-parent line of `ref`.
 *
 * @param {string} ref
 * @param {number} count
 * @returns {string[]}
 */
export function mergeListArgs(ref, count) {
  return ['log', '--merges', '--first-parent', '--format=%H', '-n', String(count), '--end-of-options', ref];
}

const USAGE = 'usage: node scripts/ci/affected-replay.mjs [--ref <main line>] [--merges <count>]';

/** @param {string[]} argv */
function main(argv) {
  /** @type {string | null} */
  let ref = null;
  let count = 80;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--ref' && argv[i + 1]) ref = argv[++i];
    else if (argv[i] === '--merges' && /^[1-9]\d*$/.test(argv[i + 1] ?? '')) count = Number(argv[++i]);
    else {
      console.error(USAGE);
      return 2;
    }
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const git = (/** @type {string[]} */ args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (ref === null) {
    ref = firstMainLine((line) => {
      try {
        git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${line}^{commit}`]);
        return true;
      } catch {
        return false;
      }
    });
    if (ref === null) {
      console.error(`${USAGE}\nnone of ${MAIN_LINES.join(', ')} resolves in this clone; name one with --ref`);
      return 2;
    }
  }
  const packages = workspacePackages(root);
  const stageOf = packageStages(PROJECTS, packages);
  const merges = git(mergeListArgs(ref, count)).split('\n').map((l) => l.trim()).filter((l) => l !== '');
  const results = merges.map((merge) =>
    affected({ changed: parseChangedPaths(git(changedPathsArgs(`${merge}^1`, merge))), packages, stageOf, jobs: CI_JOBS })
  );
  console.log(formatReplay(summarizeReplay(results), ref));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
