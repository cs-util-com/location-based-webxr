/**
 * The editor on the globe view, its look and its per-frame rules, kept
 * pure (no WebGL): the view's settings, the first view at street level,
 * which carrier draws the ground at an altitude, and which objects the
 * visibility rules (`globe-visibility.ts`) hide this frame.
 *
 * @see globe-editor-look.ts.md
 */
import * as THREE from "three";

import { GLOBE_EYE, type EcefPose } from "gps-plus-slam-globe/editor";
import {
  GLOBE_CLOUD_DRIFT_DEG_PER_S,
  GLOBE_CLOUD_DRIFT_LAW,
  type GlobeViewPose,
  type GlobeViewSettings,
} from "gps-plus-slam-globe/view";
import { normalizeBearingDeg } from "gps-plus-slam-app-framework/utils/bearing-degrees";
import { metresPerDegreeAt } from "osm-h3/spatial/metres-per-degree";

import { crowdedPins, screenSizePx, sizeShown } from "./globe-visibility.js";

const DEG = Math.PI / 180;

export const GLOBE_EDITOR_LOOK = Object.freeze({
  /** The view's vertical lens (deg). */
  fovYDeg: 50,
  /** The first view stands this far south of the tour's centre (m). */
  backM: 30,
  /** And this high over the ground there (m): the globe's eye height. */
  eyeM: GLOBE_EYE.clearanceM,
  /**
   * Over this altitude (m over the ellipsoid) the page names no place
   * under the camera (`centre()`): a station kilometres up is not one a
   * "+" means. Declared, not measured. The ground itself is handed between
   * the relief and the globe's surface by the globe's relief mount.
   */
  reliefCeilingM: 25_000,
  /** A flight to an object (and Frame) looks down at it at this pitch
   *  (deg), from `aimRadii` times its radius away, `backM` at least. */
  aimPitchDeg: -30,
  aimRadii: 3,
  /**
   * The arrows with nothing selected (`steppedView`): Left and Right turn
   * this much (deg); Up and Down move `moveShare` of the height over the
   * ground, `moveMinM` at least. Declared, not measured on screen.
   */
  turnStepDeg: 15,
  moveShare: 0.25,
  moveMinM: 2,
});

const SETTINGS: GlobeViewSettings = Object.freeze({
  fovY: GLOBE_EDITOR_LOOK.fovYDeg,
  // The frame follows the target: the tour is drawn near the origin.
  worldFrame: 1,
  sky: 1,
  // The lab's default navy.
  space: 0.1,
  holeColor: 0,
  cloudDrift: GLOBE_CLOUD_DRIFT_DEG_PER_S,
  cloudDriftFarKm: GLOBE_CLOUD_DRIFT_LAW.farM / 1000,
  cloudWindMps: GLOBE_CLOUD_DRIFT_LAW.windMps,
});

/**
 * The view's settings, with the clouds' wind floor `windMps` (m/s at the
 * equator; the drift law's own 10 without it). Without options the same
 * object every call; a caller that passes options builds them once and
 * hands the view that object (the view reads them each frame). RangeError
 * for a wind that is not finite or below zero.
 */
export function globeEditorSettings(
  options: { readonly windMps?: number } = {},
): GlobeViewSettings {
  const { windMps } = options;
  if (windMps === undefined) return SETTINGS;
  if (!Number.isFinite(windMps) || windMps < 0) {
    throw new RangeError(
      `the clouds' wind must be finite and >= 0, got ${String(windMps)}`,
    );
  }
  return Object.freeze({ ...SETTINGS, cloudWindMps: windMps });
}

/** Milliseconds in a day and an hour. */
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/**
 * The editor's default sky: the clock held at the mean solar noon of
 * `lng` on the UTC day of `nowMs` (12:00 UTC less the longitude's 4 min a
 * degree), so a creator always edits in daylight. RangeError for a value
 * that is not finite or a longitude outside [-180, 180].
 */
export function daylightStartMs(nowMs: number, lng: number): number {
  if (!Number.isFinite(nowMs) || !Number.isFinite(lng) || Math.abs(lng) > 180) {
    throw new RangeError(
      `daylight needs a finite time and a longitude in [-180, 180], got ${String(nowMs)}, ${String(lng)}`,
    );
  }
  const dayStart = Math.floor(nowMs / DAY_MS) * DAY_MS;
  return dayStart + 12 * HOUR_MS - (lng / 15) * HOUR_MS;
}

/**
 * The first view: `backM` south of `centre`, `eyeM` over `groundM` (m over
 * the ellipsoid), facing north and down at the centre's ground. RangeError
 * for a value that is not finite.
 */
export function streetView(
  centre: { readonly lat: number; readonly lng: number },
  groundM: number,
): GlobeViewPose {
  const { lat, lng } = centre;
  if (![lat, lng, groundM].every(Number.isFinite)) {
    throw new RangeError(
      `a street view needs a finite place and ground, got ${String(lat)},${String(lng)},${String(groundM)}`,
    );
  }
  const { backM, eyeM } = GLOBE_EDITOR_LOOK;
  return {
    lat: lat - backM / metresPerDegreeAt(lat).north,
    lng,
    altitudeKm: (groundM + eyeM) / 1000,
    headingDeg: 0,
    pitchDeg: -Math.atan2(eyeM, backM) / DEG,
  };
}

/** One object of the tour as the camera sees it this frame. */
export interface GlobeObjectOnScreen {
  readonly id: string;
  readonly kind: "station" | "code";
  /** Its size: a station's found radius, half a code's printed side (m). */
  readonly radiusM: number;
  readonly distanceM: number;
  /** Where it lands on the canvas (CSS px), null behind the camera. */
  readonly screen: { readonly x: number; readonly y: number } | null;
}

/** What the rules hide (station ids, code level ids). */
export interface GlobeHiddenSet {
  readonly stations: ReadonlySet<string>;
  readonly codes: ReadonlySet<string>;
}

/**
 * This frame's hidden objects, from last frame's (`was`, for the rules'
 * hysteresis): each object by its own size on screen (`sizeShown`), then
 * the stations still drawn by crowding (`crowdedPins`; one hidden by size
 * is no one's neighbour). The `selected` station never hides. Objects
 * behind the camera are judged by size alone. RangeError from the rules
 * for a knob out of range.
 */
export function globeHidden(
  objects: readonly GlobeObjectOnScreen[],
  was: GlobeHiddenSet,
  knobs: {
    readonly hidePx: number;
    readonly crowdPx: number;
    readonly fovYDeg: number;
    readonly viewportPx: number;
  },
  selected: string | null,
): GlobeHiddenSet {
  const stations = new Set<string>();
  const codes = new Set<string>();
  const pins: { id: string; x: number; y: number }[] = [];
  const hiddenBefore = new Set<string>();
  for (const o of objects) {
    const isStation = o.kind === "station";
    const before = isStation ? was.stations : was.codes;
    const px = screenSizePx({
      radiusM: o.radiusM,
      distanceM: o.distanceM,
      fovYDeg: knobs.fovYDeg,
      viewportHeightPx: knobs.viewportPx,
    });
    const keep =
      (isStation && o.id === selected) ||
      sizeShown(!before.has(o.id), px, knobs.hidePx);
    if (!keep) {
      (isStation ? stations : codes).add(o.id);
      continue;
    }
    if (isStation && o.screen !== null) {
      pins.push({ id: o.id, x: o.screen.x, y: o.screen.y });
      if (before.has(o.id)) hiddenBefore.add(o.id);
    }
  }
  for (const id of crowdedPins(pins, knobs.crowdPx, hiddenBefore, selected)) {
    stations.add(id);
  }
  return { stations, codes };
}

/**
 * A view looking down at `place` (its height `heightM` over the
 * ellipsoid) from the south at `aimPitchDeg`, `aimRadii` x `radiusM` away
 * along the line of sight (`backM` at least). RangeError for a value that
 * is not finite or a negative radius.
 */
export function aimView(
  place: { readonly lat: number; readonly lng: number },
  heightM: number,
  radiusM: number,
): GlobeViewPose {
  const { lat, lng } = place;
  if (![lat, lng, heightM, radiusM].every(Number.isFinite) || radiusM < 0) {
    throw new RangeError(
      `an aimed view needs a finite place, height and radius >= 0, got ${String(lat)},${String(lng)},${String(heightM)},${String(radiusM)}`,
    );
  }
  const { aimPitchDeg, aimRadii, backM } = GLOBE_EDITOR_LOOK;
  const distanceM = Math.max(backM, aimRadii * radiusM);
  const down = -aimPitchDeg * DEG;
  return {
    lat: lat - (distanceM * Math.cos(down)) / metresPerDegreeAt(lat).north,
    lng,
    altitudeKm: (heightM + distanceM * Math.sin(down)) / 1000,
    headingDeg: 0,
    pitchDeg: aimPitchDeg,
  };
}

/**
 * The globe view standing at `at` and looking at `ahead` (a picture's
 * viewpoint and where the picture hangs from it): the heading and the
 * pitch of the line between them, the ground taken as flat over that
 * short a way. A point straight above or below is looked at heading
 * north. RangeError for a place that is not finite.
 */
export function lookFromView(
  at: { readonly lat: number; readonly lng: number; readonly heightM: number },
  ahead: {
    readonly lat: number;
    readonly lng: number;
    readonly heightM: number;
  },
): GlobeViewPose {
  const values = [at.lat, at.lng, at.heightM, ahead.lat, ahead.lng];
  if (![...values, ahead.heightM].every(Number.isFinite)) {
    throw new RangeError(
      `a view from a viewpoint needs finite places, got ${JSON.stringify([at, ahead])}`,
    );
  }
  const perDegree = metresPerDegreeAt(at.lat);
  const north = (ahead.lat - at.lat) * perDegree.north;
  const east = (ahead.lng - at.lng) * perDegree.east;
  const ground = Math.hypot(north, east);
  const heading = ground < 1e-9 ? 0 : Math.atan2(east, north) / DEG;
  return {
    lat: at.lat,
    lng: at.lng,
    altitudeKm: at.heightM / 1000,
    headingDeg: ((heading % 360) + 360) % 360,
    pitchDeg: Math.atan2(ahead.heightM - at.heightM, ground) / DEG,
  };
}

/** The arrow keys `steppedView` reads. */
export type StepKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

/**
 * The view one arrow key steps to (the routing table's `camera-step`):
 * Left and Right turn the heading `turnStepDeg` where the camera stands,
 * Up and Down move it along its heading at the same altitude by
 * `moveShare` of `aboveGroundM` (`moveMinM` at least). RangeError for an
 * `aboveGroundM` that is not finite or below zero.
 */
export function steppedView(
  pose: GlobeViewPose,
  key: StepKey,
  aboveGroundM: number,
): GlobeViewPose {
  if (!Number.isFinite(aboveGroundM) || aboveGroundM < 0) {
    throw new RangeError(
      `a step needs a finite height >= 0, got ${String(aboveGroundM)}`,
    );
  }
  const { turnStepDeg, moveShare, moveMinM } = GLOBE_EDITOR_LOOK;
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const turned =
      pose.headingDeg + (key === "ArrowRight" ? turnStepDeg : -turnStepDeg);
    return { ...pose, headingDeg: normalizeBearingDeg(turned) };
  }
  const stepM =
    Math.max(moveMinM, moveShare * aboveGroundM) * (key === "ArrowUp" ? 1 : -1);
  const h = pose.headingDeg * DEG;
  const perDegree = metresPerDegreeAt(pose.lat);
  return {
    ...pose,
    lat: pose.lat + (stepM * Math.cos(h)) / perDegree.north,
    // Within metres of a pole a degree of longitude has no useful length, and
    // dividing by it would give an arbitrary direction: the longitude stays.
    lng:
      perDegree.east < 1
        ? pose.lng
        : pose.lng + (stepM * Math.sin(h)) / perDegree.east,
  };
}

/** What `viewPoseOf` needs of an ellipsoid (the tile renderer's). */
interface PoseEllipsoid {
  getPositionToCartographic(
    position: THREE.Vector3,
    target: { lat: number; lon: number; height: number },
  ): { lat: number; lon: number; height: number };
  getEastNorthUpAxes(
    lat: number,
    lon: number,
    east: THREE.Vector3,
    north: THREE.Vector3,
    up: THREE.Vector3,
  ): void;
}

const east = new THREE.Vector3();
const north = new THREE.Vector3();
const up = new THREE.Vector3();
const forward = new THREE.Vector3();
const right = new THREE.Vector3();

/**
 * The view a camera at an ECEF pose shows (`viewPoseEcef`'s inverse): its
 * place and altitude, the heading its line of sight points toward (deg
 * from north toward east, in [0, 360)) and its pitch above the local
 * horizontal. Straight down (or up) the heading is the picture's turn
 * about the line of sight, read from the camera's level right axis.
 */
export function viewPoseOf(
  ellipsoid: PoseEllipsoid,
  pose: EcefPose,
): GlobeViewPose {
  const at = ellipsoid.getPositionToCartographic(pose.position, {
    lat: 0,
    lon: 0,
    height: 0,
  });
  ellipsoid.getEastNorthUpAxes(at.lat, at.lon, east, north, up);
  forward.set(0, 0, -1).applyQuaternion(pose.quaternion);
  const pitch = Math.asin(Math.min(1, Math.max(-1, forward.dot(up))));
  const flatE = forward.dot(east);
  const flatN = forward.dot(north);
  // Straight down or up the line of sight has no heading: the picture's
  // turn about it does (`viewPoseEcef` keeps the right axis level, at
  // cos h east - sin h north).
  right.set(1, 0, 0).applyQuaternion(pose.quaternion);
  const heading =
    Math.hypot(flatE, flatN) < 1e-6
      ? Math.atan2(-right.dot(north), right.dot(east)) / DEG
      : Math.atan2(flatE, flatN) / DEG;
  return {
    lat: at.lat / DEG,
    lng: at.lon / DEG,
    altitudeKm: at.height / 1000,
    headingDeg: ((heading % 360) + 360) % 360,
    pitchDeg: pitch / DEG,
  };
}
