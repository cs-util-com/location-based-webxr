/**
 * The character-sheet cut: whether a sheet has one row of drawings or two,
 * and which drawing is in which. Two rows and one row of figures that lost
 * their belts with the background are both pieces above pieces; they are told
 * apart by the space between them.
 *
 * @see sheet-rows.ts.md
 */

import type { CutSettings } from "./cut-settings.js";
import {
  inOneColumn,
  largePieces,
  MOST_JOINED,
  shapesInRow,
  type Piece,
  type PieceGroup,
  type Pieces,
} from "./sheet-pieces.js";

export interface SheetRows {
  /** The drawings of each row, left to right. */
  readonly top: readonly PieceGroup[];
  readonly bottom: readonly PieceGroup[];
  /** One of them reaches from one row into the other. */
  readonly touch: boolean;
}

/** Shapes with less than this share of the usual mass say nothing about how
 *  tall a drawing is. */
const ORDINARY_MASS = 0.4;
/** The rows' drawings are as tall as each other, but for this factor; what is
 *  taller holds a weapon up, or is two drawings that touch. */
const AS_TALL = 1.5;
/** The middles of two rows are at least this far apart, in drawings' heights.
 *  Those of one row are not. */
const APART = 0.6;
/** Fewer columns than this in which one is above the other, as a share of a
 *  drawing's height, are a torch above a handle. */
const FACING = 0.15;
/** Two drawings above or below one other are parts of it when each has less
 *  than this share of its mass. */
const PART = 0.6;

/** From this many times `rowSpread` on the space alone says that they are two
 *  rows. Below, it could be round heads that lost their collars: then a
 *  drawing below has to be as wide, all the way down, as one above. */
const SURELY = 3;
/** So much two drawings of one figure may differ in width on average, as a
 *  share of their widest place, compared at so many heights. */
const ALIKE = { most: 0.1, heights: 20 } as const;

const tallOf = ({ shape }: PieceGroup): number => shape.y1 - shape.y0 + 1;
const middleOf = ({ y0, y1 }: { y0: number; y1: number }): number =>
  (y0 + y1) / 2;
export const medianOf = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[values.length >> 1]!;

/** How much the space above each drawing of `bottom` varies: the middle half
 *  of the distances from the lowest pixel of `upper` down to its highest one,
 *  over its columns. Without those that have at most `few` such columns. */
function spreads(
  { runs, pieces }: Pieces,
  w: number,
  upper: ReadonlySet<Piece>,
  bottom: readonly PieceGroup[],
  few: number,
): number[] {
  const last = new Int32Array(w).fill(-1);
  const first = bottom.map(() => new Int32Array(w).fill(-1));
  const rowOf = new Map(
    bottom.flatMap(({ group }, i) => group.map((p) => [p, i] as const)),
  );
  for (let r = 0; r < runs.length; r += 4) {
    const piece = pieces[runs[r + 3]!]!;
    const [y, from, to] = [runs[r]!, runs[r + 1]!, runs[r + 2]!];
    if (upper.has(piece)) {
      last.fill(y, from, to + 1);
    }
    const highest = first[rowOf.get(piece) ?? -1];
    for (let x = from; highest !== undefined && x <= to; x++) {
      highest[x] = highest[x]! < 0 ? y : highest[x]!;
    }
  }
  return first.flatMap((highest) => {
    const far: number[] = [];
    highest.forEach((y, x) => {
      if (y >= 0 && last[x]! >= 0) {
        far.push(y - last[x]!);
      }
    });
    if (far.length <= few) {
      return [];
    }
    far.sort((a, b) => a - b);
    const at = (part: number): number => far[Math.floor(part * far.length)]!;
    return [at(0.75) - at(0.25)];
  });
}

/** How wide each of `groups` is at `ALIKE.heights` heights from its top to its
 *  bottom, as a share of its widest place. The same for a mirrored one. */
function widthsOf(
  { runs, pieces }: Pieces,
  groups: readonly PieceGroup[],
): Float64Array[] {
  const all = groups.map(() => new Float64Array(ALIKE.heights));
  const at = new Map(
    groups.flatMap(({ group }, i) => group.map((p) => [p, i] as const)),
  );
  for (let r = 0; r < runs.length; r += 4) {
    const i = at.get(pieces[runs[r + 3]!]!);
    if (i !== undefined) {
      const { y0 } = groups[i]!.shape;
      const down = (runs[r]! - y0) / tallOf(groups[i]!);
      const widths = all[i]!;
      const k = Math.floor(down * ALIKE.heights);
      widths[k] = widths[k]! + runs[r + 2]! - runs[r + 1]! + 1;
    }
  }
  return all.map((widths) => {
    const widest = Math.max(...widths);
    return widths.map((n) => n / widest);
  });
}

/** A drawing of `bottom` has the shape of one of `top`. */
export function areAlike(
  found: Pieces,
  top: readonly PieceGroup[],
  bottom: readonly PieceGroup[],
): boolean {
  const above = widthsOf(found, top);
  return widthsOf(found, bottom).some((b) =>
    above.some((a) => {
      const off = a.reduce((sum, n, i) => sum + Math.abs(n - b[i]!), 0);
      return off <= ALIKE.most * ALIKE.heights;
    }),
  );
}

/** One of `row` has only parts of a figure above or below it: two or more,
 *  and the heaviest is less than `PART` of it. White shorts leave the legs of
 *  one figure so. */
const arePartsAt = (
  row: readonly PieceGroup[],
  other: readonly PieceGroup[],
): boolean =>
  row.some(({ shape }) => {
    const there = other.filter((g) => inOneColumn(g.shape, shape));
    const heaviest = Math.max(...there.map((g) => g.shape.mass));
    return there.length > 1 && heaviest < PART * shape.mass;
  });

/** `upper` and `lower` as rows; `null` when they are none. `off`: how far
 *  they are from four and four. */
function asRows(
  found: Pieces,
  w: number,
  s: CutSettings,
  upper: readonly Piece[],
  lower: readonly Piece[],
): (SheetRows & { readonly off: number }) | null {
  const [top, bottom] = [shapesInRow(upper), shapesInRow(lower)];
  const mass = medianOf([...top, ...bottom].map((g) => g.shape.mass));
  const usual = (row: readonly PieceGroup[]) =>
    row.filter((g) => g.shape.mass >= ORDINARY_MASS * mass);
  const rows = [usual(top), usual(bottom)];
  if (rows.some((row) => row.length === 0)) {
    return null;
  }
  if (arePartsAt(top, bottom) || arePartsAt(bottom, top)) {
    return null;
  }
  const [a, b] = rows.map((row) => Math.min(...row.map(tallOf))) as [
    number,
    number,
  ];
  const tall = Math.min(a, b);
  if (Math.max(a, b) > AS_TALL * tall) {
    return null;
  }
  const [high, low] = rows.map((row) =>
    medianOf(
      row
        .filter((g) => tallOf(g) <= AS_TALL * tall)
        .map((g) => middleOf(g.shape)),
    ),
  ) as [number, number];
  if (low - high < APART * tall) {
    return null;
  }
  const varies = spreads(found, w, new Set(upper), bottom, FACING * tall);
  const spread = varies.length === 0 ? 0 : medianOf(varies) / tall;
  if (
    spread < s.rowSpread ||
    (spread < SURELY * s.rowSpread && !areAlike(found, top, bottom))
  ) {
    return null;
  }
  return {
    top,
    bottom,
    touch: [...top, ...bottom].some(
      ({ shape }) => shape.y0 < high && shape.y1 > low,
    ),
    off: Math.abs(top.length - 4) + Math.abs(bottom.length - 4),
  };
}

/** The two rows of the sheet, or `null` when it has one. */
export function sheetRows(
  found: Pieces,
  w: number,
  s: CutSettings,
): SheetRows | null {
  const large = largePieces(found.pieces, s).sort(
    (a, b) => middleOf(a) - middleOf(b),
  );
  if (large.length > MOST_JOINED) {
    return null;
  }
  let best: (SheetRows & { readonly off: number }) | null = null;
  let widest = 0;
  for (let i = 1; i < large.length; i++) {
    const rows = asRows(found, w, s, large.slice(0, i), large.slice(i));
    // Between two splits that are as good, where the pieces are farther apart.
    const gap = middleOf(large[i]!) - middleOf(large[i - 1]!);
    const isBetter =
      best === null ||
      (rows?.off ?? Infinity) < best.off ||
      (rows?.off === best.off && gap > widest);
    if (rows !== null && isBetter) {
      best = rows;
      widest = gap;
    }
  }
  return best;
}
