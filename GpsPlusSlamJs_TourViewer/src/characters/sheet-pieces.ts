/**
 * The character-sheet cut, poses that share columns: finds the figures as
 * separate 2D shapes (connected pieces of figure pixels), gives every loose
 * piece (a spark, a detached flame) to the nearest one, and says for each
 * pixel which figure owns it.
 *
 * @see sheet-pieces.ts.md
 */

import type { CutSettings } from "./cut-settings.js";

/** One pose: its column range, its rows, and its pixel mass. */
export interface FigureRun {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  mass: number;
}

/** Alpha from which a pixel is solid figure, not a glow or a soft edge. */
export const SOLID = 128;

/** A figure as a shape: its box, its mass, and its mean column (its place
 *  in the row even when an arm reaches over the neighbour's columns). */
export interface FigureShape extends FigureRun {
  readonly cx: number;
}

/** A connected piece of solid pixels. */
export interface Piece extends FigureRun {
  /** Sum of the columns of its pixels. */
  sumX: number;
  /** The shape it belongs to (1-based), 0 while it is loose. */
  shape: number;
}

/** The solid pixels as row runs `[row, first column, last column, piece]`,
 *  top to bottom, with the pieces they form (8-connected). */
export interface Pieces {
  readonly runs: Int32Array;
  readonly pieces: Piece[];
}

/** The solid runs of every row, each its own piece so far. */
function solidRuns(alpha: Uint8Array, w: number, h: number): Int32Array {
  let count = 0;
  for (let i = 0, before = false; i < alpha.length; i++) {
    const solid = alpha[i]! >= SOLID;
    if (solid && (!before || i % w === 0)) {
      count++;
    }
    before = solid;
  }
  const runs = new Int32Array(count * 4);
  let r = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (alpha[row + x]! < SOLID) {
        continue;
      }
      const from = x;
      while (x + 1 < w && alpha[row + x + 1]! >= SOLID) {
        x++;
      }
      runs.set([y, from, x, r / 4], r);
      r += 4;
    }
  }
  return runs;
}

function rootOf(parent: Int32Array, i: number): number {
  let r = i;
  while (parent[r] !== r) {
    parent[r] = parent[parent[r]!]!;
    r = parent[r]!;
  }
  return r;
}

/** Joins every run with the runs of the row above that it touches, corners
 *  included; returns each run's root. */
function joinRows(runs: Int32Array): Int32Array {
  const n = runs.length / 4;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  let above = 0;
  for (let i = 0; i < n; i++) {
    const y = runs[i * 4]!;
    const x0 = runs[i * 4 + 1]!;
    const x1 = runs[i * 4 + 2]!;
    while (
      runs[above * 4]! < y - 1 ||
      (runs[above * 4] === y - 1 && runs[above * 4 + 2]! < x0 - 1)
    ) {
      above++;
    }
    for (
      let j = above;
      runs[j * 4] === y - 1 && runs[j * 4 + 1]! <= x1 + 1;
      j++
    ) {
      parent[rootOf(parent, i)] = rootOf(parent, j);
    }
  }
  return parent;
}

/** Labels the solid pixels into pieces, by row runs: the memory follows the
 *  outline's length, not the picture's size. */
export function findPieces(alpha: Uint8Array, w: number, h: number): Pieces {
  const runs = solidRuns(alpha, w, h);
  const parent = joinRows(runs);
  const ids = new Map<number, number>();
  const pieces: Piece[] = [];
  for (let i = 0; i < parent.length; i++) {
    const root = rootOf(parent, i);
    let id = ids.get(root);
    if (id === undefined) {
      id = pieces.length;
      ids.set(root, id);
      pieces.push({
        x0: w,
        x1: -1,
        y0: runs[i * 4]!,
        y1: -1,
        mass: 0,
        sumX: 0,
        shape: 0,
      });
    }
    runs[i * 4 + 3] = id;
    addRun(pieces[id]!, runs[i * 4]!, runs[i * 4 + 1]!, runs[i * 4 + 2]!);
  }
  return { runs, pieces };
}

function addRun(p: Piece, y: number, x0: number, x1: number): void {
  const len = x1 - x0 + 1;
  p.x0 = Math.min(p.x0, x0);
  p.x1 = Math.max(p.x1, x1);
  p.y1 = y;
  p.mass += len;
  p.sumX += (len * (x0 + x1)) / 2;
}

/** The share of the smaller extent that `[a0, a1]` and `[b0, b1]` have in
 *  common. */
function shared(a0: number, a1: number, b0: number, b1: number): number {
  const common = Math.min(a1, b1) - Math.max(a0, b0) + 1;
  return Math.max(0, common) / (Math.min(a1 - a0, b1 - b0) + 1);
}

/** One stands above the other: a quarter of the narrower one's columns
 *  shared (one half may reach left, the other right), and mostly other
 *  rows. Two halves of one figure do; two figures in one row do not. */
function stacked(a: FigureRun, b: FigureRun): boolean {
  return (
    shared(a.x0, a.x1, b.x0, b.x1) > 0.25 &&
    shared(a.y0, a.y1, b.y0, b.y1) < 0.5
  );
}

/** Over half of the narrower one's columns shared: enough within one row of a
 *  sheet of two, where a staff in the hand can reach as low as the legs that
 *  a belt cut off. Neighbours share the columns of a weapon only. */
export const inOneColumn = (a: FigureRun, b: FigureRun): boolean =>
  shared(a.x0, a.x1, b.x0, b.x1) > 0.5;

/** From more large pieces than this none is joined with another. That takes
 *  a comparison of each with each, and a picture of dots has hundreds of
 *  thousands; so many are not four poses, joined or not. */
export const MOST_JOINED = 64;

/** The pieces in groups, a piece with those that `belong` to it. */
function stacks(
  pieces: readonly Piece[],
  belong: (a: FigureRun, b: FigureRun) => boolean,
): Piece[][] {
  if (pieces.length > MOST_JOINED) {
    return pieces.map((p) => [p]);
  }
  let groups: Piece[][] = [];
  for (const p of pieces) {
    const isOver = (g: readonly Piece[]) => g.some((q) => belong(p, q));
    const joined = [p, ...groups.filter(isOver).flat()];
    groups = [...groups.filter((g) => !isOver(g)), joined];
  }
  return groups;
}

function shapeOf(group: readonly Piece[]): FigureShape {
  const box = { x0: Infinity, x1: -1, y0: Infinity, y1: -1, mass: 0 };
  let sumX = 0;
  for (const p of group) {
    box.x0 = Math.min(box.x0, p.x0);
    box.x1 = Math.max(box.x1, p.x1);
    box.y0 = Math.min(box.y0, p.y0);
    box.y1 = Math.max(box.y1, p.y1);
    box.mass += p.mass;
    sumX += p.sumX;
  }
  return { ...box, cx: sumX / box.mass };
}

/** The figure shapes, left to right: every piece of at least `looseFrac` of
 *  the largest one's pixels, stacked ones joined. Marks each piece with its
 *  shape; smaller pieces stay loose. */
export function figureShapes(
  pieces: readonly Piece[],
  s: CutSettings,
): FigureShape[] {
  return shapesIn(largePieces(pieces, s), stacked).map(
    ({ group, shape }, i) => {
      for (const p of group) {
        p.shape = i + 1;
      }
      return shape;
    },
  );
}

/** The pieces that are no loose ones. */
export function largePieces(pieces: readonly Piece[], s: CutSettings): Piece[] {
  const largest = pieces.reduce((m, p) => Math.max(m, p.mass), 0);
  return pieces.filter((p) => p.mass >= s.looseFrac * largest);
}

/** A shape and the pieces it is made of. */
export interface PieceGroup {
  readonly group: readonly Piece[];
  readonly shape: FigureShape;
}

/** The pieces of one row of a sheet of two as shapes, left to right. Marks
 *  nothing. */
export const shapesInRow = (pieces: readonly Piece[]): PieceGroup[] =>
  shapesIn(pieces, inOneColumn);

function shapesIn(
  pieces: readonly Piece[],
  belong: (a: FigureRun, b: FigureRun) => boolean,
): PieceGroup[] {
  return stacks(pieces, belong)
    .map((group) => ({ group, shape: shapeOf(group) }))
    .sort((a, b) => a.shape.cx - b.shape.cx);
}

/** Steps of the distance spread: 3 per row or column, 4 per diagonal. */
const STEP = 3;
const DIAGONAL = 4;

/** Lets every owned pixel claim the unowned ones around it, nearest first,
 *  out to `reach` pixels (two passes; a distance is at most 6 % off). `far`
 *  holds each pixel's distance to its owner in thirds of a pixel. */
function spread(
  owner: Uint8Array,
  far: Uint16Array,
  w: number,
  reach: number,
): void {
  const limit = Math.min(65000, reach * STEP);
  spreadPass(owner, far, w, limit, 1);
  spreadPass(owner, far, w, limit, -1);
}

/** One pass, forward (`dir` 1) or backward: each pixel takes the nearest
 *  owner among the four neighbours the pass has already visited. */
function spreadPass(
  owner: Uint8Array,
  far: Uint16Array,
  w: number,
  limit: number,
  dir: 1 | -1,
): void {
  const n = owner.length;
  const firstX = dir === 1 ? 0 : w - 1;
  const lastX = w - 1 - firstX;
  for (let y = 0, i = dir === 1 ? 0 : n - 1; y < n / w; y++) {
    for (let x = 0; x < w; x++, i += dir) {
      if (far[i] === 0) {
        continue;
      }
      const column = dir === 1 ? x : w - 1 - x;
      let best = far[i]!;
      let from = i;
      if (column !== firstX && far[i - dir]! + STEP < best) {
        best = far[i - dir]! + STEP;
        from = i - dir;
      }
      if (y > 0) {
        const row = i - dir * w;
        if (far[row]! + STEP < best) {
          best = far[row]! + STEP;
          from = row;
        }
        if (column !== firstX && far[row - dir]! + DIAGONAL < best) {
          best = far[row - dir]! + DIAGONAL;
          from = row - dir;
        }
        if (column !== lastX && far[row + dir]! + DIAGONAL < best) {
          best = far[row + dir]! + DIAGONAL;
          from = row + dir;
        }
      }
      if (from !== i && best <= limit) {
        far[i] = best;
        owner[i] = owner[from]!;
      }
    }
  }
}

/** Gives every pixel with any alpha to a shape, and returns each
 *  pixel's shape: 1-based from the left, 0 where there is no figure or only a piece
 *  too far from every shape. A shape owns its own pieces, a loose piece goes
 *  whole to the shape nearest to it, and glow to the nearest owned piece. A
 *  piece within `reach` pixels of one already owned follows it, so a spark
 *  above a detached flame stays with the torch. Marks the pieces it owns;
 *  one left at shape 0 was too far. */
export function ownPixels(
  alpha: Uint8Array,
  w: number,
  { runs, pieces }: Pieces,
  reach: number,
): Uint8Array {
  const owner = new Uint8Array(alpha.length);
  const far = new Uint16Array(alpha.length).fill(65535);
  let adopted = true;
  while (adopted) {
    for (let r = 0; r < runs.length; r += 4) {
      const { shape } = pieces[runs[r + 3]!]!;
      if (shape > 0) {
        const row = runs[r]! * w;
        owner.fill(shape, row + runs[r + 1]!, row + runs[r + 2]! + 1);
        far.fill(0, row + runs[r + 1]!, row + runs[r + 2]! + 1);
      }
    }
    spread(owner, far, w, reach);
    adopted = adoptLoose(owner, far, w, { runs, pieces });
  }
  for (let i = 0; i < owner.length; i++) {
    if (alpha[i] === 0) {
      owner[i] = 0;
    }
  }
  for (let r = 0; r < runs.length; r += 4) {
    // A stray piece the spread only brushed belongs to nobody.
    if (pieces[runs[r + 3]!]!.shape === 0) {
      const row = runs[r]! * w;
      owner.fill(0, row + runs[r + 1]!, row + runs[r + 2]! + 1);
    }
  }
  return owner;
}

/** Marks each loose piece with the shape that reached it at the shortest
 *  distance, if any did; says whether it marked one. */
function adoptLoose(
  owner: Uint8Array,
  far: Uint16Array,
  w: number,
  { runs, pieces }: Pieces,
): boolean {
  const best = new Uint16Array(pieces.length).fill(65535);
  const shape = new Uint8Array(pieces.length);
  for (let r = 0; r < runs.length; r += 4) {
    const id = runs[r + 3]!;
    if (pieces[id]!.shape > 0) {
      continue;
    }
    const row = runs[r]! * w;
    for (let i = row + runs[r + 1]!; i <= row + runs[r + 2]!; i++) {
      if (far[i]! < best[id]!) {
        best[id] = far[i]!;
        shape[id] = owner[i]!;
      }
    }
  }
  shape.forEach((k, id) => {
    if (k > 0) {
      pieces[id]!.shape = k;
    }
  });
  return shape.some((k) => k > 0);
}
