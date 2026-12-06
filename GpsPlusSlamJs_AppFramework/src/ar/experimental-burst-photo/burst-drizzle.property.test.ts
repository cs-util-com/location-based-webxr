/**
 * Property tests for the drizzle merge (EXPERIMENTAL).
 *
 * Why these tests matter: drizzle must conserve what it drops. Every input
 * pixel lands as a drop of area (pixfrac * scale)^2 output pixels, and the
 * output is a weighted mean, so a flat scene stays flat. A slip in the
 * overlap arithmetic loses or doubles weight at some scale and drop size
 * that a fixed example does not hit.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { drizzle } from './burst-drizzle.js';
import { createFloatImage } from './burst-image.js';
import { IDENTITY_TRANSFORM } from './burst-transform.js';

const setup = fc.record({
  width: fc.integer({ min: 1, max: 12 }),
  height: fc.integer({ min: 1, max: 12 }),
  scale: fc.integer({ min: 1, max: 4 }),
  pixfrac: fc.double({ min: 0.05, max: 1, noNaN: true }),
  frames: fc.integer({ min: 1, max: 4 }),
  value: fc.double({ min: 0, max: 255, noNaN: true }),
});

describe('drizzle conservation', () => {
  it('identity drops keep their full area and a flat scene stays flat', () => {
    fc.assert(
      fc.property(setup, ({ width, height, scale, pixfrac, frames, value }) => {
        const img = createFloatImage(width, height, 1);
        img.data.fill(value);
        const inputs = Array.from({ length: frames }, () => ({
          image: img,
          transform: IDENTITY_TRANSFORM,
        }));
        const out = drizzle(inputs, { width, height, scale, pixfrac });
        let total = 0;
        for (const w of out.weights) total += w;
        const expected = frames * width * height * (pixfrac * scale) ** 2;
        // The weight sum is a float32 accumulation of thousands of drops,
        // so it drifts with its own size and the bound is relative. A lost
        // or doubled drop moves the sum by (pixfrac * scale)^2, at least
        // 170x this bound anywhere in the arbitrary.
        expect(Math.abs(total - expected)).toBeLessThan(1e-5 * expected + 1e-9);
        const off = Array.from(out.weights).flatMap((w, i) =>
          w > 0 && Math.abs(out.image.data[i]! - value) > 1e-3 ? [i] : []
        );
        expect(off).toEqual([]);
      })
    );
  });
});
