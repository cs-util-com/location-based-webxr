/**
 * Property tests of the painted ground's CPU mirror.
 *
 * Why this file matters: the mirror is the shader's specification (the
 * WebGL harness reads the GPU back against it). These properties pin what
 * the look relies on: the mottle never exceeds its amplitude, each octave
 * fades by its own cell, the pattern does not jump when the scene
 * re-anchors or at the period's wrap, and the sun term only exaggerates
 * relief (flat ground keeps its colour at every sun elevation).
 */
import { metersPerDegreeAt } from 'gps-plus-slam-js';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { hashNoisePeriodic } from './hash-noise.js';
import {
  createGroundPaintPlane,
  GROUND_PAINT,
  groundPaintFactor,
  groundPaintOctaveTerms,
  PAINT_PERIOD_M,
} from './ground-paint.js';

type LatLng = { lat: number; lng: number };

/**
 * A local equirectangular ENU frame, the same arithmetic as the Osm
 * package's `enuFrameAt` (this package cannot import that one): the
 * metres per degree are the ellipsoid's at the ORIGIN, fixed per frame.
 */
function enuFrame(origin: LatLng) {
  const { north: mLat, east: mLng } = metersPerDegreeAt(origin.lat);
  return {
    origin,
    mLat,
    mLng,
    toEnu: (p: LatLng) => ({
      x: (p.lng - origin.lng) * mLng,
      y: (p.lat - origin.lat) * mLat,
    }),
    toLatLng: (e: number, n: number): LatLng => ({
      lng: origin.lng + e / mLng,
      lat: origin.lat + n / mLat,
    }),
  };
}

/** The octave cells at a large cell of `large` metres. */
const cellsAt = (large: number) => [large, ...GROUND_PAINT.fineCellsM];

/**
 * The factor's gradient bound, per metre, at footprint 0 with the sun off:
 * each value noise moves at most 3 per cell along an axis, so 3 * sqrt(2)
 * per cell in any direction, weighted as the mirror weights its octaves.
 */
function gradientBound(amplitude: number, large = 128): number {
  const w = GROUND_PAINT.octaveWeights;
  const sum = w.reduce((a, b) => a + b, 0);
  return (
    amplitude *
    cellsAt(large).reduce(
      (acc, cell, k) => acc + ((w[k] ?? 0) / sum) * ((3 * Math.SQRT2) / cell),
      0
    )
  );
}

/** `d` wrapped into [-P/2, P/2): the shortest offset on the periodic plane. */
const wrapHalf = (d: number) =>
  ((((d + PAINT_PERIOD_M / 2) % PAINT_PERIOD_M) + PAINT_PERIOD_M) %
    PAINT_PERIOD_M) -
  PAINT_PERIOD_M / 2;

const UP = [0, 1, 0] as const;

/**
 * A double spread evenly over [min, max]. fc.double favours tiny and
 * extreme magnitudes; origins need the whole range of latitudes and
 * longitudes, where the frames' scales differ most.
 */
const uniform = (min: number, max: number) =>
  fc
    .integer({ min: 0, max: 1_000_000 })
    .map((i) => min + ((max - min) * i) / 1_000_000);

describe('the mottle', () => {
  // WHY THIS TEST MATTERS: the amplitude knob is the promise that the
  // mottle stays a tint; a sum whose weights exceed 1 would read as bumps.
  it('stays within 1 plus or minus the amplitude with the sun term off', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -20_000, max: 20_000, noNaN: true }),
        fc.double({ min: -20_000, max: 20_000, noNaN: true }),
        fc.double({ min: 0, max: 50, noNaN: true }),
        fc.double({ min: 0, max: 0.5, noNaN: true }),
        fc.integer({ min: 1, max: 3 }),
        // Cells 8 m to a quarter of the period, the allowed range.
        fc.integer({ min: 3, max: 11 }),
        (x, z, footprint, amplitude, octaves, log2Cell) => {
          const f = groundPaintFactor(x, z, footprint, UP, UP, {
            amplitude,
            octaves,
            largeCellM: 2 ** log2Cell,
            sunWeight: 0,
          });
          expect(Math.abs(f - 1)).toBeLessThanOrEqual(amplitude + 1e-12);
        }
      )
    );
  });

  // WHY THIS TEST MATTERS: each octave must fade by ITS cell; one fade for
  // all octaves either shimmers the fine ones or drops the coarse one.
  it('takes each octave in full up to half a cell and its mean from the end ratio', () => {
    const sum = GROUND_PAINT.octaveWeights.reduce((a, b) => a + b, 0);
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 8192, noNaN: true }),
        fc.double({ min: 0, max: 8192, noNaN: true }),
        fc.integer({ min: 0, max: 2 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.boolean(),
        (px, py, k, t, near) => {
          const cell = cellsAt(128)[k] ?? 1;
          // Near: at most half a cell. Far: from the end ratio to 3 times it.
          const footprint = near ? t * 0.5 * cell : (4 + 8 * t) * cell;
          const terms = groundPaintOctaveTerms(px, py, footprint);
          const full =
            ((GROUND_PAINT.octaveWeights[k] ?? 0) / sum) *
            hashNoisePeriodic(px / cell, py / cell, PAINT_PERIOD_M / cell);
          expect(terms[k]).toBe(near ? full : 0);
        }
      )
    );
  });
});

describe('the noise plane', () => {
  /**
   * The re-anchor property: q seen from a scene anchored at the first
   * origin, and from one anchored at a second origin up to 5 km away, with
   * each scene's offset from `offsetFor`. Returns false when the plane
   * coordinates or the factors disagree beyond the residual scale term.
   */
  function reanchorHolds(
    offsetFor: (o: LatLng) => readonly [number, number],
    first: LatLng,
    second: LatLng,
    q: LatLng
  ): boolean {
    const f1 = enuFrame(first);
    const f2 = enuFrame(second);
    const s1 = f1.toEnu(q);
    const s2 = f2.toEnu(q);
    const [e1, n1] = offsetFor(first);
    const [e2, n2] = offsetFor(second);
    const dx = wrapHalf(s2.x + e2 - (s1.x + e1));
    const dy = wrapHalf(s2.y + n2 - (s1.y + n1));
    // The residual: the current frame's scales against the first's. North it is
    // about 1 mm at 100 m, as a degree of latitude grows towards the poles.
    const east = Math.abs(s2.x) * Math.abs(1 - f1.mLng / f2.mLng) + 1e-6;
    const north = Math.abs(s2.y) * Math.abs(1 - f1.mLat / f2.mLat) + 1e-6;
    if (Math.abs(dx) > east || Math.abs(dy) > north) return false;
    const a = groundPaintFactor(s1.x, -s1.y, 0, UP, UP, { offset: [e1, n1] });
    const b = groundPaintFactor(s2.x, -s2.y, 0, UP, UP, { offset: [e2, n2] });
    return (
      Math.abs(a - b) <=
      gradientBound(GROUND_PAINT.amplitude) * Math.hypot(east, north)
    );
  }

  /** The property over origins up to 5 km apart and points within 100 m. */
  const reanchor = (
    planeFor: (first: LatLng) => (o: LatLng) => readonly [number, number]
  ) =>
    fc.property(
      uniform(0, 70),
      uniform(-179, 179),
      fc.double({ min: -1, max: 1, noNaN: true }),
      fc.double({ min: -1, max: 1, noNaN: true }),
      fc.double({ min: -100, max: 100, noNaN: true }),
      fc.double({ min: -100, max: 100, noNaN: true }),
      (lat, lng, a, b, qe, qn) => {
        const first = { lat, lng };
        const scale = 5000 / Math.max(1, Math.hypot(a, b));
        const second = enuFrame(first).toLatLng(a * scale, b * scale);
        const q = enuFrame(second).toLatLng(qe, qn);
        return reanchorHolds(planeFor(first), first, second, q);
      }
    );

  // WHY THIS TEST MATTERS: OsmDemo re-anchors its scene frame as the camera
  // travels. The pattern must stay on the ground across a re-anchor, up to
  // the stated residual of the frames' own longitude scales.
  it('keeps the pattern in place across a re-anchor up to 5 km', () => {
    const result = fc.check(
      reanchor((first) => {
        const plane = createGroundPaintPlane(enuFrame(first));
        return (o) => plane.offsetFor(o);
      })
    );
    expect(result.counterexample).toBeNull();
  });

  // WHY THIS TEST MATTERS: the obvious shortcut, each origin's "global"
  // east from its own frame's cosine, jumps the pattern by hundreds of
  // metres at a re-anchor. The property above must catch it.
  it('fails the same property when each origin is converted with its own cosine', () => {
    const ownCosine = (o: LatLng): readonly [number, number] => {
      const mod = (v: number) =>
        ((v % PAINT_PERIOD_M) + PAINT_PERIOD_M) % PAINT_PERIOD_M;
      return [mod(o.lng * enuFrame(o).mLng), mod(o.lat * enuFrame(o).mLat)];
    };
    expect(fc.check(reanchor(() => ownCosine)).failed).toBe(true);
    // The worked case: 5 km north at 51 N, 7 E jumps by about 470 m.
    const first = { lat: 51, lng: 7 };
    const second = enuFrame(first).toLatLng(0, 5000);
    expect(reanchorHolds(ownCosine, first, second, second)).toBe(false);
  });

  // WHY THIS TEST MATTERS: the offset is reduced modulo the period, so a
  // far origin keeps the shader's coordinates small (float32 precision).
  it('puts every offset in [0, period) for origins up to 10 000 km away', () => {
    const plane = createGroundPaintPlane(enuFrame({ lat: 20, lng: 10 }));
    fc.assert(
      fc.property(
        fc.double({ min: -70, max: 70, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        (lat, lng) => {
          for (const v of plane.offsetFor({ lat, lng })) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThan(PAINT_PERIOD_M);
          }
        }
      )
    );
  });

  // WHY THIS TEST MATTERS: the offset jumps by a whole period when the
  // origin crosses a multiple of it. Only a pattern periodic in exactly
  // that period, at every allowed large cell and octave count, draws the
  // same ground before and after the jump; a period off by any factor
  // would move the whole pattern at that moment.
  it('draws the same ground at an offset and at that offset less a period', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -5000, max: 5000, noNaN: true }),
        fc.double({ min: -5000, max: 5000, noNaN: true }),
        uniform(0, PAINT_PERIOD_M),
        uniform(0, PAINT_PERIOD_M),
        fc.integer({ min: 3, max: 11 }),
        fc.integer({ min: 1, max: 3 }),
        fc.boolean(),
        (x, z, east, north, log2Cell, octaves, alongEast) => {
          const settings = { largeCellM: 2 ** log2Cell, octaves };
          const at = (offset: readonly [number, number]) =>
            groundPaintFactor(x, z, 0, UP, UP, { ...settings, offset });
          const wrapped = alongEast
            ? ([east - PAINT_PERIOD_M, north] as const)
            : ([east, north - PAINT_PERIOD_M] as const);
          // Close, not equal: x + offset rounds differently for the two
          // offsets, by far less than a nanometre.
          expect(at(wrapped)).toBeCloseTo(at([east, north]), 9);
        }
      )
    );
  });

  // WHY THIS TEST MATTERS: the noise wraps its cell indices at the period,
  // so the corners on either side of a multiple of the period come from
  // opposite ends of the lattice. A wrong wrap (a corner taken from the
  // wrong end) would show as a step there even with a fixed offset.
  it('the periodic twin is continuous at its index wrap', () => {
    const step = 0.01;
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.integer({ min: -3, max: 3 }),
        fc.double({ min: -5000, max: 5000, noNaN: true }),
        fc.integer({ min: 1, max: 3 }),
        (alongX, k, other, octaves) => {
          // Scene points 1 cm apart whose plane coordinates straddle k * P.
          const edge = k * PAINT_PERIOD_M - 3000;
          const options = { offset: [3000, 3000] as const, octaves };
          const at = (u: number) =>
            alongX
              ? groundPaintFactor(u, -other, 0, UP, UP, options)
              : groundPaintFactor(other, -u, 0, UP, UP, options);
          const jump = Math.abs(at(edge - step / 2) - at(edge + step / 2));
          expect(jump).toBeLessThanOrEqual(
            gradientBound(GROUND_PAINT.amplitude) * step + 1e-9
          );
        }
      )
    );
  });
});

describe('the sun term', () => {
  /** A unit sun direction at elevation `el` (deg) and azimuth `az` (rad). */
  const sunAt = (el: number, az: number) => {
    const e = (el * Math.PI) / 180;
    return [
      Math.cos(e) * Math.cos(az),
      Math.sin(e),
      Math.cos(e) * Math.sin(az),
    ] as const;
  };
  /** A unit normal tilted `tilt` (deg) from up toward azimuth `az`. */
  const normalAt = (tilt: number, az: number) => sunAt(90 - tilt, az);

  // WHY THIS TEST MATTERS: an unnormalised hillshade darkens flat ground at
  // a low sun; the term must exaggerate slopes only.
  it('leaves flat ground unchanged at every elevation and weight', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -10, max: 90, noNaN: true }),
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (el, az, sunWeight) => {
          const f = groundPaintFactor(1, 2, 0, UP, sunAt(el, az), {
            amplitude: 0,
            sunWeight,
          });
          expect(f).toBe(1);
        }
      )
    );
  });

  // WHY THIS TEST MATTERS: the sun term ships at weight 0; at that weight
  // a tilted normal and any sun must give exactly the flat-ground factor, or
  // turning the paint on would already change the relief.
  it('changes nothing anywhere at weight 0', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 80, noNaN: true }),
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
        fc.double({ min: -10, max: 90, noNaN: true }),
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
        (tilt, naz, el, saz) => {
          const n = normalAt(tilt, naz);
          expect(
            groundPaintFactor(5, 7, 0, n, sunAt(el, saz), { sunWeight: 0 })
          ).toBe(groundPaintFactor(5, 7, 0, UP, UP, { sunWeight: 0 }));
        }
      )
    );
  });

  // WHY THIS TEST MATTERS: a slope facing a low sun would otherwise blow
  // out to white; the cap bounds the brightening.
  it('never brightens beyond its cap and fades out as the sun reaches the horizon', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 80, noNaN: true }),
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
        fc.double({ min: -10, max: 90, noNaN: true }),
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (tilt, naz, el, saz, sunWeight) => {
          const f = groundPaintFactor(
            0,
            0,
            0,
            normalAt(tilt, naz),
            sunAt(el, saz),
            {
              amplitude: 0,
              sunWeight,
            }
          );
          expect(f).toBeLessThanOrEqual(GROUND_PAINT.sunMaxGain);
          expect(f).toBeGreaterThanOrEqual(0);
          // At or below the horizon the term is exactly off.
          expect(el <= 0 ? f : 1).toBe(1);
        }
      )
    );
    // Toward the horizon the term goes to 1, continuously.
    const facing = normalAt(40, 0);
    const near = (el: number) =>
      Math.abs(
        groundPaintFactor(0, 0, 0, facing, sunAt(el, 0), {
          amplitude: 0,
          sunWeight: 1,
        }) - 1
      );
    expect(near(0.05)).toBeLessThan(0.01);
    expect(near(0.05)).toBeLessThan(near(2));
    expect(near(2)).toBeLessThan(near(8));
  });
});
