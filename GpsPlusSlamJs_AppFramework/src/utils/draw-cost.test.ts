/**
 * WHY THESE TESTS MATTER: status lines and perf reports use draw calls and
 * triangle counts to measure culling efficiency. A formatter that prints zero
 * before the first render would make "not measured yet" indistinguishable from
 * "measured as nothing", hiding a broken render.
 */

import { describe, expect, it } from 'vitest';

import { describeDrawCost } from './draw-cost.js';

describe('describeDrawCost', () => {
  it('reports calls and triangles for a drawn frame', () => {
    expect(describeDrawCost({ calls: 7, triangles: 1234 })).toBe(
      '7 draws / 1,234 tri'
    );
  });

  it('separates thousands, because the comparisons are six figures', () => {
    // Status lines are read at a glance; an unseparated six-figure digit string
    // cannot be.
    expect(describeDrawCost({ calls: 412, triangles: 1_284_930 })).toBe(
      '412 draws / 1,284,930 tri'
    );
  });

  it('says nothing before a frame has been drawn', () => {
    // Not "0 draws": before the first render, "the renderer has drawn nothing"
    // and "the renderer drew a frame containing nothing" are different claims,
    // and only the second is a defect.
    expect(describeDrawCost(undefined)).toBe('');
    expect(describeDrawCost({ calls: 0, triangles: 0 })).toBe('');
  });
});
