/**
 * Draws assemblies (`pieces.ts`): one instanced mesh per model and reach.
 *
 * @see pieces.ts.md
 */

import * as THREE from "three";
import { modelGeometry, modelMaterial } from "osm-h3/three";

import { pieceModel } from "./piece-models.js";
import type { Assembly, Piece } from "./pieces.js";

/** The camera moves this far before the near ones are picked again, metres. */
const REPACK_M = 8;

/** Shared by every draw, like the markers' own models; never disposed. */
const shared = new Map<
  string,
  { geometry: THREE.BufferGeometry; material: THREE.Material } | undefined
>();

function resourcesOf(name: string) {
  if (!shared.has(name)) {
    const model = pieceModel(name);
    shared.set(
      name,
      model && {
        geometry: modelGeometry(model.mesh, model.colour),
        material:
          model.glows === true
            ? new THREE.MeshBasicMaterial({ vertexColors: true })
            : modelMaterial(),
      },
    );
  }
  return shared.get(name);
}

const UP = new THREE.Vector3(0, 1, 0);

function matrixOf(owner: Assembly, piece: Piece): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    // ENU north to scene -z, as every city buffer.
    new THREE.Vector3(
      owner.position.x + piece.x,
      owner.groundHeightM + piece.up,
      -(owner.position.y + piece.y),
    ),
    new THREE.Quaternion().setFromAxisAngle(UP, piece.yaw),
    new THREE.Vector3(...piece.size),
  );
}

interface Placed<T> {
  readonly owner: T;
  readonly matrix: THREE.Matrix4;
  readonly colour: THREE.Color;
}

/**
 * The meshes of `owners`. Each carries `userData.poiInstances`, the owner per
 * instance, so a click finds it. Those with a reach draw only what is within
 * it of the camera, and ask `again` for a frame when that changed.
 */
export function pieceObjects<T extends Assembly>(
  owners: readonly T[],
  again?: () => void,
): THREE.InstancedMesh[] {
  const groups = new Map<
    string,
    { model: string; cutM: number; placed: Placed<T>[] }
  >();
  for (const owner of owners) {
    const cutM = owner.cutM ?? Infinity;
    for (const piece of owner.pieces) {
      const key = `${piece.model}|${cutM}`;
      const group = groups.get(key) ?? {
        model: piece.model,
        cutM,
        placed: [],
      };
      groups.set(key, group);
      group.placed.push({
        owner,
        matrix: matrixOf(owner, piece),
        colour: new THREE.Color(piece.colour ?? 0xffffff),
      });
    }
  }
  const objects: THREE.InstancedMesh[] = [];
  for (const { model, cutM, placed } of groups.values()) {
    const resources = resourcesOf(model);
    if (resources === undefined) continue;
    const mesh = new THREE.InstancedMesh(
      resources.geometry,
      resources.material,
      placed.length,
    );
    mesh.userData = { sharedResources: true };
    // The colours exist from the start: added later they need a new program.
    mesh.setColorAt(0, placed[0]!.colour);
    pack(mesh, placed);
    if (cutM !== Infinity) drawNear(mesh, placed, cutM, again);
    objects.push(mesh);
  }
  return objects;
}

/** Fills the mesh with these instances, and what a click reads with them. */
function pack<T>(mesh: THREE.InstancedMesh, placed: readonly Placed<T>[]) {
  placed.forEach(({ matrix, colour }, i) => {
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, colour);
  });
  mesh.count = placed.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
  mesh.boundingSphere = null;
  mesh.userData["poiInstances"] = placed.map(({ owner }) => owner);
}

function drawNear<T>(
  mesh: THREE.InstancedMesh,
  placed: readonly Placed<T>[],
  cutM: number,
  again: (() => void) | undefined,
): void {
  // The hook that picks runs only for a mesh that was not culled before.
  mesh.frustumCulled = false;
  mesh.count = 0;
  const eye = new THREE.Vector3();
  const packedAt = new THREE.Vector3(Infinity, 0, 0);
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    mesh.worldToLocal(camera.getWorldPosition(eye));
    if (eye.distanceTo(packedAt) < REPACK_M) return;
    packedAt.copy(eye);
    pack(
      mesh,
      placed.filter(({ matrix }) => {
        const [x, y, z] = [12, 13, 14].map((i) => matrix.elements[i]!);
        return Math.hypot(x! - eye.x, y! - eye.y, z! - eye.z) < cutM;
      }),
    );
    // The buffers of this frame are on their way already.
    again?.();
  };
}
