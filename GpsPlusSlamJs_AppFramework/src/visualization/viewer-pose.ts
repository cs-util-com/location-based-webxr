/**
 * Where the viewer is: the pose a viewer-local window or selection of
 * occupancy cells is placed by, the one test of whether it can be, and which
 * pose to keep when it cannot.
 *
 * @see viewer-pose.ts.md
 */

import { isFiniteTriple } from '../utils/finite-triple.js';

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
 * finite. The orientation is not asked for, because a window has none. A
 * malformed pose is not usable; this never throws.
 */
export function hasUsablePosition(
  pose: ViewerPose | null | undefined
): pose is ViewerPose {
  return isFiniteTriple(pose?.cameraPos);
}

/**
 * The pose to keep once `next` has arrived: `next` when it can place a window,
 * else `kept`. Everything that remembers a pose between two refreshes keeps it
 * by this rule, so a broken sample never costs the window.
 */
export function latestUsablePose(
  kept: ViewerPose | undefined,
  next: ViewerPose | undefined
): ViewerPose | undefined {
  return hasUsablePosition(next) ? next : kept;
}
