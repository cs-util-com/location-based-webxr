/**
 * Heading-up minimap rotation helper.
 *
 * The live in-AR minimap is a Leaflet map wrapped in a three.js `CSS3DObject`
 * lying flat below the camera. Its baseline orientation is a single −π/2
 * rotation about the local +X axis (`tilt`), which lays the DOM plane flat so
 * the user looks down on a NORTH-UP map (its plane normal points world +Y).
 *
 * "Heading-up" mode yaws that flat map in its own plane so its north edge
 * points along a fixed scene azimuth (true north of the scene root). The map is
 * world-locked and seen through the live camera, so the bearing the user faces
 * lies straight ahead on screen. The yaw about the world up axis (+Y) is
 * composed with the baseline tilt:
 *
 *     quaternion = yaw(−azimuthDeg about +Y) · tilt(−π/2 about +X)
 *
 * Because the yaw is about +Y and the tilted plane's normal is already +Y, the
 * normal is invariant under the yaw — the map stays flat and merely rotates
 * in-plane. The map's parent (`CameraFollower`) is rotation-identity, so the
 * object-local axes equal world axes; the yaw is therefore about true world up.
 *
 * Sign: the *magnitude* and *axis* of the rotation are pinned by
 * `heading-up-rotation.test.ts`; the *perceived* turn direction was
 * device-verified correct with `YAW_SIGN = -1` (2026-06-29, see
 * the heading up minimap rotation plan).
 * `YAW_SIGN` remains the one place to flip if a future frame/convention change
 * ever inverts it.
 */

import { quat } from 'gl-matrix';

/** Baseline tilt: −π/2 about +X (lays the map flat, normal → world +Y). */
const TILT_X_RAD = -Math.PI / 2;

/**
 * Sign of the yaw applied for a positive (clockwise) azimuth.
 * Isolated as the single knob the on-device sign check would flip.
 */
const YAW_SIGN = -1;

const DEG_TO_RAD = Math.PI / 180;

// Baseline tilt quaternion, computed once (no per-call allocation churn).
const TILT = quat.setAxisAngle(quat.create(), [1, 0, 0], TILT_X_RAD);

/** World-up yaw axis, hoisted so the per-frame call allocates nothing
 *  (`setAxisAngle` only reads it). */
const UP_AXIS: readonly [number, number, number] = [0, 1, 0];

const _yaw = quat.create();
const _out = quat.create();

/**
 * Quaternion (`[x, y, z, w]`) for the `CSS3DObject`: the baseline −π/2 tilt plus
 * an in-plane yaw of `azimuthDeg` about world-up.
 *
 * `azimuthDeg` is the yaw to apply, NOT a heading: the live overlay passes the
 * scene azimuth of true north at the scene root (90, the GPS-world NUE frame's
 * +X), so the live camera sees the live heading ahead. `azimuthDeg = 0` returns the baseline tilt-only orientation
 * (north-up); the map's north edge ends up pointing along scene azimuth
 * `azimuthDeg` (atan2(x, −z) convention).
 *
 * @param azimuthDeg In-plane yaw to apply, degrees, atan2(x, −z) convention.
 * @returns A unit quaternion as a 4-tuple `[x, y, z, w]`.
 */
export function headingUpQuat(
  azimuthDeg: number
): [number, number, number, number] {
  quat.setAxisAngle(_yaw, UP_AXIS, YAW_SIGN * azimuthDeg * DEG_TO_RAD);
  // Apply tilt first, then yaw: q = yaw · tilt.
  quat.multiply(_out, _yaw, TILT);
  return [_out[0], _out[1], _out[2], _out[3]];
}
