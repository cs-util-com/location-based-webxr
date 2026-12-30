/**
 * Small vector maths on plain `[x, y, z]` tuples, in double precision: for
 * code that works on recorded positions and needs neither three.js nor
 * gl-matrix (whose default arrays are single precision).
 *
 * @see vector3.ts.md
 */
import type { Vector3 } from 'gps-plus-slam-js';

export const sub = (a: Vector3, b: Vector3): Vector3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];

export const dot = (a: Vector3, b: Vector3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const cross = (a: Vector3, b: Vector3): Vector3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export const lengthOf = (a: Vector3): number => Math.hypot(a[0], a[1], a[2]);

/** `a` plus `k` times `b`. */
export const addScaled = (a: Vector3, b: Vector3, k = 1): Vector3 => [
  a[0] + b[0] * k,
  a[1] + b[1] * k,
  a[2] + b[2] * k,
];

/** The direction of `a`; NaN in every component when `a` has no length. */
export function unitOf(a: Vector3): Vector3 {
  const k = 1 / lengthOf(a);
  return [a[0] * k, a[1] * k, a[2] * k];
}

/** The middle of the points; NaN for none. */
export function meanOf(points: readonly Vector3[]): Vector3 {
  let sum: Vector3 = [0, 0, 0];
  for (const p of points) sum = addScaled(sum, p);
  const n = points.length;
  return [sum[0] / n, sum[1] / n, sum[2] / n];
}

export const toDeg = (rad: number): number => (rad * 180) / Math.PI;
export const toRad = (deg: number): number => (deg * Math.PI) / 180;

/** The angle between two directions of any length, exact for tiny angles
 *  too (an arc cosine loses them). */
export const angleBetweenDeg = (a: Vector3, b: Vector3): number =>
  toDeg(Math.atan2(lengthOf(cross(a, b)), dot(a, b)));
