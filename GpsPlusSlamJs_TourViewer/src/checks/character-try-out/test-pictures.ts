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

/** Someone broad with one arm raised beside the head and a torch in the hand,
 *  shoulders and all in one row of shapes. Lengths are parts of the figure's
 *  height. */
export interface RaisedArm {
  readonly headPart: number;
  /** 1: on the picture's right, -1: on its left. */
  readonly side: 1 | -1;
  /** Between the head's widest place and the arm. */
  readonly gap: number;
  /** How far the torch reaches over the crown; less than 0: below it. */
  readonly over: number;
  /** How far a hat's brim reaches over the head on both sides. */
  readonly brim?: number;
}

export function torchBearer({
  headPart,
  side,
  gap,
  over,
  brim = 0,
}: RaisedArm): {
  readonly picture: Pixels;
  readonly layout: { readonly crownTop: number; readonly neck: number };
  /** What moves with the head, above the neck. */
  readonly head: Shape;
  /** What rises from the body beside it. */
  readonly arm: Shape;
} {
  const [w, h] = [320, 400];
  const tall = 0.8 * h;
  const crown = 0.16 * h;
  const headH = headPart * tall;
  const neckH = 0.05 * tall;
  const shoulders = crown + headH + neckH;
  const feet = crown + tall;
  const half = 0.45 * headH;
  const face = oval(w / 2, crown + headH / 2, half, headH / 2);
  const hat = rect(
    w / 2 - half - brim * tall,
    crown + 0.25 * headH,
    2 * (half + brim * tall),
    0.03 * tall,
  );
  const thick = 0.06 * tall;
  const inner = half + gap * tall;
  const armTop = crown - over * tall;
  const arm = rect(
    w / 2 + (side > 0 ? inner : -inner - thick),
    armTop,
    thick,
    shoulders + 0.2 * tall - armTop,
  );
  const neck = rect(w / 2 - 0.035 * tall, crown + headH - 3, 0.07 * tall, 30);
  const wide = Math.max(0.17 * tall, inner + thick);
  const body = rect(w / 2 - wide, shoulders, 2 * wide, feet - shoulders);
  const head: Shape = (x, y) => face(x, y) || (brim > 0 && hat(x, y));
  return {
    picture: drawn(w, h, [head, arm, neck, body]),
    layout: { crownTop: crown / h, neck: (shoulders - 0.6 * neckH) / h },
    head,
    arm,
  };
}
