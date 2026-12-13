/**
 * Property specs for the package's one positive modulo.
 *
 * Why this file matters: the fixed examples in `positive-mod.test.ts` pin the
 * known cases; these properties sweep the whole input range, where a
 * remainder that rounds up to the modulus or an inexact integer wrap would
 * read one cell outside a lattice or a period.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { positiveMod } from './positive-mod.js';

describe('positiveMod properties', () => {
  // WHY THIS TEST MATTERS: a remainder that rounds up to m itself would be a
  // cell index one past the lattice; the result must stay below m for any
  // finite value and positive modulus.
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
