/**
 * Why: these numbers go straight into uniforms. One NaN turns a whole city
 * black on that day at that place, and nobody would see it in a test place.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { frostAt, seasonAt, snowLineM } from "./season-rules.js";

const when = fc.record({
  instantMs: fc.integer({ min: 0, max: Date.UTC(2100, 0, 1) }),
  lat: fc.double({ min: -90, max: 90, noNaN: true }),
  lng: fc.double({ min: -180, max: 180, noNaN: true }),
  heightM: fc.double({ min: -430, max: 8848, noNaN: true }),
});
const isShare = (v: number) => v >= 0 && v <= 1;

describe("season rules", () => {
  it("give finite shares everywhere, always", () => {
    fc.assert(
      fc.property(when, (w) => {
        const { foot, top } = seasonAt(w);
        for (const leaves of [foot, top]) {
          for (const v of Object.values(leaves)) expect(isShare(v)).toBe(true);
        }
        expect(Number.isFinite(snowLineM(w))).toBe(true);
        expect(snowLineM(w)).toBeGreaterThanOrEqual(500);
        expect(
          isShare(frostAt({ ...w, sunElevationRad: 0.01, rising: true })),
        ).toBe(true);
      }),
    );
  });

  it("change little from one day to the next", () => {
    // Why: the time control runs through the days; a jump would be a flash.
    fc.assert(
      fc.property(when, (w) => {
        const next = { ...w, instantMs: w.instantMs + 86_400_000 };
        const a = seasonAt(w).foot;
        const b = seasonAt(next).foot;
        for (const key of ["autumn", "winter", "blossom", "fresh"] as const) {
          expect(Math.abs(a[key] - b[key])).toBeLessThan(0.2);
        }
        expect(Math.abs(snowLineM(w) - snowLineM(next))).toBeLessThan(60);
      }),
    );
  });
});
