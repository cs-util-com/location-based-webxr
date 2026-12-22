/** The editor's meteor approach on a stand-in globe view and a clock the
 *  test sets, for the approach's unit and property tests. */
import * as THREE from "three";
import { WGS84_ELLIPSOID } from "gps-plus-slam-globe/test-utils/view-pose";

import {
  createMeteorApproach,
  type MeteorKnobs,
} from "../globe-approach-meteor.js";
import { readGlobeSwitch } from "../../editor/globe-switch.js";

/** A frame at 60 Hz (ms). */
export const DT = 1000 / 60;
export const MUNICH = { lat: 48.1374, lng: 11.5755 };
export const GROUND_M = 520;
export const DEFAULTS: MeteorKnobs = readGlobeSwitch("");
export const DESKTOP = 16 / 9;

/** A stand-in for the globe view: the camera in ECEF, and a frame that must
 *  never be set by the flight. */
function standInView() {
  const camera = new THREE.PerspectiveCamera(50, 1, 1, 1e9);
  const frameCalls: string[] = [];
  return {
    camera,
    frameCalls,
    ecefCamera: () => ({
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone(),
    }),
    placeCameraEcef(position: THREE.Vector3, quaternion: THREE.Quaternion) {
      camera.position.copy(position);
      camera.quaternion.copy(quaternion);
    },
    fitDistance: () => 20_000_000,
    placeView() {
      frameCalls.push("placeView");
    },
    setFrameTarget() {
      frameCalls.push("setFrameTarget");
    },
  };
}

/** The approach on a stand-in view, its clock the test's. */
export function approachOf(
  knobs: MeteorKnobs,
  options: {
    reducedMotion?: boolean;
    durationMs?: number;
    tour?: { lat: number; lng: number };
    groundM?: number;
    aspect?: number;
    /** The relief's ground at the page's clock (null: not loaded). */
    reliefGroundM?: (tMs: number) => number | null;
  } = {},
) {
  const clock = { t: 0 };
  const view = standInView();
  let released = 0;
  let speedResets = 0;
  const driver = createMeteorApproach({
    ellipsoid: WGS84_ELLIPSOID,
    view,
    controls: {
      release() {
        released++;
      },
    },
    tour: options.tour ?? MUNICH,
    groundM: options.groundM ?? GROUND_M,
    knobs,
    reliefGroundM: () => options.reliefGroundM?.(clock.t) ?? null,
    reducedMotion: options.reducedMotion ?? false,
    aspect: options.aspect ?? DESKTOP,
    resetSpeed: () => {
      speedResets++;
    },
    ...(options.durationMs === undefined
      ? {}
      : { durationMs: options.durationMs }),
    now: () => clock.t,
  });
  return {
    clock,
    view,
    driver,
    released: () => released,
    speedResets: () => speedResets,
  };
}

export type Approach = ReturnType<typeof approachOf>;

/** Flies `a` with a frame every `frameMs(i)` after the `i`th; the times
 *  (page ms) of its second frame, where the flight's clock starts, and of
 *  its landing (Infinity when it never lands). */
export function flyFrames(a: Approach, frameMs: (i: number) => number) {
  a.driver.start(0);
  let t = 0;
  let second = 0;
  for (let i = 0; i < 20_000; i++) {
    a.clock.t = t;
    if (i === 1) second = t;
    if (!a.driver.drive(t)) return { second, landedAt: t };
    t += frameMs(i);
  }
  return { second, landedAt: Infinity };
}
