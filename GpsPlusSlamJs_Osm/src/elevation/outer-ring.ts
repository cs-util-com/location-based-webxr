/**
 * A coarse ring of heights around a finely spaced field, as one grid.
 *
 * The result is ONE rectangular grid whose lines lie close together in the
 * middle and farther apart outside, so there is one surface to draw and to
 * stand on, with no joint between two meshes that could open.
 *
 * @see outer-ring.ts.md
 */

import type { EnuPoint } from "../mesh/enu.js";
import { peakToTrough, type HeightfieldData } from "./heightfield.js";

/** How far a ring reaches from the field's centre, and its spacing, metres. */
export interface OuterRing {
  readonly extentM: number;
  readonly spacingM: number;
}

/** Where a finely spaced field lies, known before its heights are. */
export type NearSquare = Pick<
  HeightfieldData,
  "side" | "extentM" | "centreEnu"
>;

/** The ring's lattice, counted in its own squares. */
interface RingLattice {
  /** Squares on each side of the middle. */
  readonly pad: number;
  /** Squares across the middle. */
  readonly inner: number;
  /** Points per axis, over ring and middle. */
  readonly side: number;
  /** Squares of the middle's own spacing in one of the ring's. */
  readonly ratio: number;
}

function latticeOf(near: NearSquare, ring: OuterRing): RingLattice {
  const pad = (ring.extentM - near.extentM) / ring.spacingM;
  const inner = (near.extentM * 2) / ring.spacingM;
  const ratio = (near.side - 1) / inner;
  if (pad < 1 || ![pad, inner, ratio].every(Number.isInteger)) {
    throw new RangeError(
      `a ring to ${ring.extentM} m every ${ring.spacingM} m does not fit ` +
        `${near.side} posts to ${near.extentM} m`,
    );
  }
  return { pad, inner, side: inner + pad * 2 + 1, ratio };
}

/** The lattice's points on or outside the middle's edge, row by row. */
function* ringCells({
  pad,
  inner,
  side,
}: RingLattice): Generator<{ col: number; row: number; onEdge: boolean }> {
  const within = (i: number, margin: number): boolean =>
    i >= pad + margin && i <= pad + inner - margin;
  for (let row = 0; row < side; row += 1) {
    for (let col = 0; col < side; col += 1) {
      if (within(col, 1) && within(row, 1)) continue;
      yield { col, row, onEdge: within(col, 0) && within(row, 0) };
    }
  }
}

/**
 * The points a ring needs heights for, in the scene's frame: the ring's
 * lattice outside the field, and on the field's edge. The edge keeps the
 * field's own heights; its points are there so that a caller can compare the
 * two sources where they meet (`onEdge`).
 *
 * Throws a `RangeError` when the ring's lattice does not meet the field's edge.
 */
export function outerPoints(
  near: NearSquare,
  ring: OuterRing,
): (EnuPoint & { readonly onEdge: boolean })[] {
  const at = (i: number): number => i * ring.spacingM - ring.extentM;
  return Array.from(
    ringCells(latticeOf(near, ring)),
    ({ col, row, onEdge }) => ({
      x: near.centreEnu.x + at(col),
      y: near.centreEnu.y + at(row),
      onEdge,
    }),
  );
}

/** The heights on the ring's lattice, and how many lie beyond the edge. */
function readRing(
  lattice: RingLattice,
  heights: ArrayLike<number>,
): { coarse: Float64Array; added: number } {
  const coarse = new Float64Array(lattice.side * lattice.side);
  let read = 0;
  let added = 0;
  for (const { col, row, onEdge } of ringCells(lattice)) {
    const height = heights[read] ?? NaN;
    if (!Number.isFinite(height)) {
      throw new RangeError(`no height for point ${read} of the ring`);
    }
    coarse[row * lattice.side + col] = height;
    read += 1;
    if (!onEdge) added += 1;
  }
  if (read !== heights.length) {
    throw new RangeError(`${heights.length} heights for ${read} points`);
  }
  return { coarse, added };
}

/**
 * The field with the ring around it. `heights` are in metres above the same
 * zero as the field's, one for each of {@link outerPoints}, in their order.
 *
 * Every height of the field, its datum and its centre stay as they are. The
 * ring's posts beside the middle, where the fine lines run on outward, lie on
 * the straight line between two of the points.
 *
 * Throws a `RangeError` when a height is missing (a ring is whole or not
 * there), and for a field without heights or with a ring already.
 */
export function withOuterHeights(
  near: HeightfieldData,
  ring: OuterRing,
  heights: ArrayLike<number>,
): HeightfieldData {
  if (!near.hasData || near.fine !== undefined) {
    throw new RangeError("a ring goes around a field of one spacing");
  }
  const lattice = latticeOf(near, ring);
  const { pad, inner, side: coarseSide, ratio } = lattice;
  const { coarse, added } = readRing(lattice, heights);

  /** A grid line's place on the ring's lattice, in squares. */
  const coarseAt = (line: number): number => {
    const fineLast = inner * ratio;
    if (line <= pad) return line;
    return line - pad <= fineLast
      ? pad + (line - pad) / ratio
      : line - fineLast + inner;
  };
  const side = near.side + pad * 2;
  const joined = new Float32Array(side * side);
  for (let row = 0; row < side; row += 1) {
    const nearRow = row - pad;
    const rowInside = nearRow >= 0 && nearRow < near.side;
    if (rowInside) {
      const from = nearRow * near.side;
      joined.set(
        near.heights.subarray(from, from + near.side),
        row * side + pad,
      );
    }
    for (let col = 0; col < side; col += 1) {
      if (rowInside && col >= pad && col < pad + near.side) continue;
      joined[row * side + col] = onLattice(
        coarse,
        coarseSide,
        coarseAt(col),
        coarseAt(row),
      );
    }
  }

  return {
    ...near,
    heights: joined,
    side,
    extentM: ring.extentM,
    fine: { side: near.side, extentM: near.extentM },
    total: near.total + added,
    reliefM: peakToTrough(joined),
  };
}

/**
 * The height at a place on the ring's lattice. Outside the middle at most one
 * of the two coordinates lies between lattice lines, so this is a straight
 * line between two points.
 */
function onLattice(
  coarse: Float64Array,
  side: number,
  x: number,
  y: number,
): number {
  const col = Math.floor(x);
  const row = Math.floor(y);
  const from = row * side + col;
  const start = coarse[from] ?? 0;
  const part = Math.max(x - col, y - row);
  if (part === 0) return start;
  const end = coarse[from + (x > col ? 1 : side)] ?? 0;
  return start + (end - start) * part;
}
