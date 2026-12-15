/**
 * What AR leaves out: the instances too far from the user to be seen.
 *
 * WHY. The city handed to a session is the whole held one, the user's cell
 * and its neighbours, while the AR camera ends at `AR_CAMERA_FAR_M` in full
 * fog. three's frustum test drops the merged chunks (buildings, roads,
 * areas) past that plane by itself, but an instanced mesh is one draw over
 * the whole city, so its trees and markers are all submitted as soon as one
 * is in view.
 *
 * @see ar-sight.ts.md
 */

import * as THREE from "three";
import { liftInstanceSight, limitInstanceSight } from "osm-h3/three";

import { AR_CAMERA_FAR_M } from "./ar-scene-environment.js";

/**
 * How far past the far plane instances are kept, metres. It covers three
 * things at once:
 * - an instance is placed by its origin and reaches up to about 20 m from it;
 * - the limit follows the user in steps of 10 m;
 * - the far plane is a plane, so towards the edge of the view it lies further
 *   from the user than straight ahead. An instance comes in at 1090 m or
 *   more: behind the far plane up to 23 degrees off the view's middle, and
 *   in at least 85 % fog up to 33 degrees.
 */
const AR_SIGHT_MARGIN_M = 100;

const AR_SIGHT_M = AR_CAMERA_FAR_M + AR_SIGHT_MARGIN_M;

/** The city objects the limit is for: every instanced mesh but the furniture, which packs a cut of its own. */
function* limited(
  objects: readonly THREE.Object3D[],
): Generator<THREE.InstancedMesh> {
  for (const object of objects) {
    if (!(object instanceof THREE.InstancedMesh)) continue;
    if (object.userData["cityLayer"] === "furniture") continue;
    yield object as THREE.InstancedMesh;
  }
}

/**
 * Limits the instances of `objects` to what a user at `eye` (the objects' own
 * frame, metres) can see in AR. Cheap enough for every frame, and an object
 * that is new since the last one is limited at once.
 */
export function limitToArSight(
  objects: readonly THREE.Object3D[],
  eye: { readonly x: number; readonly z: number },
): void {
  for (const mesh of limited(objects)) {
    limitInstanceSight(mesh, eye, AR_SIGHT_M);
  }
}

/** Gives `objects` all their instances back, as they were built. */
export function liftArSight(objects: readonly THREE.Object3D[]): void {
  for (const mesh of limited(objects)) liftInstanceSight(mesh);
}
