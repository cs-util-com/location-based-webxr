import { describe, expect, it } from 'vitest';
import { createFloatImage, type FloatImage } from './burst-image.js';
import {
  applyHomography,
  homographyFromTransform,
  invertHomography,
  type Homography,
} from './burst-homography.js';
import { lanczos3, warpBand, warpByHomography } from './burst-warp.js';

const SIZE = 128;

/** Error function (Abramowitz and Stegun 7.1.26, error under 1.5e-7). */
function erf(x: number): number {
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-a * a);
  return s * y;
}

/** A vertical step from 40 to 200 at x = 64.3, blurred by a Gaussian of `sigma` px, point-sampled at pixel centres. */
function edgeImage(sigma: number): FloatImage {
  const img = createFloatImage(SIZE, SIZE, 1);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const d = (x + 0.5 - 64.3) / (sigma * Math.SQRT2);
      img.data[y * SIZE + x] = 40 + 160 * 0.5 * (1 + erf(d));
    }
  }
  return img;
}

/** Mean 10-90 % rise width of the rows 40..87 across the edge, crossings found by linear interpolation. */
function edgeWidth(img: FloatImage): number {
  const lo = 40 + 0.1 * 160;
  const hi = 40 + 0.9 * 160;
  let sum = 0;
  let rows = 0;
  for (let y = 40; y < 88; y++) {
    const row = (x: number) => img.data[y * SIZE + x]!;
    const cross = (level: number): number => {
      for (let x = 50; x < 80; x++) {
        const a = row(x);
        const b = row(x + 1);
        if (a < level && b >= level) return x + (level - a) / (b - a);
      }
      return NaN;
    };
    sum += cross(hi) - cross(lo);
    rows += 1;
  }
  return sum / rows;
}

/** The worst-case half-pixel shift plus a small roll. */
const FORWARD: Homography = homographyFromTransform(
  { dx: 0.5, dy: 0.5, rotationRad: 0.003 },
  SIZE,
  SIZE
);

describe('lanczos3', () => {
  // Why this test matters: the warp's sharpness comes from this kernel; it
  // must be 1 at 0, vanish at the other integers and beyond 3.
  it('is the windowed sinc with support 3', () => {
    expect(lanczos3(0)).toBeCloseTo(1, 6);
    for (const k of [1, 2, -1, -2, 3, 3.5, -4]) {
      expect(Math.abs(lanczos3(k))).toBeLessThan(1e-6);
    }
    expect(lanczos3(0.5)).toBeCloseTo(0.6079, 3);
  });
});

describe('warpByHomography', () => {
  // Why this test matters: the merge resamples every frame once at 1x; a
  // bilinear resample blurs a half-pixel-shifted edge by about a fifth,
  // which throws away the detail the burst is meant to keep. Lanczos3
  // must keep a warped-and-back edge's 10-90 % width within 3 %.
  it('keeps the 10-90 % width of an edge warped forward and back within 3 %', () => {
    const edge = edgeImage(1);
    const before = edgeWidth(edge);
    const there = warpByHomography(edge, FORWARD).image;
    const back = warpByHomography(there, invertHomography(FORWARD)!).image;
    const after = edgeWidth(back);
    expect(Math.abs(after / before - 1)).toBeLessThan(0.03);
  });

  // Why this test matters: the warp must place each sample where the map
  // says (reference pixel p shows frame point H p), or registration
  // accuracy is lost on the way to the merge. A tenth of a grey level on
  // a 40-level wave is lanczos3's own interpolation error; a sample half a
  // pixel off would miss by several grey levels.
  it('samples a smooth image at the mapped point', () => {
    const f = (x: number, y: number) =>
      100 + 40 * Math.sin(x / 9) * Math.cos(y / 7);
    const img = createFloatImage(SIZE, SIZE, 1);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++)
        img.data[y * SIZE + x] = f(x + 0.5, y + 0.5);
    }
    const { image, valid } = warpByHomography(img, FORWARD);
    let worst = 0;
    for (let y = 10; y < SIZE - 10; y++) {
      for (let x = 10; x < SIZE - 10; x++) {
        const [fx, fy] = applyHomography(FORWARD, x + 0.5, y + 0.5);
        expect(valid[y * SIZE + x]).toBe(1);
        worst = Math.max(
          worst,
          Math.abs(image.data[y * SIZE + x]! - f(fx, fy))
        );
      }
    }
    expect(worst).toBeLessThan(0.1);
  });

  // Why this test matters: pixels that map outside the frame hold no
  // data; the merge must see them as missing, not as a smeared border.
  it('marks samples outside the frame invalid', () => {
    const img = edgeImage(1);
    const shift = homographyFromTransform(
      { dx: -20, dy: 0, rotationRad: 0 },
      SIZE,
      SIZE
    );
    const { valid } = warpByHomography(img, shift);
    expect(valid[10 * SIZE + 5]).toBe(1);
    expect(valid[10 * SIZE + SIZE - 5]).toBe(0);
  });

  // Why this test matters: the pipeline warps in row bands to bound its
  // memory; a band must equal the same rows of the whole warp.
  it('gives the same rows in a band as in the whole image', () => {
    const img = edgeImage(1.5);
    const whole = warpByHomography(img, FORWARD);
    const map = (x: number, y: number, out: Float64Array) => {
      const [fx, fy] = applyHomography(FORWARD, x, y);
      out[0] = fx;
      out[1] = fy;
    };
    const band = warpBand(img, map, SIZE, 30, 50);
    expect(band.image.height).toBe(20);
    for (let i = 0; i < SIZE * 20; i++) {
      expect(band.image.data[i]).toBeCloseTo(
        whole.image.data[30 * SIZE + i]!,
        5
      );
      expect(band.valid[i]).toBe(whole.valid[30 * SIZE + i]);
    }
  });
});

describe('the warp validity mask', () => {
  // Why this test matters: the trimmed mean trusts the mask. A point past
  // the frame's border has no pixel behind it and must be missing, while
  // the outer half pixel inside the border stays present: marking it
  // missing drops whole border rows of every frame registered a hundredth
  // of a pixel off, and the rim then gets far less noise reduction.
  it('marks points past the border missing and keeps the outer half pixel', () => {
    const frame = createFloatImage(8, 8);
    frame.data.fill(100);
    const shifted =
      (dx: number) => (x: number, y: number, out: Float64Array) => {
        out[0] = x + dx;
        out[1] = y;
      };
    // Column 0 maps to 0.4 (outer half pixel) and to -0.1 (past the border).
    expect(warpBand(frame, shifted(-0.1), 8, 0, 1).valid[0]).toBe(1);
    expect(warpBand(frame, shifted(-0.6), 8, 0, 1).valid[0]).toBe(0);
    // Column 7 maps to 7.9 and to 8.1.
    expect(warpBand(frame, shifted(0.4), 8, 0, 1).valid[7]).toBe(1);
    expect(warpBand(frame, shifted(0.6), 8, 0, 1).valid[7]).toBe(0);
  });
});
