import fc from "fast-check";
import { expect, it } from "vitest";

import { SPLAT_JS_MIN_TRAIN_DIM } from "../splat-trainer/splat-js.js";
import { TRAINER_DEFAULTS } from "../splat-trainer/trainer-defaults.js";
import { trainSize } from "./live-photos.js";

/** Shapes a camera makes, up to four times as long as wide: of a thin strip the
 *  rounding of its few pixels alone could double the memory. */
const shape = fc
  .tuple(
    fc.integer({ min: 240, max: 6000 }),
    fc.integer({ min: 25, max: 100 }),
    fc.boolean(),
  )
  .map(([long, part, upright]): [number, number] => {
    const short = Math.round((long * part) / 100);
    return upright ? [short, long] : [long, short];
  });

// Why this test matters: photos too large for the memory end the run on a
// phone, stretched ones train a stretched world, and enlarged ones cost memory
// for nothing. No shape of photo and no count may lead there.
it("fits the photos to the memory without stretching or enlarging them", () => {
  fc.assert(
    fc.property(
      ...[shape, fc.integer({ min: 1, max: 600 })],
      fc.integer({ min: 1e6, max: 2e9 }),
      ([width, height], photos, budget) => {
        const got = trainSize(photos, width, height, budget);
        expect(got.width).toBeLessThanOrEqual(width);
        expect(got.height).toBeLessThanOrEqual(height);
        const long = Math.max(got.width, got.height);
        expect(long).toBeLessThanOrEqual(1600);
        // Each side is rounded to a pixel, and none is under 2.
        const s = long / Math.max(width, height);
        expect(Math.abs(got.width - width * s)).toBeLessThanOrEqual(2);
        expect(Math.abs(got.height - height * s)).toBeLessThanOrEqual(2);
        const bytes = (w: number, h: number): number =>
          photos * w * h * TRAINER_DEFAULTS.bytesPerPixel;
        // At most the rounding of one pixel a side over it, except at the least
        // size, below which the photos show too little to train on.
        const fits = bytes(got.width - 1, got.height - 1) <= budget;
        expect(fits || long <= SPLAT_JS_MIN_TRAIN_DIM).toBe(true);
      },
    ),
  );
});
