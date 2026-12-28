import { describe, expect, it } from 'vitest';

import { distance, evenlySpaced, requirePositive } from './spacing.js';

describe('spacing', () => {
  // Why: which photos a dense piece keeps is decided here. Both ends must
  // stay, or the seams between two pieces lose their photos.
  it('spreads a choice evenly and keeps both ends', () => {
    expect(evenlySpaced([0, 1, 2, 3, 4], 3)).toEqual([0, 2, 4]);
    expect(evenlySpaced([0, 1, 2], 3)).toEqual([0, 1, 2]);
    expect(evenlySpaced([0, 1, 2], 1.9)).toEqual([0]);
    expect(() => evenlySpaced([0], 0)).toThrow(RangeError);
    expect(() => evenlySpaced([0], Number.NaN)).toThrow(RangeError);
  });

  // Why: a NaN that passes this guard makes a plan with no pieces at all.
  it('refuses what is not a positive finite number, by name', () => {
    expect(() => requirePositive('windowM', 0.1)).not.toThrow();
    for (const v of [0, -1, Number.NaN, Infinity]) {
      expect(() => requirePositive('windowM', v)).toThrow(/windowM/);
    }
  });

  // Why: every length along a walk is a sum of these.
  it('measures the straight line between two points', () => {
    expect(distance([1, 1, 1], [1, 4, 5])).toBe(5);
  });
});
