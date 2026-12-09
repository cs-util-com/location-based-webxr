/**
 * Property tests for the lanczos3 warp (EXPERIMENTAL).
 *
 * Why these tests matter: the warp normalises its 36 weights to sum 1 and
 * repeats the edge pixel beyond the border. If either slips, a flat wall
 * comes out brighter, darker or banded after the warp, and the merge
 * reads that as scene content. A constant image must warp to the same
 * constant through any homography, inside the frame and outside it.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createFloatImage } from './burst-image.js';
import type { Homography } from './burst-homography.js';
import { warpByHomography } from './burst-warp.js';

const near = (lo: number, hi: number) =>
  fc.double({ min: lo, max: hi, noNaN: true });

const homography: fc.Arbitrary<Homography> = fc
  .tuple(
    near(0.8, 1.2),
    near(-0.2, 0.2),
    near(-8, 8),
    near(-0.2, 0.2),
    near(0.8, 1.2),
    near(-8, 8),
    near(-2e-3, 2e-3),
    near(-2e-3, 2e-3)
  )
  .map(([a, b, c, d, e, f, g, i]) => [a, b, c, d, e, f, g, i, 1] as const);

describe('the lanczos3 warp', () => {
  it('warps a constant image to the same constant', () => {
    fc.assert(
      fc.property(
        homography,
        fc.integer({ min: 1, max: 4 }),
        fc.array(near(0, 255), { minLength: 4, maxLength: 4 }),
        (h, channels, values) => {
          const frame = createFloatImage(12, 10, channels);
          for (let i = 0; i < frame.data.length; i++)
            frame.data[i] = values[i % channels]!;
          const { image } = warpByHomography(frame, h);
          for (let i = 0; i < image.data.length; i++)
            expect(image.data[i]).toBeCloseTo(values[i % channels]!, 2);
        }
      ),
      { numRuns: 60 }
    );
  });
});
