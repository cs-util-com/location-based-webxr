/**
 * The character-sheet cut, a sheet of 4 x 4 drawings: whether a picture
 * is one, and which pixels are whose. It is cut by its grid and not by the
 * shapes in it: who lies is no figure as tall as the others, and the knife
 * beside them is not part of their shape.
 *
 * @see sheet-grid.ts.md
 */

import { POSE_NAMES } from "./character-record.js";
import type { CutSettings } from "./cut-settings.js";
import { CutError } from "./sheet-cut.js";
import {
  findPieces,
  largePieces,
  MOST_JOINED,
  shapesInRow,
  type FigureRun,
  type Piece,
  type Pieces,
} from "./sheet-pieces.js";
import { areAlike, medianOf } from "./sheet-rows.js";

/** Cells in a row, and rows. */
const SIDE = 4;
/** So many of the 16 cells have a drawing of their own in a sheet of 16, so
 *  that one with a few missing or joined is refused by their names. Eight
 *  figures have it in at most eight, unless each is in two pieces. */
const FEWEST = 12;
/** One of the last four lies: so many times as wide as high, and as long as
 *  this share of a standing figure. Below a lost belt nothing is both. */
const LYING = { wide: 1.5, long: 0.75 } as const;
/** Seen from above it is less wide than that. Then this is enough where the
 *  second four are figures like the first: under a lost belt they are legs. */
const LOW = 1.1;

export interface SheetGrid {
  /** The box of each of the 16 drawings, row by row. */
  readonly runs: FigureRun[];
  /** Which drawing each pixel belongs to (1 to 16): the one of its cell. */
  readonly owner: Uint8Array;
}

/** Where the rows end but for the last. In equal rows, unless a drawing
 *  crosses such a line and all four rows are clearly apart: then in the middle
 *  between them, less than half a cell away. */
function rowEnds(large: readonly Piece[], h: number): number[] {
  const equal = [1, 2, 3].map((n) => (n * h) / SIDE);
  if (!large.some((p) => equal.some((y) => p.y0 < y && p.y1 >= y))) {
    return equal;
  }
  const rows: { y0: number; y1: number }[] = [];
  for (const { y0, y1 } of [...large].sort((a, b) => a.y0 - b.y0)) {
    const last = rows.at(-1);
    if (last !== undefined && y0 <= last.y1 + 1) {
      last.y1 = Math.max(last.y1, y1);
    } else rows.push({ y0, y1 });
  }
  const ends = rows.slice(1).map(({ y0 }, i) => (y0 + rows[i]!.y1 + 1) / 2);
  const isNear = ends.every((y, i) => Math.abs(y - equal[i]!) < h / SIDE / 2);
  return rows.length === SIDE && isNear ? ends : equal;
}

const highOf = (p: FigureRun): number => p.y1 - p.y0 + 1;

/** The `large` pieces are the drawings of a sheet of 16 with these rows. */
function isGrid(
  found: Pieces,
  large: readonly Piece[],
  w: number,
  ends: readonly number[],
): boolean {
  if (large.length > MOST_JOINED) return false;
  const rows: Piece[][] = Array.from({ length: SIDE }, () => []);
  const cells = new Set<number>();
  for (const p of large) {
    const row = ends.filter((y) => (p.y0 + p.y1 + 1) / 2 >= y).length;
    const column = Math.floor((((p.x0 + p.x1 + 1) / 2) * SIDE) / w);
    rows[row]!.push(p);
    cells.add(row * SIDE + column);
  }
  if (cells.size < FEWEST) return false;
  const [first, second, , last] = rows.map(shapesInRow);
  const [a, b] = [first!, second!].map((row) =>
    row.length === 0 ? 0 : medianOf(row.map(({ shape }) => highOf(shape))),
  );
  const long = LYING.long * Math.max(a!, b!);
  // Whole drawings: hips alone are wide, too, but have legs below them.
  const lies = (wide: number, atLeast: number): boolean =>
    last!.some(({ shape: p }) => {
      const across = p.x1 - p.x0 + 1;
      return across >= wide * highOf(p) && across >= atLeast;
    });
  return (
    lies(LYING.wide, long) || (lies(LOW, 0) && areAlike(found, first!, second!))
  );
}

const named = (drawings: readonly number[]): string =>
  drawings.map((i) => `${i + 1} (${POSE_NAMES[i]!})`).join(", ");

const refusal = (
  code: "cell-crossed" | "cell-empty",
  words: readonly [one: string, more: string],
  drawings: readonly number[],
): CutError => {
  const [one, more] = words;
  const isOne = drawings.length === 1;
  return new CutError(
    "poses",
    code,
    `${isOne ? "Drawing" : "Drawings"} ${named(drawings)} ${isOne ? one : more}`,
    { drawings: drawings.map((i) => i + 1) },
  );
};

/** How many pixels each piece has in which cell: `[piece * 16 + cell]`. */
function massInCells(
  { runs, pieces }: Pieces,
  w: number,
  rowAt: Uint8Array,
): Uint32Array {
  const mass = new Uint32Array(pieces.length * SIDE * SIDE);
  for (let r = 0; r < runs.length; r += 4) {
    const [y, x0, x1, piece] = [
      runs[r]!,
      runs[r + 1]!,
      runs[r + 2]!,
      runs[r + 3]!,
    ];
    const row = rowAt[y]!;
    for (let x = x0; x <= x1; x++) {
      const at = (piece * SIDE + row) * SIDE + Math.floor((x * SIDE) / w);
      mass[at] = mass[at]! + 1;
    }
  }
  return mass;
}

function cellMap(w: number, rowAt: Uint8Array): Uint8Array {
  const h = rowAt.length;
  const owner = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = rowAt[y]! * SIDE;
    for (let x = 0; x < w; x++) {
      owner[y * w + x] = row + Math.floor((x * SIDE) / w) + 1;
    }
  }
  return owner;
}

/** The 16 drawings of a sheet of 4 x 4, or `null` when the picture is
 *  none. All in a cell is of its drawing, loose pieces too, but for specks of
 *  fewer than `islandMin` pixels, which make no box larger. Throws `CutError`
 *  with the names of the drawings that reach out of their cells
 *  (`cell-crossed`) or are not there (`cell-empty`). */
export function sheetGrid(
  alpha: Uint8Array,
  w: number,
  h: number,
  s: CutSettings,
): SheetGrid | null {
  const found = findPieces(alpha, w, h);
  const large = largePieces(found.pieces, s);
  const ends = rowEnds(large, h);
  if (!isGrid(found, large, w, ends)) return null;

  const rowAt = Uint8Array.from(
    { length: h },
    (_, y) => ends.filter((end) => y >= end).length,
  );
  const mass = massInCells(found, w, rowAt);
  const count = SIDE * SIDE;
  const crossed = new Set<number>();
  const runs = Array.from({ length: count }, () => {
    return { x0: w, x1: -1, y0: h, y1: -1, mass: 0 };
  });
  found.pieces.forEach((p, i) => {
    if (p.mass < s.islandMin) return;
    const own = mass.subarray(i * count, (i + 1) * count);
    const most = Math.max(...own);
    const cell = own.indexOf(most);
    // Of two drawings that touch, the one with less of the piece is named, too,
    // where that is more than the tip of the other.
    own.forEach((n, k) => {
      if (n > 0 && most < p.mass && (k === cell || n > s.looseFrac * most)) {
        crossed.add(k);
      }
    });
    const run = runs[cell]!;
    run.x0 = Math.min(run.x0, p.x0);
    run.x1 = Math.max(run.x1, p.x1);
    run.y0 = Math.min(run.y0, p.y0);
    run.y1 = Math.max(run.y1, p.y1);
    run.mass += p.mass;
  });
  const inOrder = [...crossed].sort((a, b) => a - b);
  if (inOrder.length > SIDE) {
    // Names of more than a row say less than what is wrong with all.
    throw new CutError(
      "poses",
      "cell-crossed",
      "The drawings are not in four equal rows of four equal cells",
      { drawings: inOrder.map((i) => i + 1) },
    );
  }
  if (inOrder.length > 0) {
    throw refusal(
      "cell-crossed",
      ["reaches out of its cell", "reach out of their cells"],
      inOrder,
    );
  }
  const heaviest = Math.max(...runs.map((r) => r.mass));
  const empty = runs.flatMap((r, i) =>
    r.mass < s.looseFrac * heaviest ? [i] : [],
  );
  if (empty.length > 0) {
    throw refusal("cell-empty", ["is missing", "are missing"], empty);
  }
  return { runs, owner: cellMap(w, rowAt) };
}
