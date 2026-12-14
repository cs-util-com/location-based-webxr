import { describe, expect, it } from "vitest";

import {
  fillPolylineBand,
  fillSegmentBand,
  type ByteRaster,
} from "./raster-band.js";

/** A raster of `n` x `n` texels of `texelM`, origin at (0, 0). */
function raster(n: number, texelM = 1): ByteRaster {
  return {
    data: new Uint8Array(n * n),
    width: n,
    height: n,
    texelM,
    originX: 0,
    originY: 0,
  };
}

function at(r: ByteRaster, c: number, row: number): number {
  return r.data[row * r.width + c] as number;
}

describe("fillSegmentBand", () => {
  // Why this test matters: a one-texel boundary must be one unbroken row of
  // texels along an axis-aligned edge, with nothing painted beside it; two
  // rows would make a field edge look twice as heavy as another.
  it("paints one row for a one-texel band along a row of centres", () => {
    const r = raster(20);
    fillSegmentBand(r, { x: 2, y: 5.5 }, { x: 15, y: 5.5 }, 0.5, 7);
    for (let c = 0; c < 20; c++) {
      for (let row = 0; row < 20; row++) {
        // Square caps half open: centres 1.5 (t = -0.5) to 14.5 (t = 12.5);
        // 15.5 sits at t = L + w, outside.
        const want = row === 5 && c >= 1 && c <= 14 ? 7 : 0;
        expect(at(r, c, row), `${c},${row}`).toBe(want);
      }
    }
  });

  // Why this test matters: a diagonal boundary as thin as one texel must
  // still be connected, or a field edge breaks into dots at 45 degrees.
  it("paints a connected diagonal", () => {
    const r = raster(40);
    fillSegmentBand(r, { x: 3, y: 3 }, { x: 35, y: 35 }, 0.5, 1);
    for (let c = 4; c < 35; c++) {
      let found = false;
      for (let row = c - 1; row <= c + 1; row++) {
        if (at(r, c, row) === 1) found = true;
      }
      expect(found, `column ${c}`).toBe(true);
    }
  });

  // Why this test matters: a band that reaches past the raster must be
  // clipped, never written into the next row or past the array.
  it("clips to the raster", () => {
    const r = raster(10);
    fillSegmentBand(r, { x: -50, y: -3 }, { x: 60, y: 14 }, 2, 9);
    expect(r.data.length).toBe(100);
    expect(r.data.some((v) => v === 9)).toBe(true);
  });

  // Why this test matters: a zero-length segment or a zero width has no
  // band; painting a dot there would sprinkle stray boundary texels.
  it("paints nothing for a point or a zero width", () => {
    const r = raster(10);
    fillSegmentBand(r, { x: 5, y: 5 }, { x: 5, y: 5 }, 2, 9);
    fillSegmentBand(r, { x: 1, y: 1 }, { x: 8, y: 8 }, 0, 9);
    expect(r.data.every((v) => v === 0)).toBe(true);
  });
});

describe("fillPolylineBand", () => {
  // Why this test matters: a closed outline must close, and its corners must
  // be full (the square caps overlap), or each field shows a notch at every
  // corner and a gap where the ring returns to its start.
  it("closes a ring with full corners", () => {
    const r = raster(20);
    const square = [
      { x: 4.5, y: 4.5 },
      { x: 14.5, y: 4.5 },
      { x: 14.5, y: 14.5 },
      { x: 4.5, y: 14.5 },
    ];
    fillPolylineBand(r, square, true, 0.5, 3);
    for (let i = 4; i <= 14; i++) {
      expect(at(r, i, 4)).toBe(3);
      expect(at(r, i, 14)).toBe(3);
      expect(at(r, 4, i)).toBe(3);
      expect(at(r, 14, i)).toBe(3);
    }
    expect(at(r, 9, 9)).toBe(0);
    const open = raster(20);
    fillPolylineBand(open, square, false, 0.5, 3);
    expect(at(open, 4, 9)).toBe(0);
  });
});
