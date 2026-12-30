/**
 * Repacks every instanced mesh that draws a choice made from the camera (the
 * trunk-form trees, the street furniture) before three uploads its buffers.
 *
 * WHY NOT ONLY IN THE MESHES' OWN `onBeforeRender`. three uploads instance
 * buffers when it collects what to draw, and calls that hook after. A sort
 * there is drawn with the previous places: one frame late in a loop, and for
 * good on a page that draws on demand. The scene's own `onBeforeRender` runs
 * before the collecting, with every matrix up to date, so the same frame is
 * right and no second one is needed.
 *
 * @see before-render.ts.md
 */

import * as THREE from "three";

import { repackFurnitureForCamera } from "./street-furniture.js";
import { repackTreeLodForCamera } from "./trunk-trees.js";

function isInstanced(object: THREE.Object3D): object is THREE.InstancedMesh {
  return object instanceof THREE.InstancedMesh;
}

/** A consumer's own repack: whether `object` was one of its and repacked. */
export type RepackForCamera = (
  object: THREE.InstancedMesh,
  camera: THREE.Camera,
) => boolean;

/**
 * Repacks the visible trunk-form trees and street furniture under `root`, and
 * what `also` knows, for `camera`, whose world matrices and `root`'s must be up to date. Returns how
 * many repacks ran; 0 for a camera that has not moved far enough.
 */
export function repackInstancesFor(
  root: THREE.Object3D,
  camera: THREE.Camera,
  also?: RepackForCamera,
): number {
  let repacked = 0;
  root.traverseVisible((object) => {
    if (!isInstanced(object)) return;
    if (
      repackTreeLodForCamera(object, camera) ||
      repackFurnitureForCamera(object, camera) ||
      also?.(object, camera) === true
    ) {
      repacked++;
    }
  });
  return repacked;
}

/**
 * Has `scene` do `repackInstancesFor` before each of its renders, through its
 * `onBeforeRender` (which it replaces). One call per scene, for good.
 */
export function repackBeforeRender(
  scene: THREE.Scene,
  also?: RepackForCamera,
): void {
  scene.onBeforeRender = (_renderer, _scene, camera) => {
    repackInstancesFor(scene, camera, also);
  };
}
