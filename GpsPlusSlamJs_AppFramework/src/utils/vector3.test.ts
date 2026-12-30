/**
 * Why these tests matter: a flipped cross product or a lost tiny angle would
 * show only as a slightly wrong size on the phone.
 */
import { describe, expect, it } from 'vitest';
import {
  addScaled,
  angleBetweenDeg,
  cross,
  dot,
  meanOf,
  sub,
  toDeg,
  toRad,
  unitOf,
} from './vector3.js';

describe('vector3', () => {
  it('is right-handed', () => {
    expect(cross([1, 0, 0], [0, 1, 0])).toEqual([0, 0, 1]);
    expect(dot([1, 2, 3], [4, 5, 6])).toBe(32);
    expect(sub([4, 5, 6], [1, 1, 1])).toEqual([3, 4, 5]);
    expect(addScaled([1, 1, 1], [1, 2, 3], 2)).toEqual([3, 5, 7]);
    expect(unitOf([0, -4, 0])).toEqual([0, -1, 0]);
    expect(
      meanOf([
        [0, 0, 0],
        [2, 4, 6],
      ])
    ).toEqual([1, 2, 3]);
  });

  // Why this test matters: rays from almost one place differ by hundredths of
  // a degree, where an arc cosine has no digits left.
  it('keeps a tiny angle, and directions need no unit length', () => {
    const tiny = 1e-7;
    const turned = [Math.sin(toRad(tiny)), 0, Math.cos(toRad(tiny))] as const;
    expect(angleBetweenDeg([0, 0, 9], turned) / tiny).toBeCloseTo(1, 6);
    expect(angleBetweenDeg([1, 0, 0], [-3, 0, 0])).toBeCloseTo(180, 12);
    expect(toDeg(Math.PI)).toBe(180);
  });

  it('has no direction for no length', () => {
    expect(unitOf([0, 0, 0]).every(Number.isNaN)).toBe(true);
  });
});
