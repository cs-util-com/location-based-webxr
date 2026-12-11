/**
 * Property tests for the bilateral filter (EXPERIMENTAL).
 *
 * Why these tests matter: the filter is a weighted mean of each pixel's
 * neighbours, so on any image size and any accepted sigma, tiny ones
 * included, a constant image comes back unchanged, every output stays
 * finite and within the input's range, and the input is not touched.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bilateralFilter } from './burst-denoise.js';
import { createFloatImage, type FloatImage } from './burst-image.js';

const sigma = fc.oneof(
  fc.constantFrom(1e-200, 1e-160, 1e-3),
  fc.double({ min: 0.05, max: 4, noNaN: true })
);

const image = fc
  .record({
    width: fc.integer({ min: 1, max: 9 }),
    height: fc.integer({ min: 1, max: 9 }),
    channels: fc.constantFrom(1, 3),
  })
  .chain(({ width, height, channels }) =>
    fc
      .array(fc.integer({ min: 0, max: 255 }), {
        minLength: width * height * channels,
        maxLength: width * height * channels,
      })
      .map((values): FloatImage => {
        const img = createFloatImage(width, height, channels);
        img.data.set(values);
        return img;
      })
  );

describe('bilateralFilter properties', () => {
  it('returns a constant image unchanged', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 9 }),
        fc.integer({ min: 1, max: 9 }),
        fc.integer({ min: 0, max: 255 }),
        sigma,
        sigma,
        (w, h, value, s, r) => {
          const img = createFloatImage(w, h, 1);
          img.data.fill(value);
          const out = bilateralFilter(img, s, r);
          for (const v of out.data)
            expect(Math.abs(v - value)).toBeLessThan(1e-3);
        }
      ),
      { seed: 42, numRuns: 200 }
    );
  });

  it('stays finite, within the input range, and leaves the input alone', () => {
    fc.assert(
      fc.property(image, sigma, sigma, (img, s, r) => {
        const before = Array.from(img.data);
        const out = bilateralFilter(img, s, r);
        expect(Array.from(img.data)).toEqual(before);
        expect(out.width).toBe(img.width);
        expect(out.channels).toBe(img.channels);
        const lo = Math.min(...before);
        const hi = Math.max(...before);
        for (const v of out.data) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(lo - 1e-3);
          expect(v).toBeLessThanOrEqual(hi + 1e-3);
        }
      }),
      { seed: 42, numRuns: 200 }
    );
  });
});
