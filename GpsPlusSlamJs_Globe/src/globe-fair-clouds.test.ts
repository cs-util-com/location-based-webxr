import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import { FAIR_CLOUD_LNGS, fairCloudOffsetRad } from "./globe-fair-clouds.js";
import { cloudLonOffsetRad } from "./globe-surface-material.js";

const DEG = Math.PI / 180;
const HOUR_MS = 3_600_000;
const LAKE = { lat: 47, lng: 8.4 };

/** The map's longitude seen over `lng` at an offset, degrees in [-180, 180). */
const seenLng = (lng: number, offsetRad: number) =>
  ((((lng - offsetRad / DEG + 180) % 360) + 360) % 360) - 180;

describe("fairCloudOffsetRad", () => {
  // Why this test matters: with the clock's own seed a link pinned to 12:30
  // had a cloudless sky and the same link at 13:00 a cloudy one.
  it("keeps one sky over a place through its local day", () => {
    const at = (hour: number) =>
      fairCloudOffsetRad(LAKE, Date.UTC(2026, 5, 21, hour));
    expect([8, 10, 13, 16.5, 20].map(at)).toEqual(Array(5).fill(at(12)));
    const seed = (h: number) =>
      cloudLonOffsetRad(Date.UTC(2026, 5, 21, h), 0.375);
    expect(seed(12.5)).not.toBeCloseTo(seed(13), 1);
  });

  // Why this test matters: the day must turn over at the place's night, not
  // at midnight UTC, which is noon in the Pacific.
  it("changes the day at the place's own midnight", () => {
    const pacific = { lat: -36.8, lng: 174.8 };
    const noon = Date.UTC(2026, 5, 21, 0, 21);
    const at = (h: number) => fairCloudOffsetRad(pacific, noon + h * HOUR_MS);
    expect(at(-11)).toBe(at(11));
    expect(at(13)).not.toBe(at(11));
  });

  // Why this test matters: an offset that misses the table's longitudes is a
  // random sky again, whatever the place.
  it("shows one of the row's fair longitudes over every place", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -90, max: 90, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        fc.integer({ min: 0, max: 4e12 }),
        (lat, lng, ms) => {
          const offset = fairCloudOffsetRad({ lat, lng }, ms);
          expect(offset).toBeGreaterThanOrEqual(0);
          expect(offset).toBeLessThan(2 * Math.PI);
          const row = FAIR_CLOUD_LNGS[Math.min(35, Math.floor((lat + 90) / 5))];
          const seen = seenLng(lng, offset);
          const miss = Math.min(
            ...row!.map((l) => Math.abs(((l - seen + 540) % 360) - 180)),
          );
          expect(miss).toBeLessThan(1e-6);
        },
      ),
    );
  });

  // Why this test matters: a NaN offset would reach the shader and take the
  // whole cloud layer off the screen without an error.
  it("refuses a place or an instant that is not finite", () => {
    expect(() => fairCloudOffsetRad({ lat: NaN, lng: 0 }, 0)).toThrow(
      RangeError,
    );
    expect(() => fairCloudOffsetRad(LAKE, Infinity)).toThrow(RangeError);
  });
});
