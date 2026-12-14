/**
 * The map look's parameters as properties over the weight.
 *
 * Why this file matters: the weight comes from a blend of looks over the
 * sun and, on the globe, the altitude; it takes every value in [0, 1]. A
 * parameter that moves backwards anywhere on that range shows as a flicker
 * while the blend passes it, and one that leaves its range breaks the
 * writer that applies it (a negative density scale or a veil strength above
 * 1 is refused there).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { MAP_LOOK, altitudeBlend, mapLookParameters } from './map-look.js';

const weights = fc.double({ min: 0, max: 1, noNaN: true });
const startRatios = fc.double({ min: 0, max: 0.99, noNaN: true });

describe('mapLookParameters over the weight', () => {
  it('moves every parameter one way only, from today toward the map look', () => {
    fc.assert(
      fc.property(weights, weights, startRatios, (a, b, today) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const opts = { todayStartRatio: today };
        const p = mapLookParameters(lo, 'neutral', opts);
        const q = mapLookParameters(hi, 'neutral', opts);
        expect(q.exposureOffsetEv).toBeGreaterThanOrEqual(p.exposureOffsetEv);
        expect(q.fillRatio).toBeGreaterThanOrEqual(p.fillRatio);
        expect(q.veil?.strength ?? 0).toBeGreaterThanOrEqual(
          p.veil?.strength ?? 0
        );
        expect(q.densityScale).toBeLessThanOrEqual(p.densityScale);
        // Toward the map look's start, from either side of it.
        const target = MAP_LOOK.haze.startRatio;
        expect(Math.abs(q.hazeStartRatio - target)).toBeLessThanOrEqual(
          Math.abs(p.hazeStartRatio - target) + 1e-12
        );
      })
    );
  });

  it('keeps every parameter inside the range its writer accepts', () => {
    fc.assert(
      fc.property(weights, startRatios, (w, today) => {
        const p = mapLookParameters(w, 'neutral', { todayStartRatio: today });
        expect(p.exposureOffsetEv).toBeGreaterThanOrEqual(0);
        expect(p.exposureOffsetEv).toBeLessThanOrEqual(
          MAP_LOOK.exposureOffsetEv.neutral
        );
        expect(p.fillRatio).toBeGreaterThanOrEqual(0);
        expect(p.fillRatio).toBeLessThanOrEqual(MAP_LOOK.fill.sunRatio);
        expect(p.densityScale).toBeGreaterThanOrEqual(0);
        expect(p.densityScale).toBeLessThanOrEqual(1);
        // No veil is strength 0, the range's lower end.
        const strength = p.veil?.strength ?? 0;
        expect(strength).toBeGreaterThanOrEqual(0);
        expect(strength).toBeLessThanOrEqual(1);
        const lo = Math.min(today, MAP_LOOK.haze.startRatio);
        const hi = Math.max(today, MAP_LOOK.haze.startRatio);
        expect(p.hazeStartRatio).toBeGreaterThanOrEqual(lo - 1e-12);
        expect(p.hazeStartRatio).toBeLessThanOrEqual(hi + 1e-12);
      })
    );
  });

  // The veil is off exactly where the weight is 0, so weight 0 hands the
  // haze no veil at all rather than a veil of strength 0.
  it('has a veil exactly when the weight is above 0', () => {
    fc.assert(
      fc.property(weights, (w) => {
        const p = mapLookParameters(w, 'neutral', { todayStartRatio: 0.66 });
        expect(p.veil === null).toBe(w === 0);
      })
    );
  });
});

describe('altitudeBlend over the altitude', () => {
  // A weight that rises on the way down and never jumps: the ease's slope
  // is bounded by 1.5 / width.
  it('rises with the descent, within [0, 1], with a bounded slope', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -10, max: 200, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.constantFrom(
          { edgeKm: 80, widthKm: 40 },
          { edgeKm: 3, widthKm: 2.2 }
        ),
        (km, step, band) => {
          const a = altitudeBlend(km + step, band);
          const b = altitudeBlend(km, band);
          expect(b).toBeGreaterThanOrEqual(a);
          expect(a).toBeGreaterThanOrEqual(0);
          expect(b).toBeLessThanOrEqual(1);
          expect(b - a).toBeLessThanOrEqual(
            (1.5 * step) / band.widthKm + 1e-12
          );
        }
      )
    );
  });
});
