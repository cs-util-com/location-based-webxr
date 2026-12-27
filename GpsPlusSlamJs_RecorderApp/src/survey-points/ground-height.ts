/**
 * The height the survey point symbols stand at: the ground under the user,
 * in scene height.
 *
 * Scene height is absolute altitude, so a symbol at height 0 would be far
 * below the user wherever the land is high. The register gives no height.
 *
 * @see ground-height.ts.md
 */
import * as THREE from 'three';
import { estimateFloor } from 'gps-plus-slam-app-framework/ar/floor-estimator';
import type { OccupancyGrid } from 'gps-plus-slam-app-framework/ar/occupancy-grid';
import {
  webxrToNUE,
  type Matrix4,
  type Vector3,
} from 'gps-plus-slam-app-framework/core';

/** From the floor estimator's sidecar: below it an estimate is not used. */
const MIN_FLOOR_CONFIDENCE = 0.5;
/** A phone held in front of the chest. */
const PHONE_HEIGHT_M = 1.5;
/** A smaller change is not followed, so the symbols do not tremble. */
const MIN_CHANGE_M = 0.3;

/** Where the camera is in the scene (north, up, east) under the alignment
 *  the store holds. Without one the AR frame is drawn as it is. */
export function cameraInScene(
  cameraPosition: Vector3,
  alignment: Matrix4 | null
): THREE.Vector3 {
  const camera = new THREE.Vector3(...webxrToNUE(cameraPosition));
  return alignment
    ? camera.applyMatrix4(new THREE.Matrix4().fromArray(alignment))
    : camera;
}

/**
 * The new ground height, or `previous` when it changed too little.
 *
 * `cameraPosition` is raw WebXR, the frame of the grid. The height above
 * the floor is a difference, which the alignment keeps: it turns about the
 * vertical only and does not scale.
 */
export function groundHeight(input: {
  readonly cameraPosition: Vector3;
  readonly cameraSceneY: number;
  readonly grid: OccupancyGrid | null;
  readonly previous: number | null;
}): number {
  const { cameraPosition, cameraSceneY, grid, previous } = input;
  const floor = grid ? estimateFloor(grid, cameraPosition) : null;
  const above =
    floor && floor.confidence >= MIN_FLOOR_CONFIDENCE
      ? floor.heightAboveFloorM
      : PHONE_HEIGHT_M;
  const ground = cameraSceneY - above;
  return previous !== null && Math.abs(ground - previous) <= MIN_CHANGE_M
    ? previous
    : ground;
}
