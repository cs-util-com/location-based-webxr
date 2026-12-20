/**
 * The flight's replans: a changed target (the device's fix after the
 * press, a new link) or a changed landing (the target's height tile
 * arrives) replans the flight from the camera's current state, without
 * a jump or a kink. Pure: a `Flight` value in, a new one out; frames
 * and cameras by time.
 *
 * A replan starts a new `flight-path` from the camera as it is (its direction,
 * altitude, view and tilt), at its current speed (ramping up to a fresh
 * flight's cruise if slower). The new path's first velocity differs from the
 * camera's in direction, so a JOIN adds the difference back and lets it die out
 * over `joinMs`: a correction d(t) = dv x phi(t), phi(x) = x (1 - x/T)^3, with
 * phi(0) = 0, phi'(0) = 1 and phi(T) = phi'(T) = phi''(T) = 0, so position and
 * velocity are continuous at both ends and the acceleration at its end (a
 * Hermite join). Its size follows the velocity MISMATCH, small in the common
 * case (a slow hold turning into a fast flight); a cross-fade of the two
 * flights followed how far they drifted apart and dipped the speed by 14-26 %
 * there (measured). A replan within a join starts from the joined camera, so
 * joins nest; the old flight is never evaluated again.
 *
 * `clearedLandingM` raises a landing until the camera, wherever the landing
 * reaches it (half a metre per metre), clears the ground under it: at 45
 * degrees the camera lands about one landing altitude behind the target, over
 * ground the target's own height does not describe.
 *
 * @see flight-replan.ts.md
 */

import * as THREE from "three";
import type { Ellipsoid } from "3d-tiles-renderer";

import type { OrbitPose } from "./globe-camera.js";
import { obliqueCamera } from "./oblique-camera.js";
import { GLOBE_FLIGHT } from "./globe-flight.js";
import {
  FLIGHT_PATH,
  flightAt,
  planFlight,
  rampCruiseShare,
  viewFromCamera,
  type FlightFrame,
  type FlightPath,
  type FlightStart,
} from "./flight-path.js";

/**
 * A sample the landing moves by less than this per metre is out of the
 * landing's reach (the start, a plateau under it). Half a metre per metre:
 * on the travel curve a landing scales the whole descent a little, and at
 * 0.05 ground under the early path read as a shortfall over a small
 * sensitivity (a 9,800 m ridge under a 10 km start raised a 2 km landing
 * to 6 km); a final-approach window instead missed ridges just before the
 * dive.
 */
const MIN_LANDING_SENSITIVITY = 0.5;

export const FLIGHT_REPLAN = Object.freeze({
  /** How long a replan's velocity correction takes to die out, ms. */
  joinMs: 1_500,
  /**
   * The least height over the ground under the camera, m: the lab's
   * (`GLOBE_FLIGHT.clearanceM`, one value).
   */
  clearanceM: GLOBE_FLIGHT.clearanceM,
  /** A replanned flight lasts at least this, ms... */
  minDurationMs: 2_000,
  /** ...and at most this (one replanned path's length, as DEC-CF-5's cap), ms. */
  maxDurationMs: 60_000,
  /** Rounds of `clearedLandingM`'s raise (each samples the whole flight). */
  clearanceRounds: 6,
  /**
   * Samples per round of `clearedLandingM`: at 240 (one every 62 ms of a
   * 15 s flight) a ridge 2 km wide was cleared by 275 m, not 300 (measured
   * ridges); 960 clears it.
   */
  clearanceSamples: 960,
});

/**
 * A replan's velocity correction: the camera's old velocity minus the new
 * path's first one, as a rate of the altitude's logarithm and a ground
 * velocity (a rotation axis and radians per ms).
 */
interface FlightJoin {
  readonly atMs: number;
  /** How long the correction lasts: `joinMs`, or the flight if shorter. */
  readonly spanMs: number;
  readonly lnAltitudePerMs: number;
  /**
   * The lowest the correction may take the camera, m: the new landing, or
   * a bound on the lowest the old flight could reach, whichever is lower
   * (`joinFloorM`).
   */
  readonly floorM: number;
  readonly axis: THREE.Vector3 | null;
  readonly radiansPerMs: number;
}

/** A flight: its current path, and the join of its last replan (or null). */
export interface Flight {
  /**
   * The caller's ellipsoid, which every replan starts from; the path flies
   * over its own, lifted to its target's ground (`path.ellipsoid`).
   */
  readonly ellipsoid: Ellipsoid;
  readonly path: FlightPath;
  /** The clock time the path's time 0 is at, ms. */
  readonly startedAtMs: number;
  /** When the flight lands, ms. */
  readonly endsAtMs: number;
  readonly join: FlightJoin | null;
}

type PlanOptions = Parameters<typeof planFlight>[3];

/**
 * A replan's options: a flight's, without those the replan computes itself
 * (`replanTiming`): its duration and ramp follow from the camera's speed,
 * which is its start speed, and its timing says whether it brakes.
 */
type ReplanOptions = Omit<
  PlanOptions,
  "durationMs" | "startSpeed" | "rampMs" | "rampFromShare" | "brake"
>;

/** A flight from `start`, its time 0 at `atMs` (see `planFlight`). */
export function startFlight(
  ellipsoid: Ellipsoid,
  start: FlightStart,
  target: OrbitPose,
  options: PlanOptions,
  atMs: number,
): Flight {
  if (!Number.isFinite(atMs)) {
    throw new RangeError(`the start time must be finite, got ${atMs}`);
  }
  const path = planFlight(ellipsoid, start, target, options);
  return {
    ellipsoid,
    path,
    startedAtMs: atMs,
    endsAtMs: atMs + path.durationMs,
    join: null,
  };
}

/**
 * The join's shape: x (1 - x/T)^3 for x in [0, T], 0 outside (ms): slope
 * 1 at 0, and value, slope and curvature 0 at T, so the correction ends
 * without a jump in the acceleration either (the squared form left one
 * of 2 dv / T).
 */
function joinShape(x: number, t: number): number {
  if (!(x > 0) || x >= t) return 0;
  return x * (1 - x / t) ** 3;
}

/** The flight's frame at clock time `nowMs`, with its replan's join. */
export function flightFrameAt(flight: Flight, nowMs: number): FlightFrame {
  if (Number.isNaN(nowMs)) throw new RangeError("the time must be a number");
  // The end by the flight's own clock: a fractional duration made
  // (start + D) - start a hair short of D, and the last frame never done.
  const own = flightAt(
    flight.path,
    nowMs >= flight.endsAtMs
      ? flight.path.durationMs
      : nowMs - flight.startedAtMs,
  );
  const join = flight.join;
  const phi = join ? joinShape(nowMs - join.atMs, join.spanMs) : 0;
  if (!join || phi === 0) return own;
  // The join moves the CAMERA; the view is built from it (moving the view
  // and placing the camera behind it at a corrected altitude slid the
  // camera sideways).
  const angle = join.radiansPerMs * phi;
  const turn = (v: THREE.Vector3) =>
    join.axis ? v.clone().applyAxisAngle(join.axis, angle) : v.clone();
  const camera = turn(own.camera);
  const heading = turn(own.heading).projectOnPlane(camera).normalize();
  // Never below the replan's floor: the old descent carried into a nearly
  // level path took the camera up to 0.31 m under its landing (2026-10-08).
  const altitudeM = Math.max(
    own.altitudeM * Math.exp(join.lnAltitudePerMs * phi),
    Math.min(own.altitudeM, join.floorM),
  );
  const view = viewFromCamera(
    flight.path.ellipsoid,
    camera,
    heading,
    altitudeM,
    own.pitchDeg,
  );
  return {
    ...own,
    centre: view.centre,
    up: view.up,
    camera,
    heading,
    altitudeM,
    arcRad: view.centre.angleTo(flight.path.target),
  };
}

/**
 * The camera on a frame: `obliqueCamera` over the path's own (lifted)
 * surface, with the path's start tilt.
 */
function cameraOn(
  path: FlightPath,
  f: FlightFrame,
): { position: THREE.Vector3; quaternion: THREE.Quaternion } {
  const camera = obliqueCamera(
    path.ellipsoid,
    { direction: f.centre, up: f.up },
    f.altitudeM,
    f.pitchDeg,
  );
  const offset = new THREE.Quaternion().slerp(path.startOffset, f.startWeight);
  return {
    position: camera.position,
    quaternion: camera.quaternion.multiply(offset),
  };
}

/** The camera at clock time `nowMs`, on the joined frame. */
export function flightCameraAt(
  flight: Flight,
  nowMs: number,
): {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  altitudeM: number;
  done: boolean;
} {
  const f = flightFrameAt(flight, nowMs);
  return {
    ...cameraOn(flight.path, f),
    altitudeM: f.altitudeM,
    done: f.done,
  };
}

/**
 * The join from the camera's velocity at `atMs` (a difference of the old
 * flight, `differenceWindow`) to the new path's first one (a forward
 * difference).
 */
function joinFrom(old: Flight, atMs: number, path: FlightPath): FlightJoin {
  // On the old flight as `differenceWindow` says, forward on the new, each
  // from the replan's own point, with steps small against what each has
  // left.
  const w = differenceWindow(old, atMs);
  const p0 = flightCameraAt(old, atMs).position;
  const vOld = velocityAtEnd(
    (t) => flightCameraAt(old, t).position,
    w,
    w.backward,
  );
  const dtNew = Math.max(1e-4, Math.min(1, path.durationMs / 1000));
  const vNew = velocityAtEnd(
    (t) => cameraOn(path, flightAt(path, t)).position,
    { fromMs: 0, toMs: dtNew },
    false,
  );
  const dv = vOld.sub(vNew);
  const radial = p0.clone().normalize();
  const dRadial = dv.dot(radial);
  const ground = dv.clone().addScaledVector(radial, -dRadial);
  const axis = new THREE.Vector3().crossVectors(radial, ground);
  return {
    atMs,
    // Never past the landing: a join that outlived a short flight held the
    // landed camera below its landing (measured up to 1.6 %).
    spanMs: Math.min(FLIGHT_REPLAN.joinMs, path.durationMs),
    lnAltitudePerMs: dRadial / flightAt(path, 0).altitudeM,
    floorM: joinFloorM(old, atMs, path),
    axis: axis.length() > 1e-15 ? axis.normalize() : null,
    radiansPerMs: ground.length() / p0.length(),
  };
}

/**
 * The lowest a replan's join may take the camera (`FlightJoin.floorM`):
 * the new landing, or the lowest the old flight could reach, whichever is
 * lower, so a replan never takes the camera lower than its flight would
 * have gone. That is the old landing, the old path's start (a climb from a
 * landed camera starts below both landings) and, while the old join
 * lasts, its own floor (a replan in the join of a raised landing, the
 * camera still carrying the old descent). The old start lies before
 * `atMs`, so it can only lower the floor: a bound on the reach, not the
 * reach from `atMs` on. Each over the new path's surface: a revised
 * ground moves the surface the altitudes are measured from.
 * With the camera under the two landings alone, the floor held it at the
 * new path's own altitude and removed the join's whole radial correction:
 * the camera's velocity jumped by up to 70 % at the replan (the
 * chained-replan property).
 */
function joinFloorM(old: Flight, atMs: number, path: FlightPath): number {
  const lift = old.path.groundM - path.groundM;
  const oldJoin = joinAt(old, atMs);
  return Math.min(
    path.landingM,
    old.path.landingM + lift,
    flightAt(old.path, 0).altitudeM + lift,
    oldJoin ? oldJoin.floorM + lift : Infinity,
  );
}

/** The flight's join while it still moves the camera at `nowMs`, else null. */
function joinAt(flight: Flight, nowMs: number): FlightJoin | null {
  const join = flight.join;
  return join !== null && nowMs - join.atMs < join.spanMs ? join : null;
}

/**
 * The camera's speed at `nowMs` by the flight's measure (geodesic length
 * per ms: sqrt((d ln h)^2 + (ground / h)^2) / dt), by a difference over
 * `differenceWindow`.
 */
function speedAt(flight: Flight, nowMs: number): number {
  const w = differenceWindow(flight, nowMs);
  const dt = w.toMs - w.fromMs;
  const a = flightCameraAt(flight, w.fromMs);
  const b = flightCameraAt(flight, w.toMs);
  const da = a.position.clone().normalize();
  const db = b.position.clone().normalize();
  const ground =
    2 * Math.asin(Math.min(1, da.distanceTo(db) / 2)) * FLIGHT_PATH.radiusM;
  const h = (a.altitudeM + b.altitudeM) / 2;
  return Math.hypot(Math.log(b.altitudeM / a.altitudeM), ground / h) / dt;
}

/**
 * The step for a velocity by a difference at `nowMs` (`differenceWindow`
 * says which way): small against the time the flight has left (a replan
 * in its last milliseconds brakes hard, and a 1 ms difference misread that
 * by about 5 %), never past its start, and above the positions' rounding.
 * 1e-4 ms moves a camera at 1 m/ms by 0.1 mm, against 1e-9 m of float64 at
 * the Earth's radius; the second-order difference (`velocityAtEnd`, its
 * points half a step apart, weights 1, 4 and 3) carries 8 times that
 * rounding over the step instead of 2, still 1e-8 m against 1e-4 m.
 */
function differenceStepMs(flight: Flight, nowMs: number): number {
  const left = Math.max(flight.endsAtMs - nowMs, 0);
  const since = Math.max(nowMs - flight.startedAtMs, 0);
  return Math.max(1e-4, Math.min(1, left / 1000, since > 0 ? since : 1));
}

/**
 * The times a velocity at `nowMs` is taken between, and which way:
 * backward over `differenceStepMs` (`nowMs` its end), or forward over it
 * (`nowMs` its start) where that would reach before the start of a
 * replanned flight (one with a join). A replanned flight keeps
 * no history, so before its start it answers its first frame at rest; a
 * replan at its start or a fraction of a millisecond after (two replans in
 * one frame) read a speed of 0 and stopped the camera dead. A flight from
 * rest (no join) was at rest before its start, so it looks back.
 */
function differenceWindow(
  flight: Flight,
  nowMs: number,
): { fromMs: number; toMs: number; backward: boolean } {
  const dt = differenceStepMs(flight, nowMs);
  return flight.join && nowMs - dt < flight.startedAtMs
    ? { fromMs: nowMs, toMs: nowMs + dt, backward: false }
    : { fromMs: nowMs - dt, toMs: nowMs, backward: true };
}

/**
 * The velocity at one end of a window (its end when `backward`, else its
 * start): a second-order one-sided difference over the window's ends and
 * its middle. A plain difference reads the mean velocity over the window,
 * off by half the window times the acceleration, and the join carried that
 * error over: in a ramp from rest the camera's velocity jumped by 2.2 % at
 * a replan.
 */
function velocityAtEnd(
  at: (t: number) => THREE.Vector3,
  w: { fromMs: number; toMs: number },
  backward: boolean,
): THREE.Vector3 {
  const dt = w.toMs - w.fromMs;
  const first = at(w.fromMs);
  const middle = at(w.fromMs + dt / 2);
  const last = at(w.toMs);
  const v = backward
    ? first.addScaledVector(middle, -4).addScaledVector(last, 3)
    : first.multiplyScalar(-3).addScaledVector(middle, 4).sub(last);
  return v.divideScalar(dt);
}

/** The camera as a flight start: direction, heading, distance, view, tilt. */
function startFrom(flight: Flight, nowMs: number): FlightStart {
  const f = flightFrameAt(flight, nowMs);
  const cam = flightCameraAt(flight, nowMs);
  const direction = cam.position.clone().normalize();
  // The heading at the camera: towards the view's centre, or (looking
  // straight down) the frame's up.
  const ahead = f.centre.clone().sub(direction).projectOnPlane(direction);
  const up =
    ahead.length() > 1e-9
      ? ahead.normalize()
      : f.up.clone().projectOnPlane(direction).normalize();
  return {
    pose: { direction, up },
    distanceM: cam.position.length(),
    quaternion: cam.quaternion,
    pitchDeg: Math.min(90, Math.max(1e-6, f.pitchDeg)),
  };
}

/**
 * What a replan keeps of its flight unless its caller names another: the
 * beta and the landing angle (F1: a landing raise never changes the law
 * mid-flight, in its timing either), and the target's ground (DEC-R4-1: a
 * revised ground, or a new target's own, is named).
 */
function keptByReplan(
  flight: Flight,
  options: PlanOptions,
): Pick<PlanOptions, "meteorDeg" | "meteorLandDeg" | "groundM"> {
  return {
    meteorDeg: options.meteorDeg ?? flight.path.meteorDeg,
    meteorLandDeg: options.meteorLandDeg ?? flight.path.meteorLandDeg,
    groundM: options.groundM ?? flight.path.groundM,
  };
}

/**
 * The flight replanned at clock time `atMs` to `target` and
 * `options.landingM`, from the camera as it is. Its duration is its own:
 * the replanned path's cruise matches the camera's speed (within
 * `minDurationMs`-`maxDurationMs`), or it brakes from it. After landing
 * it starts from rest without a join. RangeError for a time before
 * the flight began.
 */
export function retargetFlight(
  flight: Flight,
  atMs: number,
  target: OrbitPose,
  options: ReplanOptions,
): Flight {
  if (!(Number.isFinite(atMs) && atMs >= flight.startedAtMs)) {
    throw new RangeError(
      `a replan must come after the flight began (${flight.startedAtMs} ms), got ${atMs}`,
    );
  }
  const landed = atMs >= flight.endsAtMs;
  const start = startFrom(flight, atMs);
  const speed = landed ? 0 : speedAt(flight, atMs);
  // What the replan computes, a caller passed past the type, is dropped:
  // the probe that measures the new path plans without it too.
  const {
    durationMs: _durationMs,
    startSpeed: _startSpeed,
    rampMs: _rampMs,
    rampFromShare: _rampFromShare,
    brake: _brake,
    ...asked
  } = options as PlanOptions;
  const kept = { ...asked, ...keptByReplan(flight, asked) };
  const timing = replanTiming(flight, atMs, start, target, kept, speed);
  const path = planFlight(flight.ellipsoid, start, target, {
    ...kept,
    durationMs: timing.durationMs,
    rampMs: timing.rampMs,
    rampFromShare: timing.rampFromShare,
    brake: timing.brake ?? false,
    ...(timing.settleLength === undefined
      ? {}
      : { settleLength: timing.settleLength }),
    startSpeed: speed,
  });
  return {
    ellipsoid: flight.ellipsoid,
    path,
    startedAtMs: atMs,
    endsAtMs: atMs + path.durationMs,
    join: landed ? null : joinFrom(flight, atMs, path),
  };
}

/** A path without a cruise brakes throughout the flight. */
function isSettling(flight: Flight, atMs: number): boolean {
  return (
    flight.path.cruise === null ||
    atMs >= flight.startedAtMs + flight.path.cruise.toMs
  );
}

/**
 * The replanned flight's duration.
 * - Its cruise runs at the larger of the OLD flight's cruise (so a replan
 *   that changes nothing changes nothing, in the press's ramp included)
 *   and a fresh flight's from here (L + settle over the default
 *   duration), so a replan out of the hold's slow cruise flies on at a
 *   normal pace (found by CF3: copying the instant speed crawled at 0.16
 *   e-folds per second, about a minute from 8,500 km).
 * - From the clock's formula v = (L + settle - s0 x ramp / 2) / (D - ramp
 *   / 2): D = (L + settle - s0 x ramp / 2) / v + ramp / 2.
 * - A path too short to reach that cruise from the camera's speed s0 (a
 *   replan in the final settle) decelerates from s0 instead, over D = 2L /
 *   s0, as a constant braking would: it re-accelerated and settled again,
 *   and dipped up to 7.6 m under a 1 km landing (measured).
 * - The ramp to that cruise: the old flight's own remaining ramp when it is
 *   still ramping to the same cruise, out of its join, and the duration is
 *   not clamped (so a replan in the press's ramp changes nothing), else a
 *   ramp as long as the speed gap's share of
 *   `FLIGHT_PATH.rampMs` (none when the speeds already match).
 * - A cruise is clamped between `minDurationMs` and `maxDurationMs`, with
 *   its ramp sized again for the resulting cruise (`clampedTiming`).
 *   Braking may take less time to avoid capping the start speed.
 *   A path with zero length and no cruise speed takes `minDurationMs`.
 */
function replanTiming(
  flight: Flight,
  atMs: number,
  start: FlightStart,
  target: OrbitPose,
  options: PlanOptions,
  speed: number,
): {
  durationMs: number;
  rampMs: number;
  rampFromShare: number;
  brake?: boolean;
  settleLength?: number;
} {
  const probe = planFlight(flight.ellipsoid, start, target, options);
  const length = probe.geodesicLength;
  // The same destination (a new landing at most): its settle keeps the old
  // flight's length, so it starts where the old one would have; a new
  // place settles as a fresh flight would.
  const sameDestination =
    flight.path.target.distanceTo(target.direction.clone().normalize()) *
      FLIGHT_PATH.radiusM <
    Math.max(options.landingM, 1_000);
  const settle =
    sameDestination && flight.path.settleLength > 0
      ? Math.min(flight.path.settleLength, length)
      : Math.min(
          Math.log(options.settleFactor ?? FLIGHT_PATH.settleFactor),
          length / 3,
        );
  const fresh = (length + settle) / FLIGHT_PATH.durationMs;
  const v = Math.max(flight.path.cruiseSpeed, fresh);
  const ramp = replanRamp(flight, atMs, speed, v);
  const c = rampCruiseShare(ramp.rampFromShare);
  const cruiseLength =
    length - ramp.rampMs * (speed * (1 - c) + v * c) - settle;
  // Braking on only towards the same destination (a new place reached from
  // the old settle, a fix late in the hold, crawled for up to 60 s).
  const settling = sameDestination && isSettling(flight, atMs);
  if (speed > 0 && (settling || cruiseLength < 0)) {
    // Braking on from the camera's speed, as the old flight was: a Hermite
    // from that speed to rest over 2L / s0 (constant braking's length).
    const braking = (2 * length) / speed;
    return {
      durationMs: Math.min(FLIGHT_REPLAN.maxDurationMs, Math.max(1, braking)),
      rampMs: 0,
      rampFromShare: 0,
      brake: true,
    };
  }
  const keptSettle = sameDestination ? { settleLength: settle } : {};
  // A repeated landing can have zero length and no cruise to divide by.
  if (v === 0) {
    return { durationMs: FLIGHT_REPLAN.minDurationMs, ...ramp, ...keptSettle };
  }
  const d =
    (length + settle - speed * ramp.rampMs * (1 - c)) / v +
    ramp.rampMs * (1 - c);
  return {
    ...clampedTiming(length + settle, d, speed, ramp),
    ...keptSettle,
  };
}

/** Rounds of `clampedTiming`'s fixed point between the cruise and the ramp. */
const CLAMPED_RAMP_ROUNDS = 4;

/**
 * A cruising replan's duration `d` (`replanTiming`) clamped to
 * `minDurationMs`-`maxDurationMs`, with its ramp. A clamp changes the
 * cruise the clock flies over the duration (`flightClock`'s v), so the
 * ramp is then sized again for THAT cruise's gap to the camera's speed
 * `s0`. Sized for the cruise before the clamp, a short path raised to
 * `minDurationMs` ramped to a cruise 26 % slower in 0.15 ms (a property
 * counterexample, a replan back behind the camera). The cruise depends on
 * the ramp (v = (`total` - s0 x ramp (1 - c)) / (D - ramp (1 - c))) and
 * the ramp on the cruise's gap; a ramp of at most `rampMs` moves the
 * cruise of a flight of at least `minDurationMs` little, so a few rounds
 * settle it.
 */
function clampedTiming(
  total: number,
  d: number,
  s0: number,
  ramp: { rampMs: number; rampFromShare: number },
): { durationMs: number; rampMs: number; rampFromShare: number } {
  const durationMs = Math.min(
    FLIGHT_REPLAN.maxDurationMs,
    Math.max(FLIGHT_REPLAN.minDurationMs, d),
  );
  if (durationMs === d) return { durationMs, ...ramp };
  let next = ramp;
  for (let round = 0; round < CLAMPED_RAMP_ROUNDS; round++) {
    // As `flightClock` flies it: the ramp at most a quarter of the flight.
    const rampMs = Math.min(next.rampMs, durationMs / 4);
    const c = rampCruiseShare(next.rampFromShare);
    const cruise =
      (total - s0 * rampMs * (1 - c)) / (durationMs - rampMs * (1 - c));
    if (!(cruise > 0)) break;
    next = {
      rampMs: FLIGHT_PATH.rampMs * Math.min(1, Math.abs(cruise - s0) / cruise),
      rampFromShare: 0,
    };
  }
  return { durationMs, ...next };
}

/**
 * The ramp from the camera's speed to the cruise `v` (see `replanTiming`):
 * the old ramp's own tail while it is still ramping to the same cruise
 * and the camera flies the old path's own speed, else the speed gap's
 * share of a full ramp. In a join the camera's speed carries the join's
 * correction too, a gap the tail is not sized for: its last microseconds
 * ramped a gap of several percent, and the camera's velocity jumped by up
 * to 6.8 % over a 2 us step.
 */
function replanRamp(
  flight: Flight,
  atMs: number,
  speed: number,
  v: number,
): { rampMs: number; rampFromShare: number } {
  const span = flight.path.cruise?.fromMs ?? 0;
  const elapsed = atMs - flight.startedAtMs;
  if (
    elapsed < span &&
    v === flight.path.cruiseSpeed &&
    joinAt(flight, atMs) === null
  ) {
    const x0 = flight.path.rampFromShare;
    return {
      rampMs: span - elapsed,
      rampFromShare: x0 + ((1 - x0) * elapsed) / span,
    };
  }
  if (!(v > 0)) return { rampMs: 0, rampFromShare: 0 };
  return {
    rampMs: FLIGHT_PATH.rampMs * Math.min(1, Math.abs(v - speed) / v),
    rampFromShare: 0,
  };
}

/**
 * The least landing (at or above `options.landingM`) at which the camera's
 * flight from `start`, wherever the landing reaches it (it moves there by
 * half a metre per metre or more), stays `clearanceM` over `groundAt` (the
 * ground's height under a direction, m; null where it is not known yet,
 * which is ignored). Raises the landing by the worst shortfall, replans,
 * and repeats, `clearanceRounds` times at most.
 */
export function clearedLandingM(
  ellipsoid: Ellipsoid,
  start: FlightStart,
  target: OrbitPose,
  options: PlanOptions,
  groundAt: (direction: THREE.Vector3) => number | null,
): number {
  let landingM = options.landingM;
  for (let round = 0; round < FLIGHT_REPLAN.clearanceRounds; round++) {
    const raise = landingRaiseM(
      ellipsoid,
      start,
      target,
      options,
      landingM,
      groundAt,
    );
    if (raise <= 0) return landingM;
    landingM += raise;
  }
  return landingM;
}

/**
 * The landing raise one round of `clearedLandingM` needs: the worst
 * shortfall under the camera divided by how much the camera there rises
 * with the landing (a second plan 1 m higher), counting only samples the
 * landing moves (a start already too low over a plateau, which no
 * landing changes, was added again every round).
 */
function landingRaiseM(
  ellipsoid: Ellipsoid,
  start: FlightStart,
  target: OrbitPose,
  options: PlanOptions,
  landingM: number,
  groundAt: (direction: THREE.Vector3) => number | null,
): number {
  const path = planFlight(ellipsoid, start, target, { ...options, landingM });
  const higher = planFlight(ellipsoid, start, target, {
    ...options,
    landingM: landingM + 1,
  });
  let raise = 0;
  for (let i = 0; i <= FLIGHT_REPLAN.clearanceSamples; i++) {
    const share = i / FLIGHT_REPLAN.clearanceSamples;
    const f = flightAt(path, share * path.durationMs);
    const g = flightAt(higher, share * higher.durationMs);
    const sensitivity = g.altitudeM - f.altitudeM;
    if (!(sensitivity > MIN_LANDING_SENSITIVITY)) continue;
    const ground = groundAt(
      obliqueCamera(
        path.ellipsoid,
        { direction: f.centre, up: f.up },
        f.altitudeM,
        f.pitchDeg,
      ).position.normalize(),
    );
    if (ground === null || !Number.isFinite(ground)) continue;
    // The ground is over the caller's ellipsoid; the altitude over the
    // path's, lifted by its target's ground (DEC-R4-1).
    const short =
      ground + FLIGHT_REPLAN.clearanceM - (f.altitudeM + path.groundM);
    raise = Math.max(raise, short / sensitivity);
  }
  return raise;
}
