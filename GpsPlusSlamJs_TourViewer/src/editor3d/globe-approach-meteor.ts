/**
 * The editor's approach flight on opening a tour: the globe's own meteor
 * (the shared pin flight through `createGlobeApproach` and
 * `createGlobeLandingFlight`, one set of rules with the globe lab), from
 * high above down to close to the tour, on the editor's camera. It is the
 * `ApproachDriver` the approach's run (`globe-approach-run.ts`) drives.
 *
 * - One continuous trajectory: out on the meteor's line from the south
 *   where the globe lab's intro zooms out to (`meteorStartAltitudeM`: the
 *   whole Earth in view at the page's aspect; `startKm` overrides it),
 *   entering `meteorDeg` below the tour's horizon and landing
 *   at `meteorLandDeg`, `landAglM` over the tour's ground. The landing and
 *   its settle are the flight's own; the editor adds none.
 * - It lands `APPROACH_MS` after its second frame at the latest and waits
 *   for nothing that loads: what is missing streams in after the landing.
 *   It speeds up as the lab's meteor does (`METEOR_PACE`), on a clock that
 *   runs fast high up and eases to the lab's own by the landing
 *   (`approachClockMs`), so the whole flight fits that time and the view
 *   turns to the tour no faster than in the lab.
 * - It places the camera only (`placeCameraEcef`), never the view's frame:
 *   the frame follows the camera through the view's own recentring, and
 *   is no longer moved per frame.
 * - Reduced motion: a cut to the flight's end view, no flight.
 * - `retarget`: a new leg from the camera as it is, continuous in position,
 *   direction and speed; refused low over the tour for higher ground.
 * - `durationMs` (the page's checks only) sets another length.
 *
 * @see globe-approach-meteor.ts.md
 */
import * as THREE from "three";
import {
  GLOBE_INTRO,
  METEOR_PACE,
  createApproachDrive,
  createGlobeApproach,
  createGlobeLandingFlight,
  globeViewFitM,
  globeZoomOutLimitM,
  pinEnd,
  type GlobeView,
} from "gps-plus-slam-globe/view";

import type { ApproachDriver } from "./globe-approach-run.js";

const DEG = Math.PI / 180;

/**
 * The longest the approach may last, from its second frame to its landing
 * (page ms): long enough to be one gentle flight from the whole Earth down
 * to the tour, short enough that a first visitor is not left watching a
 * planet.
 */
export const APPROACH_MS = 15_000;

/**
 * How long the flight keeps its first slow pace before it speeds up (ms on
 * the flight's clock): sped up from its first frame, the camera's speed
 * grew by about a tenth from one frame to the next, a jerk.
 */
const SLOW_START_MS = 2_000;

/**
 * What the slow start and the pace's ramp add to the path's length at a
 * full pace (ms on the flight's clock). At the slowest the start flies at
 * `PIN_FLIGHT.minRate` (0.05) and the ramp then lags by `METEOR_PACE.lagMs`,
 * so at most (1 - 0.05) * (2,000 + 5,000) = 6,650, and a little over: the
 * flight's end lies just within its time, and it lands on the frame that
 * reaches it, so after its time by less than one frame.
 */
const SPEED_UP_MS = 6_700;

/**
 * The clock's pace at the landing, as a share of its even pace over
 * `APPROACH_MS`. An evenly fast clock would hurry the last seconds as much
 * as the crossing from space, and it is there that the view turns down to
 * the tour: at 0.6 it turns no faster than the lab's own bound.
 */
const LANDING_PACE = 0.6;

/** How long the clock takes from the landing's time back to the page's own
 *  pace (ms), for a flight that a pick on the way made longer. */
const EASE_BACK_MS = 3_000;

/**
 * The flight's clock (ms) `pageMs` after the second frame, for a flight of
 * `flightMs` flown in `durationMs`: it starts fast and slows evenly to
 * `LANDING_PACE`. After the landing's time (a pick on the way flies longer)
 * it eases to the page's own pace, so the new leg is not flown slowly.
 */
function approachClockMs(
  pageMs: number,
  flightMs: number,
  durationMs: number,
): number {
  const share = pageMs / durationMs;
  // The clock's ms per whole duration, at the end and at the start.
  const endPace = LANDING_PACE * APPROACH_MS;
  const startPace = 2 * flightMs - endPace;
  if (share < 1) {
    return share * startPace - (share * share * (startPace - endPace)) / 2;
  }
  const overMs = (share - 1) * APPROACH_MS;
  const easedMs = Math.min(overMs, EASE_BACK_MS);
  // The time not flown at the full pace while it eases back.
  const lostMs =
    (1 - LANDING_PACE) * (easedMs - (easedMs * easedMs) / (2 * EASE_BACK_MS));
  return flightMs + overMs - lostMs;
}

/**
 * How long a leg to a place picked on the way may take, by the length of
 * its path (`geodesicLength`, the measure the flight's speed is judged by:
 * one per e-fold of the height and one per height flown sideways). Under a
 * kilometre the flight plans to brake from the camera's speed, and just
 * before the landing the camera is almost at rest: up to a minute for 20 m.
 * A leg planned for longer than this runs its clock faster (`paceLeg`). It
 * is a little more than the flight plans at its own cruise (about 1 s per
 * 1.5 of length), so a leg that does not brake keeps its own time.
 */
const LEG_LEAST_MS = 2_000;
const LEG_MS_PER_LENGTH = 650;

/** How fast a leg's clock may gain or lose pace (per second, as an
 *  exponent): 3.4 % a frame at 60 Hz, half of what the flight's own speed
 *  may change by. */
const LEG_GAIN_PER_S = 2;

/** A leg's clock gains no pace that would turn the view faster than this
 *  (deg/s): under the 10 the whole flight is held to, as the turn is seen
 *  one frame late. */
const LEG_TURN_DEG_PER_S = 8;

/** The meteor's knobs (the link's, `globe-switch.ts`). */
export interface MeteorKnobs {
  /** The angle it enters at, below the tour's horizon (deg). */
  readonly meteorDeg: number;
  /** The angle it lands at, held over the final stretch (deg). */
  readonly meteorLandDeg: number;
  /** The landing's height over the tour's ground (m). */
  readonly landAglM: number;
  /** The start height (km over the ellipsoid), or null: the lab's
   *  zoom-out distance (`meteorStartAltitudeM`). */
  readonly startKm: number | null;
}

/** The aspect read for one that is not a positive number (a landscape
 *  screen): the page estimates it before its box is laid out. */
const FALLBACK_ASPECT = 16 / 9;

/**
 * The approach's start height (m over the ellipsoid of equatorial radius
 * `radiusM`): `startKm` when the link names one, else where the globe
 * lab's intro zooms out to at a view of `fovYDeg` and `aspect`: the
 * intro's farthest distance (`GLOBE_INTRO.maxKm` from the centre), and
 * never under twice the distance at which the whole globe fits
 * (`globeZoomOutLimitM`, the limit the controls hold). A narrow view (a
 * portrait phone) starts farther, so the Earth fits its width.
 */
export function meteorStartAltitudeM(options: {
  readonly radiusM: number;
  readonly fovYDeg: number;
  readonly aspect: number;
  readonly startKm: number | null;
}): number {
  if (options.startKm !== null) return options.startKm * 1000;
  const aspect =
    Number.isFinite(options.aspect) && options.aspect > 0
      ? options.aspect
      : FALLBACK_ASPECT;
  const { radiusM, fovYDeg } = options;
  const centreM = globeZoomOutLimitM({
    maxM: GLOBE_INTRO.maxKm * 1000,
    radiusM,
    fovYDeg,
    aspect,
    fitM: globeViewFitM({ radiusM, fovYDeg, aspect }),
  });
  return centreM - radiusM;
}

/** A place, degrees. */
interface Place {
  readonly lat: number;
  readonly lng: number;
}

/** The meteor comes from this far south of the tour (deg): it looks
 *  north, at the sunlit side of what it flies to in the northern half. */
const FROM_SOUTH_DEG = 30;

/** The globe view as the flight uses it: its camera, never its frame. */
type MeteorView = Pick<
  GlobeView,
  "camera" | "ecefCamera" | "placeCameraEcef" | "fitDistance"
>;

type Ellipsoid = Parameters<typeof createGlobeApproach>[0];

/** Whether a pin flight's phase moves the camera: approaching or descending. */
export function isFlyingPhase(phase: string | undefined): boolean {
  return phase === "approaching" || phase === "descending";
}

/**
 * A ground height the flight accepts: finite and not below the ellipsoid.
 * A tour below it (the Dead Sea) lands its landing height over the
 * ellipsoid: higher over its own ground by that much, never under it.
 */
const groundOf = (m: number | null): number =>
  m !== null && Number.isFinite(m) ? Math.max(0, m) : 0;

/**
 * The meteor approach to `tour` (its ground `groundM`, m over the
 * ellipsoid) on `view`'s camera, placed out on its line at once.
 * `reliefGroundM` is the relief's finest height at a place (null where none
 * is loaded; the landing follows it).
 * `now` is the page clock (default `performance.now`).
 */
export function createMeteorApproach(deps: {
  readonly ellipsoid: Ellipsoid;
  readonly view: MeteorView;
  readonly controls: { release(): void };
  readonly tour: Place;
  readonly groundM: number;
  readonly knobs: MeteorKnobs;
  readonly reliefGroundM: (place: Place) => number | null;
  readonly reducedMotion: boolean;
  /** The view's aspect, as the page expects it at the first frame. */
  readonly aspect: number;
  /** Restarts the speed streaks where the flight places the camera. */
  readonly resetSpeed?: () => void;
  readonly durationMs?: number;
  readonly now?: () => number;
}): ApproachDriver {
  const { ellipsoid, view, knobs, tour } = deps;
  /** The start height (m over the ellipsoid). */
  const startM = meteorStartAltitudeM({
    radiusM: ellipsoid.radius.x,
    fovYDeg: view.camera.fov,
    aspect: deps.aspect,
    startKm: knobs.startKm,
  });
  const pageNow = deps.now ?? (() => performance.now());
  const groundM = groundOf(deps.groundM);
  /** When the second frame began (page ms), null before: the first one
   *  compiles the shaders, and its stall is no part of the flight. */
  let startedAt: number | null = null;
  let firstDrawn = false;
  /** The clock's time while a frame is flown in two steps, else null. */
  let heldMs: number | null = null;
  /** The whole flight's length on its own clock (ms), set once its path is
   *  known, before the first frame. */
  let flightMs = 0;
  const durationMs =
    deps.durationMs !== undefined && deps.durationMs > 0
      ? deps.durationMs
      : APPROACH_MS;
  /** What a leg planned too long has gained on the flight's clock (ms), and
   *  the pace it gains it at (1: none). */
  let legExtraMs = 0;
  let legPace = 1;
  /** The leg's planned time over the time it may take (1 or less: its own
   *  pace), and the flight that was planned for. */
  let legWanted = 1;
  let legFlight: unknown = null;
  /** Where the flight goes: the tour, or the last place it took. */
  let goal = tour;
  /** Whether a place was picked on the way: the plain flight has its time. */
  let picked = false;
  /** The last frame's time (page ms) and view. */
  let frameAt: number | null = null;
  const viewBefore = new THREE.Quaternion();
  /** The flight's clock: 0 until the second frame. */
  const clock = () =>
    heldMs ??
    (startedAt === null
      ? 0
      : approachClockMs(pageNow() - startedAt, flightMs, durationMs) +
        legExtraMs);
  const placeCameraEcef = (p: THREE.Vector3, q: THREE.Quaternion) => {
    view.placeCameraEcef(p, q);
  };

  const approach = createGlobeApproach(ellipsoid, {
    // The intro is never flown here (the flight starts at once): its sun,
    // fit and zoom-out are only read by the intro's spin and fly-in.
    sunEcef: () => new THREE.Vector3(1, 0, 0),
    fitDistance: () => view.fitDistance(),
    zoomOutM: () => startM,
    now: clock,
  });
  approach.restart(0, {
    url: tour,
    spinMs: 0,
    turnMs: 0,
    maxKm: startM / 1000,
    turnCap: 0,
    pitchLow: 0,
  });
  const drive = createApproachDrive({
    approach,
    placeCameraEcef,
    fitDistance: () => view.fitDistance(),
  });
  const landing = createGlobeLandingFlight({
    approach,
    ellipsoid,
    controls: deps.controls,
    ecefCamera: () => view.ecefCamera(),
    placeCameraEcef,
    resetSpeed: () => deps.resetSpeed?.(),
    groundOf: () => ({
      groundM,
      source: "tour",
      done: Promise.resolve(),
    }),
    drawnGroundM: (m) => m,
    reliefGroundM: (place) => {
      const m = deps.reliefGroundM(place);
      return m === null ? null : groundOf(m);
    },
    diveFloorM: () => 0,
    now: clock,
  });
  /** The pin flight's gate: open once the slow start is over, whatever
   *  still loads. */
  const progress = () => (clock() >= SLOW_START_MS ? 1 : 0);
  let slowStartOver = false;
  const step = () => {
    landing.followGround(progress);
    drive(clock());
  };

  /** The leg's pace for the time it may take, worked out again when the
   *  flight is planned anew (a pick, or the relief's ground after one). */
  const planLeg = () => {
    const pin = approach.pinFlight;
    const flight = pin?.flight ?? null;
    if (!picked || !pin || flight === null || flight === legFlight) return;
    legFlight = flight;
    legWanted =
      (flight.endsAtMs - pin.clockMs) /
      (LEG_LEAST_MS + LEG_MS_PER_LENGTH * flight.path.geodesicLength);
  };
  /** After a frame: the leg's pace for the next one, up towards
   *  `legWanted`, held where the view turns too fast. */
  const paceLeg = (ms: number) => {
    planLeg();
    if (!(ms > 0)) return;
    const turnedDeg = viewBefore.angleTo(view.ecefCamera().quaternion) / DEG;
    const turnDegPerS = (turnedDeg / ms) * 1000;
    const gain = Math.exp((LEG_GAIN_PER_S * ms) / 1000);
    const wanted = Math.min(
      Math.max(legWanted, legPace / gain),
      turnDegPerS > LEG_TURN_DEG_PER_S
        ? (legPace * LEG_TURN_DEG_PER_S) / turnDegPerS
        : legPace * gain,
    );
    legPace = Math.max(1, wanted);
  };

  // Out on the meteor's line from the south, before the first frame.
  const fromLatDeg = Math.max(-89, tour.lat - FROM_SOUTH_DEG);
  view.placeCameraEcef(
    ellipsoid.getCartographicToPosition(
      fromLatDeg * DEG,
      tour.lng * DEG,
      startM,
      new THREE.Vector3(),
    ),
    new THREE.Quaternion(),
  );
  landing.locate(tour);
  landing.fly(
    tour,
    {
      landAglM: knobs.landAglM,
      meteorDeg: knobs.meteorDeg,
      meteorLandDeg: knobs.meteorLandDeg,
      paceLagMs: METEOR_PACE.lagMs,
      paceStages: METEOR_PACE.stages,
      // The fixed dive's, unused by the continuous flight.
      landKm: knobs.landAglM / 1000,
      diveMs: 0,
    },
    { fromAltitudeM: startM },
  );
  flightMs =
    SPEED_UP_MS + (approach.pinFlight?.flight?.path.durationMs ?? APPROACH_MS);
  /** Whether reduced motion cut to the end, or the creator took the
   *  camera: the flight places it no more. */
  let cut = false;
  const endAglM = knobs.landAglM;
  const topAglM = Math.max(startM - groundM, endAglM * 1.0001);

  return {
    durationMs: deps.reducedMotion ? 0 : durationMs,
    start() {
      if (!deps.reducedMotion || cut) return;
      cut = true;
      // The end of the flight over the ground as known now.
      landing.followGround(() => 1);
      const end = approach.pinFlight && pinEnd(approach.pinFlight);
      if (end) placeCameraEcef(end.position, end.quaternion);
      approach.yieldToUser(clock());
    },
    drive() {
      if (cut) return false;
      if (firstDrawn) startedAt ??= pageNow();
      firstDrawn = true;
      const now = pageNow();
      const frameMs = frameAt === null ? 0 : now - frameAt;
      frameAt = now;
      legExtraMs += (legPace - 1) * frameMs;
      viewBefore.copy(view.ecefCamera().quaternion);
      if (!slowStartOver && clock() >= SLOW_START_MS) {
        // The frame over the slow start's end, in two steps: one step flies
        // all of it at the slow pace, and a long frame would land late.
        slowStartOver = true;
        heldMs = SLOW_START_MS;
        step();
        heldMs = null;
      }
      step();
      paceLeg(frameMs);
      return isFlyingPhase(approach.pinFlight?.phase);
    },
    retarget(place, toGroundM) {
      const before = approach.pinFlight?.flight ?? null;
      landing.retarget(place, groundOf(toGroundM));
      const now = approach.pinFlight?.flight ?? null;
      // A leg taken is a flight planned anew; else the landing goes on
      // following the ground of the place it still flies to.
      if (now === null || now === before) {
        landing.locate(goal);
        return false;
      }
      goal = place;
      picked = true;
      return true;
    },
    takeOver() {
      cut = true;
      approach.yieldToUser(clock());
    },
    bar(altitudeKm) {
      const h = altitudeKm * 1000 - groundM;
      if (!Number.isFinite(h)) return 0;
      const k =
        1 -
        Math.log(Math.max(h, endAglM) / endAglM) / Math.log(topAglM / endAglM);
      return Math.min(1, Math.max(0, k));
    },
  };
}
