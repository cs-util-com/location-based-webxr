// How the phone's own track is laid onto the made-up readings, and the middle
// of a few samples. Plain textbook formulas for the illustration, not the
// library's solver.

import { item, rotate, V, type Point } from "./geometry";

/** A reading, and where the phone thought it was at that moment. */
export interface Reading extends Point {
  /** In the phone's own frame. */
  local: Point;
  /** Seconds since it came in. */
  age: number;
}

/** Where the phone's own frame lies in the park. */
export interface Pose {
  turn: number;
  shift: Point;
}
export interface Fit extends Pose {
  /** How far the turn may be off, up to PI for "any direction". */
  spread: number;
}

export function toPark(local: Point, { turn, shift }: Pose): Point {
  const q = rotate(local, turn);
  return V(q.x + shift.x, q.y + shift.y);
}

/**
 * Least squares: the one turn and shift that lays the phone's points onto the
 * readings with the smallest sum of squared gaps.
 *
 * @param readings at least one
 * @param sigma how far the readings scatter, in metres
 */
export function fitTrack(readings: readonly Reading[], sigma: number): Fit {
  const l = V(0, 0);
  const g = V(0, 0);
  for (const q of readings) {
    l.x += q.local.x / readings.length;
    l.y += q.local.y / readings.length;
    g.x += q.x / readings.length;
    g.y += q.y / readings.length;
  }
  let dot = 0;
  let cross = 0;
  let extent = 0;
  for (const q of readings) {
    const [ax, ay] = [q.local.x - l.x, q.local.y - l.y];
    const [bx, by] = [q.x - g.x, q.y - g.y];
    dot += ax * bx + ay * by;
    cross += ax * by - ay * bx;
    extent += ax * ax + ay * ay;
  }
  const turn = Math.atan2(cross, dot);
  const c = rotate(l, turn);
  return {
    turn,
    shift: V(g.x - c.x, g.y - c.y),
    // Two standard deviations of the turn.
    spread: Math.min(Math.PI, (2 * sigma) / Math.sqrt(extent + 1e-6)),
  };
}

/** @param points an odd number of them */
export function middleOf(points: readonly Point[]): {
  mean: Point;
  median: Point;
} {
  const mean = (k: "x" | "y") =>
    points.reduce((n, q) => n + q[k], 0) / points.length;
  const median = (k: "x" | "y") => {
    const sorted = points.map((q) => q[k]).sort((a, b) => a - b);
    return item(sorted, (points.length - 1) / 2);
  };
  return {
    mean: V(mean("x"), mean("y")),
    median: V(median("x"), median("y")),
  };
}
