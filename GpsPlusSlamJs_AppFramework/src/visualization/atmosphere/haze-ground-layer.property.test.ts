/**
 * Property tests for the ground haze's optical depth.
 *
 * Why this file matters: the closed form divides by a rise that is 0 on level
 * ground and by the flat part of a way that is 0 straight down. A depth that is
 * no number there is a black pixel, a negative one a glowing one, and the
 * camera can stand anywhere.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { hazeGroundLayerDepth } from './haze-ground-layer.js';

const between = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true });
const air = fc.record({
  densityPerM: between(0, 0.02),
  heightM: between(1, 1000),
  softM: between(1, 2000),
});
/** Level and upright ways come up as often as slanted ones. */
const up = fc.oneof(between(-1, 1), fc.constantFrom(-1, 0, 1, 1e-9, -1e-9));
const view = fc.record({
  beyondM: between(-500, 40_000),
  wayM: between(0, 60_000),
  up,
  heightM: between(-200, 5000),
});

describe('hazeGroundLayerDepth, for any view', () => {
  it('is finite, 0 inside the edge and at most the ground density times the way', () => {
    fc.assert(
      fc.property(view, air, (v, a) => {
        const depth = hazeGroundLayerDepth(v, a);
        expect(Number.isFinite(depth)).toBe(true);
        expect(depth).toBeGreaterThanOrEqual(0);
        expect(depth).toBeLessThanOrEqual(a.densityPerM * v.wayM * (1 + 1e-9));
        expect(v.beyondM <= 0 && depth !== 0).toBe(false);
      })
    );
  });

  it('never thins as the point moves away from the edge', () => {
    // Why: a haze that thins outward shows the edge as a band.
    fc.assert(
      fc.property(view, air, between(0, 5000), (v, a, moreM) => {
        const near = hazeGroundLayerDepth(v, a);
        const far = hazeGroundLayerDepth(
          { ...v, beyondM: v.beyondM + moreM },
          a
        );
        expect(far).toBeGreaterThanOrEqual(near * (1 - 1e-6));
      })
    );
  });
});
