/**
 * Why this test matters: a height tile has holes (NaN) where nothing was
 * measured. If they counted, a town under its sea with a hole beside it would
 * be drawn as water.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { isLowCountry } from './ground-base-colour.js';

const height = fc.oneof(
  fc.double({ min: -20, max: 20, noNaN: true }),
  fc.constant(NaN)
);

describe('isLowCountry on any heights', () => {
  it('counts the known heights alone, one in fifty under the sea', () => {
    fc.assert(
      fc.property(fc.array(height, { maxLength: 300 }), (heights) => {
        const known = heights.filter((h) => !Number.isNaN(h));
        const low = known.filter((h) => h < -2.5).length;
        expect(isLowCountry(heights)).toBe(low > known.length * 0.02);
      })
    );
  });
});
