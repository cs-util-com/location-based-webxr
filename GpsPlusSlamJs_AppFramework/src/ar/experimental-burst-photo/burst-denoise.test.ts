import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../utils/mulberry32.js';
import {
  BILATERAL_RANGE_SIGMA,
  BILATERAL_SPATIAL_SIGMA,
  bilateralFilter,
  denoiseSharpenSingle,
} from './burst-denoise.js';
import {
  createFloatImage,
  gaussianBlur,
  unsharpMask,
  type FloatImage,
} from './burst-image.js';
import { estimateNoiseSigma } from './burst-quality.js';
import { renderDiscScene } from './burst-test-texture.js';

const SIZE = 128;

/** The disc scene at `SIZE` px with Gaussian noise of `sigma` grey levels. */
function discFrame(sigma: number, seed: number): FloatImage {
  return renderDiscScene(SIZE, SIZE, (x, y) => [x, y], {
    noiseSigma: sigma,
    rng: mulberry32(seed),
  });
}

/** A vertical step from `low` to `high` at x = width / 2, with noise of `sigma`. */
function stepImage(sigma: number, low: number, high: number): FloatImage {
  const rng = mulberry32(7);
  const img = createFloatImage(32, 32, 1);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const u = Math.max(1e-12, rng());
      const g = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
      img.data[y * 32 + x] = (x < 16 ? low : high) + sigma * g;
    }
  }
  return img;
}

describe('bilateralFilter', () => {
  // Why this test matters: the bilateral filter is the denoise of the
  // single-frame lab choice. On a flat area it must act like a blur and
  // cut the noise clearly, or the choice is a plain unsharp mask.
  it('cuts the noise of a flat area', () => {
    const noisy = discFrame(3, 11);
    const out = bilateralFilter(noisy, 1, 12);
    const before = estimateNoiseSigma(noisy);
    const after = estimateNoiseSigma(out);
    expect(before.sigma / after.sigma).toBeGreaterThan(2);
  });

  // Why this test matters: what sets the filter apart from a Gaussian
  // blur is that a step far above the range sigma keeps its pixels: the
  // pixels next to a 100 grey level step must stay within a grey level of
  // their side, where a Gaussian blur of the same spatial sigma moves
  // them by tens of grey levels.
  it('keeps a step far above the range sigma', () => {
    const step = stepImage(0, 50, 150);
    const out = bilateralFilter(step, 1, 4);
    const blur = gaussianBlur(step, 1);
    const row = 10 * 32;
    expect(Math.abs(out.data[row + 15]! - 50)).toBeLessThan(1);
    expect(Math.abs(out.data[row + 16]! - 150)).toBeLessThan(1);
    expect(Math.abs(blur.data[row + 15]! - 50)).toBeGreaterThan(10);
  });

  // Why this test matters: colour frames are weighted by their luma, one
  // weight per neighbour for every channel, so a grey area stays grey and
  // the channel ratio of a coloured area holds.
  it('filters colour frames with one weight per neighbour for all channels', () => {
    const luma = discFrame(3, 12);
    const colour = createFloatImage(SIZE, SIZE, 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const v = luma.data[i]!;
      colour.data.set([v, 0.8 * v, 0.5 * v], 3 * i);
    }
    const out = bilateralFilter(colour, 1, 8);
    expect(out.channels).toBe(3);
    const i = 3 * (60 * SIZE + 60);
    expect(out.data[i + 1]! / out.data[i]!).toBeCloseTo(0.8, 4);
    expect(out.data[i + 2]! / out.data[i]!).toBeCloseTo(0.5, 4);
  });

  // Why this test matters: the weights must come from the Rec. 601 luma,
  // not from one channel or the channel mean. Each pair below shares a
  // guide a wrong filter could use (the red; the green and the mean) but
  // differs by 37 to 140 grey levels of luma, so a filter guided by that
  // channel would average the two colours across the boundary, which
  // proportional channels cannot reveal.
  it('weights by the luma, not by one channel or the channel mean', () => {
    const pairs = [
      { left: [100, 0, 0], right: [100, 200, 200], channel: 1 },
      { left: [0, 100, 200], right: [200, 100, 0], channel: 0 },
    ] as const;
    for (const { left, right, channel } of pairs) {
      const img = createFloatImage(16, 8, 3);
      for (let p = 0; p < 16 * 8; p++) {
        img.data.set(p % 16 >= 8 ? right : left, 3 * p);
      }
      const out = bilateralFilter(img, 1, 4);
      const row = 4 * 16;
      expect(out.data[3 * (row + 7) + channel]!).toBeLessThan(1);
      expect(out.data[3 * (row + 8) + channel]!).toBeGreaterThan(199);
    }
  });

  // Why this test matters: the window radius is max(1, ceil(2 sigma)); a
  // pixel exactly that far from an impulse must see it and one a pixel
  // further must not, so a changed radius (a slower filter or a narrower
  // kernel than documented) fails here. Sigma 1.2 sets ceil (3) apart from
  // floor and round (2).
  it('reaches exactly max(1, ceil(2 spatialSigma)) px', () => {
    const n = 25;
    const c = 12;
    const img = createFloatImage(n, n, 1);
    img.data.fill(100);
    img.data[c * n + c] = 101;
    for (const [sigma, r] of [
      [0.3, 1],
      [1, 2],
      [1.2, 3],
      [2.5, 5],
    ] as const) {
      const out = bilateralFilter(img, sigma, 1e6);
      expect(out.data[c * n + c + r]!).toBeGreaterThan(100);
      expect(out.data[c * n + c + r + 1]!).toBe(100);
    }
  });

  // Why this test matters: the cost grows with the square of the spatial
  // sigma, so a large value (a typo, a slider) would freeze the page for
  // minutes; above 8 px the filter must refuse instead.
  it('refuses a spatial sigma above 8 px', () => {
    const img = createFloatImage(4, 4, 1);
    expect(() => bilateralFilter(img, 8, 4)).not.toThrow();
    expect(() => bilateralFilter(img, 8.01, 4)).toThrow(RangeError);
    expect(() => bilateralFilter(img, 1e6, 4)).toThrow(RangeError);
  });

  // Why this test matters: the filter is a weighted mean, so a constant
  // image comes back unchanged (edges included) and the input is not
  // touched.
  it('returns a constant image unchanged and leaves its input alone', () => {
    const img = createFloatImage(9, 7, 1);
    img.data.fill(42);
    const out = bilateralFilter(img, 1.5, 3);
    expect(out).not.toBe(img);
    expect(Array.from(out.data).every((v) => Math.abs(v - 42) < 1e-4)).toBe(
      true
    );
    expect(Array.from(img.data).every((v) => v === 42)).toBe(true);
  });

  // Why this test matters: a sigma small enough to underflow its square
  // must still give the centre pixel its own weight of 1 (0 / 0 or
  // 0 x -Infinity would be NaN), so the filter keeps every pixel as it is
  // instead of returning NaN.
  it('keeps the image for sigmas so small their square underflows', () => {
    const img = createFloatImage(3, 3, 1);
    img.data.set([42, 10, 42, 10, 42, 10, 42, 10, 42]);
    for (const [s, r] of [
      [1e-200, 4],
      [1, 1e-160],
      [1e-200, 1e-160],
    ] as const) {
      expect(Array.from(bilateralFilter(img, s, r).data)).toEqual(
        Array.from(img.data)
      );
    }
  });

  // Why this test matters: a zero or non-finite sigma would divide by
  // zero and fill the picture with NaN; it must fail loudly instead.
  it('refuses a sigma that is not finite and positive', () => {
    const img = createFloatImage(4, 4, 1);
    expect(() => bilateralFilter(img, 0, 4)).toThrow(RangeError);
    expect(() => bilateralFilter(img, 1, 0)).toThrow(RangeError);
    expect(() => bilateralFilter(img, Number.NaN, 4)).toThrow(RangeError);
    expect(() => bilateralFilter(img, 1, Infinity)).toThrow(RangeError);
  });
});

describe('denoiseSharpenSingle', () => {
  // Why this test matters: the lab compares this single-frame choice with
  // the merge on one burst, so it must take the same reference (the
  // sharpest frame), cut its noise, and leave its edges no wider.
  it('denoises and sharpens the sharpest frame', () => {
    const sharp = discFrame(1, 21);
    const soft = gaussianBlur(discFrame(1, 22), 1.5);
    const r = denoiseSharpenSingle([soft, sharp, soft]);
    expect(r.reference).toBe(1);
    expect(r.quality.noiseReduction).toBeGreaterThan(1.3);
    expect(r.quality.edgeWidthChange).toBeLessThan(0);
    expect(r.quality.edgePairs).toBeGreaterThan(10);
    expect(r.quality.edgesLost).toBe(0);
    expect(r.noiseSigma).toBeCloseTo(r.quality.noiseSingle, 9);
    expect(r.spatialSigma).toBe(1);
  });

  // Why this test matters: the range is fixed at 1.5 grey levels (measured
  // on three phone bursts) so it does not depend on a noise estimate that
  // can differ between measurements; the filter must use 1.5 whatever
  // noise the frame reads, with the spatial sigma at 1 px, and a change
  // to the value has to be deliberate.
  it('filters with a fixed range sigma of 1.5 grey levels whatever the noise', () => {
    expect(BILATERAL_RANGE_SIGMA).toBe(1.5);
    expect(BILATERAL_SPATIAL_SIGMA).toBe(1);
    const quiet = denoiseSharpenSingle([discFrame(0.9, 27)]);
    const noisy = denoiseSharpenSingle([discFrame(5, 28)]);
    expect(noisy.noiseSigma).toBeGreaterThan(3 * quiet.noiseSigma);
    expect(quiet.rangeSigma).toBe(1.5);
    expect(noisy.rangeSigma).toBe(1.5);
  });

  // Why this test matters: the result is the bilateral filter followed by
  // the unsharp mask the robust merge uses (0.5, sigma 1), so both lab
  // choices sharpen alike; the change before the mask shows what the
  // filter alone did to the edges.
  it('is the bilateral filter, then the shared unsharp mask', () => {
    const frame = discFrame(2, 23);
    const r = denoiseSharpenSingle([frame]);
    const expected = unsharpMask(
      bilateralFilter(frame, 1, r.rangeSigma),
      0.5,
      1
    );
    expect(Array.from(r.image.data)).toEqual(Array.from(expected.data));
    expect(r.quality.edgeWidthChange).toBeLessThan(
      r.quality.edgeWidthChangeUnsharpened
    );
    expect(r.quality.edgePairsUnsharpened).toBeGreaterThan(10);
  });

  // Why this test matters: a range sigma given by the caller overrides the
  // fixed default, so the lab can sweep it.
  it('takes a range sigma from the caller', () => {
    const r = denoiseSharpenSingle([discFrame(2, 24)], { rangeSigma: 9 });
    expect(r.rangeSigma).toBe(9);
  });

  // Why this test matters: the lab logs the time of each stage; every
  // stage must be timed and they must add up to the total.
  it('times each stage', () => {
    let clock = 0;
    const r = denoiseSharpenSingle([discFrame(2, 25)], {
      now: () => (clock += 1),
    });
    const t = r.timingsMs;
    expect(Object.keys(t)).toEqual([
      'select',
      'denoise',
      'sharpen',
      'report',
      'total',
    ]);
    expect(t.select + t.denoise + t.sharpen + t.report).toBeCloseTo(t.total, 9);
  });

  // Why this test matters: bad input must fail loudly, not return a
  // picture that passes for a result; a spatial sigma above the filter's
  // cap fails before any frame is scored.
  it('refuses no frames and options out of range', () => {
    const one = [discFrame(2, 26)];
    expect(() => denoiseSharpenSingle([])).toThrow(RangeError);
    expect(() => denoiseSharpenSingle(one, { rangeSigma: 0 })).toThrow(
      RangeError
    );
    expect(() => denoiseSharpenSingle(one, { spatialSigma: -1 })).toThrow(
      RangeError
    );
    expect(() => denoiseSharpenSingle(one, { spatialSigma: 9 })).toThrow(
      RangeError
    );
    expect(() => denoiseSharpenSingle(one, { sharpenAmount: -1 })).toThrow(
      RangeError
    );
  });
});
