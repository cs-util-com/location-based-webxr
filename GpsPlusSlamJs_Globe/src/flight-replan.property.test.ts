/**
 * Why this test matters: a replan can come at any moment of any flight,
 * so the examples in flight-replan.test.ts are backed by properties
 * over random flights, replan times, new places nearby and new
 * landings:
 * - the replanned camera starts exactly where the camera was;
 * - its velocity has no jump across the replan (central differences);
 * - it lands exactly at the new place and altitude;
 * - it never goes below the lowest of the start and the two landings.
 * A replanned flight is replanned again (a fix, then its landing; a landing
 * raised twice), so the velocity and floor checks also run over chains of
 * replans (a join's floor carries the one of the join before it on).
 */

import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import { WGS84_ELLIPSOID } from "3d-tiles-renderer";

import { orbitPose } from "./globe-camera.js";
import { obliqueCamera } from "./oblique-camera.js";
import * as flightPath from "./flight-path.js";
import { unitShare } from "./test-utils/arbitraries.js";
import {
  FLIGHT_REPLAN,
  flightCameraAt,
  flightFrameAt,
  retargetFlight,
  startFlight,
  type Flight,
} from "./flight-replan.js";

const replan = fc.record({
  from: fc.record({
    lat: fc.double({ min: -70, max: 70, noNaN: true }),
    lng: fc.double({ min: -180, max: 180, noNaN: true }),
  }),
  to: fc.record({
    lat: fc.double({ min: -70, max: 70, noNaN: true }),
    lng: fc.double({ min: -180, max: 180, noNaN: true }),
  }),
  startKm: fc.double({ min: 3_000, max: 40_000, noNaN: true }),
  landingM: fc.double({ min: 1_000, max: 20_000, noNaN: true }),
  newLandingM: fc.double({ min: 1_000, max: 20_000, noNaN: true }),
  /** The new place, this many degrees from the old target (0: a new landing only). */
  shiftDeg: fc.oneof(
    fc.constant(0),
    fc.double({ min: 0.01, max: 2, noNaN: true }),
  ),
  /**
   * When, as a share of the first flight: the whole of it, its ramp and
   * its settle included (5-95 % missed both).
   */
  // Even over the flight, both ends included (`unitShare`): a plain
  // double almost never drew a replan mid-flight.
  share: unitShare(fc),
});

type Replan = typeof replan extends fc.Arbitrary<infer T> ? T : never;

/** The first flight's duration, ms (the press's default). */
const FIRST_DURATION_MS = 15_000;

/**
 * The velocity properties' tolerance: a jump of at most this share of the
 * camera's speed (plus the positions' resolution over the step).
 */
const JUMP_SHARE = 0.05;

/**
 * The speed below which the camera counts as resting, m/ms (1 cm/s). A
 * replan between two landings a tenth of a millimetre apart moves it by
 * less than a millimetre in all, and gathering that speed over the step
 * read as a jump of 2e-7 m/ms.
 */
const RESTING_M_PER_MS = 1e-5;

/**
 * The float64 resolution of a velocity jump over a step `h`, m/ms: four
 * positions, each good to about two units of rounding at its radius.
 */
function velocityResolution(radiusM: number, h: number): number {
  return (8 * radiusM * Number.EPSILON) / h;
}

/**
 * The most the camera may move at the moment of a replan, m. A replan
 * rebuilds the position and may round it by some units at the camera's
 * radius: under 20 nm over 160,000 random chains.
 */
const POSITION_GAP_M = 1e-7;

/**
 * The velocities on both sides of the replan at `atMs`, one-sided over `h`:
 * before it wholly on `old`, after it wholly on `next`. A difference from
 * one flight to the other read the rounding between them, which adds up
 * over replans at one moment, as a jump: 7.8 nm are 0.0078 m/ms over a
 * step of 1e-6 ms. `POSITION_GAP_M` bounds that gap by itself.
 */
function velocitiesAcross(old: Flight, next: Flight, atMs: number, h: number) {
  const moved = (flight: Flight, fromMs: number, toMs: number) =>
    flightCameraAt(flight, toMs)
      .position.sub(flightCameraAt(flight, fromMs).position)
      .divideScalar(h);
  return {
    before: moved(old, atMs - h, atMs),
    after: moved(next, atMs, atMs + h),
  };
}

/** How far the camera moves at the moment `next` replaces `prev`, m. */
function positionGapM(prev: Flight, next: Flight, atMs: number): number {
  return flightCameraAt(next, atMs).position.distanceTo(
    flightCameraAt(prev, atMs).position,
  );
}

/**
 * The steps below the measuring step a chain's velocity is also measured
 * over, ms: a jump within a sub-millisecond ramp, or a velocity matched as
 * a mean over 1 ms, shows only over steps this small (a replan 0.1 ms
 * before a ramp's end: 6.8 % over 2 us, 0.7 % over the measuring step).
 */
const FINER_STEPS_MS = [0.05, 0.01, 0.002];

/**
 * The first flight's durations a chain is drawn over, ms: a short press, the
 * default and a long one (a slower first cruise, so a replan ramps up from
 * further below its cruise).
 */
const CHAIN_FIRST_DURATIONS_MS = [4_000, FIRST_DURATION_MS, 40_000];

function setUp(r: Replan, durationMs = FIRST_DURATION_MS) {
  const pose = orbitPose(WGS84_ELLIPSOID, r.from);
  const cam = obliqueCamera(WGS84_ELLIPSOID, pose, r.startKm * 1_000, 90);
  const first = startFlight(
    WGS84_ELLIPSOID,
    { pose, distanceM: cam.position.length(), quaternion: cam.quaternion },
    orbitPose(WGS84_ELLIPSOID, r.to),
    { landingM: r.landingM, durationMs },
    0,
  );
  const atMs = r.share * first.endsAtMs;
  const place = { lat: r.to.lat + r.shiftDeg, lng: r.to.lng };
  const second = retargetFlight(
    first,
    atMs,
    orbitPose(WGS84_ELLIPSOID, place),
    {
      landingM: r.newLandingM,
    },
  );
  return { first, second, atMs, place };
}

/** A later replan of a chain: when, where to and at which landing. */
const later = fc.record({
  shiftDeg: fc.oneof(
    fc.constant(0),
    fc.double({ min: 0.01, max: 2, noNaN: true }),
  ),
  newLandingM: fc.double({ min: 1_000, max: 20_000, noNaN: true }),
  /**
   * When, as a share of a window of the previous flight: the whole of it,
   * or its join or its ramp (both short: an even draw over a flight of up
   * to 60 s rarely lands in either), their starts (the same moment as the
   * previous replan) and ends included.
   */
  within: fc.constantFrom("flight", "join", "ramp"),
  share: unitShare(fc),
});

/**
 * A first replan (`replan`) of a first flight of one of
 * `CHAIN_FIRST_DURATIONS_MS`, then one or two more of the replanned flight.
 */
const chain = fc.record({
  first: replan,
  firstDurationMs: fc.constantFrom(...CHAIN_FIRST_DURATIONS_MS),
  later: fc.array(later, { minLength: 1, maxLength: 2 }),
});

type Chain = typeof chain extends fc.Arbitrary<infer T> ? T : never;

/**
 * Chains every run checks, besides the drawn ones. The first two read as
 * jumps before the step took the time left from the flight it reads (two
 * replans at the moment a first flight lands, its last instant braking
 * hard): 3.4 times the bound over 0.25 ms, each (seeds 516 and 520).
 * The third replans at a first flight's very start (share 0), then a
 * fraction of a millisecond later: the camera gathers its speed from that
 * start, and the step stays small against the time since. The fourth
 * is the first two a hair off that moment (a replan 4 us before the
 * landing, the next 1e-6 into its ramp): the step stays within the second
 * flight's start, so it never reaches the first flight's last instant.
 */
const CHAIN_EXAMPLES: [Chain][] = [
  [
    {
      first: {
        from: { lat: 0, lng: 0 },
        to: { lat: 0, lng: 0 },
        startKm: 3_000,
        landingM: 1_000,
        newLandingM: 1_000,
        shiftDeg: 0,
        share: 1,
      },
      firstDurationMs: 4_000,
      later: [{ shiftDeg: 0, newLandingM: 1_000, within: "flight", share: 0 }],
    },
  ],
  [
    {
      first: {
        from: { lat: 0.009053825808519067, lng: 0 },
        to: { lat: 0, lng: 0 },
        startKm: 3_000,
        landingM: 1_000,
        newLandingM: 1_829.948892486934,
        shiftDeg: 0,
        share: 1,
      },
      firstDurationMs: 4_000,
      later: [
        {
          shiftDeg: 0.06984719986170017,
          newLandingM: 1_000,
          within: "flight",
          share: 0.999983,
        },
        {
          shiftDeg: 0.01,
          newLandingM: 5_327.369432728272,
          within: "flight",
          share: 0,
        },
      ],
    },
  ],
  [
    {
      first: {
        from: { lat: 10, lng: 20 },
        to: { lat: 11, lng: 21 },
        startKm: 20_000,
        landingM: 2_000,
        newLandingM: 3_000,
        shiftDeg: 0.5,
        share: 0,
      },
      firstDurationMs: FIRST_DURATION_MS,
      later: [
        { shiftDeg: 0.2, newLandingM: 2_500, within: "ramp", share: 1e-4 },
      ],
    },
  ],
  [
    {
      first: {
        from: { lat: 0, lng: 0 },
        to: { lat: 0, lng: 0 },
        startKm: 3_000,
        landingM: 1_000,
        newLandingM: 1_000,
        shiftDeg: 0,
        share: 0.999999,
      },
      firstDurationMs: 4_000,
      later: [{ shiftDeg: 0, newLandingM: 1_000, within: "ramp", share: 1e-6 }],
    },
  ],
  // Replans at the landing itself, where the step is 1e-6 ms: read from one
  // flight to the other, the rounding of each rebuilt position was a jump.
  [
    {
      first: {
        from: { lat: 0, lng: 0 },
        to: { lat: 26.065986829784382, lng: 0 },
        startKm: 3_000,
        landingM: 19880.21370881377,
        newLandingM: 19844.802204678723,
        shiftDeg: 0,
        share: 1,
      },
      firstDurationMs: 4_000,
      later: [
        { shiftDeg: 0.01, newLandingM: 1_000, within: "flight", share: 0 },
      ],
    },
  ],
  [
    {
      first: {
        from: { lat: 0, lng: 0 },
        to: { lat: -34.274343024559606, lng: 0 },
        startKm: 3_000,
        landingM: 3061.0884079472166,
        newLandingM: 1_000,
        shiftDeg: 0,
        share: 1,
      },
      firstDurationMs: 4_000,
      later: [
        { shiftDeg: 0, newLandingM: 1_000, within: "flight", share: 0 },
        {
          shiftDeg: 0.01,
          newLandingM: 1109.1983375208658,
          within: "flight",
          share: 0,
        },
      ],
    },
  ],
  [
    {
      first: {
        from: { lat: 69.99999986, lng: 79.45235856 },
        to: { lat: 51.549600479999995, lng: -91.35346752 },
        startKm: 3000.000666,
        landingM: 17918.263328,
        newLandingM: 6910.343927,
        shiftDeg: 0,
        share: 1,
      },
      firstDurationMs: 15_000,
      later: [
        {
          shiftDeg: 0,
          newLandingM: 3697.054788,
          within: "flight",
          share: 0,
        },
        {
          shiftDeg: 0,
          newLandingM: 9522.130933,
          within: "flight",
          share: 0,
        },
      ],
    },
  ],
  // A short interval inside a join can also contain a large speed change.
  [
    {
      first: {
        from: { lat: -23.014665800000003, lng: -52.628151599999995 },
        to: { lat: 20.584035220000004, lng: -66.77838072 },
        startKm: 14052.65776,
        landingM: 17501.808864,
        newLandingM: 3701.613762,
        shiftDeg: 0,
        share: 1,
      },
      firstDurationMs: 4_000,
      later: [
        {
          shiftDeg: 0,
          newLandingM: 5763.741655,
          within: "flight",
          share: 0.590578,
        },
        {
          shiftDeg: 0.0907968486472174,
          newLandingM: 16316.294725,
          within: "join",
          share: 0.114943,
        },
      ],
    },
  ],
  // A step spanning the whole interval since a replan averages its acceleration.
  [
    {
      first: {
        from: { lat: -70, lng: 0 },
        to: { lat: 0, lng: 0 },
        startKm: 3_000,
        landingM: 2064.741216972387,
        newLandingM: 1_000,
        shiftDeg: 0,
        share: 0.999994,
      },
      firstDurationMs: FIRST_DURATION_MS,
      later: [
        {
          shiftDeg: 0,
          newLandingM: 1886.416317631836,
          within: "ramp",
          share: 0.000015,
        },
      ],
    },
  ],
  // All but the same landing three times (`RESTING_M_PER_MS`).
  [
    {
      first: {
        from: { lat: -69.9999979, lng: -179.99999964 },
        to: { lat: 22.229802000000007, lng: -71.23077972 },
        startKm: 14623.971356,
        landingM: 1000.000304,
        newLandingM: 1000.00019,
        shiftDeg: 0,
        share: 1,
      },
      firstDurationMs: 15_000,
      later: [
        {
          shiftDeg: 0,
          newLandingM: 1000.000247,
          within: "ramp",
          share: 0.444113,
        },
      ],
    },
  ],
];

/** The span of `flight` a later replan's `within` names, ms from its start. */
function windowMs(flight: Flight, within: "flight" | "join" | "ramp"): number {
  const span =
    within === "join"
      ? (flight.join?.spanMs ?? 0)
      : within === "ramp"
        ? (flight.path.cruise?.fromMs ?? 0)
        : 0;
  return span > 0 ? span : flight.endsAtMs - flight.startedAtMs;
}

/** The flight of a chain in force at `t` (a replanned flight keeps no history). */
function inForce(flights: Flight[], t: number): Flight {
  return (
    flights.filter((f) => f.startedAtMs <= t).at(-1) ?? (flights[0] as Flight)
  );
}

/**
 * The lowest the camera goes over a chain, m over the WGS84 surface (an
 * altitude is over its path's own surface, lifted by its ground): sampled
 * evenly, and densely after each replan, where a join acts.
 */
function lowestOfChain(flights: Flight[]): number {
  const endMs = (flights.at(-1) as Flight).endsAtMs;
  const times = [
    ...Array.from({ length: 601 }, (_, i) => (i * endMs) / 600),
    ...flights.flatMap((f) =>
      [0, 0.25, 1, 10, 100, 500, 1_000].map((d) => f.startedAtMs + d),
    ),
  ].filter((t) => t <= endMs);
  return Math.min(
    ...times.map((t) => {
      const f = inForce(flights, t);
      return flightFrameAt(f, t).altitudeM + f.path.groundM;
    }),
  );
}

/**
 * The last moment a chain's camera was at rest, ms: the start of its first
 * flight (a press starts from the hover) or of the last flight replanned
 * after its predecessor landed. A replan at the very start of a flight
 * from rest (share 0) also starts from rest, at that same moment, so it
 * needs no case of its own; a replan with a join can start from rest, so
 * the join says nothing about it.
 */
function restMs(flights: Flight[]): number {
  return Math.max(
    ...flights
      .filter(
        (f, i) =>
          i === 0 || f.startedAtMs >= (flights[i - 1] as Flight).endsAtMs,
      )
      .map((f) => f.startedAtMs),
  );
}

/**
 * The velocity jump across the replan `next` of a chain at `atMs`, as the
 * single replan's property measures it, over its step and each smaller one
 * of a sweep down to 2 microseconds (`velocitiesAcross`): before the
 * replan on the flight in force then (a replanned flight keeps no
 * history), after it on `next`. Each with its bound: `JUMP_SHARE` of the
 * speed, plus the positions' float64 resolution over the step.
 * The step is also small against the time since the camera was last at
 * rest (`restMs`), as against the time left: from rest the camera gathers
 * its speed from nothing (speed growing with the time since), so a step
 * reaching back to that moment read half the speed before the replan. A
 * replan 0.038 ms after the previous one, both from a landed camera, read
 * as a jump of 1290 % over the measuring step, 15 % over 0.01 ms and 1.8 %
 * over 2 us (a chain of seed 121). Measured from the previous flight's own
 * start instead, the bound shrank the step for every chain, also where
 * the camera was long under way, until the positions' resolution could
 * hide a real jump.
 */
function velocityJumps(
  flights: Flight[],
  next: Flight,
  atMs: number,
): { h: number; jump: number; bound: number }[] {
  // The flight the step reads before the replan: the last one begun
  // before it (a replan at the previous one's own moment reads the flight
  // before both). The step stays within that flight's own start, so it
  // never reads the flight before it: a step of 0.25 ms read the hard
  // braking of a landing flight's last instant (a first flight landing at
  // the very moment two replans began) as a jump. The time left is that
  // flight's alone; taken from a flight the step does not read, whose
  // clock had run out, it shrank the step to the floor, where the reading
  // is float64 noise.
  const earlier = flights.slice(0, -1);
  const read = earlier.filter((f) => f.startedAtMs < atMs).at(-1) ?? earlier[0];
  const reach = atMs - read.startedAtMs;
  const left = Math.max(read.endsAtMs - atMs, 1e-3);
  // As the time left, at least 1e-3 ms; at the very moment of rest the
  // step reads the flight before it.
  const since = atMs - restMs(earlier);
  const step = Math.min(
    // During braking the join can change speed appreciably even in 0.15 ms.
    read.path.cruise === null ? 0.05 : 0.25,
    (next.join?.spanMs ?? 250) / 1_000,
    left / 1_000,
    // Keep the average local even when the previous replan was just moments ago.
    reach > 0 ? reach / 10 : Infinity,
    since > 0 ? Math.max(since, 1e-3) / 1_000 : Infinity,
  );
  const p = flightCameraAt(next, atMs).position;
  const ahead = flightCameraAt(next, atMs + 501)
    .position.sub(flightCameraAt(next, atMs + 499).position)
    .divideScalar(2);
  return [step, ...FINER_STEPS_MS.filter((h) => h < step)].map((h) => {
    const { before, after } = velocitiesAcross(read, next, atMs, h);
    const scale = Math.max(
      before.length(),
      after.length(),
      ahead.length(),
      RESTING_M_PER_MS,
    );
    const resolution = velocityResolution(p.length(), h);
    return {
      h,
      jump: after.sub(before).length(),
      bound: JUMP_SHARE * scale + resolution,
    };
  });
}

describe("flight replan properties", () => {
  // Repeating a landing can leave both the path length and cruise speed zero.
  it("keeps a second replan at the same landing stationary for the minimum duration", () => {
    const { second, place } = setUp(
      {
        from: { lat: 0, lng: 0 },
        to: { lat: 62.16000000000003, lng: -67.68 },
        startKm: 3_000,
        landingM: 1_000,
        newLandingM: 1_000,
        shiftDeg: 0,
        share: 1,
      },
      4_000,
    );
    const atMs = second.endsAtMs;
    // Why this test matters: the path clamps any settle to zero here, so
    // only the planner's input shows whether the replan passed it on.
    const plan = vi.spyOn(flightPath, "planFlight");
    let third: Flight;
    try {
      third = retargetFlight(second, atMs, orbitPose(WGS84_ELLIPSOID, place), {
        landingM: 1_000,
      });
      expect(plan.mock.lastCall?.[3].settleLength).toBe(0);
    } finally {
      plan.mockRestore();
    }
    expect(third.endsAtMs - atMs).toBe(FLIGHT_REPLAN.minDurationMs);
    const start = flightCameraAt(second, atMs).position;
    for (const t of [atMs, (atMs + third.endsAtMs) / 2, third.endsAtMs]) {
      expect(flightCameraAt(third, t).position.distanceTo(start)).toBeLessThan(
        POSITION_GAP_M,
      );
    }
  });

  it("starts exactly where the camera was, with no jump in its velocity", () => {
    fc.assert(
      fc.property(replan, (r) => {
        const { first, second, atMs } = setUp(r);
        expect(positionGapM(first, second, atMs)).toBeLessThan(POSITION_GAP_M);
        // A replanned flight answers from its replan on: the velocity
        // before it is the first flight's.
        const v = (flight: typeof first, t: number) =>
          flightCameraAt(flight, t + 1)
            .position.sub(flightCameraAt(flight, t - 1).position)
            .divideScalar(2);
        // One-sided over a quarter millisecond, each on its own flight: a
        // difference straddling it measured the braking of a replan in the
        // final settle (5 % in 6 ms) as a jump.
        // Small against the join and the flight's time left too: in the
        // last milliseconds the braking is hard, and a step a tenth of
        // them measured it as a 5 % jump.
        const left = Math.max(first.endsAtMs - atMs, 1e-3);
        const h = Math.min(
          0.25,
          (second.join?.spanMs ?? 250) / 1_000,
          left / 1_000,
        );
        const p = flightCameraAt(first, atMs).position;
        const { before, after } = velocitiesAcross(first, second, atMs, h);
        // Against the speed half a second on as well: a replan at the press
        // itself meets a camera at rest, where both sides are near zero.
        const scale = Math.max(
          before.length(),
          after.length(),
          v(second, atMs + 500).length(),
          RESTING_M_PER_MS,
        );
        // Plus the positions' own resolution over the step: near the end the
        // camera is all but at rest, and a float64 position at the Earth's
        // radius resolves to about 1e-9 m, i.e. 1e-5 m/ms over a 1e-4 ms
        // step, which read as a 33 % jump of nothing.
        const resolution = velocityResolution(p.length(), h);
        expect(after.clone().sub(before).length()).toBeLessThan(
          JUMP_SHARE * scale + resolution,
        );
      }),
      {
        numRuns: 50,
        // At the landing itself, as the chains' examples.
        examples: [
          [
            {
              from: { lat: 0, lng: 0 },
              to: { lat: 0.308, lng: 0 },
              startKm: 3_000,
              landingM: 1_000,
              newLandingM: 1_000,
              shiftDeg: 0,
              share: 1,
            },
          ],
          [
            {
              from: { lat: -47.93504282, lng: -179.99999208 },
              to: { lat: -44.1864283, lng: -180 },
              startKm: 11329.716316,
              landingM: 19999.999525,
              newLandingM: 19999.999525,
              shiftDeg: 0,
              share: 1,
            },
          ],
        ],
      },
    );
  });

  it("lands exactly at the new place and altitude, never below the lowest of its start and landings", () => {
    fc.assert(
      fc.property(replan, (r) => {
        const { first, second, atMs, place } = setUp(r);
        const end = flightFrameAt(second, second.endsAtMs);
        expect(end.done).toBe(true);
        expect(end.altitudeM).toBe(r.newLandingM);
        expect(
          // The chord: angleTo's acos cannot tell under 1.5e-8 rad from 0.
          end.centre.distanceTo(orbitPose(WGS84_ELLIPSOID, place).direction),
        ).toBeLessThan(1e-9);
        const floor =
          Math.min(r.startKm * 1_000, r.landingM, r.newLandingM) * (1 - 1e-9);
        let lowest = Infinity;
        for (let t = 0; t <= second.endsAtMs; t += second.endsAtMs / 300) {
          const flight = t < atMs ? first : second;
          lowest = Math.min(lowest, flightFrameAt(flight, t).altitudeM);
        }
        expect(lowest).toBeGreaterThanOrEqual(floor);
      }),
      { numRuns: 50 },
    );
  });

  it("keeps the camera's velocity across chains of two or three replans, never below their starts and landings", () => {
    fc.assert(
      fc.property(chain, (c) => {
        const { first, second, atMs } = setUp(c.first, c.firstDurationMs);
        const flights: Flight[] = [first, second];
        const jumps = [velocityJumps(flights, second, atMs)];
        let place = {
          lat: c.first.to.lat + c.first.shiftDeg,
          lng: c.first.to.lng,
        };
        for (const l of c.later) {
          const prev = flights.at(-1) as Flight;
          const t = prev.startedAtMs + l.share * windowMs(prev, l.within);
          place = { lat: place.lat + l.shiftDeg, lng: place.lng };
          const next = retargetFlight(
            prev,
            t,
            orbitPose(WGS84_ELLIPSOID, place),
            { landingM: l.newLandingM },
          );
          expect(positionGapM(prev, next, t)).toBeLessThan(POSITION_GAP_M);
          flights.push(next);
          jumps.push(velocityJumps(flights, next, t));
        }
        for (const j of jumps.flat()) {
          expect(j.jump, `over ${j.h} ms`).toBeLessThan(j.bound);
        }
        // As the single replan: never below the first flight's start or
        // any landing of the chain, now that a join's floor carries the
        // one of the join before it on. A replanned flight's own start is
        // the camera where it already was, so it is no bound of its own.
        const floor =
          Math.min(
            flightPath.flightAt(first.path, 0).altitudeM + first.path.groundM,
            ...flights.map((f) => f.path.landingM + f.path.groundM),
          ) *
          (1 - 1e-9);
        expect(lowestOfChain(flights)).toBeGreaterThanOrEqual(floor);
      }),
      // The examples count as runs: 42 drawn chains besides them.
      { numRuns: 42 + CHAIN_EXAMPLES.length, examples: CHAIN_EXAMPLES },
    );
  });
});
