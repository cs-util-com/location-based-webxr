import { describe, expect, it } from "vitest";

import { distanceMetres } from "./distance.js";

const START = { lat: 50.9375, lng: 6.9603 };

describe("distanceMetres", () => {
  it("matches a known great-circle distance", () => {
    // Why this test matters: the number is shown to a person and ranks
    // forest tiles; a degrees-based approximation would be out by
    // kilometres over a few tens of kilometres.
    const north = { lat: 51.2277, lng: 6.7735 };
    expect(distanceMetres(START, north)).toBeGreaterThan(33_000);
    expect(distanceMetres(START, north)).toBeLessThan(36_000);
  });

  it("is zero for the same point, and symmetric", () => {
    expect(distanceMetres(START, START)).toBeCloseTo(0, 6);
    const other = { lat: 51, lng: 7 };
    expect(distanceMetres(START, other)).toBeCloseTo(
      distanceMetres(other, START),
      6,
    );
  });

  it("shrinks longitude with latitude", () => {
    // One degree of longitude at 51 degrees is about 0.63 of one at the
    // equator. A formula missing the cos(lat) term reports them equal.
    const atEquator = distanceMetres({ lat: 0, lng: 0 }, { lat: 0, lng: 1 });
    const atNorth = distanceMetres({ lat: 51, lng: 0 }, { lat: 51, lng: 1 });
    expect(atNorth).toBeLessThan(atEquator * 0.7);
  });

  it("stays finite for antipodal points", () => {
    // Why this test matters: rounding can push the haversine term past 1,
    // and `asin` of that is NaN; the clamp keeps half the circumference.
    const d = distanceMetres({ lat: 0, lng: 0 }, { lat: 0, lng: 180 });
    expect(d).toBeCloseTo(Math.PI * 6_371_000, 0);
  });
});
