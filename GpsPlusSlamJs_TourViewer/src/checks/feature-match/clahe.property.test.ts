import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { claheGrey } from "./clahe";

const image = fc
  .record({
    w: fc.integer({ min: 1, max: 40 }),
    h: fc.integer({ min: 1, max: 40 }),
  })
  .chain(({ w, h }) =>
    fc.record({
      w: fc.constant(w),
      h: fc.constant(h),
      grey: fc.uint8Array({ minLength: w * h, maxLength: w * h }),
    }),
  );
const spec = fc.record({
  tiles: fc.integer({ min: 1, max: 10 }),
  clipLimit: fc.oneof(
    fc.double({ min: 1, max: 40, noNaN: true }),
    fc.constant(Infinity),
  ),
});

describe("claheGrey properties", () => {
  // Why: the output feeds the detector as 8-bit grey: same size, whole
  // levels in 0..255, never NaN.
  it("keeps the size and the 0..255 range", () => {
    fc.assert(
      fc.property(image, spec, ({ w, h, grey }, s) => {
        const out = claheGrey(grey, w, h, s);
        expect(out.length).toBe(w * h);
        for (const v of out) {
          expect(v >= 0 && v <= 255 && Number.isInteger(v)).toBe(true);
        }
      }),
    );
  });

  // Why: a uniform frame has no structure to invent; every tile maps it
  // alike, so it must stay uniform (no tile pattern from nothing).
  it("maps a uniform frame to a uniform frame", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 30 }),
        fc.integer({ min: 1, max: 30 }),
        fc.integer({ min: 0, max: 255 }),
        spec,
        (w, h, c, s) => {
          const out = claheGrey(new Uint8Array(w * h).fill(c), w, h, s);
          expect(new Set(out).size).toBe(1);
        },
      ),
    );
  });

  // Why: the bilinear blend between tile maps is what keeps tile seams
  // out of the frame (a seam is a fake edge the detector would pick up).
  // Two neighbours of equal grey differ only by the blend weights, which
  // move by 1/tile-size per pixel, so their outputs differ by at most
  // 255 * (tiles / width + tiles / height) plus rounding.
  it("bounds the step between equal neighbours (no tile seams)", () => {
    fc.assert(
      fc.property(image, spec, ({ w, h, grey }, s) => {
        const out = claheGrey(grey, w, h, s);
        const bound = 255 * (s.tiles / w + s.tiles / h) + 1;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = y * w + x;
            if (x + 1 < w && grey[i] === grey[i + 1]) {
              expect(Math.abs(out[i]! - out[i + 1]!)).toBeLessThanOrEqual(
                bound,
              );
            }
            if (y + 1 < h && grey[i] === grey[i + w]) {
              expect(Math.abs(out[i]! - out[i + w]!)).toBeLessThanOrEqual(
                bound,
              );
            }
          }
        }
      }),
    );
  });

  // Why: every tile map is monotone, so at one place a brighter input is
  // never darker after CLAHE: the grey order survives within a tile.
  it("keeps the grey order within a single tile", () => {
    fc.assert(
      fc.property(
        image,
        fc.double({ min: 1, max: 40, noNaN: true }),
        ({ w, h, grey }, clip) => {
          const out = claheGrey(grey, w, h, { tiles: 1, clipLimit: clip });
          const order = Array.from(grey.keys()).sort(
            (i, j) => grey[i]! - grey[j]!,
          );
          for (let k = 1; k < order.length; k++) {
            expect(out[order[k]!]!).toBeGreaterThanOrEqual(out[order[k - 1]!]!);
          }
        },
      ),
    );
  });
});
