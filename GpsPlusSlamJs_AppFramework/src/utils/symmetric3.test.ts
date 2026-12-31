/**
 * Why these tests matter: the expected error of a measured point and the
 * plane of an area are read from these eigenvalues.
 */
import { describe, expect, it } from 'vitest';
import type { Vector3 } from 'gps-plus-slam-js';
import {
  eigenRange,
  inverseOf,
  outerSum,
  smallestAxis,
  squareAlong,
} from './symmetric3.js';

describe('symmetric 3x3 matrices', () => {
  it('has the smallest and the largest eigenvalue', () => {
    expect(eigenRange([2, 0, 0, 5, 0, 3])).toEqual({
      min: expect.closeTo(2, 12) as number,
      max: expect.closeTo(5, 12) as number,
    });
    // [2 1; 1 2] has 1 and 3.
    const { min, max } = eigenRange([2, 1, 0, 2, 0, 2]);
    expect(min).toBeCloseTo(1, 12);
    expect(max).toBeCloseTo(3, 12);
    expect(eigenRange([4, 0, 0, 4, 0, 4])).toEqual({ min: 4, max: 4 });
  });

  it('finds the thin axis of a flat cloud, weighted or not', () => {
    const flat: Vector3[] = [
      [1, 0, 0],
      [0, 0, 1],
      [-1, 0, 2],
    ];
    for (const weights of [undefined, [1, 5, 2]]) {
      const axis = smallestAxis(outerSum(flat, weights))!;
      expect(Math.abs(axis[1])).toBeCloseTo(1, 9);
    }
    expect(outerSum([[1, 2, 3]], [2])).toEqual([2, 4, 6, 8, 12, 18]);
  });

  // Why this test matters: points on one line have no plane; an axis made up
  // from rounding would give an area.
  it('has no single thin axis for a line or a round cloud', () => {
    expect(
      smallestAxis(
        outerSum([
          [1, 1, 1],
          [2, 2, 2],
        ])
      )
    ).toBeNull();
    expect(smallestAxis([3, 0, 0, 3, 0, 3])).toBeNull();
  });

  // Why this test matters: the error of a length is read from an inverse, in
  // the direction of the length.
  it('is inverted, and read along a direction', () => {
    const m = [4, 1, 0.5, 3, -1, 5] as const;
    const inverse = inverseOf(m);
    const v: Vector3 = [1, -2, 3];
    // m times its inverse's rows gives v back.
    const [xx, xy, xz, yy, yz, zz] = inverse;
    const w: Vector3 = [
      xx * v[0] + xy * v[1] + xz * v[2],
      xy * v[0] + yy * v[1] + yz * v[2],
      xz * v[0] + yz * v[1] + zz * v[2],
    ];
    expect(4 * w[0] + 1 * w[1] + 0.5 * w[2]).toBeCloseTo(v[0], 12);
    expect(1 * w[0] + 3 * w[1] - 1 * w[2]).toBeCloseTo(v[1], 12);
    expect(0.5 * w[0] - 1 * w[1] + 5 * w[2]).toBeCloseTo(v[2], 12);
    // 4 + 4*3 + 9*5 + 2*(1*-2*1 + 1*3*0.5 + -2*3*-1)
    expect(squareAlong(m, v)).toBeCloseTo(72, 12);
  });
});
