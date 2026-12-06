/**
 * Property tests for the burst transforms (EXPERIMENTAL).
 *
 * Why these tests matter: the merge places every frame through
 * `relativeTransform` and the inverse; one sign or centre slip there moves
 * every pixel of a frame, and a fixed example can miss it at a lucky angle.
 * Random rigid transforms and points check the algebra the merge rests on.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  IDENTITY_TRANSFORM,
  applyTransform,
  invertTransform,
  relativeTransform,
  type BurstTransform,
} from './burst-transform.js';

const CX = 48;
const CY = 32;

const transform = fc.record({
  dx: fc.double({ min: -50, max: 50, noNaN: true }),
  dy: fc.double({ min: -50, max: 50, noNaN: true }),
  rotationRad: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
});
const coord = fc.double({ min: -200, max: 200, noNaN: true });

const apply = (t: BurstTransform, x: number, y: number) =>
  applyTransform(t, x, y, CX, CY);

function expectNear(a: [number, number], b: [number, number]): void {
  expect(a[0]).toBeCloseTo(b[0], 6);
  expect(a[1]).toBeCloseTo(b[1], 6);
}

describe('burst transform algebra', () => {
  it('the inverse undoes the transform', () => {
    fc.assert(
      fc.property(transform, coord, coord, (t, x, y) => {
        const [u, v] = apply(t, x, y);
        expectNear(apply(invertTransform(t), u, v), [x, y]);
      })
    );
  });

  it('inverting twice gives the transform back', () => {
    fc.assert(
      fc.property(transform, coord, coord, (t, x, y) => {
        expectNear(
          apply(invertTransform(invertTransform(t)), x, y),
          apply(t, x, y)
        );
      })
    );
  });

  it('a frame relative to itself is the identity', () => {
    fc.assert(
      fc.property(transform, coord, coord, (t, x, y) => {
        expectNear(apply(relativeTransform(t, t), x, y), [x, y]);
        expectNear(apply(IDENTITY_TRANSFORM, x, y), [x, y]);
      })
    );
  });

  it('relative maps the frame through common into the reference', () => {
    fc.assert(
      fc.property(transform, transform, coord, coord, (f, r, x, y) => {
        const [cx, cy] = apply(f, x, y);
        const viaCommon = apply(invertTransform(r), cx, cy);
        expectNear(apply(relativeTransform(f, r), x, y), viaCommon);
      })
    );
  });
});
