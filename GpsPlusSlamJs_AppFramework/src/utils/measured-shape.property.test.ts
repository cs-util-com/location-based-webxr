/**
 * Why these tests matter: a person may begin an outline at any corner, walk
 * it either way round and stand anywhere; none of it may change a size.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Vector3 } from 'gps-plus-slam-js';
import { uniformIn } from '../test-utils/uniform-arbitrary.js';
import {
  heightDifferenceM,
  levelDistanceM,
  outlineArea,
  pathLengthM,
} from './measured-shape.js';
import { addScaled } from './vector3.js';

const place = fc.tuple(uniformIn(-9, 9), uniformIn(-3, 3), uniformIn(-9, 9));
/** Corners around a centre, so the outline does not cross itself from above. */
const outline = fc
  .array(fc.tuple(uniformIn(1, 6), uniformIn(-0.5, 0.5)), {
    minLength: 3,
    maxLength: 8,
  })
  .map((corners) =>
    corners.map(([far, up], i): Vector3 => {
      const turn = (2 * Math.PI * i) / corners.length;
      return [far * Math.cos(turn), up, far * Math.sin(turn)];
    })
  );

describe('sizes', () => {
  it('level distance and height make up the length', () => {
    fc.assert(
      fc.property(place, place, (a, b) => {
        expect(
          Math.hypot(levelDistanceM(a, b), heightDifferenceM(a, b))
        ).toBeCloseTo(pathLengthM([a, b]), 9);
      })
    );
  });

  it('do not depend on the first corner, the way round or the place', () => {
    fc.assert(
      fc.property(outline, fc.nat(7), place, (points, k, shift) => {
        const first = k % points.length;
        const other = [...points.slice(first), ...points.slice(0, first)]
          .reverse()
          .map((p) => addScaled(p, shift));
        const a = outlineArea(points)!;
        const b = outlineArea(other)!;
        expect(b.levelM2).toBeCloseTo(a.levelM2, 6);
        expect(b.planeM2).toBeCloseTo(a.planeM2, 6);
        expect(b.tiltDeg).toBeCloseTo(a.tiltDeg, 4);
        expect(b.crosses).toBe(a.crosses);
        expect(pathLengthM(other, true)).toBeCloseTo(
          pathLengthM(points, true),
          9
        );
      })
    );
  });

  // The level size is the shadow of the surface at noon: never larger than
  // the whole vector area, and equal to it only when flat.
  it('the level size is that of the outline drawn on the floor', () => {
    fc.assert(
      fc.property(outline, (points) => {
        const flat = points.map(([x, , z]): Vector3 => [x, 0, z]);
        const drawn = outlineArea(flat)!;
        expect(outlineArea(points)!.levelM2).toBeCloseTo(drawn.planeM2, 6);
        expect(drawn.levelM2).toBeCloseTo(drawn.planeM2, 6);
      })
    );
  });
});
