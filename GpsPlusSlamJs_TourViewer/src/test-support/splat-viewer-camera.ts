/**
 * Test-only: where a point is in the picture of a pose, by a real three.js
 * camera.
 */
import { PerspectiveCamera, Vector3 } from "three";

import type { PathPose } from "../splat-viewer/walk-path.js";

/** x to the right, y up, each -1 to 1 at the edges; null behind the
 *  camera. */
export function seenIn(
  pose: PathPose,
  point: readonly [number, number, number],
) {
  const camera = new PerspectiveCamera(60, 1, 0.05, 2000);
  camera.rotation.order = "YXZ";
  camera.position.set(...pose.position);
  camera.rotation.set(pose.pitch, pose.yaw, 0);
  camera.updateMatrixWorld();
  const v = new Vector3(...point).project(camera);
  return v.z > 1 ? null : { x: v.x, y: v.y };
}
