import { describe, expect, it } from "vitest";
import { greatCircleDistance } from "h3-js";

import { distanceMetres } from "./distance.js";

const START = { lat: 50.9375, lng: 6.9603 };

describe("distanceMetres", () => {
  it("is h3-js's great-circle distance, in metres", () => {
    // Why this test matters: it agrees with the library's other h3-js
    // distances; a second haversine with its own radius would drift from
    // them, so this one only adapts the arguments.
    const north = { lat: 51.2277, lng: 6.7735 };
    expect(distanceMetres(START, north)).toBe(
      greatCircleDistance([START.lat, START.lng], [north.lat, north.lng], "m"),
    );
  });

  it("matches a known great-circle distance", () => {
    // Why this test matters: the number is shown to a person and ranks
    // forest tiles; a degrees-based approximation would be out by
    // kilometres over a few tens of kilometres.
    const north = { lat: 51.2277, lng: 6.7735 };
    expect(distanceMetres(START, north)).toBeGreaterThan(33_000);
    expect(distanceMetres(START, north)).toBeLessThan(36_000);
  });

  it("shrinks longitude with latitude", () => {
    // Why this test matters: one degree of longitude at 51 degrees is about
    // 0.63 of one at the equator, and a formula missing the cos(lat) term
    // reports them equal, which ranks east-west tiles too far.
    const atEquator = distanceMetres({ lat: 0, lng: 0 }, { lat: 0, lng: 1 });
    const atNorth = distanceMetres({ lat: 51, lng: 0 }, { lat: 51, lng: 1 });
    expect(atNorth).toBeLessThan(atEquator * 0.7);
  });

  it("is half the circumference at an antipode where h3-js gives NaN", () => {
    // Why this test matters: at some exact antipodes h3-js's haversine term
    // rounds past 1 and its distance is NaN, which sorts nowhere as a tile
    // priority and prints as text in a label. This pair is one of them.
    const from = { lat: 74.70003653725459, lng: 177.24189506398466 };
    const to = { lat: -from.lat, lng: from.lng - 180 };
    expect(
      greatCircleDistance([from.lat, from.lng], [to.lat, to.lng], "m"),
    ).toBeNaN();
    const quarter = greatCircleDistance([0, 0], [0, 90], "m");
    expect(distanceMetres(from, to)).toBe(2 * quarter);
  });

  it("stays NaN for a NaN coordinate", () => {
    // Why this test matters: a broken position must show as broken; the
    // antipode fallback must not turn it into a plausible 20 000 km.
    const point = { lat: 10, lng: 20 };
    expect(distanceMetres({ lat: Number.NaN, lng: 0 }, point)).toBeNaN();
    expect(distanceMetres(point, { lat: 0, lng: Number.NaN })).toBeNaN();
  });
});
