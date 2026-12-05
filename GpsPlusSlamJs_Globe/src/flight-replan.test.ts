/**
 * Why this test matters: the flight's target and landing are often not
 * final at the press (continuous-flight plan 2026-10-07-0941, CF2): the
 * device's fix arrives after it, the landing altitude rises once the
 * target's height tile loads, and a link can name a new place. A replan
 * that jumped, or bent with a kink, is exactly the "odd transition" the
 * owner reported. So:
 * - a replan starts exactly at the camera's current frame, and its speed
 *   and direction change without a jump (finite differences across it);
 * - the "never stops" criterion still holds across a replan;
 * - the replanned flight lands exactly at the new target and altitude;
 * - replans can follow each other, even within a blend;
 * - the landing is raised until the camera's whole final approach clears
 *   the ground under it (cold review finding 11: the camera sits behind
 *   the target, over ground the target's own height does not describe).
 */

import { describe, expect, it } from "vitest";

import type * as THREE from "three";
import { WGS84_ELLIPSOID } from "3d-tiles-renderer";

import { orbitPose } from "./globe-camera.js";
import { obliqueCamera } from "./oblique-camera.js";
import { FLIGHT_PATH } from "./flight-path.js";
import {
  FLIGHT_REPLAN,
  clearedLandingM,
  flightCameraAt,
  flightFrameAt,
  retargetFlight,
  startFlight,
  type Flight,
} from "./flight-replan.js";
import {
  noLateSurge,
  noStall,
  noStopAndGo,
  speedSamples,
  windowBetween,
  type SpeedSample,
} from "./test-utils/flight-speed.js";

const KM = 1_000;
const R = FLIGHT_PATH.radiusM;
const BERN = { lat: 46.948, lng: 7.4474 };
const ZURICH = { lat: 47.3769, lng: 8.5417 };
const NEW_YORK = { lat: 40.7128, lng: -74.006 };
const ROME = { lat: 41.9028, lng: 12.4964 };

/**
 * The flight in force at `t` among a flight and its replans (a replanned
 * `Flight` answers from its replan on: it keeps no history).
 */
const pick =
  (...flights: Flight[]) =>
  (t: number): Flight =>
    flights.filter((f) => f.startedAtMs <= t).at(-1) ?? (flights[0] as Flight);

/** The camera of a flight and its replans as a sampled point. */
const cameraPoint =
  (...flights: Flight[]) =>
  (t: number) => {
    const c = flightCameraAt(pick(...flights)(t), t);
    return {
      altitudeM: c.altitudeM,
      direction: c.position.clone().normalize(),
    };
  };

function orbitStart(place: { lat: number; lng: number }, altitudeM: number) {
  const pose = orbitPose(WGS84_ELLIPSOID, place);
  const camera = obliqueCamera(WGS84_ELLIPSOID, pose, altitudeM, 90);
  return {
    pose,
    distanceM: camera.position.length(),
    quaternion: camera.quaternion,
  };
}

function flyFrom(
  place: { lat: number; lng: number },
  to: { lat: number; lng: number },
  landingM = 2 * KM,
) {
  return startFlight(
    WGS84_ELLIPSOID,
    orbitStart(place, 10_100 * KM),
    orbitPose(WGS84_ELLIPSOID, to),
    { landingM, durationMs: 15_000 },
    0,
  );
}

/** The camera's velocity (m/ms) by a central difference at `t`. */
function cameraVelocity(at: (t: number) => THREE.Vector3, t: number) {
  const h = 1;
  return at(t + h)
    .sub(at(t - h))
    .divideScalar(2 * h);
}

/**
 * The criterion across one replan of a New York-Bern flight, from the
 * first path's ramp to the replanned path's settle, at 10, 60 and 120 Hz
 * with all three tolerances; the failures, empty when it holds.
 */
function judgeReplan(c: {
  to: { lat: number; lng: number };
  atMs: number;
  landingM: number;
}): string[] {
  const first = flyFrom(NEW_YORK, BERN);
  const replanned = retargetFlight(
    first,
    c.atMs,
    orbitPose(WGS84_ELLIPSOID, c.to),
    {
      landingM: c.landingM,
    },
  );
  const fromMs = first.path.cruise?.fromMs ?? 0;
  const toMs = replanned.startedAtMs + (replanned.path.cruise?.toMs ?? 0);
  const tag = `${JSON.stringify(c.to)} landing ${c.landingM} at ${c.atMs} ms`;
  return [10, 60, 120].flatMap((hz) =>
    criterionAt(
      speedSamples(cameraPoint(first, replanned), replanned.endsAtMs, hz, R),
      fromMs,
      toMs,
      `${tag}, ${hz} Hz`,
    ),
  );
}

/** The criterion over one sampling's window; the failures, tagged. */
function criterionAt(
  samples: SpeedSample[],
  fromMs: number,
  toMs: number,
  tag: string,
): string[] {
  const w = windowBetween(samples, fromMs, toMs);
  const vs = w.map((x) => x.v);
  const bad: string[] = [];
  if (vs.length < 10) bad.push(`${tag}: ${vs.length} samples`);
  if (!noStall(vs, 0.5)) bad.push(`${tag}: (a)`);
  for (const tol of [0.1, 0.2, 0.3]) {
    if (!noStopAndGo(vs, tol)) bad.push(`${tag}: (b) ${tol}`);
  }
  if (!noLateSurge(w, 1.25)) bad.push(`${tag}: (c)`);
  return bad;
}

/**
 * A same-target replan of `flight` where it reaches `km`: the worst
 * distance, over the altitude, between the replanned flight and the original
 * at the same altitude (timing aside: the same curve or not).
 */
function sameCurveDeviation(flight: Flight, km: number): number {
  let atMs = 0;
  while (flightFrameAt(flight, atMs).altitudeM > km * KM) atMs += 1;
  const same = retargetFlight(flight, atMs, orbitPose(WGS84_ELLIPSOID, BERN), {
    landingM: 2 * KM,
  });
  const old: { h: number; dir: THREE.Vector3 }[] = [];
  for (let t = atMs; t <= flight.endsAtMs; t += 2) {
    const f = flightFrameAt(flight, t);
    old.push({ h: f.altitudeM, dir: f.camera.clone() });
  }
  let worst = 0;
  let j = 0;
  for (let t = atMs + 50; t < same.endsAtMs - 50; t += 10) {
    const f = flightFrameAt(same, t);
    while (j < old.length - 1 && (old[j + 1]?.h ?? 0) >= f.altitudeM) j++;
    const o = old[j];
    if (!o) continue;
    worst = Math.max(worst, (o.dir.angleTo(f.camera) * R) / f.altitudeM);
  }
  return worst;
}

describe("retargetFlight", () => {
  // WHY: a replan that starts anywhere but the camera snaps the view.
  it("starts exactly at the camera's current frame", () => {
    const flight = flyFrom(NEW_YORK, BERN);
    const atMs = 6_000;
    const before = flightCameraAt(flight, atMs);
    const replanned = retargetFlight(
      flight,
      atMs,
      orbitPose(WGS84_ELLIPSOID, ZURICH),
      { landingM: 2 * KM },
    );
    const after = flightCameraAt(replanned, atMs);
    expect(after.position.distanceTo(before.position)).toBeLessThan(1e-3);
    expect(after.quaternion.angleTo(before.quaternion)).toBeLessThan(1e-9);
  });

  // WHY: a kink is a jolt even without a jump: the camera's velocity is
  // continuous across the replan.
  it("changes the camera's velocity without a jump", () => {
    for (const atMs of [3_000, 6_000, 10_000]) {
      const flight = flyFrom(NEW_YORK, BERN);
      const replanned = retargetFlight(
        flight,
        atMs,
        orbitPose(WGS84_ELLIPSOID, ZURICH),
        { landingM: 2 * KM },
      );
      const pos = (t: number) =>
        flightCameraAt(pick(flight, replanned)(t), t).position;
      // At the replan, and where the join ends (CF2 review finding 3: at
      // the replan the two coincide, so any join shape is continuous there;
      // only its end can show a wrong one).
      for (const at of [atMs, atMs + FLIGHT_REPLAN.joinMs]) {
        const before = cameraVelocity(pos, at - 2);
        const after = cameraVelocity(pos, at + 2);
        const scale = Math.max(before.length(), 1e-9);
        expect(
          after.clone().sub(before).length() / scale,
          `at ${at} ms`,
        ).toBeLessThan(0.02);
      }
    }
  });

  // WHY: the owner's "never stops in between" must survive the replans
  // the design makes (DEC-CF-4b: the target is known before the camera
  // leaves about 2,000 km, so a NEW PLACE comes only up there; a NEW
  // LANDING, the target's height tile arriving, comes at any altitude).
  // Measured on the camera, from the first path's ramp to the replanned
  // path's settle, at 10, 60 and 120 Hz, all three tolerances. A new place
  // low down is the documented limit (the next test).
  it("keeps the criterion across the replans the design makes", () => {
    // A new place at three altitudes above the band (6,000, 4,000 and
    // 2,500 km), found on the flight itself rather than at fixed times, so
    // the scoping holds whatever the curve.
    const base = flyFrom(NEW_YORK, BERN);
    const reaching = (km: number) => {
      let t = 0;
      while (flightFrameAt(base, t).altitudeM > km * KM) t += 10;
      return t;
    };
    const places = [ZURICH, ROME].flatMap((to) =>
      [6_000, 4_000, 2_500].map((km) => ({
        to,
        atMs: reaching(km),
        landingM: 2 * KM,
      })),
    );
    const landings = [2_000, 5_000, 8_000, 11_000].flatMap((atMs) =>
      [3 * KM, 1.5 * KM].map((landingM) => ({ to: BERN, atMs, landingM })),
    );
    // The scoping, asserted: a new place only above the band.
    const lowest = Math.min(
      ...places.map(
        ({ atMs }) => flightFrameAt(flyFrom(NEW_YORK, BERN), atMs).altitudeM,
      ),
    );
    expect(lowest).toBeGreaterThan(2_000 * KM);
    const bad = [...places, ...landings].flatMap((c) => judgeReplan(c));
    expect(bad).toEqual([]);
  });

  // WHY (the documented limit, continuous-flight plan CF2): a new PLACE
  // low down (a new link mid-flight; the design's own fix comes above the
  // band) turns the course, or the descent into a climb (the van Wijk
  // arch). The join corrects the velocity, so a moderate turn dips but
  // never stalls (measured 2026-10-07: 0.79 from Zurich at 79 km, 0.81
  // from Rome at 609 km), while a full REVERSAL (Rome from 10 km: a fast
  // descent becomes a climb to 345 km) passes through a near-stop, 0.03 of
  // its speed for about 0.2 s, as any velocity blend must; only a turn at
  // a constant speed avoids it, the filed follow-up should such replans
  // become part of the design. Both land exactly.
  it("bends to a new place low down: moderate turns never stall, a reversal passes a near-stop, none climbs, all land exactly", () => {
    const cases = [
      { to: ZURICH, atMs: 8_000, reversal: false },
      { to: ROME, atMs: 5_000, reversal: false },
      { to: ROME, atMs: 11_000, reversal: true },
    ];
    for (const { to, atMs, reversal } of cases) {
      const first = flyFrom(NEW_YORK, BERN);
      const replanned = retargetFlight(
        first,
        atMs,
        orbitPose(WGS84_ELLIPSOID, to),
        { landingM: 2 * KM },
      );
      const tag = `${JSON.stringify(to)} at ${atMs} ms`;
      const w = windowBetween(
        speedSamples(cameraPoint(first, replanned), replanned.endsAtMs, 60, R),
        first.path.cruise?.fromMs ?? 0,
        replanned.startedAtMs + (replanned.path.cruise?.toMs ?? 0),
      ).map((x) => x.v);
      let top = 0;
      for (let t = atMs; t < replanned.endsAtMs; t += 50) {
        top = Math.max(top, flightFrameAt(replanned, t).altitudeM);
      }
      // No replan climbs: the travel curve pans at its altitude (round-2
      // R1; van Wijk's geodesic climbed for a reversal).
      const turnedAt = flightFrameAt(first, atMs).altitudeM;
      expect(top, tag).toBeLessThanOrEqual(turnedAt * (1 + 1e-6));
      expect(noStall(w, 0.5), tag).toBe(!reversal);
      const end = flightFrameAt(replanned, replanned.endsAtMs);
      const place = orbitPose(WGS84_ELLIPSOID, to).direction;
      expect(end.centre.distanceTo(place), tag).toBeLessThan(1e-9);
    }
  });

  // WHY (CF2 review finding 1): a replan to the SAME target and landing
  // must leave the flight as it was, at any moment: in the press's ramp a
  // replan copied the instant speed and the flight crawled to the 60 s cap;
  // in the final settle it cruised at the settle's speed and settled again
  // (and dipped up to 7.6 m below a 1 km landing, measured). Checked from
  // the ramp to the last half second.
  it("leaves the flight unchanged when nothing changes, at any moment", () => {
    const bad: string[] = [];
    // Every 350 ms across the flight, and its last moments (CF3 review
    // finding 3: a sparse list skipped the failing 8.8-11.6 s window).
    const moments = [
      ...Array.from({ length: 43 }, (_, i) => 100 + i * 350),
      14_900,
      14_990,
    ];
    for (const atMs of moments) {
      const first = flyFrom(NEW_YORK, BERN);
      const same = retargetFlight(
        first,
        atMs,
        orbitPose(WGS84_ELLIPSOID, BERN),
        { landingM: 2 * KM },
      );
      if (Math.abs(same.endsAtMs - first.endsAtMs) > 0.03 * 15_000) {
        bad.push(
          `at ${atMs} ms: ends at ${same.endsAtMs.toFixed(0)} ms, not ${first.endsAtMs}`,
        );
      }
      let worst = 0;
      for (let t = atMs; t <= first.endsAtMs; t += 25) {
        const a = flightCameraAt(first, t);
        const b = flightCameraAt(same, t);
        worst = Math.max(
          worst,
          a.position.distanceTo(b.position) / a.altitudeM,
        );
      }
      // Within 5 % of the altitude at every moment (timing, not place).
      if (worst > 0.05)
        bad.push(
          `at ${atMs} ms: apart up to ${(worst * 100).toFixed(1)} % of the altitude`,
        );
    }
    expect(bad).toEqual([]);
  });

  // WHY (R1 milestone review, finding 2): the travel curve's turn is
  // self-similar, so a replan that changes nothing flies on along the very
  // same curve: at every altitude over the same ground. Its band margin
  // broke that between the bend and 1.65 x it (0.8-2.5 % of the altitude
  // apart), which the timing test above, at 5 %, let through.
  it("flies on along the same curve when nothing changes, from any altitude", () => {
    const bad: string[] = [];
    const first = flyFrom(NEW_YORK, BERN);
    for (const km of [1_000, 170, 164, 150, 130, 101, 99, 50, 24, 22, 10]) {
      const worst = sameCurveDeviation(first, km);
      if (worst > 2e-3)
        bad.push(`from ${km} km: ${(worst * 100).toFixed(2)} %`);
    }
    // And from a start a few hundred km up (R1 re-review finding 2: a
    // replan's own turn left chose a lower end, and the flight went up to
    // 7,778 % of the altitude off its curve). Measured 0.11-0.26 %, and
    // 1.43 % for a replan at 8 km: inside the velocity join (up to 50 m at
    // 3.6 km, gone when it ends), a small velocity mismatch filed for a
    // look (the plan, §9).
    const low = startFlight(
      WGS84_ELLIPSOID,
      orbitStart(NEW_YORK, 500 * KM),
      orbitPose(WGS84_ELLIPSOID, BERN),
      { landingM: 2 * KM, durationMs: 15_000 },
      0,
    );
    for (const km of [101, 60, 40, 30, 15, 8]) {
      const worst = sameCurveDeviation(low, km);
      if (worst > 2e-2) {
        bad.push(`500 km start, from ${km} km: ${(worst * 100).toFixed(2)} %`);
      }
    }
    expect(bad).toEqual([]);
  });

  // WHY (R1 milestone review, finding 3): a replan in a flight's last
  // moments starts within metres of the landing's altitude; its nearly
  // level travel put the view at the horizon floor for most of the new
  // flight and snapped it 38.6 degrees at the end.
  it("never snaps the view after a replan in the last moments", () => {
    const first = flyFrom(NEW_YORK, BERN);
    for (const to of [ROME, ZURICH]) {
      for (const left of [500, 100, 20, 5, 1]) {
        const atMs = first.endsAtMs - left;
        const late = retargetFlight(
          first,
          atMs,
          orbitPose(WGS84_ELLIPSOID, to),
          {
            landingM: 2 * KM,
          },
        );
        let worst = 0;
        let last = flightFrameAt(late, atMs).pitchDeg;
        for (let t = atMs; t <= late.endsAtMs; t += 1000 / 60) {
          const p = flightFrameAt(late, t).pitchDeg;
          worst = Math.max(worst, Math.abs(p - last));
          last = p;
        }
        expect(worst, `${JSON.stringify(to)}, ${left} ms left`).toBeLessThan(3);
      }
    }
  });

  // WHY (CF3 review finding 2): a fix late in the hold (its settle) must
  // fly on at a normal pace: braking on applies only to the SAME
  // destination; a new one crawled for up to 60 s.
  it("flies a new place at a normal pace even from the old flight's settle", () => {
    const hold = startFlight(
      WGS84_ELLIPSOID,
      orbitStart(NEW_YORK, 10_100 * KM),
      orbitPose(WGS84_ELLIPSOID, NEW_YORK),
      { landingM: 2_000 * KM, viewLandingM: 2 * KM, durationMs: 15_000 },
      0,
    );
    const fresh = startFlight(
      WGS84_ELLIPSOID,
      orbitStart(NEW_YORK, 2_100 * KM),
      orbitPose(WGS84_ELLIPSOID, BERN),
      { landingM: 2 * KM, durationMs: 15_000 },
      0,
    );
    for (const atMs of [9_000, 12_000, 14_000]) {
      const replanned = retargetFlight(
        hold,
        atMs,
        orbitPose(WGS84_ELLIPSOID, BERN),
        { landingM: 2 * KM },
      );
      expect(replanned.path.durationMs, `at ${atMs} ms`).toBeLessThan(
        1.5 * fresh.path.durationMs,
      );
    }
  });

  // WHY (CF3 review finding 5): the view's pitch blended from the start to
  // the law with a weight whose slope is 0 at the start, so every replan
  // froze the view's turn (14 deg/s to 0) for a moment. The new path
  // carries the turn on.
  it("keeps the view turning across a replan", () => {
    const rate = (flight: Flight, t: number) =>
      flightCameraAt(flight, t + 5).quaternion.angleTo(
        flightCameraAt(flight, t).quaternion,
      ) / 5;
    for (const atMs of [6_000, 12_000]) {
      const first = flyFrom(NEW_YORK, BERN);
      const same = retargetFlight(
        first,
        atMs,
        orbitPose(WGS84_ELLIPSOID, BERN),
        {
          landingM: 2 * KM,
        },
      );
      const before = rate(first, atMs - 5);
      const after = rate(same, atMs);
      expect(Math.abs(after - before) / before, `at ${atMs} ms`).toBeLessThan(
        0.2,
      );
    }
  });

  // WHY (CF3 review finding 8, J1): the join's shape x (1 - x/T)^3 is
  // claimed C2 at its end; the squared form left an acceleration jump of
  // 2 dv / T there that no test saw.
  it("ends its join without a jump in the acceleration", () => {
    const first = flyFrom(NEW_YORK, BERN);
    const replanned = retargetFlight(
      first,
      6_000,
      orbitPose(WGS84_ELLIPSOID, ZURICH),
      { landingM: 2 * KM },
    );
    const end = 6_000 + (replanned.join?.spanMs ?? 0);
    const h = 2;
    const acc = (t: number) => {
      const p = (x: number) => flightCameraAt(replanned, x).position;
      return p(t + h)
        .add(p(t - h))
        .sub(p(t).multiplyScalar(2))
        .divideScalar(h * h);
    };
    const before = acc(end - 3 * h);
    const after = acc(end + 3 * h);
    const scale = Math.max(before.length(), after.length());
    expect(after.clone().sub(before).length() / scale).toBeLessThan(0.1);
  });

  // WHY (CF3 review finding 8, J2): a replan in a flight's last moments
  // brakes over a few milliseconds; a join longer than that held the
  // landed camera below its landing (measured 1.6 %).
  it("never lets a join outlive its flight", () => {
    const first = flyFrom(NEW_YORK, BERN);
    for (const left of [200, 20, 2]) {
      const atMs = first.endsAtMs - left;
      const replanned = retargetFlight(
        first,
        atMs,
        orbitPose(WGS84_ELLIPSOID, BERN),
        { landingM: 2 * KM },
      );
      expect(replanned.join?.spanMs ?? 0).toBeLessThanOrEqual(
        replanned.path.durationMs,
      );
      let lowest = Infinity;
      for (let t = atMs; t <= replanned.endsAtMs + 50; t += left / 50) {
        lowest = Math.min(lowest, flightFrameAt(replanned, t).altitudeM);
      }
      expect(lowest, `${left} ms left`).toBeGreaterThanOrEqual(
        2 * KM * (1 - 1e-9),
      );
    }
  });

  // WHY (a property counterexample, 2026-10-08): a replan a few metres
  // above the landing to a place 100 m to 10 km away, in the last few
  // percent of a flight, carried the old descent into a nearly level path:
  // up to 0.65 m under a 1 km landing and 1.8 m under a 5 km one (1.3 um
  // at the property's 300 samples; R4/R5 milestone review). The landing
  // is the lowest the camera may go, so the join must respect it.
  it("never lets a join take the camera below its landing", () => {
    const failures: string[] = [];
    for (const shiftDeg of [0.005, 0.01, 0.05]) {
      for (const share of [0.95, 0.9685, 0.99]) {
        const pose = orbitPose(WGS84_ELLIPSOID, { lat: 0, lng: 0 });
        const cam = obliqueCamera(WGS84_ELLIPSOID, pose, 3_000 * KM, 90);
        const first = startFlight(
          WGS84_ELLIPSOID,
          {
            pose,
            distanceM: cam.position.length(),
            quaternion: cam.quaternion,
          },
          pose,
          { landingM: KM, durationMs: 15_000 },
          0,
        );
        const atMs = share * first.endsAtMs;
        const second = retargetFlight(
          first,
          atMs,
          orbitPose(WGS84_ELLIPSOID, { lat: shiftDeg, lng: 0 }),
          { landingM: KM },
        );
        const floor =
          Math.min(flightFrameAt(first, atMs).altitudeM, KM) * (1 - 1e-12);
        let lowest = Infinity;
        for (let i = 0; i <= 3_000; i++) {
          const t = atMs + ((second.endsAtMs - atMs) * i) / 3_000;
          lowest = Math.min(lowest, flightFrameAt(second, t).altitudeM);
        }
        if (lowest < floor) {
          failures.push(
            `${shiftDeg} deg at ${share}: ${(lowest - floor).toExponential(2)} m`,
          );
        }
      }
    }
    expect(failures).toEqual([]);
  });

  // WHY (R4/R5 milestone review): a landing raised over the camera (a
  // late height tile over mountains) is a climb replan. A join floor at
  // the replan's own altitude stopped the camera's descent dead there
  // (radial velocity -0.457 to 0 m/ms), a jump of the whole speed.
  it("joins a climb to a raised landing without a jump in the velocity", () => {
    const pose = orbitPose(WGS84_ELLIPSOID, BERN);
    const cam = obliqueCamera(WGS84_ELLIPSOID, pose, 40_000 * KM, 90);
    const first = startFlight(
      WGS84_ELLIPSOID,
      { pose, distanceM: cam.position.length(), quaternion: cam.quaternion },
      orbitPose(WGS84_ELLIPSOID, ZURICH),
      { landingM: KM, durationMs: 15_000 },
      0,
    );
    for (const share of [0.85, 0.9, 0.95]) {
      const atMs = share * first.endsAtMs;
      const second = retargetFlight(
        first,
        atMs,
        orbitPose(WGS84_ELLIPSOID, {
          lat: ZURICH.lat + 0.5,
          lng: ZURICH.lng,
        }),
        { landingM: 1.5 * KM },
      );
      const h = 0.25;
      const p = flightCameraAt(first, atMs).position;
      const before = p
        .clone()
        .sub(flightCameraAt(first, atMs - h).position)
        .divideScalar(h);
      const after = flightCameraAt(second, atMs + h)
        .position.sub(p)
        .divideScalar(h);
      expect(
        after.clone().sub(before).length() / before.length(),
        `at ${share}`,
      ).toBeLessThan(0.05);
    }
  });

  // WHY (the milestone review, finding 6): a replan keeps the flight's
  // beta, in its timing as well as its path: a caller that omits it must get
  // the same flight as one that passes it.
  it("keeps the meteor's beta in a replan's timing too", () => {
    const pose = orbitPose(WGS84_ELLIPSOID, { lat: 20, lng: 7.4 });
    const cam = obliqueCamera(WGS84_ELLIPSOID, pose, 20_000 * KM, 90);
    const first = startFlight(
      WGS84_ELLIPSOID,
      { pose, distanceM: cam.position.length(), quaternion: cam.quaternion },
      orbitPose(WGS84_ELLIPSOID, BERN),
      { landingM: 2 * KM, meteorDeg: 45 },
      0,
    );
    const implicit = retargetFlight(
      first,
      3_000,
      orbitPose(WGS84_ELLIPSOID, BERN),
      {
        landingM: 3 * KM,
      },
    );
    const explicit = retargetFlight(
      first,
      3_000,
      orbitPose(WGS84_ELLIPSOID, BERN),
      {
        landingM: 3 * KM,
        meteorDeg: 45,
      },
    );
    expect(implicit.path.meteorDeg).toBe(45);
    expect(implicit.endsAtMs).toBe(explicit.endsAtMs);
    expect(implicit.path.cruiseSpeed).toBe(explicit.path.cruiseSpeed);
  });

  // WHY: a replan that missed its own end would land somewhere else.
  it("lands exactly at the new target and altitude", () => {
    const replanned = retargetFlight(
      flyFrom(NEW_YORK, BERN),
      7_000,
      orbitPose(WGS84_ELLIPSOID, ZURICH),
      { landingM: 3 * KM },
    );
    const end = flightFrameAt(replanned, replanned.endsAtMs);
    expect(end.done).toBe(true);
    expect(end.altitudeM).toBeCloseTo(3 * KM, 6);
    const zurich = orbitPose(WGS84_ELLIPSOID, ZURICH).direction;
    expect(end.centre.distanceTo(zurich)).toBeLessThan(1e-9);
    expect(flightFrameAt(replanned, replanned.endsAtMs - 1).done).toBe(false);
  });

  // WHY: a second replan (the landing rising after the fix) can come
  // while the first still joins.
  it("takes a replan within a join without a jump", () => {
    const first = retargetFlight(
      flyFrom(NEW_YORK, BERN),
      5_000,
      orbitPose(WGS84_ELLIPSOID, ZURICH),
      { landingM: 2 * KM },
    );
    const atMs = 5_000 + FLIGHT_REPLAN.joinMs / 2;
    const second = retargetFlight(
      first,
      atMs,
      orbitPose(WGS84_ELLIPSOID, ZURICH),
      { landingM: 2.5 * KM },
    );
    const pos = (t: number) =>
      flightCameraAt(pick(first, second)(t), t).position;
    expect(
      pos(atMs).distanceTo(flightCameraAt(first, atMs).position),
    ).toBeLessThan(1e-3);
    const before = cameraVelocity(pos, atMs - 2);
    const after = cameraVelocity(pos, atMs + 2);
    expect(after.clone().sub(before).length() / before.length()).toBeLessThan(
      0.02,
    );
    expect(flightFrameAt(second, second.endsAtMs).altitudeM).toBeCloseTo(
      2.5 * KM,
      6,
    );
  });

  // WHY: after the landing a new place flies from rest, as a press.
  it("flies a replan after the landing from the landed frame", () => {
    const flight = flyFrom(ZURICH, BERN);
    const landed = flightCameraAt(flight, flight.endsAtMs);
    const again = retargetFlight(
      flight,
      flight.endsAtMs + 1_000,
      orbitPose(WGS84_ELLIPSOID, ZURICH),
      { landingM: 2 * KM },
    );
    const start = flightCameraAt(again, flight.endsAtMs + 1_000);
    expect(start.position.distanceTo(landed.position)).toBeLessThan(1e-3);
    expect(flightFrameAt(again, again.endsAtMs).done).toBe(true);
  });

  it("rejects a replan before the flight began", () => {
    const flight = flyFrom(NEW_YORK, BERN);
    expect(() =>
      retargetFlight(flight, -1, orbitPose(WGS84_ELLIPSOID, ZURICH), {
        landingM: 2 * KM,
      }),
    ).toThrow(RangeError);
  });
});

describe("a replan of the same course in a flight's last fraction of a millisecond (seed 100066)", () => {
  // Why: fast-check found this against the property "starts exactly where
  // the camera was, with no jump in its velocity" (about 8 seeds in 1,000,
  // and its shrinking never ended). A replan 0.21 ms before the end of a
  // 15 s flight, to the same place, its landing 2e-5 m higher: the camera
  // is within 1e-9 of the new landing in the altitude's logarithm, so the
  // travel curve is a level pan. That pan flew AT the landing from its
  // first instant, so the camera moved by 2e-5 m at the replan: a jump far
  // below the position check's millimetre, but over the velocity check's
  // 2e-4 ms step a speed of 0.095 m/ms against a camera all but at rest.
  // The pan now starts at the camera's altitude and reaches the landing at
  // its end (flight-travel.test.ts pins the pan itself).
  const pose = orbitPose(WGS84_ELLIPSOID, { lat: 0, lng: 0 });
  const cam = obliqueCamera(WGS84_ELLIPSOID, pose, 3_000 * KM, 90);
  const first = startFlight(
    WGS84_ELLIPSOID,
    { pose, distanceM: cam.position.length(), quaternion: cam.quaternion },
    pose,
    { landingM: 19_999.99939393797, durationMs: 15_000 },
    0,
  );
  const atMs = 0.999986 * first.endsAtMs;
  const second = retargetFlight(first, atMs, pose, {
    landingM: 19_999.99941393935,
  });

  it("starts at the camera's altitude, not at the new landing's", () => {
    const before = flightFrameAt(first, atMs).altitudeM;
    expect(flightFrameAt(second, atMs).altitudeM).toBeCloseTo(before, 9);
    expect(flightFrameAt(second, second.endsAtMs).altitudeM).toBe(
      19_999.99941393935,
    );
  });

  it("has no jump in its velocity, measured as the property measures it", () => {
    const p = flightCameraAt(first, atMs).position;
    const h = Math.min(
      0.25,
      (second.join?.spanMs ?? 250) / 1_000,
      (first.endsAtMs - atMs) / 1_000,
    );
    const before = p
      .clone()
      .sub(flightCameraAt(first, atMs - h).position)
      .divideScalar(h);
    const after = flightCameraAt(second, atMs + h)
      .position.sub(p)
      .divideScalar(h);
    const scale = Math.max(before.length(), after.length(), 1e-6);
    const resolution = (4 * p.length() * Number.EPSILON) / h;
    expect(after.sub(before).length()).toBeLessThan(0.05 * scale + resolution);
  });
});

/**
 * The case of seed 1961166047 (below): a flight from (0, 0) to its
 * antipode, replanned at 86 % of it to a place just behind the camera, a
 * short path raised to `minDurationMs`.
 */
function clampedReplan(): { first: Flight; atMs: number; second: Flight } {
  const pose = orbitPose(WGS84_ELLIPSOID, {
    lat: 1.6605708696528221e-103,
    lng: 2.3396456114358007e-82,
  });
  const cam = obliqueCamera(
    WGS84_ELLIPSOID,
    pose,
    18_525.622057953315 * KM,
    90,
  );
  const first = startFlight(
    WGS84_ELLIPSOID,
    { pose, distanceM: cam.position.length(), quaternion: cam.quaternion },
    orbitPose(WGS84_ELLIPSOID, {
      lat: 2.1793520009439389e-42,
      lng: 179.99999999999977,
    }),
    { landingM: 1_290.0677341709179, durationMs: 15_000 },
    0,
  );
  const atMs = 0.86305 * first.endsAtMs;
  const second = retargetFlight(
    first,
    atMs,
    orbitPose(WGS84_ELLIPSOID, {
      lat: 2.1793520009439389e-42 + 0.11862201387429881,
      lng: 179.99999999999977,
    }),
    { landingM: 8_160.3342873813444 },
  );
  return { first, atMs, second };
}

describe("a replan back to a place just behind the camera, its short path raised to the least duration (seed 1961166047)", () => {
  // Why: fast-check found this against the property "starts exactly where
  // the camera was, with no jump in its velocity". A flight from (0, 0) to
  // its antipode crosses the pole and settles 2.8 km above the target, and
  // a replan at 86 % of it names a place 0.12 degrees north, back behind
  // the camera. The new path is short, so its duration was raised to
  // `minDurationMs`, which slows its cruise by 26 %; but the ramp to that
  // cruise had been sized for the cruise before the raise (0.02 % off the
  // camera's speed), so it lasted 0.15 ms and the camera braked by 24 %
  // within it: a jump at any frame rate, which the join's 1 ms differences
  // averaged away.
  const { first, atMs, second } = clampedReplan();
  const p = flightCameraAt(first, atMs).position;
  /** The velocity jump across the replan over one-sided steps of `h` ms, relative. */
  const jumpOver = (h: number) => {
    const before = p
      .clone()
      .sub(flightCameraAt(first, atMs - h).position)
      .divideScalar(h);
    const after = flightCameraAt(second, atMs + h)
      .position.sub(p)
      .divideScalar(h);
    return after.sub(before).length() / before.length();
  };

  it("is the case the property found: a cruise slowed by the least duration", () => {
    expect(second.path.durationMs).toBe(FLIGHT_REPLAN.minDurationMs);
    expect(second.path.cruiseSpeed).toBeLessThan(0.8 * first.path.cruiseSpeed);
  });

  it("has no jump in its velocity over the property's 0.25 ms step", () => {
    expect(jumpOver(0.25)).toBeLessThan(0.05);
  });

  it("has no jump in its velocity at any step down to 2 microseconds", () => {
    for (const h of [1, 0.25, 0.05, 0.01, 0.002]) {
      expect(jumpOver(h), `over ${h} ms`).toBeLessThan(0.02);
    }
  });

  /**
   * The camera's speed on the path just before the replan, in the path's
   * units (e-folds of altitude and ground over altitude, per ms), by a
   * backward difference over `h` ms.
   */
  const pathSpeedBefore = (h: number) => {
    const a = flightCameraAt(first, atMs - h);
    const b = flightCameraAt(first, atMs);
    const da = a.position.clone().normalize();
    const db = b.position.clone().normalize();
    const ground =
      2 * Math.asin(Math.min(1, da.distanceTo(db) / 2)) * FLIGHT_PATH.radiusM;
    const altitude = (a.altitudeM + b.altitudeM) / 2;
    return (
      Math.hypot(Math.log(b.altitudeM / a.altitudeM), ground / altitude) / h
    );
  };

  it("ramps to the slower cruise over a ramp sized for that gap", () => {
    // The gap between the camera's speed and the cruise the clamped
    // duration flies, as a share of the full ramp. The speed is taken over
    // 1 ms, the step the replan's own speed takes at this moment (its
    // difference step is 1 ms this far from both ends of the flight). The
    // ramp agrees to 0.05 ms of 317 (measured: the last round of
    // `clampedTiming`'s fixed point), inside the 0.5 ms allowed here.
    const s0 = pathSpeedBefore(1);
    const gap =
      Math.abs(second.path.cruiseSpeed - s0) / second.path.cruiseSpeed;
    expect(second.path.cruise?.fromMs).toBeCloseTo(
      Math.min(
        FLIGHT_PATH.rampMs * Math.min(1, gap),
        second.path.durationMs / 4,
      ),
      0,
    );
  });
});

/**
 * The relative jump in the camera's velocity across a replan at `atMs`,
 * over one-sided steps of `h` ms: before it on the flight in force then
 * (`pick`: a replanned flight keeps no history), after it on `next`.
 */
function velocityJump(
  flights: Flight[],
  next: Flight,
  atMs: number,
  h: number,
): number {
  const p = flightCameraAt(next, atMs).position;
  const before = p
    .clone()
    .sub(flightCameraAt(pick(...flights)(atMs - h), atMs - h).position)
    .divideScalar(h);
  const after = flightCameraAt(next, atMs + h)
    .position.sub(p)
    .divideScalar(h);
  return after.sub(before).length() / before.length();
}

/** The steps every pinned replan below is measured over, ms. */
const STEPS_MS = [1, 0.25, 0.05, 0.01, 0.002];

describe("a replan inside the ramp of a flight raised to the least duration", () => {
  // Why: a chain's second replan can come while the first, its short path
  // raised to `minDurationMs`, still ramps down to its slowed cruise and
  // still carries its join. There the camera's speed is neither the old
  // path's cruise nor its ramp's, and the chained-replan property met jumps
  // of up to 17 % in such ramps. The property draws this case only now and
  // then, so it is pinned here, on the clamped flight of seed 1961166047.
  const { first, atMs, second } = clampedReplan();

  it("is the case: inside the clamped flight's ramp and join", () => {
    expect(second.path.durationMs).toBe(FLIGHT_REPLAN.minDurationMs);
    expect(second.path.cruise?.fromMs).toBeGreaterThan(300);
    expect(second.join?.spanMs).toBeGreaterThan(300);
  });

  for (const sinceMs of [50, 150, 300]) {
    it(`keeps the camera's velocity with the replan ${sinceMs} ms into the ramp`, () => {
      const at = atMs + sinceMs;
      const third = retargetFlight(
        second,
        at,
        orbitPose(WGS84_ELLIPSOID, {
          lat: 2.1793520009439389e-42 + 0.17,
          lng: 179.99999999999977,
        }),
        { landingM: 9 * KM },
      );
      // From 0.25 ms down: over 1 ms a one-sided difference reads the
      // camera's own acceleration (about a x h), not a jump. Here that is
      // the join's: it carries the old descent, and about 160 ms in the
      // camera bottoms out (its altitude least, its speed low, its
      // velocity turning from the descent to the climb). 150 ms in, the
      // clamped flight alone, with no replan, reads 5.7 % over 1 ms (its
      // path without the join 0.08 %) and the replan 3.2 %, both falling
      // with the step (0.009 % over 2 us). The velocities the join reads
      // by first-order differences failed here (2.9 % over 2 us), and a
      // floor without the old join's term (77 %).
      for (const h of STEPS_MS.filter((s) => s <= 0.25)) {
        expect(
          velocityJump([first, second], third, at, h),
          `over ${h} ms`,
        ).toBeLessThan(0.02);
      }
      // Over 1 ms, against that baseline: the flight alone, measured the
      // same way across the same moment.
      const alone = velocityJump([first, second], second, at, 1);
      expect(velocityJump([first, second], third, at, 1)).toBeLessThan(
        alone + 0.02,
      );
    });
  }
});

describe("two replans at the same moment (a fix and its landing in one frame)", () => {
  // Why: two replans can come in one frame, or a fraction of a millisecond
  // apart, and the second must start at the camera's speed. A replanned
  // flight keeps no history, so a backward difference from its own start
  // read the flight before that start, where it answers its first frame
  // at rest: the second replan started from a speed of 0, and the camera
  // stopped dead (a relative jump of 1, found by the chained-replan
  // property).
  const first = flyFrom(NEW_YORK, BERN);
  const atMs = 5_000;
  const fix = retargetFlight(first, atMs, orbitPose(WGS84_ELLIPSOID, ZURICH), {
    landingM: 2 * KM,
  });

  for (const laterMs of [0, 1e-5, 1e-3]) {
    it(`keeps the camera's velocity with the second ${laterMs} ms after the first`, () => {
      const at = atMs + laterMs;
      const landing = retargetFlight(
        fix,
        at,
        orbitPose(WGS84_ELLIPSOID, ZURICH),
        { landingM: 2.5 * KM },
      );
      for (const h of STEPS_MS) {
        expect(
          velocityJump([first, fix], landing, at, h),
          `over ${h} ms`,
        ).toBeLessThan(0.02);
      }
    });
  }
});

describe("a replan during a climb from below both landings", () => {
  // Why: a flight from a landed camera to a higher landing climbs from
  // below both its landings, and a replan there (the next landing raised
  // again) must join without a jump. The join's floor was the lower of
  // the two landings, so with the camera under it the floor held the
  // camera at the new path's own altitude and removed the join's whole
  // radial correction: the camera's velocity jumped by 12 % at the
  // replan (found by the chained-replan property, up to 31 % there).
  const low = flyFrom(ZURICH, BERN, KM);
  // A place 28 km on, a landing 200 m higher: a slow climb from 1 km.
  const climb = retargetFlight(
    low,
    low.endsAtMs,
    orbitPose(WGS84_ELLIPSOID, { lat: BERN.lat + 0.25, lng: BERN.lng }),
    { landingM: 1.2 * KM },
  );
  // In its ramp, a place 1.5 km further and a landing at 9.7 km: a steep
  // climb, so the join must take a large radial difference back.
  const atMs = low.endsAtMs + 700;
  const higher = retargetFlight(
    climb,
    atMs,
    orbitPose(WGS84_ELLIPSOID, { lat: BERN.lat + 0.263, lng: BERN.lng }),
    { landingM: 9.7 * KM },
  );

  it("is the case: the camera under both landings at the replan", () => {
    expect(flightFrameAt(climb, atMs).altitudeM).toBeLessThan(
      Math.min(climb.path.landingM, higher.path.landingM),
    );
  });

  it("keeps the camera's velocity at any step down to 2 microseconds", () => {
    for (const h of STEPS_MS) {
      expect(
        velocityJump([low, climb], higher, atMs, h),
        `over ${h} ms`,
      ).toBeLessThan(0.02);
    }
  });

  it("never takes the camera below the climb's start", () => {
    for (let t = atMs; t <= higher.endsAtMs; t += 5) {
      expect(flightFrameAt(higher, t).altitudeM).toBeGreaterThanOrEqual(
        KM * (1 - 1e-12),
      );
    }
  });
});

describe("the same climb, its ground revised at each replan", () => {
  // Why: each replan may name its own ground (a revised one, or a new
  // target's), and a path's altitudes are measured over its own surface,
  // lifted by that ground. The join's floor takes the old flight's
  // altitudes over to the new surface. Measured over the wrong one (no
  // lift, or a lift of the wrong sign), the floor sat 300 m off and the
  // camera's velocity jumped by 3.2 % at the replan.
  const low = flyFrom(ZURICH, BERN, KM);
  const climb = retargetFlight(
    low,
    low.endsAtMs,
    orbitPose(WGS84_ELLIPSOID, { lat: BERN.lat + 0.25, lng: BERN.lng }),
    { landingM: 0.9 * KM, groundM: 300 },
  );
  const atMs = low.endsAtMs + 700;
  const higher = retargetFlight(
    climb,
    atMs,
    orbitPose(WGS84_ELLIPSOID, { lat: BERN.lat + 0.263, lng: BERN.lng }),
    { landingM: 9.1 * KM, groundM: 600 },
  );
  /** Over the WGS84 surface: an altitude over the path's own, plus its ground. */
  const heightM = (f: Flight, t: number) =>
    flightFrameAt(f, t).altitudeM + f.path.groundM;

  it("is the case: the camera under both landings, the ground raised twice", () => {
    expect(heightM(climb, atMs)).toBeLessThan(
      Math.min(
        climb.path.landingM + climb.path.groundM,
        higher.path.landingM + higher.path.groundM,
      ),
    );
    expect([low, climb, higher].map((f) => f.path.groundM)).toEqual([
      0, 300, 600,
    ]);
  });

  it("keeps the camera's velocity at any step down to 2 microseconds", () => {
    for (const h of STEPS_MS) {
      expect(
        velocityJump([low, climb], higher, atMs, h),
        `over ${h} ms`,
      ).toBeLessThan(0.02);
    }
  });

  it("never takes the camera below the climb's start", () => {
    for (let t = atMs; t <= higher.endsAtMs; t += 5) {
      expect(heightM(higher, t)).toBeGreaterThanOrEqual(KM * (1 - 1e-12));
    }
  });
});

describe("a replan in the join of a raised landing, the camera still descending", () => {
  // Why: a landing raised late in the descent leaves the camera under the
  // new landing, its join still carrying the old descent down towards the
  // old landing. A second replan there (a new place, or the landing raised
  // again) must carry that descent on. Its floor was the lower of its two
  // landings, both over the camera, so it held the camera at the new
  // path's own altitude: the descent stopped dead at the replan (found by
  // the chained-replan property, up to 70 %).
  const first = flyFrom(ZURICH, BERN, 5.8 * KM);
  const raiseMs = 0.9375 * first.endsAtMs;
  const raised = retargetFlight(
    first,
    raiseMs,
    orbitPose(WGS84_ELLIPSOID, BERN),
    { landingM: 7.6 * KM },
  );
  const atMs = raiseMs + 100;
  const again = retargetFlight(
    raised,
    atMs,
    orbitPose(WGS84_ELLIPSOID, { lat: BERN.lat + 0.0127, lng: BERN.lng }),
    { landingM: 6.5 * KM },
  );

  it("is the case: the camera descending under both landings at the replan", () => {
    expect(flightFrameAt(raised, atMs).altitudeM).toBeLessThan(6.5 * KM);
    expect(flightFrameAt(raised, atMs).altitudeM).toBeLessThan(
      flightFrameAt(raised, atMs - 1).altitudeM,
    );
  });

  it("keeps the camera's velocity at any step down to 2 microseconds", () => {
    for (const h of STEPS_MS) {
      expect(
        velocityJump([first, raised], again, atMs, h),
        `over ${h} ms`,
      ).toBeLessThan(0.02);
    }
  });

  it("never takes the camera below the first landing", () => {
    for (let t = atMs; t <= again.endsAtMs; t += 5) {
      expect(flightFrameAt(again, t).altitudeM).toBeGreaterThanOrEqual(
        5.8 * KM * (1 - 1e-12),
      );
    }
  });
});

describe("the same raised landing, its ground revised at each replan", () => {
  // Why: there the old join's floor is what holds the camera, and a
  // floor carried on along a chain must be taken over to each new path's
  // surface. With the ground revised at each replan (0, 300 m, 600 m),
  // that floor measured over the wrong surface (its lift dropped) stopped
  // the descent at the replan: a jump of 127 %.
  const first = flyFrom(ZURICH, BERN, 5.8 * KM);
  const raiseMs = 0.9375 * first.endsAtMs;
  const raised = retargetFlight(
    first,
    raiseMs,
    orbitPose(WGS84_ELLIPSOID, BERN),
    { landingM: 7.3 * KM, groundM: 300 },
  );
  const atMs = raiseMs + 100;
  const again = retargetFlight(
    raised,
    atMs,
    orbitPose(WGS84_ELLIPSOID, { lat: BERN.lat + 0.0127, lng: BERN.lng }),
    { landingM: 5.9 * KM, groundM: 600 },
  );
  /** Over the WGS84 surface: an altitude over the path's own, plus its ground. */
  const heightM = (f: Flight, t: number) =>
    flightFrameAt(f, t).altitudeM + f.path.groundM;

  it("is the case: the camera descending under both landings, in the raise's join", () => {
    expect(heightM(raised, atMs)).toBeLessThan(6.5 * KM);
    // Under the floor with the old join's lift dropped too: the first
    // landing over the raise's ground (300 m), read over the last one
    // (600 m). Else that floor would not reach the camera, and nothing
    // would tell.
    expect(heightM(raised, atMs)).toBeLessThan(5.8 * KM - 300 + 600);
    expect(heightM(raised, atMs)).toBeLessThan(heightM(raised, atMs - 1));
    expect(atMs - raiseMs).toBeLessThan(raised.join?.spanMs ?? 0);
  });

  it("keeps the camera's velocity at any step down to 2 microseconds", () => {
    for (const h of STEPS_MS) {
      expect(
        velocityJump([first, raised], again, atMs, h),
        `over ${h} ms`,
      ).toBeLessThan(0.02);
    }
  });

  it("never takes the camera below the first landing", () => {
    for (let t = atMs; t <= again.endsAtMs; t += 5) {
      expect(heightM(again, t)).toBeGreaterThanOrEqual(5.8 * KM * (1 - 1e-12));
    }
  });
});

describe("a replan at the end of a replanned flight's ramp", () => {
  // Why: a replan still ramping to the same cruise flies on the old
  // ramp's tail, sized for the old path's own speed. In a replanned
  // flight's join the camera's speed carries the join's correction too,
  // so the tail's last microseconds ramped a gap of several percent: the
  // camera's velocity jumped by up to 6.8 % over the finest steps (found
  // by sweeping the chained-replan property's step down to 2 us).
  const first = startFlight(
    WGS84_ELLIPSOID,
    orbitStart({ lat: 0, lng: 0 }, 6_424 * KM),
    orbitPose(WGS84_ELLIPSOID, { lat: 0, lng: 0 }),
    { landingM: 3.2 * KM, durationMs: 40_000 },
    0,
  );
  const place = orbitPose(WGS84_ELLIPSOID, { lat: 2, lng: 0 });
  const prev = retargetFlight(first, 0.55 * first.endsAtMs, place, {
    landingM: KM,
  });
  const rampMs = prev.path.cruise?.fromMs ?? 0;

  it("is the case: a long ramp, still in the join", () => {
    expect(rampMs).toBeGreaterThan(100);
    expect(rampMs).toBeLessThan(FLIGHT_REPLAN.joinMs);
  });

  for (const beforeEndMs of [1, 0.1, 0.01, 0.005]) {
    it(`keeps the camera's velocity ${beforeEndMs} ms before the ramp's end`, () => {
      const atMs = prev.startedAtMs + rampMs - beforeEndMs;
      const next = retargetFlight(prev, atMs, place, { landingM: KM });
      for (const h of STEPS_MS) {
        expect(
          velocityJump([first, prev], next, atMs, h),
          `over ${h} ms`,
        ).toBeLessThan(0.02);
      }
    });
  }
});

describe("a replan early in a ramp from rest", () => {
  // Why: early in a ramp from rest the camera's speed grows by several
  // percent per millisecond. The join matched the velocities by plain
  // differences over 1 ms, each the mean over its step, so the join
  // carried half a step of that growth: the camera's velocity jumped by
  // 2.2 % at a replan 44 ms into such a ramp (found by sweeping the
  // chained-replan property's step), more earlier in the ramp.
  const landed = flyFrom(ZURICH, BERN, 13.7 * KM);
  const descent = retargetFlight(
    landed,
    landed.endsAtMs,
    orbitPose(WGS84_ELLIPSOID, BERN),
    { landingM: 1.4 * KM },
  );

  for (const sinceMs of [20, 44]) {
    it(`keeps the camera's velocity at a replan ${sinceMs} ms in`, () => {
      const atMs = descent.startedAtMs + sinceMs;
      expect(atMs).toBeLessThan(
        descent.startedAtMs + (descent.path.cruise?.fromMs ?? 0),
      );
      const back = retargetFlight(
        descent,
        atMs,
        orbitPose(WGS84_ELLIPSOID, BERN),
        { landingM: 11.9 * KM },
      );
      // Steps small against that growth: a one-sided difference over h
      // reads the mean over it, so before and after differ by the growth
      // over h (5 % over 1 ms at 20 ms in) even where nothing jumps.
      for (const h of [0.01, 0.002]) {
        expect(
          velocityJump([landed, descent], back, atMs, h),
          `over ${h} ms`,
        ).toBeLessThan(0.005);
      }
    });
  }
});

describe("a replan's duration", () => {
  // Why: a replan's duration follows from the camera's speed (its cruise
  // matches it, or it brakes from it over 2L / s0), and its ramp is sized
  // for the cruise that duration flies. A caller's own duration flew a
  // cruise the ramp was not sized for (a speed jump inside the ramp), and
  // a braking replan cannot keep one at all without starting slower than
  // the camera. So the replan takes none.
  it("takes no duration from its caller", () => {
    const flight = flyFrom(NEW_YORK, BERN);
    const target = orbitPose(WGS84_ELLIPSOID, BERN);
    const own = retargetFlight(flight, 7_000, target, { landingM: 2 * KM });
    const asked = retargetFlight(flight, 7_000, target, {
      landingM: 2 * KM,
      // @ts-expect-error a replan's duration is its own
      durationMs: 4_000,
    });
    expect(asked.path.durationMs).toBe(own.path.durationMs);
  });

  // The options a replan computes itself (its duration, its start speed,
  // its ramp and whether it brakes). A caller in plain JavaScript can
  // still pass one: the replan must not plan with it anywhere, not even
  // to measure the new path. Each carries a value `planFlight` refuses,
  // which that measuring threw for. (`brake` has no such value: nothing
  // validates it and the measuring never reads it, so a case for it could
  // not fail; the type test below covers it.)
  const owned = [
    { durationMs: -1 },
    { startSpeed: -1 },
    { rampMs: -1 },
    { rampFromShare: 1.5 },
  ];
  for (const stray of owned) {
    it(`plans with none of its own options from its caller, even past the type: ${JSON.stringify(stray)}`, () => {
      const flight = flyFrom(NEW_YORK, BERN);
      const target = orbitPose(WGS84_ELLIPSOID, BERN);
      const own = retargetFlight(flight, 7_000, target, { landingM: 2 * KM });
      const asked = retargetFlight(flight, 7_000, target, {
        landingM: 2 * KM,
        ...(stray as object),
      });
      expect(asked.path.durationMs).toBe(own.path.durationMs);
      for (const t of [7_000, 7_100, 9_000, asked.endsAtMs]) {
        expect(flightCameraAt(asked, t).position).toEqual(
          flightCameraAt(own, t).position,
        );
      }
    });
  }

  it("takes none of its own options by its type", () => {
    // The type check (typecheck:tests) is the test: each option below is
    // an error at the call site. At run time each is dropped.
    const flight = flyFrom(NEW_YORK, BERN);
    const target = orbitPose(WGS84_ELLIPSOID, BERN);
    const own = retargetFlight(flight, 7_000, target, { landingM: 2 * KM });
    const asked = [
      retargetFlight(flight, 7_000, target, {
        landingM: 2 * KM,
        // @ts-expect-error a replan's start speed is the camera's
        startSpeed: 1,
      }),
      // @ts-expect-error a replan's ramp is its own
      retargetFlight(flight, 7_000, target, { landingM: 2 * KM, rampMs: 1 }),
      retargetFlight(flight, 7_000, target, {
        landingM: 2 * KM,
        // @ts-expect-error a replan's ramp is its own
        rampFromShare: 0.5,
      }),
      // @ts-expect-error a replan brakes as its timing says
      retargetFlight(flight, 7_000, target, { landingM: 2 * KM, brake: true }),
    ];
    for (const f of asked) {
      expect(f.path.durationMs).toBe(own.path.durationMs);
    }
  });
});

describe("clearedLandingM", () => {
  const bern = orbitPose(WGS84_ELLIPSOID, BERN).direction;
  /**
   * Mountains 3,000 m high in a ring 1-8 km around Bern, the target itself
   * at 500 m: whichever way the camera comes in, it lands over the ring.
   */
  function ridge(direction: THREE.Vector3): number {
    const km = (direction.angleTo(bern) * R) / KM;
    return km > 1 && km < 8 ? 3_000 : 500;
  }

  // WHY (cold review finding 11): at 45 degrees the camera lands about one
  // landing altitude behind the target, here over the ring, which the
  // target's own height (500 m) does not describe.
  it("raises the landing until the camera's final approach clears the ground", () => {
    const start = orbitStart(ZURICH, 10_100 * KM);
    const target = orbitPose(WGS84_ELLIPSOID, BERN);
    const landingM = clearedLandingM(
      WGS84_ELLIPSOID,
      start,
      target,
      { landingM: 2 * KM, durationMs: 15_000 },
      ridge,
    );
    const flight = startFlight(
      WGS84_ELLIPSOID,
      start,
      target,
      { landingM, durationMs: 15_000 },
      0,
    );
    let worst = Infinity;
    for (let t = 0; t <= flight.endsAtMs; t += 20) {
      const cam = flightCameraAt(flight, t);
      // The camera stands at its frame's altitude above the surface, over
      // the ground under its own position (not the view's centre).
      const ground = ridge(cam.position.clone().normalize());
      const above = cam.altitudeM - ground;
      if (cam.altitudeM < 20 * KM) worst = Math.min(worst, above);
    }
    expect(landingM).toBeGreaterThan(2 * KM);
    expect(worst).toBeGreaterThanOrEqual(FLIGHT_REPLAN.clearanceM - 1);
  });

  // WHY (CF2 review finding 4): a shortfall the landing cannot change (a
  // start already too low over a plateau) was added again every round: a
  // start at 2,000 m over a 1,800 m plateau got a 2,600 m landing where
  // 2,100 m clears it.
  // CF2 review finding 4: a start already too low over its own ground was
  // added again every round. Two starts: at the landing's own altitude over
  // a 1,800 m plateau (a level pan on the travel curve), and a descent from
  // 10 km whose first stretch sits too low over a ridge (9,800 m under the
  // start only) that the landing cannot move. Round-2 R1: on the travel
  // curve a landing scales the whole descent a little, and before the
  // final-approach rule these read 3,752 m and 6,020 m.
  it("raises only for ground the landing can clear", () => {
    const zurich = orbitPose(WGS84_ELLIPSOID, ZURICH).direction;
    // The plateau stands the clearance under 2,100 m, so the need is 2,100 m
    // whatever the clearance (1,800 m at the 300 m clearance before round 4;
    // at 100 m a 1,800 m plateau needs nothing over a 2 km landing).
    const plateau = 2_100 - FLIGHT_REPLAN.clearanceM;
    const ridge = (d: THREE.Vector3) =>
      d.angleTo(zurich) * R < 5 * KM ? 9_800 : plateau;
    const need = plateau + FLIGHT_REPLAN.clearanceM;
    // The level pan (a start at the landing's altitude) is a climb to the
    // landing; with the 0.5 floor the landing governs its second half, where
    // halfway the altitude is the geometric mean of start and landing, so it
    // comes to need^2 / 2,000 = 2,205 m (a regression pin of that rule, not
    // a requirement: the pan's first half stays under the clearance). The
    // descent from 10 km clears the plateau at the plain need, the ridge
    // under its start out of the landing's reach.
    for (const [startM, groundAt, low, high] of [
      [
        2 * KM,
        () => plateau,
        (need * need) / (2 * KM) - 10,
        (need * need) / (2 * KM) + 10,
      ],
      [10 * KM, ridge, need - 1, need + 50],
    ] as const) {
      const landingM = clearedLandingM(
        WGS84_ELLIPSOID,
        orbitStart(ZURICH, startM),
        orbitPose(WGS84_ELLIPSOID, BERN),
        { landingM: 2 * KM, durationMs: 15_000 },
        groundAt,
      );
      expect(landingM, `from ${startM} m`).toBeGreaterThanOrEqual(low);
      expect(landingM, `from ${startM} m`).toBeLessThan(high);
    }
  });

  // WHY (R1 milestone review, finding 5): ground just before the dive is
  // what the landing must clear; a final-approach window (the dive's own
  // track) ignored ridges 9-12 km out and left the camera inside them.
  // A ridge 100 m under the planned path, at 5-40 km from the landing
  // point, must be cleared by about the full clearance.
  it("clears a ridge anywhere on the approach", () => {
    const bad: string[] = [];
    for (const startKm of [5, 10]) {
      const plan = (landingM: number) =>
        startFlight(
          WGS84_ELLIPSOID,
          orbitStart(ZURICH, startKm * KM),
          orbitPose(WGS84_ELLIPSOID, BERN),
          { landingM, durationMs: 15_000 },
          0,
        );
      const planned = plan(2 * KM);
      const end = planned.path.cameraEnd;
      const altitudeAt = (dKm: number) => {
        for (let t = 0; t <= planned.endsAtMs; t += 2) {
          const f = flightFrameAt(planned, t);
          if ((f.camera.angleTo(end) * R) / KM <= dKm) return f.altitudeM;
        }
        return Number.NaN;
      };
      for (const dKm of [40, 20, 12, 9, 7, 5]) {
        const top = altitudeAt(dKm) - 100;
        const ridge = (d: THREE.Vector3) =>
          Math.abs((d.angleTo(end) * R) / KM - dKm) < 1 ? top : 500;
        const landingM = clearedLandingM(
          WGS84_ELLIPSOID,
          orbitStart(ZURICH, startKm * KM),
          orbitPose(WGS84_ELLIPSOID, BERN),
          { landingM: 2 * KM, durationMs: 15_000 },
          ridge,
        );
        const flown = plan(landingM);
        let clear = Infinity;
        for (let t = 0; t <= flown.endsAtMs; t += 5) {
          const f = flightFrameAt(flown, t);
          clear = Math.min(clear, f.altitudeM - ridge(f.camera));
        }
        if (clear < FLIGHT_REPLAN.clearanceM - 20) {
          bad.push(
            `from ${startKm} km, a ridge ${dKm} km out: ${clear.toFixed(0)} m clear`,
          );
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("keeps the landing where the approach already clears", () => {
    const flat = () => 500;
    expect(
      clearedLandingM(
        WGS84_ELLIPSOID,
        orbitStart(ZURICH, 10_100 * KM),
        orbitPose(WGS84_ELLIPSOID, BERN),
        { landingM: 2 * KM, durationMs: 15_000 },
        flat,
      ),
    ).toBe(2 * KM);
  });

  it("ignores ground that is not known yet", () => {
    expect(
      clearedLandingM(
        WGS84_ELLIPSOID,
        orbitStart(ZURICH, 10_100 * KM),
        orbitPose(WGS84_ELLIPSOID, BERN),
        { landingM: 2 * KM, durationMs: 15_000 },
        () => null,
      ),
    ).toBe(2 * KM);
  });
});
