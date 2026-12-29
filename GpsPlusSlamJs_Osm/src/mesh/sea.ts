/**
 * Where the open sea is: the map has no area for it, only the coast line,
 * whose ways run with the land on their left and the sea on their right.
 *
 * NOT FROM THE HEIGHTS: a polder and a drained city lie below the sea, and the
 * sea itself is stored at anything from -2 to +2 m (`sea.ts.md`).
 *
 * @see sea.ts.md
 */

import {
  featureKey,
  type OsmFeature,
  type OsmFeatureKey,
} from "../model/osm-feature.js";
import { crossingX } from "../spatial/point-in-ring.js";
import type { EnuFrame, EnuPoint } from "./enu.js";

/** One straight piece of the coast, the sea on its right. */
export type CoastPiece = readonly [from: EnuPoint, to: EnuPoint];

/** The mapped coast among `features`, each way once. */
export function coastOf(
  features: Iterable<OsmFeature>,
  frame: EnuFrame,
): CoastPiece[] {
  const read = new Set<OsmFeatureKey>();
  const pieces: CoastPiece[] = [];
  for (const feature of features) {
    if (feature.type !== "way" || feature.tags["natural"] !== "coastline") {
      continue;
    }
    const key = featureKey(feature);
    if (read.has(key)) continue;
    read.add(key);
    const line = feature.geometry.map((position) => frame.toEnu(position));
    line.slice(1).forEach((to, i) => pieces.push([line[i]!, to]));
  }
  return pieces;
}

/** The first index of ascending `values` that is not below `limit`. */
export function firstFrom(values: ArrayLike<number>, limit: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (values[middle]! < limit) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Where the edge from `a` to `b` crosses each row of ascending `ys`, half-open
 * in y, so a corner between two edges counts once.
 */
export function crossRows(
  ys: ArrayLike<number>,
  a: EnuPoint,
  b: EnuPoint,
  cross: (row: number, x: number) => void,
): void {
  const top = Math.max(a.y, b.y);
  for (
    let row = firstFrom(ys, Math.min(a.y, b.y));
    row < ys.length && ys[row]! < top;
    row += 1
  ) {
    cross(row, crossingX(a, b, ys[row]!));
  }
}

/** Whether the sea is at `p`, by the side of the nearest piece of coast. */
function isSeaBy(coast: readonly CoastPiece[], p: EnuPoint): boolean {
  let nearest = Infinity;
  let across = 0;
  for (const [a, b] of coast) {
    const [x, y] = [b.x - a.x, b.y - a.y];
    const length = Math.hypot(x, y);
    if (length === 0) continue;
    const [u, v] = [p.x - a.x, p.y - a.y];
    const t = Math.min(1, Math.max(0, (u * x + v * y) / length ** 2));
    const distance = Math.hypot(u - x * t, v - y * t);
    const side = (x * v - y * u) / length;
    // AT A CORNER both its pieces are as near: the one seen more from its side
    // tells, the other can be seen from behind.
    const isTie = Math.abs(distance - nearest) < 1e-6;
    if (isTie ? Math.abs(side) > Math.abs(across) : distance < nearest) {
      across = side;
    }
    nearest = Math.min(nearest, distance);
  }
  return across < 0;
}

/** The marks while the sides spread; 0 is a point no side has reached. */
const SEA = 1;
const LAND = 2;

/**
 * Marks the two points beside each crossing of the coast with one family of
 * grid lines: the points of line `l` are `at(l, 0)`, `at(l, 1)` and so on.
 */
function markBeside(
  coast: readonly CoastPiece[],
  lines: ArrayLike<number>,
  along: ArrayLike<number>,
  isSeaBeyond: (piece: CoastPiece) => boolean,
  mark: (line: number, i: number, value: number) => void,
): void {
  const crossings: { at: number; beyond: boolean }[][] = [];
  for (const piece of coast) {
    crossRows(lines, ...piece, (line, at) => {
      (crossings[line] ??= []).push({ at, beyond: isSeaBeyond(piece) });
    });
  }
  crossings.forEach((found, line) => {
    // THE NEAREST ONE LAST: several can lie between two points.
    found.sort((a, b) => a.at - b.at);
    const isInside = (i: number) => i > 0 && i < along.length;
    for (const { at, beyond } of found) {
      const i = firstFrom(along, at);
      if (isInside(i)) mark(line, i, beyond ? SEA : LAND);
    }
    for (const { at, beyond } of found.reverse()) {
      const i = firstFrom(along, at);
      if (isInside(i)) mark(line, i - 1, beyond ? LAND : SEA);
    }
  });
}

/**
 * Gives every point still at 0 the mark of the nearest marked one, along the
 * grid lines. `queue` holds the `marked` points there are and takes the rest.
 */
function spread(
  mask: Uint8Array,
  width: number,
  queue: Int32Array,
  marked: number,
): void {
  let end = marked;
  // BEYOND THE GRID nothing is read, so nothing is marked there.
  const reach = (at: number, value: number): void => {
    if (mask[at] !== 0) return;
    mask[at] = value;
    queue[end++] = at;
  };
  for (let read = 0; read < end; read += 1) {
    const at = queue[read]!;
    const value = mask[at]!;
    const col = at % width;
    if (col > 0) reach(at - 1, value);
    if (col < width - 1) reach(at + 1, value);
    reach(at - width, value);
    reach(at + width, value);
  }
}

/**
 * The open sea on a grid of points, `xs` and `ys` ascending: 1 at sea, row by
 * row. Undefined without a coast: nobody can say then whether this is land.
 *
 * THE SIDES SPREAD FROM THE COAST, point by point, NOT AS AREAS: the line is
 * cut off where the loaded map ends and closes no area. Every step over it has
 * a marked point at both ends, so nothing leaks, and where a piece is missing
 * the nearest coast decides.
 */
export function seaMask(
  coast: readonly CoastPiece[],
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
): Uint8Array | undefined {
  if (coast.length === 0) return undefined;
  const width = xs.length;
  const mask = new Uint8Array(width * ys.length);
  const turned = coast.map(([a, b]): CoastPiece => {
    return [
      { x: a.y, y: a.x },
      { x: b.y, y: b.x },
    ];
  });
  const queue = new Int32Array(mask.length);
  let marked = 0;
  const mark = (at: number, value: number): void => {
    if (mask[at] === 0) queue[marked++] = at;
    mask[at] = value;
  };
  markBeside(
    coast,
    ys,
    xs,
    ([a, b]) => b.y > a.y,
    (row, col, value) => mark(row * width + col, value),
  );
  markBeside(
    turned,
    xs,
    ys,
    ([a, b]) => b.y < a.y,
    (col, row, value) => mark(row * width + col, value),
  );
  if (marked === 0) {
    const middle = { x: xs[width >> 1]!, y: ys[ys.length >> 1]! };
    return mask.fill(isSeaBy(coast, middle) ? 1 : 0);
  }
  spread(mask, width, queue, marked);
  for (let i = 0; i < mask.length; i += 1) {
    if (mask[i] !== SEA) mask[i] = 0;
  }
  return mask;
}
