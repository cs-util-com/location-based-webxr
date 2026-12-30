import { describe, expect, it } from "vitest";

import { packedPhoto, trainSize } from "./live-photos.js";
import { halved } from "./splat-js/trainer.js";

const camera = {
  ...{ image: "a", R_w2c_rowmajor: [], t_w2c: [], fx: 20, fy: 20 },
  ...{ cx: 8, cy: 8, width: 16, height: 16 },
};

describe("the photos as the card holds them", () => {
  // Why this test matters: the size decides what fits a phone's memory, and
  // has to be the one the card check counted with.
  it("shrinks the photos to the memory, never below the library's least", () => {
    expect(trainSize(100, 274, 640)).toEqual({ width: 274, height: 640 });
    const half = trainSize(100, 1000, 2000, (100 * 500 * 1000 * 12) | 0);
    expect(half.height).toBeLessThanOrEqual(1000);
    expect(half.height).toBeGreaterThan(980);
    expect(trainSize(1000, 1000, 2000, 1e6).height).toBe(320);
  });

  // Why this test matters: red and blue swapped would train a splat in wrong
  // colours that scores well against its own photos.
  it("keeps red lowest, and says where a freed photo shows nothing", () => {
    const data = new Uint8ClampedArray(16 * 16 * 4);
    for (let i = 0; i < 256; i++) data.set([200, 100, 50, 255], i * 4);
    const image = { width: 16, height: 16, data };
    const colour = ((255 << 24) | (50 << 16) | (100 << 8) | 200) >>> 0;
    expect(packedPhoto(image, camera).packed[17]).toBe(colour);
    const freed = packedPhoto(image, camera, { k: 0.5, k2: 0 }).packed;
    expect(freed[8 * 16 + 8]).toBe(colour);
    expect(freed[0]).toBe(0);
    // A small photo's pixel with a part outside gets no loss either.
    expect(halved(freed, 16, 16)[0]).toBe(0);
    expect(halved(freed, 16, 16)[4 * 8 + 4]).toBe(colour);
  });
});
