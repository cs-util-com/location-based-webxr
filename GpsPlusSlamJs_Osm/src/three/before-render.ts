/**
 * Repacks every instanced mesh that draws a choice made from the camera (the
 * trunk-form trees, the street furniture, the windows) before three uploads its
 * buffers.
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
import { repackWindowsForCamera } from "./window-layer.js";

function isInstanced(object: THREE.Object3D): object is THREE.InstancedMesh {
  return object instanceof THREE.InstancedMesh;
}

/**
 * Repacks the visible trunk-form trees, street furniture and windows under
 * `root` for `camera`, whose world matrices and `root`'s must be up to date. Returns how
 * many repacks ran; 0 for a camera that has not moved far enough.
 */
export function repackInstancesFor(
  root: THREE.Object3D,
  camera: THREE.Camera,
): number {
  let repacked = 0;
  root.traverseVisible((object) => {
    if (repackWindowsForCamera(object, camera)) repacked++;
    if (!isInstanced(object)) return;
    if (
      repackTreeLodForCamera(object, camera) ||
      repackFurnitureForCamera(object, camera)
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
export function repackBeforeRender(scene: THREE.Scene): void {
  scene.onBeforeRender = (_renderer, _scene, camera) => {
    repackInstancesFor(scene, camera);
  };
}
