/**
 * Why these tests matter: the known answers use level arcs around one mark.
 * People stand anywhere, and the app's frame may be turned any way, so the
 * rules must hold for any place.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Vector3 } from 'gps-plus-slam-js';
import { uniformIn } from '../test-utils/uniform-arbitrary.js';
import { errorAlongM, measurePoint } from './measured-point.js';
import { distance } from './spacing.js';
import { raysPoint } from './rays-point.js';
import { addScaled, sub, unitOf } from './vector3.js';

const place = fc.tuple(uniformIn(-5, 5), uniformIn(-2, 2), uniformIn(-5, 5));
const scene = fc
  .tuple(place, fc.array(place, { minLength: 3, maxLength: 6 }))
  .filter(([mark, eyes]) => eyes.every((eye) => distance(mark, eye) > 0.5));

const aimedAt = (mark: Vector3, eyes: Vector3[]) =>
  eyes.map((origin) => ({ origin, direction: unitOf(sub(mark, origin)) }));

describe('measurePoint, from any places', () => {
  it('finds the mark of exact rays, or says why there is none', () => {
    fc.assert(
      fc.property(scene, ([mark, eyes]) => {
        const quality = measurePoint(aimedAt(mark, eyes));
        // Without a point the reason must be about the places, and with one
        // it must be the mark.
        const isRight =
          quality.state === 'none'
            ? ['same-view', 'degenerate'].includes(quality.reason)
            : distance(quality.point, mark) < 1e-5 &&
              quality.badRay === null &&
              quality.state !== 'conflict';
        expect(isRight).toBe(true);
      })
    );
  });

  // Why this test matters: a recording may start anywhere, so moving
  // everything must move the point and change nothing else.
  it('does not depend on where the frame begins', () => {
    fc.assert(
      fc.property(scene, place, ([mark, eyes], shift) => {
        const here = measurePoint(aimedAt(mark, eyes));
        const there = measurePoint(
          aimedAt(
            addScaled(mark, shift),
            eyes.map((e) => addScaled(e, shift))
          )
        );
        expect(there.state).toBe(here.state);
        if (here.state === 'none' || there.state === 'none') return;
        expect(distance(sub(there.point, shift), here.point)).toBeLessThan(
          1e-5
        );
        expect(there.errorM / here.errorM).toBeCloseTo(1, 4);
      })
    );
  });
});

describe('raysPoint', () => {
  // Why this test matters: a weight says how much a ray counts against the
  // others, so scaling all of them must change nothing, and a heavy ray must
  // pull the point to its line.
  it('only compares weights with each other', () => {
    fc.assert(
      fc.property(uniformIn(0.01, 100), (k) => {
        const origins: Vector3[] = [
          [0, 0, 0],
          [0, 1, 1],
        ];
        const directions: Vector3[] = [
          [1, 0, 0],
          [0, 0, 1],
        ];
        const even = raysPoint(origins, directions)!;
        const same = raysPoint(origins, directions, [k, k])!;
        expect(even[1]).toBeCloseTo(0.5, 12);
        expect(distance(even, same)).toBeLessThan(1e-9);
        const pulled = raysPoint(origins, directions, [3 * k, k])!;
        expect(pulled[1]).toBeCloseTo(0.25, 9);
      })
    );
  });

  it('gives null for parallel lines', () => {
    const along: Vector3 = [0, 0, 1];
    expect(
      raysPoint(
        [
          [0, 0, 0],
          [1, 0, 0],
        ],
        [along, along]
      )
    ).toBeNull();
  });

  // Why this test matters: an error read in one direction may only be more
  // exact than the point's own figure, never promise less than it.
  it('has no direction with a larger error than its own', () => {
    fc.assert(
      fc.property(scene, place, ([mark, eyes], direction) => {
        const quality = measurePoint(aimedAt(mark, eyes));
        if (quality.state === 'none') return;
        const along = errorAlongM(quality, direction);
        expect(along).toBeGreaterThan(0);
        expect(along).toBeLessThanOrEqual(quality.errorM * (1 + 1e-6));
      })
    );
  });
});
