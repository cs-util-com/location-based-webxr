/**
 * Lengths and areas of points in space, in metres with y up (WebXR and NUE
 * alike).
 *
 * @see measured-shape.ts.md
 */
import type { Vector3 } from 'gps-plus-slam-js';
import { distance } from './spacing.js';
import { outerSum, smallestAxis } from './symmetric3.js';
import {
  addScaled,
  angleBetweenDeg,
  cross,
  dot,
  meanOf,
  sub,
  unitOf,
} from './vector3.js';

/** The distance as seen on a map: without the height. */
export const levelDistanceM = (a: Vector3, b: Vector3): number =>
  Math.hypot(b[0] - a[0], b[2] - a[2]);

/** Positive when `b` is higher than `a`. */
export const heightDifferenceM = (a: Vector3, b: Vector3): number =>
  b[1] - a[1];

/** Neighbours in order; a closed outline of three or more also joins its
 *  last and its first. */
export function neighbourPairs<T>(
  items: readonly T[],
  isClosed = false
): ReadonlyArray<readonly [T, T]> {
  const pairs = items.slice(1).map((item, i) => [items[i]!, item] as const);
  return isClosed && items.length > 2
    ? [...pairs, [items.at(-1)!, items[0]!] as const]
    : pairs;
}

/** The length along the points. */
export const pathLengthM = (
  points: readonly Vector3[],
  isClosed = false
): number =>
  neighbourPairs(points, isClosed).reduce(
    (sum, [a, b]) => sum + distance(a, b),
    0
  );

export interface FittedPlane {
  readonly centre: Vector3;
  /** A unit vector; which side it points to is arbitrary. */
  readonly normal: Vector3;
  /** A point's two coordinates in the plane. */
  readonly flatten: (point: Vector3) => readonly [number, number];
}

/** The plane that fits the points best, or null for fewer than three and for
 *  points on one line. */
export function fitPlane(points: readonly Vector3[]): FittedPlane | null {
  if (points.length < 3) return null;
  const centre = meanOf(points);
  const normal = smallestAxis(outerSum(points.map((p) => sub(p, centre))));
  if (!normal) return null;
  const helper: Vector3 = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = unitOf(cross(helper, normal));
  const v = cross(normal, u);
  return {
    centre,
    normal,
    flatten: (p) => [dot(sub(p, centre), u), dot(sub(p, centre), v)],
  };
}

/** The limits of {@link outlineArea}. */
export interface OutlineLimits {
  /** Up to this tilt an area is named by its level size. */
  readonly levelTiltDeg: number;
  /** An outline is bent when a corner is further off the plane than the
   *  larger of these two: a length, and a part of the outline's width. */
  readonly bentM: number;
  readonly bentPart: number;
}

/** 10 degrees keeps a sloping floor or lawn a level area; its two sizes
 *  differ by 1.5 % there. 3 cm and 2 % are about the error of a corner. */
const OUTLINE_LIMITS: OutlineLimits = Object.freeze({
  levelTiltDeg: 10,
  bentM: 0.03,
  bentPart: 0.02,
});

export interface OutlineArea {
  /** The size as seen from above. */
  readonly levelM2: number;
  /** The size of the surface itself. */
  readonly planeM2: number;
  /** 0 for a floor, 90 for a wall. */
  readonly tiltDeg: number;
  /** How far the worst corner is from the fitted plane. */
  readonly deviationM: number;
  readonly isBent: boolean;
  /** Two sides cross: the sizes mean nothing. */
  readonly crosses: boolean;
  /** Which size to name first. */
  readonly headline: 'level' | 'plane';
}

/**
 * The area inside of a closed outline. One that is not flat has no single
 * area, so both sizes are given by name, with how far it is from flat. Null
 * for fewer than three points and for points on one line.
 */
export function outlineArea(
  points: readonly Vector3[],
  limits: OutlineLimits = OUTLINE_LIMITS
): OutlineArea | null {
  const plane = fitPlane(points);
  if (!plane) return null;
  const { centre, normal } = plane;
  // The vector area: its part along a direction is the area seen from there.
  const around = neighbourPairs(points, true).reduce<Vector3>(
    (sum, [a, b]) => addScaled(sum, cross(sub(a, centre), sub(b, centre)), 0.5),
    [0, 0, 0]
  );
  const tilt = angleBetweenDeg(normal, [0, 1, 0]);
  const tiltDeg = Math.min(tilt, 180 - tilt);
  const deviationM = Math.max(
    ...points.map((p) => Math.abs(dot(sub(p, centre), normal)))
  );
  const widest = Math.max(
    ...points.flatMap((a) => points.map((b) => distance(a, b)))
  );
  return {
    levelM2: Math.abs(around[1]),
    planeM2: Math.abs(dot(around, normal)),
    tiltDeg,
    deviationM,
    isBent: deviationM > Math.max(limits.bentM, limits.bentPart * widest),
    crosses: outlineCrossesItself(points),
    headline: tiltDeg <= limits.levelTiltDeg ? 'level' : 'plane',
  };
}

type Flat = readonly [number, number];

/** Whether two sides of the closed outline cross, seen straight onto it. */
export function outlineCrossesItself(points: readonly Vector3[]): boolean {
  const plane = points.length > 3 ? fitPlane(points) : null;
  if (!plane) return false;
  const sides = neighbourPairs<Flat>(points.map(plane.flatten), true);
  return sides.some((side, i) =>
    sides.slice(i + 1).some((other) => sidesCross(side, other))
  );
}

const turn = (p: Flat, q: Flat, r: Flat): number =>
  (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);

const areApart = (x: number, y: number): boolean =>
  Math.min(Math.abs(x), Math.abs(y)) > 1e-9 && x > 0 !== y > 0;

/** Sides that only touch, such as two neighbours, do not cross. */
const sidesCross = (
  [a, b]: readonly [Flat, Flat],
  [c, d]: readonly [Flat, Flat]
): boolean =>
  areApart(turn(a, b, c), turn(a, b, d)) &&
  areApart(turn(c, d, a), turn(c, d, b));
