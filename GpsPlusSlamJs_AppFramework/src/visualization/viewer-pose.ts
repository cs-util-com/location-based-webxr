/**
 * Where the viewer is: the pose a viewer-local window or selection of
 * occupancy cells is placed by, and the one test of whether it can be.
 *
 * @see viewer-pose.ts.md
 */

/**
 * Where the viewer is, for viewer-local windows and cube selection. Raw WebXR, the
 * **same frame** as the occupancy grid's cells, so distances are computed in
 * one consistent space with no basis change.
 */
export interface ViewerPose {
  /** Camera position [x, y, z], raw WebXR. */
  readonly cameraPos: readonly [number, number, number];
  /**
   * Camera rotation [x, y, z, w], raw WebXR. Carried for a later
   * in-front-of-viewer selection; nothing reads it yet.
   */
  readonly cameraRot?: readonly [number, number, number, number];
}

/**
 * Whether a viewer-local window can be placed by `pose`: its position is
 * finite. The orientation is not asked for, because a window has none.
 */
export function hasUsablePosition(
  pose: ViewerPose | null | undefined
): pose is ViewerPose {
  return !!pose && pose.cameraPos.every(Number.isFinite);
}
