/**
 * Test-only: draws the sheet of 4 x 4 drawings, square unless told otherwise:
 * the eight of `row-sheet.ts`, and below them strike, cast, guard, kneeling,
 * sitting and three that lie defeated. Placed as in a measured sheet: a standing figure is
 * 412 of the cell's 512 high, and the lowest point of each drawing is given.
 * In the last four a loose knife lies in front of the body, below it.
 */

import { blankImage, type RgbaImage } from "../rgba-image.js";
import { box, shapesOf, type Shape } from "./row-sheet.js";

/** Strike, cast and guard in the stance of drawing 1, staff and all, or nearly
 *  so. Lengths are parts of the figure's height. */
export interface StanceSpec {
  /** Another face: the head so many times as wide (1). */
  readonly headWide?: number;
  /** Small lines beside the head of the staff. */
  readonly hasLines?: boolean;
  /** Drawn larger or smaller (1). */
  readonly size?: number;
  /** The free arm, or the one with the staff, turned about its shoulder,
   *  degrees outwards. */
  readonly armTurn?: number;
  readonly staffTurn?: number;
}

export interface GridSheetSpec {
  /** Drawings 9 to 11 that stand as drawing 1 does, or nearly so; in stances
   *  of their own unless given. */
  readonly stances?: Readonly<Record<number, StanceSpec>>;
  /** Width and height (1024). */
  readonly side?: number;
  /** The height, where the picture is not square. */
  readonly height?: number;
  /** How high each row is, in quarters of the picture (1 each). */
  readonly rowHeights?: readonly number[];
  /** How the last four are drawn: with 15 curled up, 14 with a knee or 16
   *  with an arm up, seen from above so thick, and so long, in parts of the
   *  figure's height. */
  readonly last?: {
    readonly isCurled?: boolean;
    readonly hasKneeUp?: boolean;
    readonly hasArmUp?: boolean;
    readonly thick?: number;
    readonly long?: number;
  };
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
 *  its back `up` above the ground. `thick`: seen from above, that high. */
const lying = (
  up: number,
  headLeft: boolean,
  { long = 1.04, thick }: NonNullable<GridSheetSpec["last"]> = {},
): Shape[] => [
  ...upright(1).map((s) =>
    turned(s, (x, y) => [
      thick === undefined
        ? (y - (1 - up)) / 0.8
        : ((y - (1 - thick / 2)) * 0.32) / thick,
      (headLeft ? x : -x) / long + 0.5,
    ]),
  ),
  // The loose knife in front of it.
  box(-0.2, 0.97, 0.1, 1),
];

function inStance(spec: StanceSpec): Shape[] {
  const { size = 1, armTurn = 0, staffTurn = 0 } = spec;
  const all = shapesOf(1, { headWide: 0.9 * (spec.headWide ?? 1) });
  const about = (shape: Shape, px: number, degrees: number): Shape => {
    const [cos, sin] = [Math.cos, Math.sin].map((of) =>
      of((degrees * Math.PI) / 180),
    ) as [number, number];
    return turned(shape, (x, y) => [
      px + (x - px) * cos - (y - SHOULDER) * sin,
      SHOULDER + (x - px) * sin + (y - SHOULDER) * cos,
    ]);
  };
  // The fourth shape is the free arm, the fifth the other one, and the last
  // three are what it holds.
  const shapes = all.map((shape, i) =>
    i === 3
      ? about(shape, 0.135, armTurn)
      : i === 4 || i >= all.length - 3
        ? about(shape, -0.135, -staffTurn)
        : shape,
  );
  if (spec.hasLines === true) {
    for (const y of [0.1, 0.15, 0.2]) {
      shapes.push(box(-0.4, y, -0.29, y + 0.02));
    }
  }
  return shapes.map((s) => turned(s, (x, y) => [x / size, 1 - (1 - y) / size]));
}
const SHOULDER = 0.28;

/** Drawing `n` in parts of the figure's height: y is 1 at its lowest point. */
function drawingOf(
  n: number,
  reach: number,
  { last, stances }: GridSheetSpec,
): Shape[] {
  const stance = stances?.[n];
  if (stance !== undefined) return inStance(stance);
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
      return [
        ...lying(0.22, true, last),
        ...(last?.hasKneeUp === true ? [box(0.1, 0.18, 0.25, 0.85)] : []),
      ];
    case 15:
      return last?.isCurled === true
        ? [(x, y) => (x / 0.275) ** 2 + ((y - 0.775) / 0.225) ** 2 <= 1]
        : lying(0.25, false, last);
    case 16:
      return [
        ...lying(0.2, true, last),
        ...(last?.hasArmUp === true ? [box(-0.25, 0.18, -0.17, 0.85)] : []),
      ];
    default:
      // Raised, the staff stays in its cell.
      return shapesOf(n, { raisedBy: 0.12 });
  }
}

export function gridSheet(spec: GridSheetSpec = {}): GridSheet {
  const side = spec.side ?? 1024;
  const height = spec.height ?? side;
  const [columns, rows] = spec.grid ?? [4, 4];
  const [cw, ch] = [side / columns, height / rows];
  // Who lies has to fit into the width of a cell, too.
  const tall = (spec.tall ?? 412 / 512) * Math.min(cw, ch);
  const broad = spec.broad ?? 1;
  const owner = new Uint8Array(side * height);
  const image = blankImage(side, height);
  for (let n = 1; n <= columns * rows; n++) {
    if (spec.without?.includes(n)) continue;
    const kind = ((n - 1) % 16) + 1;
    const shapes = drawingOf(kind, spec.reach ?? 0.56, spec);
    const [mx, my] = spec.moved?.[n] ?? [0, 0];
    const cx = (((n - 1) % columns) + 0.5 + mx) * cw;
    const row = Math.floor((n - 1) / columns);
    // How far a row's end is moved from its place in equal rows.
    const drift = (spec.rowHeights ?? [])
      .slice(0, row + 1)
      .reduce((sum, high) => sum + high - 1, 0);
    const low = (row + drift + my + (LOWEST[kind] ?? 487) / 512) * ch;
    for (let y = 0; y < height; y++) {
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
