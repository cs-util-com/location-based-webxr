/** Made-up figures of plain shapes, as pixels, for the tests of this folder. */

import type { Pixels } from "../../theater/figure-picture";

type Shape = (x: number, y: number) => boolean;

export const oval =
  (cx: number, cy: number, rx: number, ry: number): Shape =>
  (x, y) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

export const rect =
  (left: number, top: number, w: number, h: number): Shape =>
  (x, y) =>
    x >= left && x < left + w && y >= top && y < top + h;

export function drawn(
  width: number,
  height: number,
  shapes: readonly Shape[],
): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!shapes.some((has) => has(x, y))) continue;
      data.set([200, 120, 60, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

/** A person in a cell of the maker's shape: feet at 96 % of it and 92 % tall.
 *  `headPart` is the head's height as a part of the figure's, `wide` its width
 *  as a part of that. `neck` is the neck's middle, a part of the picture. */
export function person({
  headPart,
  wide,
}: {
  readonly headPart: number;
  readonly wide: number;
}): { readonly picture: Pixels; readonly neck: number } {
  const [w, h] = [128, 256];
  const top = h * 0.04;
  const tall = h * 0.92;
  const headH = headPart * tall;
  const headW = Math.min(headH * wide, w * 0.92);
  const neckH = 0.05 * tall;
  const neckW = Math.min(0.12 * tall, 0.45 * headW);
  const bodyTop = top + headH + neckH;
  return {
    picture: drawn(w, h, [
      oval(w / 2, top + headH / 2, headW / 2, headH / 2),
      rect((w - neckW) / 2, top + headH - 2, neckW, neckH + 4),
      rect(w / 2 - 0.15 * tall, bodyTop, 0.3 * tall, top + tall - bodyTop),
    ]),
    neck: (top + headH + neckH / 2) / h,
  };
}
