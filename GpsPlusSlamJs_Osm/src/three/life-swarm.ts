/**
 * The copies of one model, written anew for every frame, and the shadows
 * below all of them.
 *
 * @see life-swarm.ts.md
 */

import * as THREE from "three";

import { lifeRandom } from "../mesh/life-random.js";
import { uploadPrefix } from "./instance-buffers.js";
import { lifeGeometry, MOST_SHAPES, type LifeModel } from "./life-model.js";

/** Four packed sRGB colours. */
export type LifeColours = readonly [
  first: number,
  second?: number,
  third?: number,
  fourth?: number,
];

/** One copy for one frame. */
export interface LifeCopy {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Radians, 0 is north, clockwise. */
  readonly heading: number;
  readonly colours: LifeColours;
  /** Nose up, radians. */
  readonly pitch?: number;
  /** The right side down, radians. */
  readonly roll?: number;
  readonly scale?: number;
  /** The clock of its limbs or wings, radians, and how strongly they move. */
  readonly phase?: number;
  readonly beat?: number;
  /** The number of its shape, or one between two shapes. */
  readonly shape?: number;
  /** 0 gone to 1 there; between the two it dissolves. */
  readonly seen?: number;
  /** How bright its lamps are at night, 0 to 1. */
  readonly glow?: number;
}

/** A mesh that nothing clicks, walks into or casts a shadow with. */
function lifeMesh<T extends THREE.Material>(
  name: string,
  geometry: THREE.BufferGeometry,
  material: T,
): THREE.Mesh<THREE.BufferGeometry, T> {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.visible = false;
  // The copies are cut to the picture already, and have no common bounds.
  mesh.frustumCulled = false;
  mesh.raycast = () => undefined;
  // Placed by its own shader, which the pass for the normals does not run.
  mesh.userData = { cosmetic: true, aoNormals: false };
  return mesh;
}

/** Instanced attributes that are filled from the front in every frame. */
class CopyBuffers {
  count = 0;
  private readonly attributes: THREE.InstancedBufferAttribute[] = [];

  private readonly geometry: THREE.InstancedBufferGeometry;
  readonly most: number;

  constructor(geometry: THREE.InstancedBufferGeometry, most: number) {
    this.geometry = geometry;
    this.most = most;
  }

  add<T extends Float32Array | Uint8Array>(name: string, array: T): T {
    const attribute = new THREE.InstancedBufferAttribute(
      array,
      array.length / this.most,
      array instanceof Uint8Array,
    );
    attribute.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute(name, attribute);
    this.attributes.push(attribute);
    return array;
  }

  flush(mesh: THREE.Mesh): void {
    this.geometry.instanceCount = this.count;
    mesh.visible = this.count > 0;
    for (const attribute of this.attributes)
      uploadPrefix(attribute, this.count);
  }
}

const TURN = 2 * Math.PI;
const byte = (share: number): number =>
  Math.round(Math.min(1, Math.max(0, share)) * 255);

export class LifeSwarm {
  readonly mesh: THREE.Mesh;
  readonly triangles: number;
  private readonly buffers: CopyBuffers;
  private readonly place: Float32Array;
  private readonly pose: Float32Array;
  private readonly tints: readonly Uint8Array[];

  constructor(model: LifeModel, material: THREE.Material) {
    const geometry = lifeGeometry(model);
    this.triangles = geometry.getAttribute("position").count / 3;
    this.buffers = new CopyBuffers(geometry, model.most);
    const size = model.most * 4;
    this.place = this.buffers.add("iPlace", new Float32Array(size));
    this.pose = this.buffers.add("iPose", new Float32Array(size));
    this.tints = ["iFirst", "iSecond", "iThird", "iFourth"].map((name) =>
      this.buffers.add(name, new Uint8Array(size)),
    );
    this.mesh = lifeMesh(`life-${model.name}`, geometry, material);
    this.mesh.receiveShadow = true;
  }

  get count(): number {
    return this.buffers.count;
  }

  /** A new frame: nothing is there yet. */
  clear(): void {
    this.buffers.count = 0;
  }

  /** Adds a copy; false when the swarm is full. */
  add(copy: LifeCopy): boolean {
    const { buffers } = this;
    if (buffers.count >= buffers.most) return false;
    const at = buffers.count * 4;
    buffers.count += 1;
    this.place[at] = copy.x;
    this.place[at + 1] = copy.y;
    this.place[at + 2] = copy.z;
    this.place[at + 3] = copy.heading;
    this.pose[at] = copy.pitch ?? 0;
    this.pose[at + 1] = -(copy.roll ?? 0);
    // SMALL NUMBERS: a clock that has run for hours has no fine steps left on
    // the card. A hundred turns, because slower parts of a movement use a
    // share of it.
    this.pose[at + 2] = (copy.phase ?? 0) % (100 * TURN);
    this.pose[at + 3] = copy.scale ?? 1;
    const extra = [
      copy.seen ?? 1,
      copy.beat ?? 1,
      (copy.shape ?? 0) / (MOST_SHAPES - 1),
      copy.glow ?? 1,
    ];
    this.tints.forEach((tint, i) => {
      const rgb = copy.colours[i] ?? copy.colours[0];
      tint[at] = rgb >> 16;
      tint[at + 1] = (rgb >> 8) & 255;
      tint[at + 2] = rgb & 255;
      tint[at + 3] = byte(extra[i]!);
    });
    return true;
  }

  flush(): void {
    this.buffers.flush(this.mesh);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}

/** The shadow below one thing: a box of this size that stands there. */
export interface LifeShadow {
  readonly halfWidthM: number;
  readonly halfLengthM: number;
  readonly heightM: number;
}

/** So many things have a shadow at most. */
const MOST_SHADOWS = 1000;

/** Soft dark ground below and beside what stands on it, in one draw. */
export class LifeShadows {
  readonly mesh: THREE.Mesh;
  private readonly buffers: CopyBuffers;
  private readonly place: Float32Array;
  private readonly size: Float32Array;
  private readonly slope: Float32Array;

  constructor(material: THREE.Material) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffers = new CopyBuffers(geometry, MOST_SHADOWS);
    this.place = this.buffers.add("iPlace", new Float32Array(MOST_SHADOWS * 4));
    this.size = this.buffers.add("iSize", new Float32Array(MOST_SHADOWS * 4));
    this.slope = this.buffers.add("iSlope", new Float32Array(MOST_SHADOWS));
    this.mesh = lifeMesh("life-shadows", geometry, material);
  }

  get count(): number {
    return this.buffers.count;
  }

  clear(): void {
    this.buffers.count = 0;
  }

  add(
    { x, y, z, heading, pitch = 0, seen = 1, scale = 1 }: LifeCopy,
    { halfWidthM, halfLengthM, heightM }: LifeShadow,
  ): void {
    const { buffers } = this;
    if (buffers.count >= buffers.most) return;
    const at = buffers.count;
    buffers.count += 1;
    this.place.set([x, y, z, heading], at * 4);
    this.size.set(
      [halfWidthM * scale, halfLengthM * scale, heightM * scale, seen],
      at * 4,
    );
    this.slope[at] = Math.tan(pitch);
  }

  flush(): void {
    this.buffers.flush(this.mesh);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}

/** One of a list, by a seed. */
export const pickOne = <T>(list: readonly T[], seed: number, salt = 0): T =>
  list[Math.floor(lifeRandom(seed, salt) * list.length)]!;
