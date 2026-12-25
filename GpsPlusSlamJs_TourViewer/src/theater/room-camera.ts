/**
 * The camera through which the page sees the room, as a place and a way from
 * the room onto the picture.
 *
 * Sidecar: `room-camera.ts.md`.
 */

import { Matrix4, Vector3 } from "three";
import type { FrameContext } from "./hit-follower";

/** The camera of a frame, in the phone's own coordinates. */
interface RoomCamera {
  readonly eye: Vector3;
  /** From the room onto the picture: -1 to 1 to the right and upwards. */
  readonly on: Matrix4;
}

/** The camera of a frame with this `pose`; `null` while the phone does not
 *  know its place. */
export function roomCameraOf(pose: FrameContext["pose"]): RoomCamera | null {
  const view = pose?.views?.[0];
  if (!view) return null;
  const camera = new Matrix4().fromArray(view.transform.matrix);
  return {
    eye: new Vector3().setFromMatrixPosition(camera),
    on: new Matrix4()
      .fromArray(view.projectionMatrix)
      .multiply(camera.invert()),
  };
}
