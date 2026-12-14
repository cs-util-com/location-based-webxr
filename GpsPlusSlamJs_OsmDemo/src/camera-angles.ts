/**
 * The camera's heading, tilt and distance as an offset from its orbit
 * target, and the hands-off orbit's heading over time.
 *
 * The scene is X east, Y up, Z south. The heading (`yawDeg`) is the compass
 * direction the camera LOOKS, 0 north and 90 east, so the camera sits on the
 * far side of its target; the tilt (`pitchDeg`) is how far it looks down
 * from the horizon. Pure maths, so `BuildingView` and the tests share one
 * convention.
 *
 * @see camera-angles.ts.md
 */

/** An offset from the camera's target to the camera, in scene metres. */
export interface CameraOffset {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A camera's view of its target: heading, tilt and distance. */
export interface CameraAngles {
  readonly yawDeg: number;
  readonly pitchDeg: number;
  readonly distanceM: number;
}

const RAD = Math.PI / 180;

/** The camera's offset from its target for a heading, tilt and distance. */
export function cameraOffsetFor(
  yawDeg: number,
  pitchDeg: number,
  distanceM: number,
): CameraOffset {
  const yaw = yawDeg * RAD;
  const pitch = pitchDeg * RAD;
  const level = Math.cos(pitch) * distanceM;
  return {
    x: -Math.sin(yaw) * level,
    y: Math.sin(pitch) * distanceM,
    z: Math.cos(yaw) * level,
  };
}

/** Folds a heading into [0, 360), with north as 0 and never -0. */
export function normalisedYawDeg(yawDeg: number): number {
  const folded = ((yawDeg % 360) + 360) % 360;
  // `+ 0` turns -0 into 0; a fold that rounds up to 360 is north too.
  return folded >= 360 ? 0 : folded + 0;
}

/** The heading, tilt and distance of a camera at `offset` from its target. */
export function cameraAnglesOf(offset: CameraOffset): CameraAngles {
  const distanceM = Math.hypot(offset.x, offset.y, offset.z);
  const yawDeg = normalisedYawDeg(Math.atan2(-offset.x, offset.z) / RAD);
  const pitchDeg =
    distanceM > 0
      ? Math.asin(Math.max(-1, Math.min(1, offset.y / distanceM))) / RAD
      : 0;
  return { yawDeg, pitchDeg, distanceM };
}

/**
 * The hands-off orbit's turn rate: a full turn a minute, slow enough that
 * the frames sample the view, fast enough that a 30 s sample sees half the
 * compass, so the measurement is not one lucky heading.
 */
export const ORBIT_DEG_PER_S = 6;

/**
 * How far the orbit has turned `elapsedMs` into a run of `durationMs`:
 * 0 before it starts and from its end on, so it ends on the view it began
 * with.
 */
export function orbitYawDeg(elapsedMs: number, durationMs: number): number {
  if (!(elapsedMs > 0) || elapsedMs >= durationMs) return 0;
  return normalisedYawDeg((elapsedMs / 1000) * ORBIT_DEG_PER_S);
}
