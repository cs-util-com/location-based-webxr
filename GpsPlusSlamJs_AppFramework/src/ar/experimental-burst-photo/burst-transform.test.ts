import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  applyTransform,
  IDENTITY_TRANSFORM,
  invertTransform,
  relativeTransform,
  type BurstTransform,
} from './burst-transform.js';

const centre = { cx: 50, cy: 40 };

describe('applyTransform', () => {
  // Why this test matters: it fixes the meaning of a transform for the whole
  // merge: rotate about the image centre, then translate.
  it('rotates about the centre, then translates', () => {
    const t: BurstTransform = { dx: 2, dy: -1, rotationRad: Math.PI / 2 };
    const [x, y] = applyTransform(t, 60, 40, centre.cx, centre.cy);
    expect(x).toBeCloseTo(52, 9);
    expect(y).toBeCloseTo(49, 9);
    expect(applyTransform(IDENTITY_TRANSFORM, 3, 4, 0, 0)).toEqual([3, 4]);
  });
});

const transformArb = fc.record({
  dx: fc.double({ min: -20, max: 20, noNaN: true }),
  dy: fc.double({ min: -20, max: 20, noNaN: true }),
  rotationRad: fc.double({ min: -0.3, max: 0.3, noNaN: true }),
});
const pointArb = fc.tuple(
  fc.double({ min: 0, max: 100, noNaN: true }),
  fc.double({ min: 0, max: 80, noNaN: true })
);

describe('invertTransform and relativeTransform', () => {
  // Why this test matters: the pose seeds are given against a common
  // frame, the merge needs them against the reference; a wrong composition
  // misplaces every frame but the reference.
  it('relativeTransform(a, b) maps through a, then back through b', () => {
    fc.assert(
      fc.property(transformArb, transformArb, pointArb, (a, b, [px, py]) => {
        const rel = relativeTransform(a, b);
        const [x1, y1] = applyTransform(rel, px, py, centre.cx, centre.cy);
        const [ax, ay] = applyTransform(a, px, py, centre.cx, centre.cy);
        const [x2, y2] = applyTransform(
          invertTransform(b),
          ax,
          ay,
          centre.cx,
          centre.cy
        );
        expect(x1).toBeCloseTo(x2, 6);
        expect(y1).toBeCloseTo(y2, 6);
      })
    );
  });

  // Why this test matters: the reference's own transform must be the
  // identity, or the reference frame itself would be moved in the merge.
  it('relativeTransform(a, a) is the identity', () => {
    fc.assert(
      fc.property(transformArb, pointArb, (a, [px, py]) => {
        const [x, y] = applyTransform(
          relativeTransform(a, a),
          px,
          py,
          centre.cx,
          centre.cy
        );
        expect(x).toBeCloseTo(px, 6);
        expect(y).toBeCloseTo(py, 6);
      })
    );
  });
});
