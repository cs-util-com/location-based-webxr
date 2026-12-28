/**
 * Keeps an instanced mesh to what is near the camera, picked anew after some
 * metres of movement.
 *
 * @see near-instances.ts.md
 */

import * as THREE from "three";

/**
 * Has `pack` write the instances near the camera (in the mesh's own frame) to
 * the front of the mesh's buffers and give their number, whenever the camera
 * has moved `everyM` metres. `again` asks for the frame that shows them.
 */
export function drawNearOnly(
  mesh: THREE.InstancedMesh,
  everyM: number,
  pack: (eye: THREE.Vector3) => number,
  again?: () => void,
): void {
  // The hook runs only for a mesh that was not culled before.
  mesh.frustumCulled = false;
  mesh.count = 0;
  const eye = new THREE.Vector3();
  const packedAt = new THREE.Vector3(Infinity, 0, 0);
  let packed: number | undefined;
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    // THE BUFFERS ARE UPLOADED BEFORE THIS HOOK, so what was packed here last
    // time is on the card now, and what is packed now is not yet: until the
    // next call the old places are drawn, with the old count.
    if (packed !== undefined) mesh.count = packed;
    packed = undefined;
    mesh.worldToLocal(camera.getWorldPosition(eye));
    if (eye.distanceTo(packedAt) < everyM) return;
    packedAt.copy(eye);
    packed = pack(eye);
    again?.();
  };
}
