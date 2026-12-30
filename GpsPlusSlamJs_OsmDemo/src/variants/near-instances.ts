/**
 * Keeps an instanced mesh to what is near the camera, picked anew after some
 * metres of movement.
 *
 * @see near-instances.ts.md
 */

import * as THREE from "three";

/** The pick of each mesh; it goes with its mesh. */
const picks = new WeakMap<THREE.Object3D, (camera: THREE.Camera) => boolean>();

/**
 * Has `pack` write the instances near the camera (in the mesh's own frame) to
 * the front of the mesh's buffers and give their number, whenever the camera
 * has moved `everyM` metres. It runs in `repackNearInstances`.
 */
export function drawNearOnly(
  mesh: THREE.InstancedMesh,
  everyM: number,
  pack: (eye: THREE.Vector3) => number,
): void {
  // Nothing near makes an empty sphere, and three keeps the one it measured.
  mesh.frustumCulled = false;
  mesh.count = 0;
  const eye = new THREE.Vector3();
  const packedAt = new THREE.Vector3(Infinity, 0, 0);
  picks.set(mesh, (camera) => {
    mesh.worldToLocal(camera.getWorldPosition(eye));
    if (eye.distanceTo(packedAt) < everyM) return false;
    packedAt.copy(eye);
    mesh.count = pack(eye);
    return true;
  });
}

/**
 * Picks anew for `object` if it is such a mesh and the camera has moved far
 * enough; whether it did. For the scene's hook before a render: three uploads
 * the buffers before a mesh's own hook runs.
 */
export function repackNearInstances(
  object: THREE.Object3D,
  camera: THREE.Camera,
): boolean {
  return picks.get(object)?.(camera) ?? false;
}
