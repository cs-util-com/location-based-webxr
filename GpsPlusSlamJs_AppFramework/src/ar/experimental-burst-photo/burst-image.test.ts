import { describe, expect, it } from 'vitest';

import {
  createFloatImage,
  cropImage,
  floatImageToRgba,
  gaussianBlur,
  luminance,
  resizeBicubic,
  rgbaToFloatImage,
  sampleBilinear,
  unsharpMask,
} from './burst-image.js';

function ramp(
  width: number,
  height: number
): ReturnType<typeof createFloatImage> {
  const img = createFloatImage(width, height, 1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) img.data[y * width + x] = 10 * x + y;
  }
  return img;
}

describe('createFloatImage', () => {
  // Why this test matters: every buffer of the merge is sized here; a
  // fractional or zero size must fail loudly instead of allocating a wrong
  // buffer that later reads as black.
  it('rejects non-integer, non-positive sizes and channel counts outside 1..4', () => {
    expect(() => createFloatImage(0, 4)).toThrow(RangeError);
    expect(() => createFloatImage(4, 2.5)).toThrow(RangeError);
    expect(() => createFloatImage(4, 4, 0)).toThrow(RangeError);
    expect(() => createFloatImage(4, 4, 5)).toThrow(RangeError);
    const img = createFloatImage(3, 2, 3);
    expect(img.data.length).toBe(18);
  });
});

describe('rgbaToFloatImage, luminance and floatImageToRgba', () => {
  // Why this test matters: the camera readback is RGBA; registration runs on
  // luma and the merge on RGB, and both must come back to displayable RGBA.
  it('converts to luma or RGB and back, clamping and rounding', () => {
    const rgba = {
      width: 2,
      height: 1,
      data: new Uint8ClampedArray([255, 0, 0, 255, 10, 20, 30, 255]),
    };
    const luma = rgbaToFloatImage(rgba, 'luma');
    expect(luma.channels).toBe(1);
    expect(luma.data[0]).toBeCloseTo(0.299 * 255, 4);
    const rgb = rgbaToFloatImage(rgba, 'rgb');
    expect(Array.from(rgb.data)).toEqual([255, 0, 0, 10, 20, 30]);
    expect(luminance(rgb).data[1]).toBeCloseTo(
      0.299 * 10 + 0.587 * 20 + 0.114 * 30,
      4
    );
    rgb.data[0] = 300;
    rgb.data[1] = -4;
    rgb.data[2] = 7.6;
    const back = floatImageToRgba(rgb);
    expect(Array.from(back.data.slice(0, 4))).toEqual([255, 0, 8, 255]);
    const gray = floatImageToRgba(luma);
    expect(gray.data[0]).toBe(gray.data[1]);
    expect(gray.data[3]).toBe(255);
  });

  // Why this test matters: a short readback buffer must not produce an
  // image padded with zeros that looks like a dark frame.
  it('rejects an RGBA buffer shorter than width * height * 4', () => {
    expect(() =>
      rgbaToFloatImage(
        { width: 2, height: 2, data: new Uint8ClampedArray(12) },
        'luma'
      )
    ).toThrow(RangeError);
  });
});

describe('sampleBilinear', () => {
  // Why this test matters: the pixel-centre convention (pixel i spans
  // [i, i + 1), centre i + 0.5) is what every transform of the merge
  // assumes; an off-by-half here biases every registered shift by 0.5 px.
  it('returns pixel values at pixel centres and interpolates between them', () => {
    const img = ramp(4, 3);
    expect(sampleBilinear(img, 1.5, 0.5)).toBeCloseTo(10, 9);
    expect(sampleBilinear(img, 2, 0.5)).toBeCloseTo(15, 9);
    expect(sampleBilinear(img, 1.5, 1.25)).toBeCloseTo(10.75, 9);
  });

  // Why this test matters: drops near the border sample outside the image;
  // clamping keeps them finite instead of NaN.
  it('clamps to the edge outside the image', () => {
    const img = ramp(4, 3);
    expect(sampleBilinear(img, -5, -5)).toBe(0);
    expect(sampleBilinear(img, 99, 99)).toBe(32);
  });
});

describe('resizeBicubic', () => {
  // Why this test matters: it is the single-frame baseline the 2x merge is
  // measured against, and the fill for output pixels no drop reached; on a
  // linear ramp a correct bicubic is exact away from the border.
  it('reproduces a linear ramp exactly in the interior at scale 2', () => {
    const img = ramp(8, 8);
    const up = resizeBicubic(img, 2);
    expect(up.width).toBe(16);
    // output pixel u has centre (u + 0.5) / 2 in input coordinates
    for (const [u, v] of [
      [6, 6],
      [7, 9],
      [10, 5],
    ] as const) {
      const x = (u + 0.5) / 2 - 0.5;
      const y = (v + 0.5) / 2 - 0.5;
      expect(up.data[v * 16 + u]).toBeCloseTo(10 * x + y, 6);
    }
  });

  // Why this test matters: scale 1 must be a copy, never a resample that
  // blurs the reference.
  it('copies at scale 1 and rejects a non-integer scale', () => {
    const img = ramp(4, 3);
    const same = resizeBicubic(img, 1);
    expect(Array.from(same.data)).toEqual(Array.from(img.data));
    expect(same.data).not.toBe(img.data);
    expect(() => resizeBicubic(img, 1.5)).toThrow(RangeError);
  });
});

describe('cropImage', () => {
  // Why this test matters: registration windows are crops; a crop must copy
  // the right rows and reject a window outside the image.
  it('copies a window and rejects one outside the image', () => {
    const img = ramp(4, 3);
    const c = cropImage(img, 1, 1, 2, 2);
    expect(Array.from(c.data)).toEqual([11, 21, 12, 22]);
    expect(() => cropImage(img, 3, 0, 2, 2)).toThrow(RangeError);
  });
});

describe('gaussianBlur', () => {
  // Why this test matters: a tiny positive sigma squares to zero, so the
  // centre tap of the kernel was 0 / 0 and every pixel came out NaN. A
  // blur that narrow must leave the image as it is.
  it('keeps a constant image constant at a vanishing sigma', () => {
    const img = createFloatImage(5, 4, 3);
    img.data.fill(42);
    for (const sigma of [1e-200, 1e-160, Number.MIN_VALUE]) {
      expect(Array.from(gaussianBlur(img, sigma).data)).toEqual(
        Array.from(img.data)
      );
    }
  });
});

describe('unsharpMask', () => {
  // Why this test matters: the optional deblur must leave flat areas alone
  // and steepen an edge; amount 0 must be an exact copy.
  it('keeps a flat image, steepens an edge, and copies at amount 0', () => {
    const flat = createFloatImage(8, 8, 1);
    flat.data.fill(100);
    expect(
      unsharpMask(flat, 1).data.every((v) => Math.abs(v - 100) < 1e-4)
    ).toBe(true);
    const edge = createFloatImage(8, 1, 1);
    edge.data.set([0, 0, 0, 0, 100, 100, 100, 100]);
    const sharp = unsharpMask(edge, 1);
    expect(sharp.data[3]).toBeLessThan(0);
    expect(sharp.data[4]).toBeGreaterThan(100);
    expect(Array.from(unsharpMask(edge, 0).data)).toEqual(
      Array.from(edge.data)
    );
  });
});
