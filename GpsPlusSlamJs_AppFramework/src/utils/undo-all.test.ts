/**
 * Why these tests matter: a view that is built step by step frees itself from
 * a list of undo steps, some of which free GPU memory. A loop that stops at
 * the first throw leaks everything made before that step, and one that
 * swallows it hides why.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { undoAll } from './undo-all.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('undoAll', () => {
  // Why: what was made last may rest on what was made before it.
  it('runs the steps last first, once, and leaves the list empty', () => {
    const calls: string[] = [];
    const undo = [() => calls.push('a'), () => calls.push('b')];
    undoAll(undo, 'the view');
    undoAll(undo, 'the view');
    expect(calls).toEqual(['b', 'a']);
    expect(undo).toEqual([]);
  });

  it('runs every step past the ones that throw, with a warning each', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const calls: string[] = [];
    const first = new Error('first');
    undoAll(
      [
        () => calls.push('a'),
        () => {
          throw new Error('second');
        },
        () => calls.push('b'),
        () => {
          throw first;
        },
      ],
      'the view'
    );
    expect(calls).toEqual(['b', 'a']);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0]?.join(' ')).toContain('the view');
    expect(warn.mock.calls[0]).toContain(first);
  });

  // Why: a view's dispose may be called again from one of its own steps (a
  // context loss it forces); the rest must not run twice.
  it('is safe to call from one of its steps', () => {
    const calls: string[] = [];
    const undo: (() => void)[] = [];
    undo.push(
      () => calls.push('a'),
      () => {
        undoAll(undo, 'the view');
        calls.push('b');
      }
    );
    undoAll(undo, 'the view');
    expect(calls).toEqual(['b', 'a']);
  });
});
