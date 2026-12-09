/**
 * Property tests for the burst homography algebra (EXPERIMENTAL).
 *
 * Why these tests matter: the robust merge chains the fitted homographies
 * (pyramid levels, frame to reference, the lab's frame difference) through
 * `multiplyHomography` and `invertHomography`, and the diagnostics read a
 * shift and a roll back through `transformFromHomography`. One transposed
 * index or a wrong product order moves every pixel of a frame, and a fixed
 * example can miss it on a lucky matrix. Random near-identity homographies
 * and points check the algebra the merge rests on.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyHomography,
  homographyFromTransform,
  invertHomography,
  multiplyHomography,
  transformFromHomography,
  type Homography,
} from './burst-homography.js';

const W = 128;
const H = 96;

const near = (lo: number, hi: number) =>
  fc.double({ min: lo, max: hi, noNaN: true });

/** A homography a burst frame could need: scale, shear, shift and mild perspective. */
const homography: fc.Arbitrary<Homography> = fc
  .tuple(
    near(0.85, 1.15),
    near(-0.15, 0.15),
    near(-30, 30),
    near(-0.15, 0.15),
    near(0.85, 1.15),
    near(-30, 30),
    near(-5e-4, 5e-4),
    near(-5e-4, 5e-4)
  )
  .map(([a, b, c, d, e, f, g, i]) => [a, b, c, d, e, f, g, i, 1] as const);

const coord = near(0, W);

const transform = fc.record({
  dx: near(-20, 20),
  dy: near(-20, 20),
  rotationRad: near(-1, 1),
});

function expectNear(a: [number, number], b: [number, number]): void {
  expect(a[0]).toBeCloseTo(b[0], 6);
  expect(a[1]).toBeCloseTo(b[1], 6);
}

describe('burst homography algebra', () => {
  it('the inverse undoes the homography', () => {
    fc.assert(
      fc.property(homography, coord, coord, (h, x, y) => {
        const inv = invertHomography(h);
        expect(inv).not.toBeNull();
        const [u, v] = applyHomography(h, x, y);
        expectNear(applyHomography(inv!, u, v), [x, y]);
      })
    );
  });

  it('the product applies its right factor first', () => {
    fc.assert(
      fc.property(homography, homography, coord, coord, (a, b, x, y) => {
        const [u, v] = applyHomography(b, x, y);
        expectNear(
          applyHomography(multiplyHomography(a, b), x, y),
          applyHomography(a, u, v)
        );
      })
    );
  });

  it('the product is associative on points', () => {
    fc.assert(
      fc.property(
        homography,
        homography,
        homography,
        coord,
        coord,
        (a, b, c, x, y) => {
          const left = multiplyHomography(multiplyHomography(a, b), c);
          const right = multiplyHomography(a, multiplyHomography(b, c));
          expectNear(applyHomography(left, x, y), applyHomography(right, x, y));
        }
      )
    );
  });

  it('a rigid transform survives the trip through a homography', () => {
    fc.assert(
      fc.property(transform, (t) => {
        const back = transformFromHomography(
          homographyFromTransform(t, W, H),
          W,
          H
        );
        expect(back).not.toBeNull();
        expect(back!.dx).toBeCloseTo(t.dx, 6);
        expect(back!.dy).toBeCloseTo(t.dy, 6);
        expect(back!.rotationRad).toBeCloseTo(t.rotationRad, 6);
      })
    );
  });
});
