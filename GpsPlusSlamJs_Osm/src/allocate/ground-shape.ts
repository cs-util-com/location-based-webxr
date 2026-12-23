/**
 * The ground of a place in a plane: its shape, whether it stays inside a
 * field, which small cells lie under it, and how far two of them lie apart.
 *
 * @see ground-shape.ts.md
 */

import type { PlanarPoint } from "../spatial/point-in-ring.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import {
  pointToSegment,
  segmentDistance,
} from "../spatial/segment-distance.js";

/** Corners in metres, in the order one walks around them. */
export type Outline = readonly PlanarPoint[];

/**
 * A ground: everything within `roundM` of its corners' outline. A circle is
 * one corner with its radius; an outline has corners and 0.
 */
export interface Ground {
  readonly corners: Outline;
  readonly roundM: number;
}

/** A ground turned into one of the directions it is tried in. */
export interface TurnedGround extends Ground {
  readonly directionDeg: number;
  /** From the point the place has on the map to the middle of its ground. */
  readonly offset: PlanarPoint;
}

export interface GroundShape {
  /** No part of the ground lies farther from its middle. */
  readonly radiusM: number;
  /** The ground around its own middle, once per direction. */
  readonly turned: readonly TurnedGround[];
}

/** An outline without dents, as the lines its sides lie on. */
export type Sides = readonly {
  readonly x: number;
  readonly y: number;
  readonly c: number;
}[];

const DIRECTIONS = [0, 45, 90, 135, 180, 225, 270, 315] as const;
/** An outline with more corners is taken as the box around it. */
const MOST_CORNERS = 32;
/** A ground that only touches a small cell does not lie on it. */
const TOUCH_M = 0.01;

/** The shape of a round ground. */
export function circleShape(radiusM: number): GroundShape {
  const middle = { x: 0, y: 0 };
  return {
    radiusM,
    turned: DIRECTIONS.map((directionDeg) => ({
      directionDeg,
      corners: [middle],
      roundM: radiusM,
      offset: middle,
    })),
  };
}

/**
 * The shape of an outline that an app drew around the point of its place.
 *
 * @throws RangeError when it is no outline.
 */
export function outlineShape(outline: Outline): GroundShape {
  const whole = outline.every(
    ({ x, y }) => Number.isFinite(x) && Number.isFinite(y),
  );
  if (outline.length < 3 || !whole) {
    throw new RangeError(
      "The outline of a ground needs at least 3 corners in metres",
    );
  }
  const box = boxOf(outline);
  const corners = outline.length > MOST_CORNERS ? cornersOf(box) : outline;
  const middle = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
  const centred = moved(corners, { x: -middle.x, y: -middle.y });
  return {
    radiusM: radiusOf(centred),
    turned: DIRECTIONS.map((directionDeg) => {
      const turn = turnBy(directionDeg);
      return {
        directionDeg,
        corners: centred.map(turn),
        roundM: 0,
        offset: turn(middle),
      };
    }),
  };
}

/** The side lines of an outline without dents. */
export function sidesOf(outline: Outline): Sides {
  const way = Math.sign(signedArea(outline));
  return edgesOf(outline).flatMap(([from, to]) => {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length === 0) return [];
    const x = (way * (to.y - from.y)) / length;
    const y = (way * (from.x - to.x)) / length;
    return [{ x, y, c: x * from.x + y * from.y }];
  });
}

/** How deep a point lies inside; below 0 it lies outside. */
export function depthIn(sides: Sides, point: PlanarPoint): number {
  let depth = Infinity;
  for (const { x, y, c } of sides) {
    depth = Math.min(depth, c - x * point.x - y * point.y);
  }
  return depth;
}

/** How far a ground reaches towards each side, for `marginIn`. */
export function reachesTo(sides: Sides, ground: Ground): readonly number[] {
  return sides.map(({ x, y }) => {
    let far = -Infinity;
    for (const corner of ground.corners) {
      far = Math.max(far, x * corner.x + y * corner.y);
    }
    return far + ground.roundM;
  });
}

/** The free metres between a ground at a point and the nearest side. */
export function marginIn(
  sides: Sides,
  reaches: readonly number[],
  at: PlanarPoint,
): number {
  let margin = Infinity;
  for (const [i, { x, y, c }] of sides.entries()) {
    margin = Math.min(margin, c - x * at.x - y * at.y - (reaches[i] ?? 0));
  }
  return margin;
}

/** A small cell around its own middle. */
export interface CellShape {
  readonly outline: Outline;
  readonly sides: Sides;
  readonly radiusM: number;
  /** The side of a square of the same size. */
  readonly sideM: number;
}

export function cellShapeOf(outline: Outline): CellShape {
  return {
    outline,
    sides: sidesOf(outline),
    radiusM: radiusOf(outline),
    sideM: Math.sqrt(Math.abs(signedArea(outline))),
  };
}

/** Whether a ground around 0 lies on a small cell with its middle at `at`. */
export function covers(
  ground: Ground,
  cell: CellShape,
  at: PlanarPoint,
): boolean {
  const from = { x: -at.x, y: -at.y };
  if (ground.roundM > 0) {
    // Seen from the cell, the middle of the circle lies at `from`.
    if (depthIn(cell.sides, from) > 0) return true;
    return edgesOf(cell.outline).some(
      ([a, b]) => pointToSegment(from, a, b) < ground.roundM - TOUCH_M,
    );
  }
  return (
    containsPoint(ground.corners, at) ||
    edgesOf(ground.corners).some(([a, b]) =>
      isCrossedBy(cell.sides, add(a, from), add(b, from)),
    )
  );
}

/** The metres between the edges of two grounds that do not overlap. */
export function groundDistance(a: Ground, b: Ground): number {
  let near = Infinity;
  const others = edgesOf(b.corners);
  for (const [a0, a1] of edgesOf(a.corners)) {
    for (const [b0, b1] of others) {
      near = Math.min(near, segmentDistance(a0, a1, b0, b1));
    }
  }
  return Math.max(0, near - a.roundM - b.roundM);
}

/** The farthest corner from 0. */
export function radiusOf(outline: Outline): number {
  let far = 0;
  for (const { x, y } of outline) far = Math.max(far, Math.hypot(x, y));
  return far;
}

export function moved(outline: Outline, by: PlanarPoint): Outline {
  return outline.map((point) => add(point, by));
}

const add = (a: PlanarPoint, b: PlanarPoint): PlanarPoint => ({
  x: a.x + b.x,
  y: a.y + b.y,
});

type Edge = readonly [PlanarPoint, PlanarPoint];

function edgesOf(outline: Outline): Edge[] {
  return outline.map((from, i) => [
    from,
    outline[(i + 1) % outline.length] ?? from,
  ]);
}

function signedArea(outline: Outline): number {
  let twice = 0;
  for (const [from, to] of edgesOf(outline)) {
    twice += from.x * to.y - to.x * from.y;
  }
  return twice / 2;
}

/** Whether a straight piece runs through the inside of a shape. */
function isCrossedBy(sides: Sides, a: PlanarPoint, b: PlanarPoint): boolean {
  let from = 0;
  let to = 1;
  for (const { x, y, c } of sides) {
    const inA = c - TOUCH_M - x * a.x - y * a.y;
    const inB = c - TOUCH_M - x * b.x - y * b.y;
    if (inA <= 0 && inB <= 0) return false;
    if (inA < 0) from = Math.max(from, inA / (inA - inB));
    if (inB < 0) to = Math.min(to, inA / (inA - inB));
    if (from >= to) return false;
  }
  return true;
}

function turnBy(degrees: number): (point: PlanarPoint) => PlanarPoint {
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return ({ x, y }) => ({ x: x * cos + y * sin, y: y * cos - x * sin });
}

interface Box {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

function boxOf(outline: Outline): Box {
  const xs = outline.map(({ x }) => x);
  const ys = outline.map(({ y }) => y);
  return {
    x0: Math.min(...xs),
    x1: Math.max(...xs),
    y0: Math.min(...ys),
    y1: Math.max(...ys),
  };
}

function cornersOf({ x0, x1, y0, y1 }: Box): Outline {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}
