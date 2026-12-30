/**
 * The character-sheet cut, a square sheet of 4 x 4 drawings: whether a picture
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
  type FigureRun,
  type Piece,
  type Pieces,
} from "./sheet-pieces.js";

/** Cells in a row, and rows. */
const SIDE = 4;
/** Width and height of a square picture differ by no more than this share. */
const SQUARE = 0.02;
/** A drawing may reach out of its cell by this share of it and still say that
 *  there is a grid: then it is refused by its name. */
const OVER = 0.1;
/** So many of the 16 cells have a drawing of their own in a sheet of 16. Eight
 *  figures have it in at most eight, unless each is in two pieces. */
const FEWEST = 12;
/** Then still they are eight, unless the last three lie: at least two of them
 *  are so many times as wide as high. What is left of a figure under a lost
 *  belt is not. */
const LYING = { from: 13, atLeast: 2, wide: 1.5 } as const;

export interface SheetGrid {
  /** The box of each of the 16 drawings, row by row. */
  readonly runs: FigureRun[];
  /** Which drawing each pixel belongs to (1 to 16): the one of its cell. */
  readonly owner: Uint8Array;
}

/** The cell in which the middle of `p` lies, and how far `p` reaches out of
 *  it, in cells. */
function placeOf(p: FigureRun, w: number, h: number) {
  const [cw, ch] = [w / SIDE, h / SIDE];
  const column = Math.floor((p.x0 + p.x1 + 1) / 2 / cw);
  const row = Math.floor((p.y0 + p.y1 + 1) / 2 / ch);
  const over = Math.max(
    column - p.x0 / cw,
    (p.x1 + 1) / cw - column - 1,
    row - p.y0 / ch,
    (p.y1 + 1) / ch - row - 1,
  );
  return { cell: row * SIDE + column, over };
}

/** `large` pieces lie as the drawings of a sheet of 16 do. */
function isGrid(large: readonly Piece[], w: number, h: number): boolean {
  const cells = new Set<number>();
  const lying = new Set<number>();
  for (const p of large) {
    const { cell, over } = placeOf(p, w, h);
    if (over > OVER) continue;
    cells.add(cell);
    const isWide = p.x1 - p.x0 + 1 >= LYING.wide * (p.y1 - p.y0 + 1);
    if (isWide && cell >= LYING.from) lying.add(cell);
  }
  return cells.size >= FEWEST && lying.size >= LYING.atLeast;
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
  h: number,
): Uint32Array {
  const mass = new Uint32Array(pieces.length * SIDE * SIDE);
  for (let r = 0; r < runs.length; r += 4) {
    const [y, x0, x1, piece] = [
      runs[r]!,
      runs[r + 1]!,
      runs[r + 2]!,
      runs[r + 3]!,
    ];
    const row = Math.floor((y * SIDE) / h);
    for (let x = x0; x <= x1; x++) {
      const at = (piece * SIDE + row) * SIDE + Math.floor((x * SIDE) / w);
      mass[at] = mass[at]! + 1;
    }
  }
  return mass;
}

function cellMap(w: number, h: number): Uint8Array {
  const owner = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = Math.floor((y * SIDE) / h) * SIDE;
    for (let x = 0; x < w; x++) {
      owner[y * w + x] = row + Math.floor((x * SIDE) / w) + 1;
    }
  }
  return owner;
}

/** The 16 drawings of a square sheet of 4 x 4, or `null` when the picture is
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
  if (Math.abs(w - h) > SQUARE * Math.max(w, h)) return null;
  const found = findPieces(alpha, w, h);
  if (!isGrid(largePieces(found.pieces, s), w, h)) return null;

  const mass = massInCells(found, w, h);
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
  return { runs, owner: cellMap(w, h) };
}
