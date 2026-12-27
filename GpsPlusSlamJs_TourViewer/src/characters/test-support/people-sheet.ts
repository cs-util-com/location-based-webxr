/**
 * Test-only: draws people side by side, each with a build and clothes of
 * their own, in one row or in two: a group photo that was cut out, a team, or
 * one figure several times.
 */

import { blankImage, type RgbaImage } from "../rgba-image.js";

type Rgb = readonly [number, number, number];

export interface Someone {
  /** Against the tallest one that there can be (1). */
  readonly tall?: number;
  /** The shoulders against the usual (1). */
  readonly broad?: number;
  /** The head's height and width as shares of the figure's height. */
  readonly head?: readonly [tall: number, wide: number];
  /** A cape that reaches so far to each side, as a share of the height. */
  readonly cape?: number;
  readonly skin?: Rgb;
  readonly hair?: Rgb;
  /** How far the mouth is open, as a share of the head's height (0). */
  readonly mouth?: number;

  readonly shirt?: Rgb;
  readonly trousers?: Rgb;
}

const CELL = { w: 240, h: 320 } as const;

/** Whose colour is at `u`, `v`: parts of the figure's height, from its middle
 *  and down from its crown. */
function colourAt(one: Someone, u: number, v: number): Rgb | null {
  const [tall, wide] = one.head ?? [0.2, 0.15];
  const shoulder = 0.14 * (one.broad ?? 1);
  const across = Math.abs(u);
  const { mouth = 0 } = one;
  const lips = [wide * 0.22, (tall * mouth) / 2] as const;
  if ((u / lips[0]) ** 2 + ((v - tall * 0.75) / lips[1]) ** 2 <= 1) {
    return [90, 20, 30];
  }
  if ((u / (wide / 2)) ** 2 + ((v - tall / 2) / (tall / 2)) ** 2 <= 1) {
    return v < tall * 0.4
      ? (one.hair ?? [60, 40, 20])
      : (one.skin ?? [230, 180, 150]);
  }
  if (v < tall - 0.02 || v > 1) return null;
  if (v < 0.58) {
    if (across <= shoulder) return one.shirt ?? [40, 90, 170];
  } else if (across <= 0.11 && across >= 0.02) {
    return one.trousers ?? [50, 50, 70];
  }
  const reach = (one.cape ?? 0) * Math.min(1, (v - tall + 0.02) / 0.3);
  return across <= reach && v < 0.95 ? [170, 30, 40] : null;
}

/** The people in `rows`, on `background` or on nothing. */
export function peopleSheet(
  rows: readonly (readonly Someone[])[],
  background?: Rgb,
): RgbaImage {
  const across = Math.max(...rows.map((row) => row.length));
  const image = blankImage(across * CELL.w, rows.length * CELL.h);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const one = rows[Math.floor(y / CELL.h)]?.[Math.floor(x / CELL.w)];
      const tall = 0.9 * CELL.h * (one?.tall ?? 1);
      const feet = 0.95 * CELL.h;
      const colour =
        one &&
        colourAt(
          one,
          ((x % CELL.w) + 0.5 - CELL.w / 2) / tall,
          1 - (feet - (y % CELL.h)) / tall,
        );
      const seen = colour ?? background;
      if (seen) image.data.set([...seen, 255], (y * image.width + x) * 4);
    }
  }
  return image;
}

/** Four people who only stand beside each other. */
export const FAMILY: readonly Someone[] = [
  { shirt: [40, 90, 170] },
  { ...{ tall: 0.95, broad: 0.8, shirt: [200, 60, 90] }, hair: [220, 190, 90] },
  {
    ...{ tall: 0.88, broad: 0.9, shirt: [240, 200, 40] },
    trousers: [90, 60, 30],
  },
  { ...{ broad: 1.3, shirt: [60, 130, 60] }, skin: [120, 80, 60] },
];
/** Four players of one team: the same clothes, the same build. */
export const TEAM: readonly Someone[] = [
  { head: [0.2, 0.15] },
  { head: [0.24, 0.24], hair: [220, 190, 90], skin: [130, 90, 70] },
  { head: [0.17, 0.2], hair: [180, 60, 30] },
  { head: [0.22, 0.12], hair: [230, 230, 230], skin: [170, 120, 90] },
];
/** Four who wear the same and are built the same: only the skin is another. */
export const SKIN_TEAM: readonly Someone[] = [
  { skin: [230, 180, 150] },
  { skin: [190, 140, 105] },
  { skin: [140, 95, 70] },
  { skin: [90, 60, 45] },
];
/** Or only the hair. */
export const HAIR_TEAM: readonly Someone[] = [
  { hair: [60, 40, 20] },
  { hair: [220, 190, 90] },
  { hair: [150, 70, 30] },
  { hair: [25, 22, 20] },
];
