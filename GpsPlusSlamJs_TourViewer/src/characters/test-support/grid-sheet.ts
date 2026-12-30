/**
 * Test-only: draws the square sheet of 4 x 4 drawings: the eight of
 * `row-sheet.ts`, and below them strike, cast, guard, kneeling, sitting and
 * three that lie defeated. Placed as in a measured sheet: a standing figure is
 * 412 of the cell's 512 high, and the lowest point of each drawing is given.
 * In the last four a loose knife lies in front of the body, below it.
 */

import { blankImage, type RgbaImage } from "../rgba-image.js";
import { box, shapesOf, type Shape } from "./row-sheet.js";

export interface GridSheetSpec {
  /** Width and height (1024). */
  readonly side?: number;
  /** The figure's height as a share of the cell's (412 / 512). */
  readonly tall?: number;
  /** Times as broad as the usual figure (1). */
  readonly broad?: number;
  /** How far the knife of the lunge reaches from its middle, as a share of
   *  the figure's height (0.56: nearly to the side of the cell). */
  readonly reach?: number;
  /** Drawings (1-16) that are not there. */
  readonly without?: readonly number[];
  /** Moves a drawing, in parts of the cell. */
  readonly moved?: Readonly<Record<number, readonly [x: number, y: number]>>;
  /** Columns and rows of the grid (4 and 4). */
  readonly grid?: readonly [columns: number, rows: number];
  readonly background?: readonly [number, number, number];
}

export interface GridSheet {
  readonly image: RgbaImage;
  /** 0 for background, else the drawing (1-16) a pixel belongs to. */
  readonly owner: Uint8Array;
}

/** The red channel of drawing `n`, so that a frame shows whose it is. */
export const redOf = (n: number): number => 10 + n * 12;

/** The lowest point of each drawing in its cell, of 512. */
const LOWEST: Readonly<Record<number, number>> = {
  ...{ 9: 479, 10: 487, 11: 487, 12: 485 },
  ...{ 13: 467, 14: 465, 15: 455, 16: 457 },
};

const upright = (n: number): Shape[] => shapesOf(n, { hasStaff: false });
const turned =
  (shape: Shape, by: (x: number, y: number) => [number, number]): Shape =>
  (x, y) =>
    shape(...by(x, y));
/** Of a standing figure one that lies: 1.04 of its height wide with its boots,
 *  its back `up` above the ground. */
const lying = (up: number, headLeft: boolean): Shape[] => [
  ...upright(1).map((s) =>
    turned(s, (x, y) => [
      (y - (1 - up)) / 0.8,
      (headLeft ? x : -x) / 1.04 + 0.5,
    ]),
  ),
  // The loose knife in front of it.
  box(-0.2, 0.97, 0.1, 1),
];

/** Drawing `n` in parts of the figure's height: y is 1 at its lowest point. */
function drawingOf(n: number, reach: number): Shape[] {
  const low = upright(1);
  switch (n) {
    case 9:
      return [...upright(6), box(0.1, 0.3, reach, 0.34)];
    case 10:
      return [...low, box(0.12, -0.08, 0.17, 0.35)];
    case 11:
      return [...low, box(0.1, 0.3, 0.28, 0.36), box(0.24, 0.12, 0.28, 0.5)];
    case 12:
      return low.map((s) => turned(s, (x, y) => [x, (y - 0.3) / 0.7]));
    case 13:
      return [
        ...low.map((s) => turned(s, (x, y) => [x * 0.9, (y - 0.35) / 0.58])),
        box(0.05, 0.8, 0.45, 0.9),
        box(0.1, 0.97, 0.4, 1),
      ];
    case 14:
      return lying(0.22, true);
    case 15:
      return lying(0.25, false);
    case 16:
      return lying(0.2, true);
    default:
      // Raised, the staff stays in its cell.
      return shapesOf(n, { raisedBy: 0.12 });
  }
}

export function gridSheet(spec: GridSheetSpec = {}): GridSheet {
  const side = spec.side ?? 1024;
  const [columns, rows] = spec.grid ?? [4, 4];
  const [cw, ch] = [side / columns, side / rows];
  const tall = (spec.tall ?? 412 / 512) * ch;
  const broad = spec.broad ?? 1;
  const owner = new Uint8Array(side * side);
  const image = blankImage(side, side);
  for (let n = 1; n <= columns * rows; n++) {
    if (spec.without?.includes(n)) continue;
    const kind = ((n - 1) % 16) + 1;
    const shapes = drawingOf(kind, spec.reach ?? 0.56);
    const [mx, my] = spec.moved?.[n] ?? [0, 0];
    const cx = (((n - 1) % columns) + 0.5 + mx) * cw;
    const row = Math.floor((n - 1) / columns);
    const low = (row + my + (LOWEST[kind] ?? 487) / 512) * ch;
    for (let y = 0; y < side; y++) {
      const v = (y - low) / tall + 1;
      if (v < -0.4 || v > 1) continue;
      for (
        let x = Math.max(0, Math.ceil(cx - cw));
        x < Math.min(side, cx + cw);
        x++
      ) {
        const u = (x - cx) / tall;
        // Only what stands gets broader: what lies is as long as it is tall.
        const across = kind < 14 && kind !== 9 ? u / broad : u;
        if (shapes.some((has) => has(across, v))) owner[y * side + x] = n;
      }
    }
  }
  for (let i = 0; i < owner.length; i++) {
    const n = owner[i]!;
    const colour =
      n > 0 ? [redOf(n), 60, 20, 255] : [...(spec.background ?? [0, 0, 0]), 0];
    if (n === 0 && spec.background !== undefined) colour[3] = 255;
    image.data.set(colour, i * 4);
  }
  return { image, owner };
}
