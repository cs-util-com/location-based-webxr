import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { bentPosition, freePhoto, whyLensUnusable } from "./camera-lens.js";

/**
 * Why these tests matter: every phone brings another lens. The examples rest on
 * one; these hold for any lens the page accepts.
 */

const W = 24;
const H = 18;
const lens = fc.record({
  K: fc.record({
    fx: fc.double({ min: 12, max: 60, noNaN: true }),
    fy: fc.double({ min: 12, max: 60, noNaN: true }),
    cx: fc.double({ min: 8, max: 16, noNaN: true }),
    cy: fc.double({ min: 6, max: 12, noNaN: true }),
  }),
  bend: fc.record({
    k: fc.double({ min: -0.5, max: 0.5, noNaN: true }),
    k2: fc.double({ min: -0.3, max: 0.3, noNaN: true }),
  }),
});

describe("any lens that is accepted", () => {
  // Why: where the radius stopped growing, two places of the view would show
  // the same place of the photo.
  it("bends further out what lies further out, up to every corner", () => {
    fc.assert(
      fc.property(lens, ({ K, bend }) => {
        fc.pre(whyLensUnusable(K, bend, W, H) === null);
        for (const [u, v] of [
          [0, 0],
          [W, 0],
          [0, H],
          [W, H],
        ] as const) {
          let last = 0;
          for (let i = 1; i <= 97; i++) {
            const [x, y] = bentPosition(
              K,
              bend,
              K.cx + ((u - K.cx) * i) / 97,
              K.cy + ((v - K.cy) * i) / 97,
            );
            const r = Math.hypot((x - K.cx) / K.fx, (y - K.cy) / K.fy);
            expect(r).toBeGreaterThan(last);
            last = r;
          }
        }
      }),
    );
  });

  // Why: the trainer reads a value below 0 as "no photo here", per pixel. A
  // stray one in a single channel would train a wrong colour.
  it("gives each pixel three colours from 0 to 1, or none at all", () => {
    const colours = fc.float32Array({
      min: 0,
      max: 1,
      noNaN: true,
      minLength: W * H * 3,
      maxLength: W * H * 3,
    });
    fc.assert(
      fc.property(lens, colours, ({ K, bend }, rgb) => {
        fc.pre(whyLensUnusable(K, bend, W, H) === null);
        const freed = freePhoto(rgb, W, H, K, bend);
        const mixed: number[][] = [];
        for (let i = 0; i < freed.length; i += 3) {
          const pixel = [...freed.subarray(i, i + 3)];
          const none = pixel.every((c) => c === -1);
          const all = pixel.every((c) => c >= 0 && c <= 1);
          if (!none && !all) mixed.push(pixel);
        }
        expect(mixed).toEqual([]);
      }),
      { numRuns: 40 },
    );
  });
});
