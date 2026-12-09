import { describe, expect, it } from 'vitest';

import {
  applyHomography,
  cornerDistance,
  homographyFromTransform,
  IDENTITY_HOMOGRAPHY,
  invertHomography,
  multiplyHomography,
  transformFromHomography,
  translationHomography,
  type Homography,
} from './burst-homography.js';
import { applyTransform, type BurstTransform } from './burst-transform.js';

const PERSPECTIVE: Homography = [
  1.01, 0.02, 3, -0.015, 0.99, -2, 1e-4, -2e-4, 1,
];

describe('burst homography algebra', () => {
  // Why this test matters: the pose seed arrives as a rigid transform from
  // the frame to the reference, while the fit and the warp work with the
  // map from the reference to the frame. A sign or centre slip here seeds
  // every frame in the wrong place.
  it('turns a frame-to-reference transform into its reference-to-frame homography', () => {
    const t: BurstTransform = { dx: 2.5, dy: -1.25, rotationRad: 0.03 };
    const h = homographyFromTransform(t, 200, 120);
    for (const [x, y] of [
      [0, 0],
      [200, 0],
      [37.5, 91.25],
      [200, 120],
    ] as const) {
      const [rx, ry] = applyTransform(t, x, y, 100, 60);
      const [fx, fy] = applyHomography(h, rx, ry);
      expect(fx).toBeCloseTo(x, 9);
      expect(fy).toBeCloseTo(y, 9);
    }
  });

  // Why this test matters: the warp composes the fit with a coarse shift
  // and the fit inverts its update every step; a wrong product order or
  // inverse drifts the registration.
  it('inverts and composes in the stated order', () => {
    const inv = invertHomography(PERSPECTIVE)!;
    expect(
      cornerDistance(
        multiplyHomography(PERSPECTIVE, inv),
        IDENTITY_HOMOGRAPHY,
        256,
        256
      )
    ).toBeLessThan(1e-9);
    const t = translationHomography(5, -3);
    const [x, y] = applyHomography(multiplyHomography(PERSPECTIVE, t), 10, 20);
    const [ex, ey] = applyHomography(PERSPECTIVE, 15, 17);
    expect(x).toBeCloseTo(ex, 9);
    expect(y).toBeCloseTo(ey, 9);
    expect(invertHomography([1, 2, 3, 2, 4, 6, 0, 0, 1])).toBeNull();
  });

  // Why this test matters: the lab page reports shifts and the shift spread
  // from the homography; the rigid read-back must give back the transform
  // a rigid homography was made from.
  it('reads the rigid transform back from a rigid homography', () => {
    const t: BurstTransform = { dx: -3.5, dy: 0.75, rotationRad: -0.004 };
    const back = transformFromHomography(
      homographyFromTransform(t, 300, 300),
      300,
      300
    )!;
    expect(back.dx).toBeCloseTo(t.dx, 9);
    expect(back.dy).toBeCloseTo(t.dy, 9);
    expect(back.rotationRad).toBeCloseTo(t.rotationRad, 9);
    expect(
      transformFromHomography([0, 0, 0, 0, 0, 0, 0, 0, 1], 10, 10)
    ).toBeNull();
  });
});
