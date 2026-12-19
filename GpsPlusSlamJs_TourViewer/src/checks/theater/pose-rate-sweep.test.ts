import { describe, expect, it } from "vitest";
import {
  HEAD_MOTIONS,
  sampleHeadMotion,
} from "../../theater/synthetic-head-motion";
import {
  errorAtRate,
  interpolatePose,
  neededRateForAll,
  neededRateHz,
  POSE_BOUNDS,
  SWEPT_RATES_HZ,
  worstError,
} from "./pose-rate-sweep";

describe("interpolatePose", () => {
  const track = sampleHeadMotion("look", { rateHz: 10, durationS: 1 });

  // Why this test matters: an exact sample must come back untouched, or the
  // sweep would report an error at a rate that has none.
  it("returns a recorded sample as it is", () => {
    expect(interpolatePose(track, track.times[3]!)).toEqual(track.poses[3]);
  });

  // Why this test matters: guessing beyond the ends would count as error.
  it("has no pose outside the track", () => {
    expect(interpolatePose(track, -0.01)).toBeNull();
    expect(interpolatePose(track, 1.01)).toBeNull();
  });
});

describe("the pose rate a recording needs", () => {
  // Why this test matters: this table IS the result the phone's measured
  // rate is judged by. A change to a motion or to the playback shows here.
  it("per motion, within 0.5 cm and 1 deg, 1 cm and 2 deg, 2 cm and 4 deg", () => {
    const table = Object.fromEntries(
      HEAD_MOTIONS.map((motion) => [
        motion,
        POSE_BOUNDS.map((bound) => neededRateHz(motion, bound)),
      ]),
    );
    expect(table).toEqual({
      walk: [15, 15, 15],
      look: [15, 15, 15],
      nods: [60, 25, 20],
      lean: [15, 15, 15],
      hop: [30, 20, 15],
    });
    expect(POSE_BOUNDS.map((b) => neededRateForAll(b))).toEqual([60, 25, 20]);
  });

  // Why this test matters: one amplitude and one landing time would be a
  // guess. The answer for the middle bound stays between 20 and 30 a second
  // for every landing a hand can brake; only a stop within one instant
  // (0 ms) asks for more.
  it.each([
    { nodAmplitudeDeg: 10, landingMs: 0, needed: [null, 60, 20] },
    { nodAmplitudeDeg: 10, landingMs: 40, needed: [30, 20, 15] },
    { nodAmplitudeDeg: 10, landingMs: 80, needed: [30, 20, 15] },
    { nodAmplitudeDeg: 15, landingMs: 40, needed: [60, 25, 20] },
    { nodAmplitudeDeg: 15, landingMs: 80, needed: [60, 25, 20] },
    { nodAmplitudeDeg: 20, landingMs: 40, needed: [60, 30, 20] },
    { nodAmplitudeDeg: 20, landingMs: 80, needed: [60, 30, 20] },
  ])(
    "nods of $nodAmplitudeDeg deg, landings of $landingMs ms: $needed",
    ({ needed, ...params }) => {
      expect(POSE_BOUNDS.map((b) => neededRateForAll(b, params))).toEqual(
        needed,
      );
    },
  );

  // Why this test matters: a rate picked as "the lowest that fits" is only
  // meaningful if a higher rate never does worse.
  it.each(HEAD_MOTIONS)("a higher rate never plays %s back worse", (motion) => {
    const errors = SWEPT_RATES_HZ.map((rate) => errorAtRate(motion, rate));
    for (let i = 1; i < errors.length; i++) {
      expect(errors[i]!.cm).toBeLessThanOrEqual(errors[i - 1]!.cm + 1e-6);
      expect(errors[i]!.deg).toBeLessThanOrEqual(errors[i - 1]!.deg + 1e-4);
    }
  });

  it("a track compared with itself has no error", () => {
    // Why this test matters: it is the zero of the scale.
    const track = sampleHeadMotion("nods", { rateHz: 120, durationS: 2 });
    expect(worstError(track, track).cm).toBe(0);
    expect(worstError(track, track).deg).toBeLessThan(1e-4);
  });
});
