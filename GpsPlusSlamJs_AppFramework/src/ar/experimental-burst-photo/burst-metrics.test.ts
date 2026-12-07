import { describe, expect, it } from 'vitest';

import { createFloatImage } from './burst-image.js';
import { psnr, ssim } from './burst-metrics.js';

function textured(width: number, height: number, seed = 1) {
  const img = createFloatImage(width, height, 1);
  let s = seed;
  for (let i = 0; i < img.data.length; i++) {
    s = (s * 1103515245 + 12345) % 2147483648;
    img.data[i] = 40 + (s % 160);
  }
  return img;
}

describe('psnr', () => {
  // Why this test matters: every verdict of the experiment is a PSNR
  // difference; the formula must match 10 log10(peak^2 / MSE).
  it('is infinite for identical images and 20 log10(255 / 5) for a constant error of 5', () => {
    const a = textured(16, 16);
    expect(psnr(a, a)).toBe(Infinity);
    const b = createFloatImage(16, 16, 1);
    for (let i = 0; i < b.data.length; i++) b.data[i] = a.data[i]! + 5;
    expect(psnr(a, b)).toBeCloseTo(20 * Math.log10(255 / 5), 9);
  });

  // Why this test matters: the border is excluded where fewer frames cover
  // it; the margin must really leave those pixels out.
  it('ignores pixels inside the margin', () => {
    const a = textured(16, 16);
    const b = createFloatImage(16, 16, 1);
    b.data.set(a.data);
    b.data[0] = 0;
    expect(psnr(a, b, { margin: 1 })).toBe(Infinity);
    expect(psnr(a, b)).toBeLessThan(Infinity);
  });

  // Why this test matters: comparing images of different shapes would read
  // past one buffer and report a meaningless number.
  it('rejects images of different shape', () => {
    expect(() => psnr(createFloatImage(4, 4), createFloatImage(4, 5))).toThrow(
      RangeError
    );
  });
});

describe('ssim', () => {
  // Why this test matters: SSIM is the second metric of every verdict; it
  // must be 1 for identical images, drop for noise, and not reward a
  // brightness offset as much as an exact copy.
  it('is 1 for identical images and drops below 1 for a noisy copy', () => {
    const a = textured(32, 32);
    expect(ssim(a, a)).toBeCloseTo(1, 9);
    const noisy = createFloatImage(32, 32, 1);
    const n = textured(32, 32, 7);
    for (let i = 0; i < a.data.length; i++) {
      noisy.data[i] = a.data[i]! + (n.data[i]! - 120) * 0.3;
    }
    const s = ssim(a, noisy);
    expect(s).toBeLessThan(0.99);
    expect(s).toBeGreaterThan(0);
  });

  // Why this test matters: a blurred copy must score lower than the
  // original against itself, or the metric cannot see motion blur.
  it('scores a blurred copy lower than a sharp one', () => {
    const a = textured(32, 32);
    const blurred = createFloatImage(32, 32, 1);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const l = a.data[y * 32 + Math.max(0, x - 1)]!;
        const r = a.data[y * 32 + Math.min(31, x + 1)]!;
        blurred.data[y * 32 + x] = (l + a.data[y * 32 + x]! + r) / 3;
      }
    }
    expect(ssim(a, blurred)).toBeLessThan(0.9);
  });
});
