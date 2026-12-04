/**
 * Tests for `runAllThenThrow`, the teardown helper that runs every step.
 *
 * Why this test matters: teardown chains release module-wide singletons
 * (the replay scene, visualizer scene sources, rAF loops). A chain that
 * stops at the first throw leaves the later ones behind, so every step
 * must run, and the caller must still learn that one failed.
 */

import { describe, it, expect, vi } from 'vitest';
import { runAllThenThrow } from './run-all-then-throw';

describe('runAllThenThrow', () => {
  it('runs every step in order when none throws', () => {
    const calls: string[] = [];
    runAllThenThrow([() => calls.push('a'), () => calls.push('b')]);
    expect(calls).toEqual(['a', 'b']);
  });

  it('runs the steps after a throw and rethrows the first error', () => {
    const first = new Error('first');
    const last = vi.fn();
    expect(() =>
      runAllThenThrow([
        () => {
          throw first;
        },
        () => {
          throw new Error('second');
        },
        last,
      ])
    ).toThrow(first);
    expect(last).toHaveBeenCalledTimes(1);
  });

  it('rethrows a thrown non-Error value as it is, even a falsy one', () => {
    // Why: a step may throw `undefined` or `0`; the helper must not take
    // that for "no failure".
    const nothing: unknown = undefined;
    let caught: unknown = 'not thrown';
    try {
      runAllThenThrow([
        () => {
          throw nothing;
        },
      ]);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeUndefined();
  });

  it('does nothing for no steps', () => {
    expect(() => runAllThenThrow([])).not.toThrow();
  });
});
