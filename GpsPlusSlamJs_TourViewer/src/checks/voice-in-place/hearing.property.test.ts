import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hearingOf, OPEN_HZ, SOUND_SETTINGS } from "./hearing";

const settings = fc.constantFrom(...Object.values(SOUND_SETTINGS));
const spots = fc.record({
  distanceM: fc.double({ min: 0, max: 50, noNaN: true }),
  offVoiceDeg: fc.double({ min: 0, max: 180, noNaN: true }),
  turnedDeg: fc.double({ min: 0, max: 180, noNaN: true }),
});
/** Rounding of the last digit is no step upwards. */
const HAIR = 1 + 1e-9;

describe("hearingOf", () => {
  // Why this test matters: a value the sound nodes refuse throws inside the
  // drawing loop, and the picture stops.
  it("gives numbers the sound nodes take, everywhere", () => {
    fc.assert(
      fc.property(settings, spots, (setting, spot) => {
        const { gain, cutoffHz } = hearingOf(setting, spot);
        expect(gain).toBeGreaterThan(0);
        expect(gain).toBeLessThanOrEqual(1);
        expect(cutoffHz).toBeGreaterThan(500);
        expect(cutoffHz).toBeLessThanOrEqual(OPEN_HZ);
      }),
    );
  });

  // Why this test matters: a person finds the voice by walking and turning
  // towards what gets louder and brighter. One stretch where it goes the
  // other way sends them away from it.
  it.each(["distanceM", "offVoiceDeg", "turnedDeg"] as const)(
    "never gets louder or brighter with more %s",
    (key) => {
      fc.assert(
        fc.property(settings, spots, spots, (setting, spot, other) => {
          const [less, more] = [spot[key], other[key]].sort((x, y) => x - y);
          const near = hearingOf(setting, { ...spot, [key]: less! });
          const far = hearingOf(setting, { ...spot, [key]: more! });
          expect(far.gain).toBeLessThanOrEqual(near.gain * HAIR);
          expect(far.cutoffHz).toBeLessThanOrEqual(near.cutoffHz * HAIR);
        }),
      );
    },
  );
});
