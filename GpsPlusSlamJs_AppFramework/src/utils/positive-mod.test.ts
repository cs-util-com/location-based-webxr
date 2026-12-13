/**
 * Tests for the package's one positive modulo.
 *
 * Why this file matters: JavaScript's `%` keeps the sign of the dividend, so
 * a negative cell index or time wraps to a negative remainder and reads
 * outside a lattice or a period. Every periodic noise and slot rule in the
 * package wraps through this helper, so a wrong result here is a seam or a
 * missed slot everywhere at once.
 */
import fc from 'fast-check';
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
  // cell index one past the lattice; the result must stay below m even for
  // a negative value smaller than an ulp of m.
  it('stays in [0, m) for any finite value and positive modulus', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -1e12, max: 1e12, noNaN: true }),
        fc.double({ min: 1e-3, max: 1e6, noNaN: true }),
        (v, m) => {
          const r = positiveMod(v, m);
          expect(r).toBeGreaterThanOrEqual(0);
          expect(r).toBeLessThan(m);
        }
      )
    );
    expect(positiveMod(-1e-20, 8192)).toBe(0);
  });

  // WHY THIS TEST MATTERS: the periodic noises wrap integer cell indices and
  // need the exact lattice cell back, not a float near it.
  it('is exact on integers: v minus the result is a multiple of m', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -1_000_000, max: 1_000_000 }),
        fc.integer({ min: 1, max: 10_000 }),
        (v, m) => {
          const r = positiveMod(v, m);
          expect(Number.isInteger(r)).toBe(true);
          // `=== 0`, since a negative multiple leaves -0, which toBe tells
          // apart from 0.
          expect((v - r) % m === 0).toBe(true);
        }
      )
    );
  });
});
