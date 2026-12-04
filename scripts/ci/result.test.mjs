// Why this test matters: `CI result` is the one check a reader or a branch
// rule looks at. With the selection on, the test job is skipped when the
// selection holds no matrix entry, so a skipped test job may read green, but
// only then: a skipped job anywhere else, or a cancelled or failed one, is a
// part of the run that did not pass, and reading it green would let a red
// package through.
import { describe, expect, it } from 'vitest';

import { ciResult, runScope } from './result.mjs';

/**
 * @param {string} test - the test job's result
 * @param {Record<string, string>} [selectOutputs]
 * @param {{ deadcode?: string, select?: string }} [over]
 */
const needs = (test, selectOutputs = { empty: 'false' }, over = {}) => ({
  deadcode: { result: over.deadcode ?? 'success', outputs: {} },
  select: { result: over.select ?? 'success', outputs: selectOutputs },
  test: { result: test, outputs: {} },
});

describe('ciResult', () => {
  it('is green when every job succeeded', () => {
    expect(ciResult(needs('success'))).toEqual({ ok: true, problems: [] });
  });

  it('is green when the selection is empty and the test job was skipped', () => {
    expect(ciResult(needs('skipped', { empty: 'true' })).ok).toBe(true);
  });

  it.each(['failure', 'cancelled', 'skipped'])('is red when the selected test job ends %s', (result) => {
    const verdict = ciResult(needs(result));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems).toEqual([`test: ${result}`]);
  });

  it('is red when the selection is empty but the select job did not succeed', () => {
    expect(ciResult(needs('skipped', { empty: 'true' }, { select: 'failure' })).ok).toBe(false);
  });

  it('is red when the select job failed, so the test job never ran', () => {
    const verdict = ciResult(needs('skipped', {}, { select: 'failure' }));
    expect(verdict.ok).toBe(false);
    expect(verdict.problems).toEqual(['select: failure', 'test: skipped']);
  });

  // Only the test job may be skipped, and only for an empty selection.
  it('is red when another job was skipped, even on an empty selection', () => {
    expect(ciResult(needs('skipped', { empty: 'true' }, { deadcode: 'skipped' })).problems).toEqual(['deadcode: skipped']);
  });

  it.each([
    ['no jobs', {}],
    ['not an object', null],
    ['a job without a result', { deadcode: {} }],
  ])('is red on input it cannot read: %s', (_name, input) => {
    expect(ciResult(input).ok).toBe(false);
  });
});

// Why: on scope affected a green verdict covers the selected entries only,
// so the one check a reader looks at says how much of the matrix it covered.
describe('runScope', () => {
  it('names the scope and how many matrix entries the test job ran', () => {
    const matrix = JSON.stringify({ include: [{ job: 'libraries' }, { job: 'osm-demo-1' }] });
    expect(runScope(needs('success', { scope: 'affected', matrix, empty: 'false' }))).toBe('scope affected, 2 matrix entries');
  });

  it('says one entry in the singular', () => {
    const matrix = JSON.stringify({ include: [{ job: 'libraries' }] });
    expect(runScope(needs('success', { scope: 'all', matrix }))).toBe('scope all, 1 matrix entry');
  });

  it.each([
    ['no select job', {}],
    ['no scope output', needs('success', {})],
    ['a matrix that is not JSON', needs('success', { scope: 'affected', matrix: '{' })],
    ['not an object', null],
  ])('says the scope is unknown on %s', (_name, input) => {
    expect(runScope(input)).toBe('scope unknown');
  });
});
