import { describe, expect, it } from "vitest";

import { isBackTheWrongWay } from "./back-check.js";
import { blankImage, type RgbaImage } from "./rgba-image.js";

/** A figure in a cell with an item of `wide` x `tall` pixels in the hand on
 *  one side (-1 left, 1 right), moved by `aside` and `broader`. */
function figure({
  side = -1,
  wide = 60,
  tall = 300,
  aside = 0,
  broader = 0,
}: {
  side?: 1 | -1;
  wide?: number;
  tall?: number;
  aside?: number;
  broader?: number;
}): RgbaImage {
  const frame = blankImage(512, 1024);
  const fill = (x0: number, y0: number, w: number, h: number): void => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        frame.data[(y * 512 + x) * 4 + 3] = 255;
      }
    }
  };
  const middle = 256 + aside;
  fill(middle - 70, 60, 140, 200);
  fill(middle - 100 - broader, 260, 200 + 2 * broader, 723);
  const at = side < 0 ? middle - 100 - broader - wide : middle + 100 + broader;
  fill(at, 400, wide, tall);
  return frame;
}

// Why these tests matter: the hint is about something the author may not see.
// Said of a back that is right it would send them to draw it anew for nothing.
describe("the hint at the wrong hand", () => {
  const front = figure({});

  it("comes when the item stays on its side", () => {
    expect(isBackTheWrongWay(front, figure({ side: -1 }))).toBe(true);
    expect(isBackTheWrongWay(front, figure({ side: 1 }))).toBe(false);
  });

  it("does not come of a back that is only drawn carelessly", () => {
    for (const aside of [-20, 20]) {
      for (const broader of [-15, 15]) {
        const back = figure({ side: 1, aside, broader });
        expect(isBackTheWrongWay(front, back)).toBe(false);
      }
    }
  });

  it("does not come for a figure without a clear side", () => {
    const even = figure({ wide: 10, tall: 60 });
    expect(isBackTheWrongWay(even, figure({ wide: 10, tall: 60 }))).toBe(false);
  });
});
