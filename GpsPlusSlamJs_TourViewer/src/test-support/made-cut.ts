/** What the cut of a sheet gives, made of plain blocks. */

import type { RgbaImage } from "../characters/rgba-image";
import type { SheetAnalysis } from "../characters/sheet-analyze";

/** A drawing with a figure in the middle of see-through ground, whose feet are
 *  where the cut puts them. */
function drawing(w: number, h: number, red: number): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = h * 0.2; y < h * 0.96; y++) {
    for (let x = w * 0.3; x < w * 0.7; x++) {
      data.set([red, 0, 0, 255], (Math.floor(y) * w + Math.floor(x)) * 4);
    }
  }
  return { width: w, height: h, data };
}
/** What the cut makes of a sheet; its steady mouths differ from those drawn. */
export function cutOf(poses: 4 | 8 | 16, h = 8): SheetAnalysis {
  const four = (red: number, high = h) =>
    [0, 1, 2, 3].map((n) => drawing(h / 2, high, red + n));
  const eight = [...four(100, h / 2), ...four(110, h / 2)];
  return {
    ...{ frames: four(10), steadyFrames: four(20), mode: "alpha", gaps: [] },
    ...{ size: { w: 2 * h, h }, specks: 0 },
    first: { x0: 0, x1: h / 4 - 1, y0: 0, y1: h - 1 },
    check: {} as SheetAnalysis["check"],
    ...(poses > 4 && {
      bottom: {
        ...{ frames: four(50), sizes: [1, 1, 1, 1], isBackTheWrongWay: false },
      },
    }),
    ...(poses > 8 && {
      actions: { frames: eight, sizes: [1, 1, 1, 1, 1, 1, 1, 0.5] },
    }),
  };
}
