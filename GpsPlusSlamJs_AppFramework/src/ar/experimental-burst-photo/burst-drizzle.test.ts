import { describe, expect, it } from 'vitest';

import { createFloatImage } from './burst-image.js';
import { drizzle } from './burst-drizzle.js';

const ID = { dx: 0, dy: 0, rotationRad: 0 };

function counting(width: number, height: number, channels = 1) {
  const img = createFloatImage(width, height, channels);
  for (let i = 0; i < img.data.length; i++) img.data[i] = i * 3 + 1;
  return img;
}

describe('drizzle', () => {
  // Why this test matters: with one frame, no shift, scale 1 and full-size
  // drops, every drop covers exactly its own pixel: the merge must return
  // the frame unchanged, or it blurs even a still burst.
  it('returns a lone frame unchanged at scale 1 and pixfrac 1', () => {
    const img = counting(5, 4, 3);
    const out = drizzle([{ image: img, transform: ID }], {
      width: 5,
      height: 4,
      scale: 1,
      pixfrac: 1,
    });
    for (let i = 0; i < img.data.length; i++) {
      expect(out.image.data[i]).toBeCloseTo(img.data[i]!, 4);
    }
  });

  // Why this test matters: the core claim of drizzle. Four frames offset by
  // a quarter pixel each way sample the four 2x sub-pixels; small drops put
  // each sample into its own output pixel and recover the fine grid
  // exactly.
  it('recovers a 2x grid from four quarter-pixel offset frames', () => {
    const W = 6;
    const H = 5;
    const fine = counting(2 * W, 2 * H);
    const inputs = [];
    for (const oy of [-0.25, 0.25]) {
      for (const ox of [-0.25, 0.25]) {
        const img = createFloatImage(W, H, 1);
        for (let j = 0; j < H; j++) {
          for (let i = 0; i < W; i++) {
            const fx = 2 * i + (ox > 0 ? 1 : 0);
            const fy = 2 * j + (oy > 0 ? 1 : 0);
            img.data[j * W + i] = fine.data[fy * 2 * W + fx]!;
          }
        }
        inputs.push({
          image: img,
          transform: { dx: ox, dy: oy, rotationRad: 0 },
        });
      }
    }
    const out = drizzle(inputs, {
      width: W,
      height: H,
      scale: 2,
      pixfrac: 0.25,
    });
    for (let i = 0; i < fine.data.length; i++) {
      expect(out.image.data[i]).toBeCloseTo(fine.data[i]!, 4);
    }
  });

  // Why this test matters: small drops leave holes; they must take the
  // fill image, never zero (which would read as black specks).
  it('fills output pixels no drop reached from the fill image', () => {
    const img = counting(3, 1);
    const fill = createFloatImage(12, 4, 1);
    fill.data.fill(-7);
    const out = drizzle([{ image: img, transform: ID }], {
      width: 3,
      height: 1,
      scale: 4,
      pixfrac: 0.2,
      fill,
    });
    // drop of pixel 0 spans output x [1.6, 2.4): columns 1 and 2 only
    expect(out.image.data[1 * 12 + 0]).toBe(-7);
    expect(out.image.data[1 * 12 + 1]).toBeCloseTo(img.data[0]!, 4);
    expect(out.image.data[1 * 12 + 3]).toBe(-7);
    expect(out.weights[1 * 12 + 3]).toBe(0);
  });

  // Why this test matters: the weight and the exposure gain are the two
  // knobs of the pipeline; a zero weight must drop a frame and the gain
  // must scale its values.
  it('ignores a zero-weight frame and applies the gain', () => {
    const a = createFloatImage(4, 4, 1);
    a.data.fill(100);
    const b = createFloatImage(4, 4, 1);
    b.data.fill(0);
    const out = drizzle(
      [
        { image: a, transform: ID, gain: 1.5 },
        { image: b, transform: ID, weight: 0 },
      ],
      { width: 4, height: 4, scale: 1, pixfrac: 1 }
    );
    expect(out.image.data.every((v) => Math.abs(v - 150) < 1e-3)).toBe(true);
  });

  // Why this test matters: inputs come from a capture loop; a frame of the
  // wrong size or a bad option must fail before any work.
  it('rejects bad options and mismatched frames', () => {
    const img = counting(4, 4);
    const ok = { width: 4, height: 4, scale: 1, pixfrac: 1 };
    expect(() => drizzle([], ok)).toThrow(RangeError);
    expect(() =>
      drizzle([{ image: img, transform: ID }], { ...ok, scale: 0 })
    ).toThrow(RangeError);
    expect(() =>
      drizzle([{ image: img, transform: ID }], { ...ok, pixfrac: 0 })
    ).toThrow(RangeError);
    expect(() =>
      drizzle([{ image: counting(3, 4), transform: ID }], ok)
    ).toThrow(RangeError);
    expect(() =>
      drizzle(
        [{ image: img, transform: { dx: NaN, dy: 0, rotationRad: 0 } }],
        ok
      )
    ).toThrow(RangeError);
  });
});
