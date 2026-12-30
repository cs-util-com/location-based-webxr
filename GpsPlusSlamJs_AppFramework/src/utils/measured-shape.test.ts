/**
 * Why these tests matter: a person reads these sizes instead of using a
 * tape, and cannot see that one is wrong.
 */
import { describe, expect, it } from 'vitest';
import type { Vector3 } from 'gps-plus-slam-js';
import {
  fitPlane,
  heightDifferenceM,
  levelDistanceM,
  neighbourPairs,
  outlineArea,
  outlineCrossesItself,
  pathLengthM,
} from './measured-shape.js';

/** 3 m wide, 2 m deep, its far side raised by a tilt in degrees. */
function tilted(deg: number): [Vector3, Vector3, Vector3, Vector3] {
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  return [
    [5, 1, 5],
    [8, 1, 5],
    [8, 1 + 2 * s, 5 + 2 * c],
    [5, 1 + 2 * s, 5 + 2 * c],
  ];
}

describe('lengths', () => {
  // Why this test matters: the three sizes of a slanted line mix up easily.
  it('tells the length, the level distance and the height apart', () => {
    const a: Vector3 = [0, 2, 0];
    const b: Vector3 = [3, -10, 4];
    expect(pathLengthM([a, b])).toBe(13);
    expect(levelDistanceM(a, b)).toBe(5);
    expect(heightDifferenceM(a, b)).toBe(-12);
  });

  // Why this test matters: a forgotten or doubled closing side is a wrong
  // total nobody notices.
  it('counts the closing side of an outline once, and of a line never', () => {
    const square = tilted(0);
    expect(pathLengthM(square)).toBeCloseTo(8, 9);
    expect(pathLengthM(square, true)).toBeCloseTo(10, 9);
    expect(pathLengthM(square.slice(0, 2), true)).toBeCloseTo(3, 9);
    expect(pathLengthM(square.slice(0, 1), true)).toBe(0);
    expect(neighbourPairs(['a', 'b', 'c'], true)).toEqual([
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'a'],
    ]);
    expect(neighbourPairs([])).toEqual([]);
  });
});

describe('outlineArea', () => {
  // Why this test matters: a roof has another size than the floor below it,
  // and both must be right.
  it.each([0, 9, 35, 90])('has two right sizes at %i degrees', (deg) => {
    for (const points of [tilted(deg), tilted(deg).reverse()]) {
      const area = outlineArea(points)!;
      expect(area.planeM2).toBeCloseTo(6, 6);
      expect(area.levelM2).toBeCloseTo(6 * Math.cos((deg * Math.PI) / 180), 6);
      expect(area.tiltDeg).toBeCloseTo(deg, 5);
      expect(area.deviationM).toBeCloseTo(0, 6);
      expect(area).toMatchObject({
        headline: deg <= 10 ? 'level' : 'plane',
        isBent: false,
        crosses: false,
      });
    }
  });

  // Why this test matters: a bent outline has no single area, so the app
  // must be able to say so.
  it('names a bend', () => {
    const points = tilted(0);
    points[2] = [8, 1.4, 7];
    const area = outlineArea(points)!;
    expect(area.isBent).toBe(true);
    expect(area.levelM2).toBeCloseTo(6, 6);
    expect(area.deviationM).toBeGreaterThan(0.09);
    expect(area.deviationM).toBeLessThan(0.11);
  });

  it('is null without a surface', () => {
    const line: Vector3[] = [
      [0, 0, 0],
      [1, 1, 1],
      [3, 3, 3],
    ];
    expect(outlineArea(line)).toBeNull();
    expect(outlineArea(line.slice(0, 2))).toBeNull();
    expect(fitPlane([])).toBeNull();
  });

  // Why this test matters: an outline that crosses itself would show a small
  // area without a warning.
  it.each([0, 40, 90])('sees a crossing at %i degrees', (deg) => {
    const [a, b, c, d] = tilted(deg);
    expect(outlineCrossesItself([a, b, c, d])).toBe(false);
    expect(outlineCrossesItself([a, c, b, d])).toBe(true);
    expect(outlineCrossesItself([a, b, c])).toBe(false);
    expect(outlineArea([a, c, b, d])!.crosses).toBe(true);
  });
});
