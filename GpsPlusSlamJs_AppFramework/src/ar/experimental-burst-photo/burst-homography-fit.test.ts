import { describe, expect, it } from 'vitest';

import { createFloatImage, type FloatImage } from './burst-image.js';
import {
  applyHomography,
  cornerDistance,
  homographyFromTransform,
  invertHomography,
  type Homography,
} from './burst-homography.js';
import { fitHomography } from './burst-homography-fit.js';
import { mulberry32 } from '../../utils/mulberry32.js';
import { renderTextureMapped } from './burst-test-texture.js';

const SIZE = 256;
const C = SIZE / 2;

/**
 * Frame to reference: a small rotation, scale, shift and a perspective
 * tilt about the image centre, as a phone turning during a burst gives
 * (about 3 px of perspective at the corners of 256 px).
 */
function frameToRefTruth(): Homography {
  const a = 0.01;
  const s = 1.004;
  const p = [1.5e-4, -1e-4];
  const m = [
    s * Math.cos(a),
    -s * Math.sin(a),
    3.3,
    s * Math.sin(a),
    s * Math.cos(a),
    -2.1,
    p[0]!,
    p[1]!,
    1,
  ];
  // conjugate by the centre: x' = M (x - c) + c
  const tc = [1, 0, C, 0, 1, C, 0, 0, 1];
  const tm = [1, 0, -C, 0, 1, -C, 0, 0, 1];
  const mul = (x: number[], y: number[]) => {
    const o: number[] = [];
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++)
        o.push(
          x[r * 3]! * y[c]! +
            x[r * 3 + 1]! * y[3 + c]! +
            x[r * 3 + 2]! * y[6 + c]!
        );
    return o;
  };
  return mul(tc, mul(m, tm)) as unknown as Homography;
}

function burstPair(
  noiseSigma: number,
  seedNum: number,
  photometric: (v: number) => number = (v) => v
): { reference: FloatImage; frame: FloatImage; truth: Homography } {
  const rng = mulberry32(seedNum);
  const g = frameToRefTruth();
  const reference = renderTextureMapped(SIZE, SIZE, (x, y) => [x, y], {
    noiseSigma,
    rng,
  });
  const clean = renderTextureMapped(SIZE, SIZE, (x, y) =>
    applyHomography(g, x, y)
  );
  const frame = createFloatImage(SIZE, SIZE, 1);
  for (let i = 0; i < clean.data.length; i++) {
    const u1 = Math.max(rng(), 1e-12);
    const n = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
    frame.data[i] = photometric(clean.data[i]!) + noiseSigma * n;
  }
  return { reference, frame, truth: invertHomography(g)! };
}

/** The pose seed: the true shift, rounded, and no roll at all (the pose roll is off). */
const ROUGH_SEED = homographyFromTransform(
  { dx: 3, dy: -2, rotationRad: 0 },
  SIZE,
  SIZE
);

describe('fitHomography', () => {
  // Why this test matters: registration by translation plus the pose roll
  // left up to about 4.7 px of error at the corners of a real burst. A
  // homography fit seeded by the pose, with the roll taken from the image,
  // must place the corners of a noisy frame to a tenth of a pixel.
  it('recovers a known homography within 0.1 px at the corners', () => {
    const { reference, frame, truth } = burstPair(2, 11);
    const fit = fitHomography(reference, frame, { seed: ROUGH_SEED });
    expect(fit.method).toBe('image');
    expect(cornerDistance(fit.refToFrame, truth, SIZE, SIZE)).toBeLessThan(0.1);
  });

  // Why this test matters: exposure drifts inside a burst; the gain and
  // offset are solved with the geometry, so a brighter frame neither biases
  // the placement nor reaches the merge unmatched.
  it('solves gain and offset jointly with the geometry', () => {
    const { reference, frame, truth } = burstPair(1, 12, (v) => 1.2 * v + 5);
    const fit = fitHomography(reference, frame, { seed: ROUGH_SEED });
    expect(cornerDistance(fit.refToFrame, truth, SIZE, SIZE)).toBeLessThan(0.1);
    expect(fit.gain).toBeCloseTo(1.2, 2);
    expect(Math.abs(fit.offset - 5)).toBeLessThan(0.5);
  });

  // Why this test matters: something that moves inside the burst (a hand,
  // a passer-by) must not drag the fit; the robust weights give such
  // pixels little say.
  it('is not dragged by an occluding patch', () => {
    const { reference, frame, truth } = burstPair(2, 13);
    for (let y = 30; y < 110; y++) {
      for (let x = 140; x < 220; x++) frame.data[y * SIZE + x] = 250;
    }
    const fit = fitHomography(reference, frame, { seed: ROUGH_SEED });
    expect(cornerDistance(fit.refToFrame, truth, SIZE, SIZE)).toBeLessThan(0.1);
  });

  // Why this test matters: the pose seed can be several pixels off; the
  // coarse level must still find the frame, or the fit converges to a
  // wrong local minimum.
  it('recovers from a seed 12 px off and without a seed', () => {
    const { reference, frame, truth } = burstPair(2, 14);
    const far = homographyFromTransform(
      { dx: 15, dy: -14, rotationRad: 0 },
      SIZE,
      SIZE
    );
    for (const seed of [far, null]) {
      const fit = fitHomography(reference, frame, { seed });
      expect(cornerDistance(fit.refToFrame, truth, SIZE, SIZE)).toBeLessThan(
        0.1
      );
    }
  });

  // Why this test matters: a flat frame holds nothing to fit; the seed
  // must come back marked as such rather than a made-up homography.
  it('keeps the seed on a frame without texture', () => {
    const flat = createFloatImage(SIZE, SIZE, 1);
    flat.data.fill(100);
    const fit = fitHomography(flat, flat, { seed: ROUGH_SEED });
    expect(fit.method).toBe('seed');
    expect(fit.refToFrame).toEqual(ROUGH_SEED);
  });

  // Why this test matters: the fit reads one luma channel of one size;
  // anything else is a caller error that must not pass silently.
  it('refuses images of another size or channel count', () => {
    const a = createFloatImage(64, 64, 1);
    expect(() => fitHomography(a, createFloatImage(64, 32, 1))).toThrow(
      RangeError
    );
    expect(() => fitHomography(a, createFloatImage(64, 64, 3))).toThrow(
      RangeError
    );
  });
});
