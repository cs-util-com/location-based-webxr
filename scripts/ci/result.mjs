// The verdict of the `CI result` job in ci.yml: green only when every job it
// waits for succeeded, or when the one exception holds, a test job skipped
// because the select job found no matrix entry to run. A pure core plus a
// thin CLI that reads `toJSON(needs)` from the RESULTS variable.

import { pathToFileURL } from 'node:url';

/** The job that the select job may leave with nothing to run. */
const MATRIX_JOB = 'test';
const SELECT_JOB = 'select';

/**
 * @param {unknown} needs - the workflow's `needs` context: job id ->
 *   `{ result, outputs }`
 * @returns {{ ok: boolean, problems: string[] }} `problems` names each job
 *   that did not pass, as `<job>: <result>`
 */
export function ciResult(needs) {
  if (needs === null || typeof needs !== 'object' || Object.keys(needs).length === 0) {
    return { ok: false, problems: ['no job results to read'] };
  }
  const jobs = /** @type {Record<string, { result?: unknown, outputs?: Record<string, unknown> } | null>} */ (needs);
  const select = jobs[SELECT_JOB];
  const emptySelection = select?.result === 'success' && select.outputs?.empty === 'true';
  /** @type {string[]} */
  const problems = [];
  for (const [id, job] of Object.entries(jobs)) {
    const result = job?.result;
    if (result === 'success') continue;
    if (id === MATRIX_JOB && result === 'skipped' && emptySelection) continue;
    problems.push(`${id}: ${typeof result === 'string' ? result : 'no result'}`);
  }
  return { ok: problems.length === 0, problems };
}

/**
 * How much of the matrix the run tested, from the select job's outputs: on
 * scope affected a green verdict covers the selected entries only.
 *
 * @param {unknown} needs - the workflow's `needs` context
 * @returns {string} `scope <scope>, <n> matrix entries`, or `scope unknown`
 *   when the select job left no scope or no readable matrix
 */
export function runScope(needs) {
  const unknown = 'scope unknown';
  if (needs === null || typeof needs !== 'object') return unknown;
  const outputs = /** @type {Record<string, { outputs?: Record<string, unknown> } | null>} */ (needs)[SELECT_JOB]?.outputs;
  const scope = outputs?.scope;
  if (typeof scope !== 'string' || scope === '' || typeof outputs?.matrix !== 'string') return unknown;
  /** @type {unknown} */
  let matrix;
  try {
    matrix = JSON.parse(outputs.matrix);
  } catch {
    return unknown;
  }
  const include = /** @type {{ include?: unknown } | null} */ (matrix)?.include;
  if (!Array.isArray(include)) return unknown;
  return `scope ${scope}, ${include.length} matrix ${include.length === 1 ? 'entry' : 'entries'}`;
}

function main() {
  const raw = process.env.RESULTS ?? '';
  console.log(raw);
  /** @type {unknown} */
  let needs;
  try {
    needs = JSON.parse(raw);
  } catch {
    console.error('ci-result: RESULTS is not JSON');
    return 1;
  }
  const verdict = ciResult(needs);
  for (const problem of verdict.problems) console.error(`ci-result: ${problem}`);
  console.log(`ci-result: ${runScope(needs)}`);
  if (verdict.ok) console.log('ci-result: every job passed');
  return verdict.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
