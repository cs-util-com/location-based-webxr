/**
 * Tests for the package's one positive modulo.
 *
 * Why this file matters: JavaScript's `%` keeps the sign of the dividend, so
 * a negative cell index or time wraps to a negative remainder and reads
 * outside a lattice or a period. Every periodic noise and slot rule in the
 * package wraps through this helper, so a wrong result here is a seam or a
 * missed slot everywhere at once. The generated properties live in
 * `positive-mod.property.test.ts`.
 */
import { describe, expect, it } from 'vitest';

import { positiveMod } from './positive-mod.js';

describe('positiveMod', () => {
  // WHY THIS TEST MATTERS: negative indices are the whole reason the helper
  // exists; `-1 % 4` is -1 in JavaScript, not 3.
  it('wraps negative values into [0, m)', () => {
    expect(positiveMod(-1, 4)).toBe(3);
    expect(positiveMod(-4, 4)).toBe(0);
    expect(positiveMod(-9, 4)).toBe(3);
    expect(positiveMod(5, 4)).toBe(1);
    expect(positiveMod(-0.25, 8192)).toBe(8191.75);
  });

  // WHY THIS TEST MATTERS: a remainder that rounds up to m itself would be a
  // cell index one past the lattice; a negative value smaller than an ulp of
  // m must still land below m.
  it('stays below m for a negative value smaller than an ulp of m', () => {
    expect(positiveMod(-1e-20, 8192)).toBe(0);
  });
});
