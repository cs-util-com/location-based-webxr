/**
 * Why these tests matter: the editor's approach is the globe's own meteor
 * flight (the shared pin flight, one set of rules with the globe lab), run
 * on the editor's camera. These tests fly it as the page does, at 60 Hz on
 * a stand-in view, and check at the editor's end:
 * - one continuous trajectory from high above to close to the tour,
 *   entering shallow and landing at the landing angle, turning gently, its
 *   speed changing by a bounded ratio from frame to frame over the whole
 *   flight (the globe lab's `METEOR_PACE`, on a faster clock);
 * - it lands within `APPROACH_MS` of its second frame, wherever it starts
 *   and whatever still loads;
 * - it flies only while approaching or descending;
 * - a tour below the ellipsoid lands over the ellipsoid;
 * - reduced motion is a cut to the end view;
 * - a pick mid-flight is a new leg from the camera as it is, and one just
 *   before the landing takes its time by its length, not a minute;
 * - the bar follows the height and only rises;
 * - the flight places the camera only, never the view's frame (the frame
 *   is no longer moved per frame);
 * - without a startKm it starts where the globe lab's intro zooms out to,
 *   the whole Earth in view at every aspect (phone portrait and landscape,
 *   desktop), still at the meteor's pace; it restarts the speed streaks
 *   where it places the camera.
 * The flight's own maths is swept over places and knobs in the globe
 * package (`pin-flight-meteor-entry.test.ts`); here three places times three knob settings.
 */
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { GLOBE_INTRO, globeViewFitM } from "gps-plus-slam-globe/view";
import { WGS84_ELLIPSOID } from "gps-plus-slam-globe/test-utils/view-pose";

import { GLOBE_SWITCH, readGlobeSwitch } from "../editor/globe-switch.js";
import {
  APPROACH_MS,
  isFlyingPhase,
  meteorStartAltitudeM,
  type MeteorKnobs,
} from "./globe-approach-meteor.js";
import {
  approachOf,
  DEFAULTS,
  DESKTOP,
  DT,
  flyFrames,
  GROUND_M,
  MUNICH,
  type Approach,
} from "./test-support/approach-flight.js";

const DEG = Math.PI / 180;
/** Marienplatz, a high-latitude goal (Tromso) and one across the date
 *  line (Taveuni, Fiji): the meteor comes from the south, so the far north
 *  and the 180th meridian are where its line could go wrong. */
const PLACES = [
  { name: "Marienplatz", place: MUNICH },
  { name: "Tromso", place: { lat: 69.6492, lng: 18.9553 } },
  { name: "the date line", place: { lat: -16.8, lng: -179.98 } },
] as const;
/** The aspects the start is checked at: a phone in portrait and in
 *  landscape, a desktop, a square. */
const ASPECTS = [
  { name: "phone portrait", aspect: 390 / 844 },
  { name: "phone landscape", aspect: 844 / 390 },
  { name: "desktop", aspect: 16 / 9 },
  { name: "square", aspect: 1 },
] as const;
const RADIUS_M = WGS84_ELLIPSOID.radius.x;
/** The start height of `knobs` at `aspect` (km over the ellipsoid). */
const startKmOf = (knobs: MeteorKnobs, aspect = DESKTOP) =>
  meteorStartAltitudeM({
    radiusM: RADIUS_M,
    fovYDeg: 50,
    aspect,
    startKm: knobs.startKm,
  }) / 1000;
const SETTINGS: readonly MeteorKnobs[] = [
  DEFAULTS,
  { ...DEFAULTS, meteorLandDeg: 60 },
  { ...DEFAULTS, meteorDeg: 30, meteorLandDeg: 45, startKm: 65_000 },
];

interface Frame {
  readonly t: number;
  readonly position: THREE.Vector3;
  readonly view: THREE.Vector3;
}

/** Flies at 60 Hz from `fromMs` until it lands (or `maxMs`). */
function fly(
  a: Approach,
  { fromMs = 0, maxMs = 120_000, at = new Map<number, () => void>() } = {},
): { frames: Frame[]; landedAt: number | null } {
  const frames: Frame[] = [];
  const events = [...at.entries()].sort((x, y) => x[0] - y[0]);
  for (let t = fromMs; t < maxMs; t += DT) {
    while (events.length && (events[0]?.[0] ?? Infinity) <= t) {
      events.shift()?.[1]();
    }
    a.clock.t = t;
    if (t === fromMs) a.driver.start(t);
    const flying = a.driver.drive(t);
    frames.push({
      t,
      position: a.view.camera.position.clone(),
      view: new THREE.Vector3(0, 0, -1).applyQuaternion(
        a.view.camera.quaternion,
      ),
    });
    if (!flying) return { frames, landedAt: t };
  }
  return { frames, landedAt: null };
}

/** The tour's point at its ground, ECEF. */
const pointOf = (place: { lat: number; lng: number }, heightM = GROUND_M) =>
  WGS84_ELLIPSOID.getCartographicToPosition(
    place.lat * DEG,
    place.lng * DEG,
    heightM,
    new THREE.Vector3(),
  );

/** The view's angle below the tour's horizontal, degrees. */
function angleBelow(
  view: THREE.Vector3,
  place: { lat: number; lng: number } = MUNICH,
): number {
  const n = WGS84_ELLIPSOID.getCartographicToNormal(
    place.lat * DEG,
    place.lng * DEG,
    new THREE.Vector3(),
  );
  return Math.asin(-view.dot(n)) / DEG;
}

const reachOf = (k: MeteorKnobs) =>
  k.landAglM / Math.sin(k.meteorLandDeg * DEG);

const step = (frames: readonly Frame[], i: number) =>
  (frames[i]?.position ?? new THREE.Vector3()).distanceTo(
    frames[i - 1]?.position ?? new THREE.Vector3(),
  );

const turnRate = (frames: readonly Frame[], i: number) =>
  ((frames[i - 1]?.view ?? new THREE.Vector3()).angleTo(
    frames[i]?.view ?? new THREE.Vector3(),
  ) /
    DEG /
    DT) *
  1000;

/**
 * The largest ratio of one frame's step to the one before (either way
 * round) over the whole flight, among the steps of at least 1 % of the
 * flight's longest (two steps near rest, the first frames and the last
 * before the landing, measure rounding, not a jerk).
 */
function worstSpeedRatio(frames: readonly Frame[]): number {
  const steps = frames.slice(1).map((_, i) => step(frames, i + 1));
  const least = 0.01 * Math.max(...steps);
  let worst = 1;
  for (let i = 1; i < steps.length; i++) {
    const a = steps[i - 1] ?? 0;
    const b = steps[i] ?? 0;
    if (a < least || b < least) continue;
    worst = Math.max(worst, a / b, b / a);
  }
  return worst;
}

/**
 * The speed's bound, as the globe package's sweep
 * (`pin-flight-meteor-entry.test.ts`): the meteor's pace measures about
 * 1.065 there, the pace it replaced (800 ms in one stage) 1.23-1.25.
 */
const SPEED_RATIO = 1.08;

/** The altitude over the ellipsoid of a frame's camera, km. */
const altitudeKm = (f: Frame) =>
  WGS84_ELLIPSOID.getPositionElevation(f.position) / 1000;

describe("the editor's meteor approach", () => {
  for (const { name, place } of PLACES)
    for (const knobs of SETTINGS) {
      it(`lands close to ${name}, ${knobs.meteorDeg} to ${knobs.meteorLandDeg} degrees from ${knobs.startKm ?? "the zoom-out"} km`, () => {
        const a = approachOf(knobs, { tour: place });
        const { frames, landedAt } = fly(a);
        expect(landedAt).not.toBeNull();
        // Starts out there, on the meteor's line.
        const first = frames[0];
        if (!first) throw new Error("no frame");
        expect(altitudeKm(first)).toBeGreaterThan(startKmOf(knobs) * 0.9);
        expect(
          Math.abs(angleBelow(first.view, place) - knobs.meteorDeg),
        ).toBeLessThan(1);
        // Ends within the landing's reach of the tour, at the landing angle.
        const last = frames.at(-1);
        if (!last) throw new Error("no frame");
        expect(last.position.distanceTo(pointOf(place))).toBeLessThan(
          reachOf(knobs) * 1.05,
        );
        expect(
          Math.abs(angleBelow(last.view, place) - knobs.meteorLandDeg),
        ).toBeLessThan(0.5);
        // Gentle and continuous: the pin flight's own bounds (measured peaks
        // under 10 degrees a second, see the globe package's sweep), and
        // the speed's bound over the whole flight.
        for (let i = 2; i < frames.length - 1; i++) {
          expect(turnRate(frames, i)).toBeLessThan(10);
        }
        expect(worstSpeedRatio(frames)).toBeLessThan(SPEED_RATIO);
        // The camera only: the view's frame is never set by the flight.
        expect(a.view.frameCalls).toEqual([]);
      });
    }

  it("places the camera out on the meteor's line before the first frame", () => {
    // Why: no frame may show the camera anywhere else first (the view is
    // drawn once before the flight's first drive).
    const a = approachOf(DEFAULTS);
    const at = a.view.camera.position.clone();
    expect(WGS84_ELLIPSOID.getPositionElevation(at) / 1000).toBeGreaterThan(
      startKmOf(DEFAULTS) * 0.9,
    );
    a.clock.t = 5_000;
    a.driver.start(5_000);
    a.driver.drive(5_000);
    // The clock starts after the first frame: still at the start.
    expect(a.view.camera.position.distanceTo(at)).toBeLessThan(1);
    expect(a.released()).toBeGreaterThan(0);
  });

  for (const { name, aspect } of ASPECTS) {
    it(`starts with the whole Earth in view on a ${name}, at the meteor's pace`, () => {
      // Why: the approach began at 8,000 km, so close that the Earth
      // filled the screen; it now starts where the globe lab's intro zooms
      // out to (GLOBE_INTRO.maxKm from the centre, at least twice the fit),
      // so the first frame shows the whole globe at every aspect, and the
      // longer flight still keeps the meteor's speed bound. 25 km of slack:
      // the start stands on the surface along its line, under the
      // equatorial radius away from the equator.
      const a = approachOf(DEFAULTS, { aspect });
      const fitM = globeViewFitM({ radiusM: RADIUS_M, fovYDeg: 50, aspect });
      const startCentreM = a.view.camera.position.length();
      expect(startCentreM).toBeGreaterThanOrEqual(fitM);
      expect(startCentreM).toBeGreaterThanOrEqual(
        GLOBE_INTRO.maxKm * 1000 - 25_000,
      );
      expect(startCentreM).toBeGreaterThanOrEqual(2 * fitM - 25_000);
      const { frames, landedAt } = fly(a);
      expect(landedAt).not.toBeNull();
      expect(frames[0]?.position.length() ?? 0).toBeGreaterThanOrEqual(fitM);
      expect(worstSpeedRatio(frames)).toBeLessThan(SPEED_RATIO);
    });
  }

  it("starts at the link's startKm when it names one", () => {
    // Why: startKm stays an explicit override for tuning by eye.
    const a = approachOf({ ...DEFAULTS, startKm: 8_000 });
    const km =
      WGS84_ELLIPSOID.getPositionElevation(a.view.camera.position) / 1000;
    expect(Math.abs(km - 8_000)).toBeLessThan(50);
  });

  it("restarts the speed streaks where it places the camera", () => {
    // Why: a placement is a teleport, not a speed; without the reset the
    // dust would read the jump to the start as thousands of km/s.
    const a = approachOf(DEFAULTS);
    expect(a.speedResets()).toBeGreaterThan(0);
  });

  describe("lands within its set time", () => {
    // Why: a flight that waits for the tour's tiles leaves a first visitor
    // on a slow line watching a planet for a minute. The whole flight, its
    // slow start included, has one upper bound, wherever it starts, and
    // nothing that loads can stretch it: the view lands and what is missing
    // streams in.
    /** A frame of slack: the landing is seen on the frame after it. */
    const LATEST_MS = APPROACH_MS + DT;

    it("is planned for at most 15 seconds", () => {
      expect(APPROACH_MS).toBeLessThanOrEqual(15_000);
      expect(approachOf(DEFAULTS).driver.durationMs).toBe(APPROACH_MS);
    });

    for (const startKm of [500, 2_000, 8_000, 20_000, null, 65_000]) {
      it(`from ${startKm ?? "the zoom-out"} km, at every place and aspect`, () => {
        for (const { place } of PLACES) {
          for (const { aspect } of ASPECTS) {
            const { landedAt, frames } = fly(
              approachOf({ ...DEFAULTS, startKm }, { tour: place, aspect }),
            );
            expect(landedAt).not.toBeNull();
            expect(landedAt ?? Infinity).toBeLessThanOrEqual(LATEST_MS);
            // A flight, not a cut: it uses its time, and no frame jumps.
            expect(landedAt ?? 0).toBeGreaterThan(APPROACH_MS * 0.9);
            expect(worstSpeedRatio(frames)).toBeLessThan(SPEED_RATIO);
          }
        }
      });
    }

    it("at the corners of what the link accepts", () => {
      // Why: the time the slow start and the ramp add (`SPEED_UP_MS`) is a
      // measured number; a link's angles, landing height and start height
      // change the path's shape, and none of them may land the flight late.
      const ends = (k: { param: string; min: number; max: number }) =>
        [k.min, k.max].map((v) => `${k.param}=${v}`);
      for (const enter of ends(GLOBE_SWITCH.meteorDeg))
        for (const land of ends(GLOBE_SWITCH.meteorLandDeg))
          for (const agl of ends(GLOBE_SWITCH.landAglM))
            for (const from of ends(GLOBE_SWITCH.startKm)) {
              const link = `?${[enter, land, agl, from].join("&")}`;
              const { landedAt } = fly(approachOf(readGlobeSwitch(link)));
              expect(landedAt, link).not.toBeNull();
              expect(landedAt ?? Infinity, link).toBeLessThanOrEqual(LATEST_MS);
            }
    });

    // When the relief's ground comes in (page ms), its offset from the
    // tour's own ground (m), and whether the landing still follows it: low
    // over the tour a ground far below is left alone (the landing's rule).
    for (const [reliefAtMs, offM, follows] of [
      [0, -120, true],
      [0, 40, true],
      [3_000, -120, true],
      [3_000, 40, true],
      [9_000, -120, true],
      [9_000, 40, true],
      [12_000, -120, false],
      [12_000, 40, true],
      [Infinity, 40, false],
    ] as const) {
      it(`with the tour's ground ${offM} m off, loaded at ${reliefAtMs} ms`, () => {
        // Why: the ground's own height, when it comes, revises the landing
        // in flight; a revision that planned a whole new flight would add
        // its length, however short the flight was to begin with.
        const { landedAt, frames } = fly(
          approachOf(DEFAULTS, {
            reliefGroundM: (t) => (t >= reliefAtMs ? GROUND_M + offM : null),
          }),
        );
        expect(landedAt).not.toBeNull();
        expect(landedAt ?? Infinity).toBeLessThanOrEqual(LATEST_MS);
        expect(worstSpeedRatio(frames)).toBeLessThan(SPEED_RATIO);
        // It lands over the ground it followed, to the metre.
        const last = frames.at(-1);
        if (!last) throw new Error("no frame");
        const landedM = altitudeKm(last) * 1000 - DEFAULTS.landAglM;
        const wantedM = GROUND_M + (follows ? offM : 0);
        expect(Math.abs(landedM - wantedM)).toBeLessThan(1);
      });
    }

    for (const startKm of [null, 500]) {
      it(`at four frames a second from ${startKm ?? "the zoom-out"} km`, () => {
        // Why: a loaded PC draws a few frames a second; the flight is timed
        // by the page's clock, never by its frames.
        const { second, landedAt } = flyFrames(
          approachOf({ ...DEFAULTS, startKm }),
          () => 250,
        );
        expect(landedAt).toBeLessThanOrEqual(second + APPROACH_MS + 250);
      });
    }

    for (const stallMs of [2_000, 5_000, 8_000]) {
      it(`after a ${stallMs} ms stall on its first frame, no part skipped`, () => {
        // Why: a first visit compiles its shaders in the first drawn frame.
        // The clock starts at the second, so the stall neither delays the
        // landing further nor eats the view of the whole Earth.
        const a = approachOf(DEFAULTS);
        const at = a.view.camera.position.clone();
        a.driver.start(0);
        a.driver.drive(0);
        a.clock.t = stallMs;
        a.driver.drive(stallMs);
        expect(a.view.camera.position.distanceTo(at)).toBeLessThan(1);
        const { second, landedAt } = flyFrames(approachOf(DEFAULTS), (i) =>
          i === 0 ? stallMs : DT,
        );
        expect(landedAt).toBeLessThanOrEqual(second + LATEST_MS);
      });
    }

    for (const [fromMs, stallMs] of [
      [DT, 2_000],
      [DT, 8_000],
      [850, 2_000],
    ] as const) {
      it(`through a ${stallMs} ms stall ${Math.round(fromMs)} ms in`, () => {
        // Why: a long frame over the end of the slow start, flown whole at
        // the slow pace, lands the flight late by most of the frame.
        let t = 0;
        const { second, landedAt } = flyFrames(approachOf(DEFAULTS), () => {
          const ms = t <= fromMs && t + DT > fromMs ? stallMs : DT;
          t += ms;
          return ms;
        });
        expect(landedAt).toBeLessThanOrEqual(second + LATEST_MS);
      });
    }
  });

  it("flies only while approaching or descending", () => {
    // Why: every phase but "landed" counted as flying, so a flight that
    // ended any other way (cancelled, failed, or none at all) kept the
    // approach's bar up and the page waiting for a landing.
    expect(isFlyingPhase("approaching")).toBe(true);
    expect(isFlyingPhase("descending")).toBe(true);
    for (const phase of [
      "holding",
      "landed",
      "failed",
      "cancelled",
      undefined,
    ]) {
      expect(isFlyingPhase(phase)).toBe(false);
    }
  });

  it("lands a tour below the ellipsoid over the ellipsoid", () => {
    // Why: the flight plans over the ellipsoid lifted to the ground and
    // takes no ground below it, so a tour below sea level (the Dead Sea,
    // about 430 m under) lands its landing height over the ellipsoid:
    // higher over its own ground by that much, never under it.
    const deadSea = { lat: 31.5, lng: 35.5 };
    const a = approachOf(DEFAULTS, { tour: deadSea, groundM: -430 });
    const { frames, landedAt } = fly(a);
    expect(landedAt).not.toBeNull();
    const last = frames.at(-1);
    if (!last) throw new Error("no frame");
    expect(altitudeKm(last) * 1000).toBeGreaterThan(DEFAULTS.landAglM * 0.9);
    expect(altitudeKm(last) * 1000).toBeLessThan(DEFAULTS.landAglM * 1.1);
    expect(worstSpeedRatio(frames)).toBeLessThan(SPEED_RATIO);
  });

  it("runs on the page's checks' clock when told how long to take", () => {
    // Why: the page's checks set the flight's length (long to retarget or
    // take it mid-flight, short to see it land); the path is the same.
    // The length is the whole flight's, its slow start included.
    for (const durationMs of [3_000, 6_000]) {
      const a = approachOf(DEFAULTS, { durationMs });
      expect(a.driver.durationMs).toBe(durationMs);
      const landedAt = fly(a).landedAt ?? Infinity;
      expect(landedAt).toBeGreaterThan(durationMs * 0.9);
      expect(landedAt).toBeLessThanOrEqual(durationMs + DT);
    }
  });

  it("under reduced motion cuts to the end view", () => {
    // Why: no flight at all under reduced motion; the first frame is the
    // landing's view, and nothing moves after it.
    const a = approachOf(DEFAULTS, { reducedMotion: true });
    expect(a.driver.durationMs).toBe(0);
    a.driver.start(0);
    expect(a.driver.drive(0)).toBe(false);
    const end = a.view.camera.position.clone();
    expect(end.distanceTo(pointOf(MUNICH))).toBeLessThan(
      reachOf(DEFAULTS) * 1.05,
    );
    const view = new THREE.Vector3(0, 0, -1).applyQuaternion(
      a.view.camera.quaternion,
    );
    expect(Math.abs(angleBelow(view) - DEFAULTS.meteorLandDeg)).toBeLessThan(
      0.5,
    );
    a.clock.t = 1_000;
    a.driver.drive(1_000);
    expect(a.view.camera.position.distanceTo(end)).toBe(0);
  });

  it("stops where the creator takes the camera", () => {
    // Why: an input takes the camera where it is; the flight must not move
    // it again (a drive after it places nothing and says it is not flying).
    const a = approachOf(DEFAULTS);
    const at = new Map([[3_000, () => a.driver.takeOver(3_000)]]);
    const { frames } = fly(a, { maxMs: 3_100, at });
    const held = frames.at(-1)?.position ?? new THREE.Vector3();
    for (const t of [3_200, 8_000]) {
      a.clock.t = t;
      expect(a.driver.drive(t)).toBe(false);
      expect(a.view.camera.position.distanceTo(held)).toBe(0);
    }
  });

  /** When the plain flight first comes down below `belowM` over the
   *  tour's ground (ms). */
  const firstBelow = (belowM: number) => {
    const f = fly(approachOf(DEFAULTS)).frames.find(
      (x) => altitudeKm(x) * 1000 - GROUND_M < belowM,
    );
    if (!f) throw new Error(`never below ${belowM} m`);
    return f.t;
  };
  const RETARGETS: readonly { label: string; atMs: () => number }[] = [
    { label: "at 3000 ms", atMs: () => 3_000 },
    { label: "at 9000 ms", atMs: () => 9_000 },
    // Below the bend, in the final stretch at the landing angle.
    { label: "5 km up", atMs: () => firstBelow(5_000) },
    { label: "1 km up", atMs: () => firstBelow(1_000) },
  ];
  for (const { label, atMs: timeOf } of RETARGETS) {
    it(`retargets ${label} from the camera as it is`, () => {
      // Why: a station picked mid-flight is a new leg of the same flight,
      // continuous in position, direction and speed, ending at the station
      // (at the meteor's landing, whatever the station's size).
      const atMs = timeOf();
      const a = approachOf(DEFAULTS);
      const station = { lat: MUNICH.lat + 0.0036, lng: MUNICH.lng };
      const at = new Map([
        [atMs, () => a.driver.retarget(station, GROUND_M + 10)],
      ]);
      const { frames, landedAt } = fly(a, { at });
      expect(landedAt).not.toBeNull();
      const k = frames.findIndex((f) => f.t >= atMs);
      const ratio = step(frames, k) / step(frames, k - 1);
      expect(ratio).toBeGreaterThan(0.9);
      expect(ratio).toBeLessThan(1.1);
      expect(worstSpeedRatio(frames)).toBeLessThan(SPEED_RATIO);
      // The retarget's own frames turn gently; the frame before it is the
      // plain flight, held to the flight's own bound (from the lab's
      // zoom-out distance it measures up to 6.8 degrees a second).
      expect(turnRate(frames, k - 1)).toBeLessThan(10);
      // And continuous: the turn rate steps at the retarget by at most
      // 2 degrees a second (measured 0.1 at 9 s, 1.91 at 5 km and 1.58 at
      // 1 km up, where the plain flight still turns about 6), then
      // changes smoothly; a retarget that snapped the view would step by
      // its whole turn in one frame (60 times the angle, per second).
      expect(
        Math.abs(turnRate(frames, k) - turnRate(frames, k - 1)),
      ).toBeLessThan(2);
      expect(
        Math.abs(turnRate(frames, k + 1) - turnRate(frames, k)),
      ).toBeLessThan(0.5);
      for (const i of [k, k + 1]) {
        expect(turnRate(frames, i)).toBeLessThan(6);
      }
      expect(
        (frames.at(-1)?.position ?? new THREE.Vector3()).distanceTo(
          pointOf(station, GROUND_M + 10),
        ),
      ).toBeLessThan(reachOf(DEFAULTS) * 1.05);
    });
  }

  it("flies a leg picked just before the landing at the page's own pace", () => {
    // Why: the clock is slow by the landing. A pick there starts a whole
    // new leg (this one about 16 s), which on the slow clock takes 9 s
    // longer still.
    const atMs = 13_500;
    const a = approachOf(DEFAULTS);
    const station = { lat: MUNICH.lat + 0.05, lng: MUNICH.lng };
    const at = new Map([
      [atMs, () => a.driver.retarget(station, GROUND_M + 10)],
    ]);
    const { frames, landedAt } = fly(a, { at });
    expect((landedAt ?? Infinity) - atMs).toBeLessThan(17_000);
    expect(worstSpeedRatio(frames)).toBeLessThan(SPEED_RATIO);
    for (let i = 2; i < frames.length - 1; i++) {
      expect(turnRate(frames, i)).toBeLessThan(10);
    }
  });

  /** A place `distM` from Marienplatz at `bearingDeg`. */
  const placeAt = (distM: number, bearingDeg: number) => ({
    lat: MUNICH.lat + (distM * Math.cos(bearingDeg * DEG)) / 111_200,
    lng:
      MUNICH.lng +
      (distM * Math.sin(bearingDeg * DEG)) /
        (111_200 * Math.cos(MUNICH.lat * DEG)),
  });
  /** The default flight sent to `place` at `atMs`: how long it still flew
   *  (ms), and its frames from the pick on. */
  const legTo = (
    place: { lat: number; lng: number },
    atMs: number,
    also: (a: Approach) => [number, () => void][] = () => [],
  ) => {
    const a = approachOf(DEFAULTS);
    const at = new Map([
      [atMs, () => a.driver.retarget(place, GROUND_M)],
      ...also(a),
    ]);
    const { frames, landedAt } = fly(a, { at });
    const k = frames.findIndex((f) => f.t >= atMs);
    return {
      frames,
      leg: frames.slice(k - 1),
      stillMs: (landedAt ?? Infinity) - atMs,
    };
  };
  /** Pick times from the braking's start to the last frame before the
   *  landing (14,700 ms), and the distances a tour's stations stand at. */
  const LATE_MS = [13_500, 13_800, 14_000, 14_080, 14_300, 14_500, 14_600];
  const LAST_MS = 14_650;
  const NEAR_M = [20, 50, 100, 200, 400, 700, 950, 1_000, 1_100, 1_500, 2_000];

  it("lands soon at a place picked just before the landing", () => {
    // Why: the leg to a near place brakes from the camera's speed, and just
    // before the landing the camera is almost at rest: 400 m took 42 s more
    // at 14.3 s and a minute at 14.6 s, the stations hidden and the loading
    // line up all the while. A leg takes its time by its length. Straight
    // ahead the longest is the farthest place's own cruise (10.6 s at 2 km);
    // to the side and behind the view's turn takes some more (up to 16 s).
    for (const [bearingDeg, longestMs] of [
      [0, 11_000],
      [90, 17_000],
      [180, 17_000],
      [270, 17_000],
    ] as const) {
      for (const atMs of [...LATE_MS, LAST_MS]) {
        for (const distM of NEAR_M) {
          const { frames, leg, stillMs } = legTo(
            placeAt(distM, bearingDeg),
            atMs,
          );
          const what = `${distM} m at ${bearingDeg} deg, ${atMs} ms`;
          expect(stillMs, what).toBeLessThan(longestMs);
          expect(worstSpeedRatio(frames), what).toBeLessThan(SPEED_RATIO);
          if (bearingDeg !== 0) continue;
          for (let i = 1; i < leg.length; i++) {
            expect(turnRate(leg, i), what).toBeLessThan(10);
          }
        }
      }
    }
  }, 60_000);

  it("says whether it took a pick, and flies on as it was when it did not", () => {
    // Why: a leg onto ground the camera stands close over cannot start
    // there, so low over the tour the flight ignores a pick on higher
    // ground: 10 m from 14.0 s, 2 m from 14.3 s. Unsaid, the pick was lost.
    // The same places on level ground, or picked earlier, are taken.
    const station = placeAt(400, 0);
    const plain = fly(approachOf(DEFAULTS)).frames.at(-1)?.position;
    for (const [atMs, higherM, taken] of [
      [3_000, 10, true],
      [13_500, 10, true],
      [14_000, 0, true],
      [14_000, 10, false],
      [14_300, 0, true],
      [14_300, 2, false],
      [14_600, 0, true],
      [14_600, 2, false],
    ] as const) {
      const a = approachOf(DEFAULTS);
      let said: unknown = null;
      const at = new Map([
        [
          atMs,
          () => {
            said = a.driver.retarget(station, GROUND_M + higherM);
          },
        ],
      ]);
      const { frames } = fly(a, { at });
      const what = `${higherM} m higher at ${atMs} ms`;
      expect(said, what).toBe(taken);
      const end = frames.at(-1)?.position ?? new THREE.Vector3();
      const to = taken ? pointOf(station, GROUND_M + higherM) : pointOf(MUNICH);
      expect(end.distanceTo(to), what).toBeLessThan(reachOf(DEFAULTS) * 1.05);
      // Not taken, it lands exactly where the plain flight does.
      const offPlainM = end.distanceTo(plain ?? new THREE.Vector3());
      expect(offPlainM === 0, what).toBe(!taken);
    }
  });

  it("turns to a place at the side no faster for the shorter leg", () => {
    // Why: a faster clock turns the view faster too. Picked almost at rest,
    // these legs turned gently when they took a minute (under 7 degrees a
    // second), and they must still: the clock gains no pace while the view
    // turns fast.
    for (const bearingDeg of [90, 270]) {
      for (const atMs of [14_500, 14_600, LAST_MS]) {
        for (const distM of [200, 400, 700, 900]) {
          const { leg } = legTo(placeAt(distM, bearingDeg), atMs);
          for (let i = 1; i < leg.length; i++) {
            expect(
              turnRate(leg, i),
              `${distM} m at ${bearingDeg} deg, ${atMs} ms`,
            ).toBeLessThan(10);
          }
        }
      }
    }
  }, 60_000);

  for (const [what, afterMs, act] of [
    [
      "a second pick",
      1_500,
      (a: Approach) => a.driver.retarget(placeAt(500, 0), GROUND_M),
    ],
    [
      "a pick near its end",
      4_000,
      (a: Approach) => a.driver.retarget(placeAt(430, 0), GROUND_M),
    ],
  ] as const) {
    it(`keeps the leg's speed through ${what}`, () => {
      // Why: a leg on a faster clock is planned anew by the next pick; the
      // pace it has then must change as gently as it came, or the camera
      // jerks. Read over the leg alone (the whole flight's bound counts
      // steps of kilometres).
      const { frames, stillMs } = legTo(placeAt(400, 0), 14_500, (a) => [
        [14_500 + afterMs, () => act(a)],
      ]);
      const k = frames.findIndex((f) => f.t >= 14_500 + afterMs);
      for (const i of [k, k + 1, k + 2]) {
        const ratio = step(frames, i) / step(frames, i - 1);
        expect(ratio).toBeGreaterThan(1 / SPEED_RATIO);
        expect(ratio).toBeLessThan(SPEED_RATIO);
      }
      expect(stillMs).toBeLessThan(11_000);
    });
  }

  it("moves the bar from 0 to 1 with the height, never back", () => {
    // Why: the bar reads the camera's fall, on a log scale from the start
    // height to the landing's, so it moves through the whole flight.
    const a = approachOf(DEFAULTS);
    const { frames } = fly(a);
    const bars = frames.map((f) => a.driver.bar(altitudeKm(f)));
    expect(bars[0] ?? 1).toBeLessThan(0.02);
    expect(bars.at(-1) ?? 0).toBeGreaterThan(0.98);
    for (let i = 1; i < bars.length; i++) {
      expect(bars[i] ?? 0).toBeGreaterThanOrEqual((bars[i - 1] ?? 0) - 1e-9);
    }
    const mid = bars[Math.floor(bars.length / 2)] ?? 0;
    expect(mid).toBeGreaterThan(0.1);
    expect(mid).toBeLessThan(0.9);
    expect(a.driver.bar(Number.NaN)).toBe(0);
  });
});

/** The pinned samples' fractions of the flight (0: the first frame, 1: the landing frame). */
const SAMPLE_FRACTIONS = [0, 0.25, 0.5, 0.75, 1] as const;

/** A frame's camera, rounded to the precision the pins hold. */
function sampleOf(a: Approach) {
  const p = a.view.camera.position;
  const q = a.view.camera.quaternion;
  const r = (v: number, digits: number) => Number(v.toFixed(digits));
  return {
    position: [r(p.x, 3), r(p.y, 3), r(p.z, 3)],
    quaternion: [r(q.x, 9), r(q.y, 9), r(q.z, 9), r(q.w, 9)],
    fov: a.view.camera.fov,
  };
}

/** The default flight to Marienplatz at 60 Hz: its frame count to the landing, and the camera (ECEF m, quaternion) at `SAMPLE_FRACTIONS`. */
const PINNED_FRAMES = 883;
const PINNED_SAMPLES: { position: number[]; quaternion: number[] }[] = [
  {
    position: [47321628.407, 9692649.515, -12868041.674],
    quaternion: [0.523480004, 0.641569791, 0.434416526, 0.354456161],
  },
  {
    position: [8834235.614, 1809471.745, 2839739.64],
    quaternion: [0.523464057, 0.641550246, 0.43444539, 0.354479712],
  },
  {
    position: [4296237.737, 879976.62, 4689745.677],
    quaternion: [0.521137497, 0.638698847, 0.438626605, 0.357891316],
  },
  {
    position: [4180756.52, 856323.187, 4727579.536],
    quaternion: [0.456647458, 0.559660755, 0.535825863, 0.437199707],
  },
  {
    position: [4178151.155, 855789.543, 4727498.679],
    quaternion: [0.414986481, 0.508601642, 0.584511663, 0.476924213],
  },
];

describe("the editor's meteor approach, pinned path", () => {
  // Why: these pins hold the camera's position and attitude at five moments
  // of the default flight to Marienplatz, so a change that should leave the
  // flight alone shows when it does not. They hold the flight as it is: a
  // wanted change to its clock takes them anew. The field of view stays the page's through every frame,
  // which is why no ease back to it is needed.
  it("flies the same path, at the page's field of view throughout", () => {
    const a = approachOf(DEFAULTS);
    const samples: ReturnType<typeof sampleOf>[] = [];
    const fovs = new Set<number>();
    const frames: { t: number; sample: ReturnType<typeof sampleOf> }[] = [];
    for (let t = 0; t < 120_000; t += DT) {
      a.clock.t = t;
      if (t === 0) a.driver.start(t);
      const flying = a.driver.drive(t);
      const sample = sampleOf(a);
      fovs.add(sample.fov);
      frames.push({ t, sample });
      if (!flying) break;
    }
    for (const f of SAMPLE_FRACTIONS) {
      const at = frames[Math.round(f * (frames.length - 1))];
      if (at) samples.push(at.sample);
    }
    expect([...fovs]).toEqual([50]);
    expect(frames.length).toBe(PINNED_FRAMES);
    for (const [i, want] of PINNED_SAMPLES.entries()) {
      const got = samples[i];
      expect(got).toBeDefined();
      for (const [k, v] of want.position.entries()) {
        expect(got?.position[k]).toBeCloseTo(v, 2);
      }
      for (const [k, v] of want.quaternion.entries()) {
        expect(got?.quaternion[k]).toBeCloseTo(v, 8);
      }
    }
  });
});
