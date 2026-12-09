import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../utils/mulberry32.js';
import { createFloatImage, type FloatImage } from './burst-image.js';
import { mergeStack, type StackSample } from './burst-stack-merge.js';

const SIZE = 64;
const BACKGROUND = 100;
const NOISE = 2;

/** Eight noisy frames of a flat background with a bright 10 px square that moves 6 px a frame. */
function movingSquareBurst(): StackSample[] {
  const rng = mulberry32(31);
  const frames: StackSample[] = [];
  for (let f = 0; f < 8; f++) {
    const img = createFloatImage(SIZE, SIZE, 1);
    const s0 = 6 + 6 * f;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const inSquare = x >= s0 && x < s0 + 10 && y >= s0 && y < s0 + 10;
        const u1 = Math.max(rng(), 1e-12);
        const n = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
        img.data[y * SIZE + x] = (inSquare ? 220 : BACKGROUND) + NOISE * n;
      }
    }
    frames.push({ image: img });
  }
  return frames;
}

/** Largest deviation from the background over the square's path. */
function worstGhost(img: FloatImage): number {
  let worst = 0;
  for (let y = 6; y < 58; y++) {
    for (let x = 6; x < 58; x++) {
      if (Math.abs(x - y) > 10) continue;
      worst = Math.max(worst, Math.abs(img.data[y * SIZE + x]! - BACKGROUND));
    }
  }
  return worst;
}

describe('mergeStack', () => {
  // Why this test matters: something that moves through the burst (a
  // passer-by, a branch) sits at each pixel in only a frame or two. A
  // plain mean smears it into a ghost at a sixth of its contrast; the
  // trimmed mean must drop it and leave nothing above the noise level.
  it('leaves no ghost of a moving square above the noise level (trimmed mean)', () => {
    const frames = movingSquareBurst();
    const trimmed = mergeStack(frames, { rule: 'trimmed' }).image;
    // 4 of 8 samples are averaged; 4 sigma of that mean is the noise ceiling.
    expect(worstGhost(trimmed)).toBeLessThan(4 * (NOISE / Math.sqrt(4)));
    const mean = mergeStack(frames, { rule: 'mean' }).image;
    expect(worstGhost(mean)).toBeGreaterThan(10);
  });

  // Why this test matters: the merge's purpose is less noise; the trimmed
  // mean of Gaussian noise must still cut it by close to sqrt(n).
  it('reduces Gaussian noise on a static scene', () => {
    const rng = mulberry32(5);
    const frames: StackSample[] = [];
    for (let f = 0; f < 8; f++) {
      const img = createFloatImage(SIZE, SIZE, 1);
      for (let i = 0; i < img.data.length; i++) {
        const u1 = Math.max(rng(), 1e-12);
        img.data[i] =
          BACKGROUND +
          NOISE * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
      }
      frames.push({ image: img });
    }
    const merged = mergeStack(frames, { rule: 'trimmed' }).image;
    let s = 0;
    for (const v of merged.data) s += (v - BACKGROUND) ** 2;
    const sigma = Math.sqrt(s / merged.data.length);
    expect(sigma).toBeLessThan(NOISE / 2.2);
  });

  // Why this test matters: a frame's exposure differs, and a warped frame
  // holds missing samples at its border; the merge must undo the gain and
  // offset and leave out missing samples rather than average them in.
  it('undoes each frame gain and offset and skips invalid samples', () => {
    const a = createFloatImage(4, 1, 3);
    const b = createFloatImage(4, 1, 3);
    a.data.fill(50);
    b.data.fill(2 * 50 + 10);
    const valid = Uint8Array.from([1, 1, 0, 0]);
    b.data[2 * 3] = 999;
    const { image, count } = mergeStack(
      [{ image: a }, { image: b, gain: 2, offset: 10, valid }],
      { rule: 'mean' }
    );
    expect(Array.from(image.data).every((v) => Math.abs(v - 50) < 1e-4)).toBe(
      true
    );
    expect(Array.from(count)).toEqual([2, 2, 1, 1]);
  });

  // Why this test matters: the trim must follow one convention so the
  // reported sample count is honest: floor(fraction * n) from each end,
  // ranked by luma, the same frames kept for every channel.
  it('trims floor(fraction * n) samples from each end by luma', () => {
    const values = [10, 20, 30, 40, 50, 1000, -900];
    const samples = values.map((v) => {
      const img = createFloatImage(1, 1, 3);
      img.data.set([v, v, v]);
      return { image: img };
    });
    const { image, count } = mergeStack(samples, {
      rule: 'trimmed',
      trimFraction: 0.25,
    });
    // n = 7, one from each end: mean of 10..50.
    expect(image.data[0]).toBeCloseTo(30, 4);
    expect(count[0]).toBe(5);
  });
});
