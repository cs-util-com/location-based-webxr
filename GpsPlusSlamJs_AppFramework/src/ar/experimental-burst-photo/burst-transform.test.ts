import { describe, expect, it } from 'vitest';

import {
  applyTransform,
  IDENTITY_TRANSFORM,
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
