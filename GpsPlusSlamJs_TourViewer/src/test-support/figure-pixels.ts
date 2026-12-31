/** Test-only: made-up figures of plain shapes, as pixels. */

import type { Pixels } from "../theater/figure-picture";

type Shape = (x: number, y: number) => boolean;

export const oval =
  (cx: number, cy: number, rx: number, ry: number): Shape =>
  (x, y) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

export const rect =
  (left: number, top: number, w: number, h: number): Shape =>
  (x, y) =>
    x >= left && x < left + w && y >= top && y < top + h;

type Colour = readonly [red: number, green: number, blue: number];

/** Each shape in its colour, a later one over those before it. */
export function painted(
  width: number,
  height: number,
  layers: readonly (readonly [Colour, Shape])[],
): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  const fromTop = [...layers].reverse();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const layer = fromTop.find(([, has]) => has(x, y));
      if (layer) data.set([...layer[0], 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

export const drawn = (
  width: number,
  height: number,
  shapes: readonly Shape[],
): Pixels =>
  painted(
    width,
    height,
    shapes.map((shape) => [[200, 120, 60], shape]),
  );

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

/** Someone broad without a neck: the shoulders begin at the chin, and the waist
 *  is the narrowest place. Lengths are parts of the figure's height, `waist`
 *  and `shoulders` times the head's width. */
export function broadFigure({
  headPart,
  waist,
  shoulders,
  hasTorch,
}: {
  readonly headPart: number;
  readonly waist: number;
  readonly shoulders: number;
  readonly hasTorch: boolean;
}): {
  readonly picture: Pixels;
  readonly crownTop: number;
  readonly chin: number;
  readonly waistAt: number;
} {
  const [w, h] = [360, 500];
  const tall = 0.8 * h;
  const crown = 0.16 * h;
  const chin = crown + headPart * tall;
  const waistY = crown + 0.42 * tall;
  const half = 0.5 * headPart * tall;
  /** Half as wide at each height, straight between them. */
  const sides: readonly (readonly [y: number, half: number])[] = [
    [chin - 0.03 * tall, 0.9 * half],
    [chin + 0.02 * tall, shoulders * half],
    [chin + 0.17 * tall, shoulders * half],
    [waistY, waist * half],
    [waistY + 0.12 * tall, 1.25 * waist * half],
    [crown + tall, 1.4 * waist * half],
  ];
  const body: Shape = (x, y) => {
    const i = sides.findIndex(([at]) => at > y);
    if (i <= 0) return false;
    const [[y0, a], [y1, b]] = [sides[i - 1]!, sides[i]!];
    return Math.abs(x - w / 2) <= a + ((b - a) * (y - y0)) / (y1 - y0);
  };
  const armX = w / 2 + (shoulders + 0.1) * half;
  const torch = [
    rect(armX - 10, crown - 20, 20, chin + 0.1 * tall - crown + 20),
    oval(armX, crown - 25, 20, 30),
  ];
  return {
    picture: drawn(w, h, [
      oval(w / 2, (crown + chin) / 2, half, (chin - crown) / 2),
      body,
      ...(hasTorch ? torch : []),
    ]),
    crownTop: crown / h,
    chin: chin / h,
    waistAt: waistY / h,
  };
}
