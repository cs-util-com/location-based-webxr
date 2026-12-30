/**
 * Eigenvalues of a symmetric 3x3 matrix in closed form: how far a cloud of
 * points spreads along its thinnest and its longest axis, and which way the
 * thinnest one points.
 *
 * @see symmetric3.ts.md
 */
import type { Vector3 } from 'gps-plus-slam-js';
import { cross, lengthOf, unitOf } from './vector3.js';

/** `[xx, xy, xz, yy, yz, zz]`. */
export type Symmetric3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
];

/** The sum of `w * v * vT` over the vectors, `w` 1 when not given. */
export function outerSum(
  vectors: readonly Vector3[],
  weights?: readonly number[]
): Symmetric3 {
  const s: [number, number, number, number, number, number] = [
    0, 0, 0, 0, 0, 0,
  ];
  vectors.forEach(([x, y, z], i) => {
    const w = weights?.[i] ?? 1;
    s[0] += w * x * x;
    s[1] += w * x * y;
    s[2] += w * x * z;
    s[3] += w * y * y;
    s[4] += w * y * z;
    s[5] += w * z * z;
  });
  return s;
}

const determinant = ([xx, xy, xz, yy, yz, zz]: Symmetric3): number =>
  xx * (yy * zz - yz * yz) -
  xy * (xy * zz - yz * xz) +
  xz * (xy * yz - yy * xz);

/** The smallest and the largest eigenvalue. */
export function eigenRange(m: Symmetric3): { min: number; max: number } {
  const [xx, xy, xz, yy, yz, zz] = m;
  const q = (xx + yy + zz) / 3;
  const spread =
    (xx - q) ** 2 +
    (yy - q) ** 2 +
    (zz - q) ** 2 +
    2 * (xy * xy + xz * xz + yz * yz);
  const p = Math.sqrt(spread / 6);
  if (p === 0) return { min: q, max: q };
  const half =
    determinant([
      (xx - q) / p,
      xy / p,
      xz / p,
      (yy - q) / p,
      yz / p,
      (zz - q) / p,
    ]) / 2;
  const third = Math.acos(Math.max(-1, Math.min(1, half))) / 3;
  return {
    min: q + 2 * p * Math.cos(third + (2 * Math.PI) / 3),
    max: q + 2 * p * Math.cos(third),
  };
}

/** The unit axis of the smallest eigenvalue, or null when several axes share
 *  it (points on one line, or a round cloud). Its sign is arbitrary. */
export function smallestAxis(m: Symmetric3): Vector3 | null {
  const { min, max } = eigenRange(m);
  const [xx, xy, xz, yy, yz, zz] = m;
  const a: Vector3 = [xx - min, xy, xz];
  const b: Vector3 = [xy, yy - min, yz];
  const c: Vector3 = [xz, yz, zz - min];
  const best = [cross(a, b), cross(a, c), cross(b, c)].reduce((x, y) =>
    lengthOf(y) > lengthOf(x) ? y : x
  );
  return lengthOf(best) > 1e-9 * max * max ? unitOf(best) : null;
}
