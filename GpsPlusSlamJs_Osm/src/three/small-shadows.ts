/**
 * The shadows of what is small and comes in great numbers: trees, lamps,
 * benches, bins. They are drawn into the sun's near shadow map, the one the
 * houses' shadows come from, and into no other.
 *
 * WHY NOT THE DRAWN MESHES' OWN `castShadow`. They hold the whole city's trees,
 * or the furniture close to the camera at this moment. The first would put
 * every tree of the city into both maps. The second changes with each step of
 * the camera, and a map that is drawn again only now and then would show the
 * furniture of some steps ago. Here every kind of object tells what it has
 * inside the map's square, and that is packed once for each drawing of the map.
 *
 * COSTS NOTHING IN BETWEEN: the meshes are in the scene only while the map
 * waits to be drawn, and draw no copy in the picture itself.
 *
 * @see small-shadows.ts.md
 */

import * as THREE from "three";

import { uploadPrefix } from "./instance-buffers.js";

/** What the shadow map covers, asked in the frame of the object that casts. */
export interface ShadowSquare {
  /** Half the map's width, metres: what is small in it need not be there. */
  readonly halfWidthM: number;
  /** What one of its texels is wide, metres: a thinner thing leaves no trace. */
  readonly texelM: number;
  /** Whether something that stands at x and z can throw a shadow into it. */
  holds(x: number, z: number): boolean;
}

/**
 * Takes one caster: a shape, and item `index` of a list of 4 x 4 matrices that
 * place it in the object's own frame.
 */
export type TakeCaster = (
  shape: THREE.BufferGeometry,
  matrices: ArrayLike<number>,
  index: number,
) => void;

/** Gives every caster an object has in `square`. */
export type ShadowSource = (square: ShadowSquare, take: TakeCaster) => void;

const sources = new WeakMap<THREE.Object3D, ShadowSource>();

/** Has `object` throw small shadows, as long as it is in the scene and seen. */
export function setShadowSource(
  object: THREE.Object3D,
  source: ShadowSource,
): void {
  sources.set(object, source);
}

/**
 * The source of an instanced mesh whose instances stand still: each of them,
 * while the map is at most `coarsestM` wide to each side.
 */
export function instancesAsShadows(
  mesh: THREE.InstancedMesh,
  coarsestM: number,
): ShadowSource {
  return ({ halfWidthM, holds }, take) => {
    if (halfWidthM > coarsestM) return;
    const { array } = mesh.instanceMatrix;
    for (let i = 0; i < mesh.count; i += 1) {
      if (holds(array[i * 16 + 12]!, array[i * 16 + 14]!)) {
        take(mesh.geometry, array, i);
      }
    }
  };
}

/** How wide a caster may be beside its foot, metres: a large crown's half. */
const WIDEST_M = 10;

/**
 * How far from the map's centre along the sun a caster still counts, in half
 * widths. Under a low sun the square reaches farther over the ground than
 * that, and trees so far off throw a shadow nobody misses.
 */
const ALONG_SUN = 2;

/** What the last packing took. */
export interface SmallShadowsPacked {
  readonly casters: number;
  readonly triangles: number;
  readonly draws: number;
}

export interface SmallShadows {
  /** Add it to the scene, in the world's frame. */
  readonly object: THREE.Group;
  /**
   * Packs what the visible objects under `root` have in the near map of the
   * light as it is placed now. World matrices must be up to date.
   */
  pack(root: THREE.Object3D): void;
  /** Whether the casters are in the scene: while the near map is to be drawn. */
  show(on: boolean): void;
  readonly packed: SmallShadowsPacked;
  dispose(): void;
}

interface Batch {
  mesh: THREE.InstancedMesh;
  count: number;
}

const NOTHING: SmallShadowsPacked = { casters: 0, triangles: 0, draws: 0 };

const trianglesOf = (shape: THREE.BufferGeometry): number =>
  (shape.index ?? shape.getAttribute("position")).count / 3;

/** The square of `light`'s shadow map over the ground, in world axes. */
function squareOf(light: THREE.DirectionalLight) {
  const centre = light.target.position;
  const halfWidthM = light.shadow.camera.right;
  const texelM = (2 * halfWidthM) / light.shadow.mapSize.x;
  const towards = light.position.clone().sub(centre);
  const level = Math.hypot(towards.x, towards.z);
  // A sun straight above has no side: any will do.
  const [sx, sz] = level > 0 ? [towards.x / level, towards.z / level] : [1, 0];
  const holds = (x: number, z: number): boolean => {
    const [dx, dz] = [x - centre.x, z - centre.z];
    return (
      Math.abs(dx * sz - dz * sx) <= halfWidthM + WIDEST_M &&
      Math.abs(dx * sx + dz * sz) <= halfWidthM * ALONG_SUN
    );
  };
  return { halfWidthM, texelM, holds };
}

/**
 * The small shadows of `light`, whose own shadow map is the near one; any other
 * light's map shows none of them.
 */
export function createSmallShadows(
  light: THREE.DirectionalLight,
): SmallShadows {
  const object = new THREE.Group();
  object.name = "small-shadows";
  object.visible = false;
  const material = new THREE.MeshBasicMaterial();
  const batches = new Map<THREE.BufferGeometry, Batch>();
  const placed = new THREE.Matrix4();
  let packed = NOTHING;

  const meshFor = (
    shape: THREE.BufferGeometry,
    room: number,
  ): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(shape, material, room);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    // Cut to the map already.
    mesh.frustumCulled = false;
    mesh.raycast = () => undefined;
    // NOTHING IN THE PICTURE, and nothing in the map of another light.
    mesh.count = 0;
    mesh.onBeforeShadow = (_renderer, _object, _camera, shadowCamera) => {
      if (shadowCamera === light.shadow.camera) {
        mesh.count = batches.get(shape)?.count ?? 0;
      }
    };
    mesh.onAfterShadow = () => {
      mesh.count = 0;
    };
    object.add(mesh);
    return mesh;
  };

  const drop = ({ mesh }: Batch): void => {
    mesh.removeFromParent();
    // The instances' buffer alone: the shape belongs to who gave it.
    mesh.dispose();
  };

  const add = (shape: THREE.BufferGeometry, at: THREE.Matrix4): void => {
    let batch = batches.get(shape);
    if (batch === undefined) {
      batch = { mesh: meshFor(shape, 64), count: 0 };
      batches.set(shape, batch);
    } else if (batch.count === batch.mesh.instanceMatrix.count) {
      const grown = meshFor(shape, batch.count * 2);
      grown.instanceMatrix.array.set(batch.mesh.instanceMatrix.array);
      drop(batch);
      batch.mesh = grown;
    }
    at.toArray(batch.mesh.instanceMatrix.array, batch.count * 16);
    batch.count += 1;
  };

  return {
    object,
    pack(root) {
      for (const batch of batches.values()) batch.count = 0;
      const { halfWidthM, texelM, holds } = squareOf(light);
      root.traverseVisible((from) => {
        const source = sources.get(from);
        if (source === undefined) return;
        const world = from.matrixWorld;
        const e = world.elements;
        source(
          {
            halfWidthM,
            texelM,
            // Objects of a city turn about the vertical only.
            holds: (x, z) =>
              holds(
                e[0]! * x + e[8]! * z + e[12]!,
                e[2]! * x + e[10]! * z + e[14]!,
              ),
          },
          (shape, matrices, index) => {
            add(
              shape,
              placed.fromArray(matrices, index * 16).premultiply(world),
            );
          },
        );
      });
      const now = { casters: 0, triangles: 0, draws: 0 };
      for (const [shape, batch] of batches) {
        if (batch.count === 0) {
          // A shape no city has any more would be held for good.
          drop(batch);
          batches.delete(shape);
          continue;
        }
        uploadPrefix(batch.mesh.instanceMatrix, batch.count);
        now.casters += batch.count;
        now.triangles += batch.count * trianglesOf(shape);
        now.draws += 1;
      }
      packed = now;
    },
    show(on) {
      object.visible = on;
    },
    get packed() {
      return packed;
    },
    dispose() {
      object.removeFromParent();
      for (const batch of batches.values()) drop(batch);
      batches.clear();
      material.dispose();
      packed = NOTHING;
    },
  };
}
