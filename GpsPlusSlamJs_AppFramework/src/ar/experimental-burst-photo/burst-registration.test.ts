import { describe, expect, it } from 'vitest';

import { cropImage } from './burst-image.js';
import {
  exposureGain,
  phaseCorrelate,
  registerFrame,
} from './burst-registration.js';
import { mulberry32 } from '../../utils/mulberry32.js';
import { renderTexture } from './burst-test-texture.js';
import type { BurstTransform } from './burst-transform.js';

const ID: BurstTransform = { dx: 0, dy: 0, rotationRad: 0 };

describe('phaseCorrelate', () => {
  // Why this test matters: the sign convention. The merge needs d with
  // moving(x) = fixed(x + d); a flipped sign doubles every error instead
  // of removing it.
  it('finds an integer shift with the merge sign convention', () => {
    const fixed = renderTexture(64, 64, ID);
    const moving = renderTexture(64, 64, { dx: 5, dy: -3, rotationRad: 0 });
    const r = phaseCorrelate(fixed, moving);
    expect(r.dx).toBeCloseTo(5, 0);
    expect(r.dy).toBeCloseTo(-3, 0);
    expect(r.peak).toBeGreaterThan(0.2);
  });

  // Why this test matters: the coarse stage must land within half a pixel,
  // the basin the Lucas-Kanade refinement converges from.
  it('lands within 0.5 px of a sub-pixel shift', () => {
    const fixed = renderTexture(64, 64, ID);
    const moving = renderTexture(64, 64, {
      dx: 1.3,
      dy: -0.6,
      rotationRad: 0,
    });
    const r = phaseCorrelate(fixed, moving);
    expect(Math.abs(r.dx - 1.3)).toBeLessThan(0.5);
    expect(Math.abs(r.dy + 0.6)).toBeLessThan(0.5);
  });

  // Why this test matters: the peak height is the confidence the merge
  // falls back on; two unrelated images must score far below a match and
  // below the default trust threshold of six over the root of the bins.
  it('gives a low peak for unrelated images', () => {
    const rng = mulberry32(3);
    const a = renderTexture(64, 64, ID, { noiseSigma: 60, rng });
    const b = renderTexture(64, 64, ID, { noiseSigma: 60, rng, phaseShift: 2 });
    const noiseA = cropImage(a, 0, 0, 64, 64);
    for (let i = 0; i < noiseA.data.length; i++) noiseA.data[i] = rng() * 255;
    const unrelated = phaseCorrelate(noiseA, b);
    const matched = phaseCorrelate(
      renderTexture(64, 64, ID),
      renderTexture(64, 64, { dx: 3, dy: 1, rotationRad: 0 })
    );
    expect(unrelated.peak).toBeLessThan(6 / Math.sqrt(unrelated.bins));
    expect(unrelated.peak).toBeLessThan(matched.peak / 4);
  });

  // Why this test matters: the FFT needs equal power-of-two sizes; anything
  // else must fail loudly rather than read a wrong spectrum.
  it('rejects windows that are not equal powers of two', () => {
    expect(() =>
      phaseCorrelate(renderTexture(48, 48, ID), renderTexture(48, 48, ID))
    ).toThrow(RangeError);
    expect(() =>
      phaseCorrelate(renderTexture(64, 64, ID), renderTexture(32, 32, ID))
    ).toThrow(RangeError);
  });
});

describe('registerFrame', () => {
  const truth: BurstTransform = { dx: 2.37, dy: -1.62, rotationRad: 0.003 };

  // Why this test matters: drizzle gains detail only if frames are placed
  // to a small fraction of a pixel; this is the accuracy the merge rests on.
  it('refines a rough seed to within 0.05 px', () => {
    const ref = renderTexture(96, 96, ID);
    const frame = renderTexture(96, 96, truth);
    const r = registerFrame(ref, frame, {
      dx: truth.dx + 1.5,
      dy: truth.dy - 1,
      rotationRad: truth.rotationRad,
    });
    expect(r.method).toBe('image');
    expect(Math.abs(r.transform.dx - truth.dx)).toBeLessThan(0.05);
    expect(Math.abs(r.transform.dy - truth.dy)).toBeLessThan(0.05);
    expect(r.transform.rotationRad).toBe(truth.rotationRad);
    expect(r.gain).toBeCloseTo(1, 2);
  });

  // Why this test matters: without a pose the image alone must still
  // register a small shift (the 'image-only' mode of the sweep).
  it('registers a small shift without a seed', () => {
    const ref = renderTexture(96, 96, ID);
    const frame = renderTexture(96, 96, { ...truth, rotationRad: 0 });
    const r = registerFrame(ref, frame, null);
    expect(Math.abs(r.transform.dx - truth.dx)).toBeLessThan(0.05);
    expect(Math.abs(r.transform.dy - truth.dy)).toBeLessThan(0.05);
  });

  // Why this test matters: this is what the pose seed is for. A shift past
  // half the correlation window wraps around and is lost without a seed;
  // a seed within a few pixels brings it back.
  it('needs the seed for a shift beyond half the window', () => {
    const big: BurstTransform = { dx: 40.4, dy: 3.2, rotationRad: 0 };
    const ref = renderTexture(160, 160, ID);
    const frame = renderTexture(160, 160, big);
    const unseeded = registerFrame(ref, frame, null, { windowSize: 64 });
    expect(Math.abs(unseeded.transform.dx - big.dx)).toBeGreaterThan(1);
    const seeded = registerFrame(
      ref,
      frame,
      { dx: 38.5, dy: 4.5, rotationRad: 0 },
      { windowSize: 64 }
    );
    expect(Math.abs(seeded.transform.dx - big.dx)).toBeLessThan(0.05);
    expect(Math.abs(seeded.transform.dy - big.dy)).toBeLessThan(0.05);
  });

  // Why this test matters: a frame the image cannot place (a low-contrast
  // window, a different scene) must keep the pose seed, not jump to a
  // random correlation peak. Keeping the seed does not make a junk frame
  // safe: it still merges at full weight (see burst-pipeline.ts.md); the
  // sharpness selection is what keeps a frame like a hand over the lens out.
  it('falls back to the seed when the peak is weak, and to none without one', () => {
    const rng = mulberry32(9);
    const ref = renderTexture(64, 64, ID);
    const junk = renderTexture(64, 64, ID);
    for (let i = 0; i < junk.data.length; i++) junk.data[i] = rng() * 255;
    const seed: BurstTransform = { dx: 1, dy: 2, rotationRad: 0 };
    const withSeed = registerFrame(ref, junk, seed);
    expect(withSeed.method).toBe('seed');
    expect(withSeed.transform).toEqual(seed);
    const without = registerFrame(ref, junk, null);
    expect(without.method).toBe('none');
    expect(without.transform).toEqual(ID);
  });

  // Why this test matters: exposure can change inside a burst; the gain
  // must say how much brighter the reference is than the frame.
  it('reports the exposure gain of the frame against the reference', () => {
    const ref = renderTexture(96, 96, ID);
    const frame = renderTexture(96, 96, truth);
    for (let i = 0; i < frame.data.length; i++)
      frame.data[i] = frame.data[i]! * 0.8;
    const r = registerFrame(ref, frame, truth);
    expect(r.gain).toBeCloseTo(1.25, 1);
    expect(Math.abs(r.transform.dx - truth.dx)).toBeLessThan(0.05);
  });
});

describe('exposureGain', () => {
  // Why this test matters: a near-black frame (a failed readback, a seed
  // that warps onto the border) would get a gain in the hundreds and
  // saturate every pixel it covers in the merge. Exposure inside one burst
  // does not swing that far, so such a gain must fall back to 1.
  it('falls back to 1 when the gain leaves the band one burst can have', () => {
    const ref = renderTexture(64, 64, ID);
    const dark = { ...ref, data: ref.data.map((v) => v * 0.01) };
    const bright = { ...ref, data: ref.data.map((v) => v * 3) };
    expect(exposureGain(ref, dark, ID, 64)).toBe(1);
    expect(exposureGain(ref, bright, ID, 64)).toBe(1);
    const dimmer = { ...ref, data: ref.data.map((v) => v * 0.8) };
    expect(exposureGain(ref, dimmer, ID, 64)).toBeCloseTo(1.25, 3);
  });

  // Why this test matters: exposureGain is exported on its own; an
  // Infinity window would size its crop in an endless loop and hang the
  // caller. It must refuse the window as registerFrame does.
  it('refuses a window size that is not finite or below 8', () => {
    const ref = renderTexture(64, 64, ID);
    for (const windowSize of [Number.NaN, Infinity, 0, -16, 4]) {
      expect(() => exposureGain(ref, ref, ID, windowSize)).toThrow(
        /exposureGain: windowSize/
      );
    }
    expect(exposureGain(ref, ref, ID, 8)).toBeCloseTo(1, 6);
  });
});

describe('registerFrame on images smaller than 8 px', () => {
  // Why this test matters: on an image under 8 px the window shrinks below
  // 8, and the refinement handed that shrunken window to exposureGain,
  // which refuses it, so a registration with minPeak 0 threw instead of
  // placing the frame.
  it('registers two textured 4 x 4 images without a throw', () => {
    const ref = renderTexture(4, 4, ID);
    const frame = renderTexture(4, 4, { dx: 0.3, dy: -0.2, rotationRad: 0 });
    const r = registerFrame(ref, frame, null, { minPeak: 0 });
    expect(r.method).toBe('image');
    expect(
      [r.transform.dx, r.transform.dy, r.gain].every(Number.isFinite)
    ).toBe(true);
  });
});

describe('registerFrame window size', () => {
  // Why this test matters: a NaN, zero or negative window would crop an
  // empty or nonsense window, and the merge would place frames from it
  // without a word. It must be refused up front.
  it('refuses a window size that is not finite or below 8', () => {
    const ref = renderTexture(64, 64, ID);
    for (const windowSize of [Number.NaN, Infinity, 0, -16, 4]) {
      expect(() => registerFrame(ref, ref, null, { windowSize })).toThrow(
        RangeError
      );
    }
    expect(() =>
      registerFrame(ref, ref, null, { windowSize: 8 })
    ).not.toThrow();
  });
});
