/**
 * Property tests for the image metrics (EXPERIMENTAL).
 *
 * Why these tests matter: every verdict of the sweep is a PSNR or SSIM
 * difference, so the metrics must hold their fixed points on any image:
 * an image against itself scores Infinity and 1, and the scores do not
 * depend on the argument order.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createFloatImage } from './burst-image.js';
import { psnr, ssim } from './burst-metrics.js';

const image = fc
  .record({
    width: fc.integer({ min: 4, max: 16 }),
    height: fc.integer({ min: 4, max: 16 }),
  })
  .chain(({ width, height }) =>
    fc
      .array(fc.integer({ min: 0, max: 255 }), {
        minLength: width * height,
        maxLength: width * height,
      })
      .map((values) => {
        const img = createFloatImage(width, height, 1);
        img.data.set(values);
        return img;
      })
  );

describe('metric fixed points', () => {
  it('an image against itself scores Infinity and 1', () => {
    fc.assert(
      fc.property(image, (img) => {
        expect(psnr(img, img)).toBe(Infinity);
        expect(ssim(img, img)).toBeCloseTo(1, 6);
      })
    );
  });

  it('the scores are symmetric', () => {
    fc.assert(
      fc.property(image, (a) => {
        const b = { ...a, data: a.data.map((v) => 255 - v) };
        expect(psnr(a, b)).toBeCloseTo(psnr(b, a), 9);
        expect(ssim(a, b)).toBeCloseTo(ssim(b, a), 9);
      })
    );
  });
});
