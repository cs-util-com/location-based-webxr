/**
 * A sight limit for instanced meshes: only the instances within a distance
 * of the user are submitted.
 *
 * WHY. An instanced mesh is ONE draw over the whole city. three's frustum
 * test drops a chunk of merged buildings that lies past the far plane, but
 * for an instanced mesh it tests one sphere around every instance, so a
 * single tree in view submits them all. In AR, where the far plane is near
 * and the city is several cells wide, that is most of the triangles.
 *
 * WHY A LIMIT AND NOT A MESH PER CHUNK. Split meshes would also drop what is
 * behind the user, but each piece is a draw call everywhere, also where no
 * limit is wanted. The limit adds none: the mesh keeps its one draw, with
 * fewer instances in it.
 *
 * WHY THE PACKED INSTANCES GET BUFFERS OF THEIR OWN. The built buffers stay
 * as they were, so lifting the limit is putting them back: the order (an
 * instance's index can be an identity) and every byte are those of before,
 * and nothing is uploaded again.
 *
 * @see instance-sight.ts.md
 */

import * as THREE from "three";

import { copyItem, uploadPrefix } from "./instance-buffers.js";
import { setTrunkTreeSight } from "./trunk-trees.js";

/** The user must move this far before a limited mesh is repacked, metres. */
export const INSTANCE_SIGHT_REPACK_M = 10;

/** Where the user stands, in the mesh's own frame, metres. */
export interface SightEye {
  readonly x: number;
  readonly z: number;
}

/** What a limited mesh was built with, and its last packing. */
interface Held {
  readonly matrix: THREE.InstancedBufferAttribute;
  readonly colour: THREE.InstancedBufferAttribute | null;
  readonly count: number;
  readonly box: THREE.Box3 | null;
  readonly sphere: THREE.Sphere | null;
  readonly eye: { x: number; z: number };
  sightM: number;
}

const heldBy = new WeakMap<THREE.InstancedMesh, Held>();

/**
 * An empty buffer of the same size, for the packed instances. The built one
 * holds plain floats, one item per instance, as every instanced mesh of this
 * package does (no `normalized` bytes, no `meshPerAttribute` above 1).
 */
function packedLike(
  built: THREE.InstancedBufferAttribute,
): THREE.InstancedBufferAttribute {
  return new THREE.InstancedBufferAttribute(
    new Float32Array(built.count * built.itemSize),
    built.itemSize,
  ).setUsage(THREE.DynamicDrawUsage);
}

/** Keeps what the mesh was built with and gives it buffers to pack into. */
function hold(mesh: THREE.InstancedMesh): Held {
  const held: Held = {
    matrix: mesh.instanceMatrix,
    colour: mesh.instanceColor,
    count: mesh.count,
    box: mesh.boundingBox,
    sphere: mesh.boundingSphere,
    eye: { x: 0, z: 0 },
    sightM: 0,
  };
  mesh.instanceMatrix = packedLike(held.matrix);
  if (held.colour !== null) mesh.instanceColor = packedLike(held.colour);
  heldBy.set(mesh, held);
  return held;
}

/** Copies the instances within the held sight to the front of the mesh. */
function pack(mesh: THREE.InstancedMesh, held: Held): void {
  const from = held.matrix.array;
  const sightSquared = held.sightM * held.sightM;
  const tint = mesh.instanceColor;
  let drawn = 0;
  for (let i = 0; i < held.count; i++) {
    const dx = (from[i * 16 + 12] ?? 0) - held.eye.x;
    const dz = (from[i * 16 + 14] ?? 0) - held.eye.z;
    if (dx * dx + dz * dz > sightSquared) continue;
    copyItem(from, i, mesh.instanceMatrix.array, drawn, 16);
    if (held.colour !== null && tint !== null) {
      copyItem(held.colour.array, i, tint.array, drawn, 3);
    }
    drawn++;
  }
  mesh.count = drawn;
  uploadPrefix(mesh.instanceMatrix, drawn);
  uploadPrefix(tint, drawn);
  // three works them out again, over the instances left, when it needs them.
  mesh.boundingBox = null;
  mesh.boundingSphere = null;
}

/**
 * Has the mesh submit only the instances whose origin lies within `sightM`
 * of `eye` (the mesh's own frame), measured level. Held until
 * `liftInstanceSight`. Meant to be called every frame: it does nothing until
 * the eye has moved `INSTANCE_SIGHT_REPACK_M` or the sight has changed. True
 * when it repacked; for a trunk-form mesh, true when the sight changed: its
 * form repacks at its next sort. An eye that is not finite changes nothing
 * (false).
 * RangeError for a sight that is not positive.
 */
export function limitInstanceSight(
  mesh: THREE.InstancedMesh,
  eye: SightEye,
  sightM: number,
): boolean {
  if (!(sightM > 0)) {
    throw new RangeError(`sightM must be positive, got ${sightM}`);
  }
  if (!Number.isFinite(eye.x) || !Number.isFinite(eye.z)) return false;
  // The trunk form packs its own levels per eye: it takes the limit there.
  const trunk = setTrunkTreeSight(mesh, sightM);
  if (trunk !== undefined) return trunk;
  const known = heldBy.get(mesh);
  if (
    known !== undefined &&
    known.sightM === sightM &&
    Math.hypot(eye.x - known.eye.x, eye.z - known.eye.z) <
      INSTANCE_SIGHT_REPACK_M
  ) {
    return false;
  }
  const held = known ?? hold(mesh);
  held.eye.x = eye.x;
  held.eye.z = eye.z;
  held.sightM = sightM;
  pack(mesh, held);
  return true;
}

/**
 * Undoes `limitInstanceSight`: the mesh has the buffers, the count and the
 * bounds it was built with. True when there was a limit to lift.
 */
export function liftInstanceSight(mesh: THREE.InstancedMesh): boolean {
  const trunk = setTrunkTreeSight(mesh, Infinity);
  if (trunk !== undefined) return trunk;
  const held = heldBy.get(mesh);
  if (held === undefined) return false;
  heldBy.delete(mesh);
  mesh.instanceMatrix = held.matrix;
  mesh.instanceColor = held.colour;
  mesh.count = held.count;
  mesh.boundingBox = held.box;
  mesh.boundingSphere = held.sphere;
  return true;
}

/**
 * The colours the mesh was built with, for every instance in its built
 * order, whether a limit is held or not.
 */
export function builtInstanceColour(
  mesh: THREE.InstancedMesh,
): THREE.InstancedBufferAttribute | null {
  return heldBy.get(mesh)?.colour ?? mesh.instanceColor;
}

/** Packs a limited mesh again: its built colours were rewritten. */
export function repackInstanceSight(mesh: THREE.InstancedMesh): void {
  const held = heldBy.get(mesh);
  if (held !== undefined) pack(mesh, held);
}
