/**
 * The current of a map's rivers from their mapped middle lines, without jumps:
 * at every place the mean of the lines around it, the nearest first.
 *
 * @see water-current.ts.md
 */

import type { WaterLine } from "./water-kinds.js";

/** A line this far away no longer moves the water, metres. */
const REACH_M = 250;
/** A line is read every this many metres. */
const STEP_M = 15;
/** Between two places the mean is worked out at; straight between, metres. */
const LATTICE_M = 30;
/** Nearer than this no place of a line counts for more, metres. */
const SOFT_M = 20;

interface Mark {
  readonly x: number;
  readonly y: number;
  readonly east: number;
  readonly north: number;
}

export type Current = (x: number, y: number) => readonly [number, number];

const keyOf = (col: number, row: number): number => row * 65_536 + col;

/** Places along the lines, each with the current there, by square. */
function marksOf(lines: readonly WaterLine[]): Map<number, Mark[]> {
  const squares = new Map<number, Mark[]>();
  const put = (mark: Mark): void => {
    const key = keyOf(
      Math.floor(mark.x / REACH_M),
      Math.floor(mark.y / REACH_M),
    );
    const all = squares.get(key);
    if (all === undefined) squares.set(key, [mark]);
    else all.push(mark);
  };
  for (const { points, speed } of lines) {
    if (speed === 0) continue;
    /** From the last mark to the next node, metres. */
    let since = STEP_M / 2;
    for (let i = 0; i + 1 < points.length; i += 1) {
      const [a, b] = [points[i]!, points[i + 1]!];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length === 0) continue;
      const [ux, uy] = [(b.x - a.x) / length, (b.y - a.y) / length];
      let at = STEP_M - since;
      for (; at <= length; at += STEP_M) {
        put({
          x: a.x + ux * at,
          y: a.y + uy * at,
          east: ux * speed,
          north: uy * speed,
        });
      }
      since = length - (at - STEP_M);
    }
  }
  return squares;
}

/**
 * The current in metres a second, east and north. `[0, 0]` where no river or
 * stream is within {@link REACH_M} and one square of {@link LATTICE_M}: between
 * the corners of a square the current is a mix of theirs.
 */
export function currentOf(lines: readonly WaterLine[]): Current {
  const squares = marksOf(lines);
  if (squares.size === 0) return () => [0, 0];
  const meanAt = (x: number, y: number): readonly [number, number] => {
    const [col, row] = [Math.floor(x / REACH_M), Math.floor(y / REACH_M)];
    let [sum, east, north] = [0, 0, 0];
    for (let r = row - 1; r <= row + 1; r += 1) {
      for (let c = col - 1; c <= col + 1; c += 1) {
        for (const mark of squares.get(keyOf(c, r)) ?? []) {
          const d = (mark.x - x) ** 2 + (mark.y - y) ** 2;
          const left = 1 - d / REACH_M ** 2;
          if (left <= 0) continue;
          const weight = (left / (d + SOFT_M ** 2)) ** 2;
          sum += weight;
          east += weight * mark.east;
          north += weight * mark.north;
        }
      }
    }
    return sum === 0 ? [0, 0] : [east / sum, north / sum];
  };
  const known = new Map<number, readonly [number, number]>();
  const post = (col: number, row: number): readonly [number, number] => {
    const key = keyOf(col, row);
    let mean = known.get(key);
    if (mean === undefined) {
      mean = meanAt(col * LATTICE_M, row * LATTICE_M);
      known.set(key, mean);
    }
    return mean;
  };
  return (x, y) => {
    const [col, row] = [Math.floor(x / LATTICE_M), Math.floor(y / LATTICE_M)];
    const [u, v] = [x / LATTICE_M - col, y / LATTICE_M - row];
    const [sw, se] = [post(col, row), post(col + 1, row)];
    const [nw, ne] = [post(col, row + 1), post(col + 1, row + 1)];
    const mix = (k: 0 | 1) =>
      (sw[k] * (1 - u) + se[k] * u) * (1 - v) +
      (nw[k] * (1 - u) + ne[k] * u) * v;
    return [mix(0), mix(1)];
  };
}
