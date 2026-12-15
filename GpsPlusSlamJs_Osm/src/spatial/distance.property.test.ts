import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { distanceMetres } from "./distance.js";

const point = fc.record({
  lat: fc.double({ min: -90, max: 90, noNaN: true }),
  lng: fc.double({ min: -180, max: 180, noNaN: true }),
});

/** Half the Earth's circumference, with room for the radius h3-js uses. */
const HALF_CIRCUMFERENCE_M = Math.PI * 6_371_100;

describe("distanceMetres properties", () => {
  it("is zero from a point to itself", () => {
    // Why this test matters: a tile centred on the target must rank first,
    // and a label at the user's own position must read zero.
    fc.assert(
      fc.property(point, (p) => {
        expect(distanceMetres(p, p)).toBeCloseTo(0, 6);
      }),
    );
  });

  it("is symmetric", () => {
    // Why this test matters: the forest layer measures target to tile and
    // the label user to event; swapping the order must not change a rank.
    fc.assert(
      fc.property(point, point, (a, b) => {
        expect(distanceMetres(a, b)).toBeCloseTo(distanceMetres(b, a), 6);
      }),
    );
  });

  it("is finite, never negative and never past half the circumference", () => {
    // Why this test matters: a NaN or negative distance sorts nowhere as a
    // tile priority and prints as text in a label.
    fc.assert(
      fc.property(point, point, (a, b) => {
        const d = distanceMetres(a, b);
        expect(Number.isFinite(d)).toBe(true);
        expect(d).toBeGreaterThanOrEqual(0);
        expect(d).toBeLessThanOrEqual(HALF_CIRCUMFERENCE_M);
      }),
    );
  });

  it("is half the circumference, and finite, between exact antipodes", () => {
    // Why this test matters: at an exact antipode rounding can push the
    // haversine term past 1, where an unclamped square root or `asin` gives
    // NaN. Random pairs never land there, so the antipode is built.
    fc.assert(
      fc.property(point, (p) => {
        const antipode = {
          lat: -p.lat,
          lng: p.lng > 0 ? p.lng - 180 : p.lng + 180,
        };
        const d = distanceMetres(p, antipode);
        expect(Number.isFinite(d)).toBe(true);
        expect(d).toBeLessThanOrEqual(HALF_CIRCUMFERENCE_M);
        expect(d).toBeGreaterThan(HALF_CIRCUMFERENCE_M * 0.9999);
      }),
      { numRuns: 2000 },
    );
  });
});
