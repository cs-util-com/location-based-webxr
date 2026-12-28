/**
 * Draws the boxes of `roof-details.ts`: one instanced mesh per map cell, with
 * only what is near the camera in it.
 *
 * @see roof-details.ts.md
 */

import * as THREE from "three";
import { box, composed } from "osm-h3";
import { modelGeometry, modelMaterial } from "osm-h3/three";

import { ROOF_ITEM } from "./roof-details.js";

/** Boxes farther from the camera than this are not drawn, metres. */
const ROOF_REACH_M = 250;
/** The camera moves this far before the near ones are picked again, metres. */
const REPACK_M = 12;
/** At most this many boxes per cell: 12 triangles each. */
const MOST = 12_000;

let shared:
  { geometry: THREE.BufferGeometry; material: THREE.Material } | undefined;

/** The unit box and its material, made once and never disposed. */
function resources() {
  shared ??= {
    geometry: modelGeometry(
      composed((b) => box(b, 1, 1, 1)),
      0xffffff,
    ),
    material: modelMaterial(),
  };
  return shared;
}

const UP = new THREE.Vector3(0, 1, 0);

/** The boxes within `ROOF_REACH_M` of `eye`, put to the front of `mesh`. */
function pack(
  mesh: THREE.InstancedMesh,
  items: Float32Array,
  eye: THREE.Vector3,
): void {
  const matrix = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const size = new THREE.Vector3();
  const colour = new THREE.Color();
  let drawn = 0;
  for (let i = 0; i < items.length && drawn < MOST; i += ROOF_ITEM) {
    // ENU north to scene -z, as every city buffer.
    at.set(items[i]!, items[i + 2]!, -items[i + 1]!);
    if (at.distanceTo(eye) > ROOF_REACH_M) continue;
    turn.setFromAxisAngle(UP, items[i + 3]!);
    size.set(items[i + 4]!, items[i + 5]!, items[i + 6]);
    mesh.setMatrixAt(drawn, matrix.compose(at, turn, size));
    mesh.setColorAt(drawn, colour.setHex(items[i + 7]!));
    drawn++;
  }
  mesh.count = drawn;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
}

/** The mesh of one cell's boxes; none for no boxes. */
export function roofDetailObjects(
  items: Float32Array | undefined,
  again?: () => void,
): THREE.InstancedMesh[] {
  if (items === undefined || items.length === 0) return [];
  const { geometry, material } = resources();
  const most = Math.min(MOST, items.length / ROOF_ITEM);
  const mesh = new THREE.InstancedMesh(geometry, material, most);
  mesh.setColorAt(0, new THREE.Color());
  mesh.count = 0;
  // The hook that picks runs only for a mesh that was not culled before.
  mesh.frustumCulled = false;
  mesh.userData = { sharedResources: true };
  const eye = new THREE.Vector3();
  const packedAt = new THREE.Vector3(Infinity, 0, 0);
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    mesh.worldToLocal(camera.getWorldPosition(eye));
    if (eye.distanceTo(packedAt) < REPACK_M) return;
    packedAt.copy(eye);
    pack(mesh, items, eye);
    // The buffers of this frame are on their way already.
    again?.();
  };
  return [mesh];
}
