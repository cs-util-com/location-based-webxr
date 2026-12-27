/**
 * WHY THESE TESTS MATTER. Every distance in metres that is worked out from
 * degrees rests on these two factors, and a wrong one shifts everything by the
 * same small share, which no picture shows. So they are held against published
 * lengths of a degree on WGS84, and against an integration of the ellipsoid
 * that shares no formula with the code.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { metresPerDegreeAt } from "./metres-per-degree.js";

const DEG = Math.PI / 180;
/** WGS84's two axes, metres. */
const A = 6_378_137;
const B = 6_356_752.314245;

/** A place on the ellipse through the poles: distance from the axis, height. */
function onMeridian(latDeg: number): { r: number; z: number } {
  // By the reduced latitude, which the code under test does not use.
  const reduced = Math.atan2(
    B * Math.sin(latDeg * DEG),
    A * Math.cos(latDeg * DEG),
  );
  return { r: A * Math.cos(reduced), z: B * Math.sin(reduced) };
}

describe("metresPerDegreeAt", () => {
  it("gives the published lengths of a degree at 0 and 45 degrees", () => {
    const equator = metresPerDegreeAt(0);
    expect(Math.abs(equator.north - 110_574.3)).toBeLessThan(0.1);
    expect(Math.abs(equator.east - 111_319.5)).toBeLessThan(0.1);
    const middle = metresPerDegreeAt(45);
    expect(Math.abs(middle.north - 111_131.8)).toBeLessThan(0.1);
    expect(Math.abs(middle.east - 78_846.8)).toBeLessThan(0.1);
  });

  it("does not depend on the sign of the latitude", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 90, noNaN: true }), (lat) => {
        expect(metresPerDegreeAt(-lat)).toEqual(metresPerDegreeAt(lat));
      }),
    );
  });

  it("gives about 0 east at the poles, so a caller that divides by it clamps", () => {
    for (const pole of [90, -90]) {
      expect(Math.abs(metresPerDegreeAt(pole).east)).toBeLessThan(1e-9);
      expect(metresPerDegreeAt(pole).north).toBeGreaterThan(111_600);
    }
  });

  it("agrees with the ellipsoid measured directly, at any latitude", () => {
    // Two points a small step apart on the meridian, and the circle of the
    // parallel, both from the axes alone.
    const step = 1e-3;
    fc.assert(
      fc.property(fc.double({ min: -89, max: 89, noNaN: true }), (lat) => {
        const a = onMeridian(lat - step / 2);
        const b = onMeridian(lat + step / 2);
        const measured = Math.hypot(b.r - a.r, b.z - a.z) / step;
        const { north, east } = metresPerDegreeAt(lat);
        expect(Math.abs(north - measured)).toBeLessThan(0.01);
        expect(Math.abs(east - onMeridian(lat).r * DEG)).toBeLessThan(0.01);
      }),
    );
  });

  it("gives NaN for a latitude that is NaN, never a plausible number", () => {
    const { north, east } = metresPerDegreeAt(Number.NaN);
    expect(north).toBeNaN();
    expect(east).toBeNaN();
  });
});
