/**
 * The grass round the camera: which patches of ground are drawn with blades,
 * in one draw, chosen anew whenever the view changes. Near by a patch is half
 * a metre wide and farther off 1, 2, 4 and 8 m, always with the same blades, so
 * the number of triangles hardly depends on how far one sees.
 *
 * @see grass-field.ts.md
 */

import * as THREE from "three";

import {
  GRASS_TILE_M,
  grassAt,
  grassHeightAt,
  type GrassCover,
} from "../mesh/grass-cover.js";
import {
  GRASS_ATTRIBUTES,
  GRASS_FIELDS,
  GRASS_PATCH_TRIANGLES,
  grassMaterial,
  grassPatchGeometry,
  type GrassUniforms,
} from "./grass-blades.js";

/** The side of a patch and how far it is used, metres, the nearest first. */
export const GRASS_LEVELS: readonly {
  readonly sideM: number;
  readonly toM: number;
}[] = [
  { sideM: 0.5, toM: 4 },
  { sideM: 1, toM: 8 },
  { sideM: 2, toM: 16 },
  { sideM: 4, toM: 32 },
  { sideM: 8, toM: 60 },
];

/** Where the last blade ends, metres. */
export const GRASS_REACH_M = 60;

/** A level begins to thin out at this share of its reach, as in the shader. */
const THIN_FROM = 0.63;

/** The most patches drawn: 59,904 triangles. */
export const GRASS_MAX_PATCHES = 312;

/** As wide a view as the patches suffice for at full reach, radians across. */
const FULL_VIEW_RAD = (66 * Math.PI) / 180;

/** How high blades stand over a patch, for what is in view, metres. */
const BLADES_UP_M = 0.7;

/** The longest step of the wind's clock: a pause makes no blade jump. */
const LONGEST_STEP_S = 0.1;

/** Farther off than this no movement is seen, metres. */
const MOVES_M = 30;

/** Writes the linear colour of the ground at a place of the cover. */
export type GrassColour = (
  into: THREE.Color,
  x: number,
  y: number,
  kind: number,
) => void;

/** A patch to draw: its south-west corner in the cover's metres, its level. */
interface Patch {
  readonly x: number;
  readonly y: number;
  readonly sideM: number;
  readonly fromM: number;
  readonly toM: number;
  /** The ground's height in its middle. */
  readonly middle: number;
  readonly awayM: number;
  readonly kind: number;
  readonly tufts: number;
}

/** The grass of the metres a patch covers: its kind, and its tufts as bits. */
function growthOf(
  cover: GrassCover,
  x: number,
  y: number,
  sideM: number,
): readonly [kind: number, tufts: number] {
  if (sideM <= 1) {
    const kind = grassAt(cover, x + sideM / 2, y + sideM / 2);
    return [kind, kind === 0 ? 0 : 0xffff];
  }
  let [kind, tufts] = [0, 0];
  for (let i = 0; i < 16; i += 1) {
    const here = grassAt(
      cover,
      x + (((i & 3) + 0.5) * sideM) / 4,
      y + (((i >> 2) + 0.5) * sideM) / 4,
    );
    if (here === 0) continue;
    tufts |= 1 << i;
    // One patch has one kind: the first, which differs along borders only.
    if (kind === 0) kind = here;
  }
  return [kind, tufts];
}

export class GrassField {
  readonly mesh: THREE.Mesh<
    THREE.InstancedBufferGeometry,
    THREE.MeshStandardMaterial
  >;
  private readonly uniforms: GrassUniforms = {
    grassEye: { value: new THREE.Vector3() },
    grassTime: { value: 0 },
    grassDry: { value: 0 },
    grassReach: { value: GRASS_REACH_M },
  };
  private readonly buffer = new THREE.InstancedInterleavedBuffer(
    new Float32Array(GRASS_MAX_PATCHES * GRASS_FIELDS),
    GRASS_FIELDS,
  );
  private readonly colourAt: GrassColour;
  private cover: GrassCover | undefined;
  private nearestM = Infinity;
  private lastMs: number | undefined;
  private readonly eye = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private readonly frustum = new THREE.Frustum();
  private readonly sphere = new THREE.Sphere();
  private readonly colour = new THREE.Color();

  /** `colourAt` in the cover's metres east and north. */
  constructor(colourAt: GrassColour) {
    this.colourAt = colourAt;
    const geometry = grassPatchGeometry();
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    let at = 0;
    for (const [name, size] of GRASS_ATTRIBUTES) {
      geometry.setAttribute(
        name,
        new THREE.InterleavedBufferAttribute(this.buffer, size, at),
      );
      at += size;
    }
    this.mesh = new THREE.Mesh(geometry, grassMaterial(this.uniforms));
    this.mesh.name = "grass";
    this.mesh.visible = false;
    // Cut to the view already, and the geometry has no bounds.
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    // Nothing to click, nothing to walk into.
    this.mesh.userData["cosmetic"] = true;
    this.mesh.raycast = () => undefined;
  }

  /** What the last `follow` chose. */
  get drawn(): { readonly patches: number; readonly triangles: number } {
    const patches = this.mesh.visible ? this.mesh.geometry.instanceCount : 0;
    return { patches, triangles: patches * GRASS_PATCH_TRIANGLES };
  }

  /** Whether blades whose movement can be seen are in the picture. */
  get moves(): boolean {
    return this.mesh.visible && this.nearestM < MOVES_M;
  }

  /** The ground to plant; undefined for none. */
  show(cover: GrassCover | undefined): void {
    this.cover = cover;
    this.uniforms.grassDry.value = cover?.dryness ?? 0;
  }

  /**
   * Once per frame, before it is drawn: plants what this camera sees.
   * `isWanted`: whether the painted ground is there to grow on.
   */
  follow(camera: THREE.Camera, isWanted: boolean): void {
    const { mesh, cover, eye } = this;
    mesh.visible = false;
    this.nearestM = Infinity;
    if (!isWanted || cover === undefined) return;
    mesh.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    mesh.worldToLocal(camera.getWorldPosition(eye));
    this.uniforms.grassEye.value.copy(eye);
    this.frustum.setFromProjectionMatrix(
      this.matrix
        .multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorld.clone().invert(),
        )
        .multiply(mesh.matrixWorld),
    );
    // A WIDER VIEW holds more ground: every level ends nearer then. By the lens
    // alone, so that turning round changes nothing.
    const acrossRad = 2 * Math.atan(1 / camera.projectionMatrix.elements[0]);
    const nearer = Math.min(1, Math.sqrt(FULL_VIEW_RAD / acrossRad));
    const seen = GRASS_LEVELS.flatMap(({ sideM, toM }, level) => {
      const fromM = GRASS_LEVELS[level - 1]?.toM ?? 0;
      return this.patchesOf(cover, sideM, fromM * nearer, toM * nearer);
    });
    // No lens of a page comes to this many; the buffer holds no more.
    if (seen.length > GRASS_MAX_PATCHES) seen.length = GRASS_MAX_PATCHES;
    this.uniforms.grassReach.value = GRASS_REACH_M * nearer;
    seen.forEach((patch, i) => this.write(cover, patch, i));
    const count = seen.length;
    mesh.visible = count > 0;
    mesh.geometry.instanceCount = count;
    if (count === 0) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, count * GRASS_FIELDS);
    this.buffer.needsUpdate = true;
  }

  /** The patches of one level that have grass and are in view. */
  private patchesOf(
    cover: GrassCover,
    sideM: number,
    fromM: number,
    toM: number,
  ): Patch[] {
    const { eye, sphere } = this;
    const [east, north] = [eye.x, -eye.z];
    // WHOLE PATCHES OF THE LATTICE, whatever the eye does.
    const first = (v: number, origin: number): number =>
      origin + Math.floor((v - toM - origin) / sideM) * sideM;
    const radius = sideM * Math.SQRT1_2 + BLADES_UP_M / 2;
    const patches: Patch[] = [];
    for (let y = first(north, cover.originY); y < north + toM; y += sideM) {
      for (let x = first(east, cover.originX); x < east + toM; x += sideM) {
        const [midX, midY] = [x + sideM / 2, y + sideM / 2];
        if (Math.hypot(midX - east, midY - north) - radius > toM) continue;
        if (grassNone(cover, x, y, sideM)) continue;
        const middle = grassHeightAt(cover, midX, midY);
        sphere.center.set(midX, middle + BLADES_UP_M / 2, -midY);
        sphere.radius = radius;
        const awayM = sphere.center.distanceTo(eye);
        if (awayM - radius > toM || awayM + radius < fromM * THIN_FROM) {
          continue;
        }
        if (!this.frustum.intersectsSphere(sphere)) continue;
        const [kind, tufts] = growthOf(cover, x, y, sideM);
        if (kind === 0) continue;
        patches.push({ x, y, sideM, fromM, toM, middle, awayM, kind, tufts });
      }
    }
    return patches;
  }

  /** Writes a patch as instance number `i`. */
  private write(cover: GrassCover, patch: Patch, i: number): void {
    const { x, y, sideM, middle, kind } = patch;
    const { buffer, colour } = this;
    const [midX, midY] = [x + sideM / 2, y + sideM / 2];
    // THE SLOPE over the patch, inside its own tile up to the last millimetre.
    const [low, high] = [0.001, sideM - 0.001];
    const alongX =
      (grassHeightAt(cover, x + high, midY) -
        grassHeightAt(cover, x + low, midY)) /
      sideM;
    const alongY =
      (grassHeightAt(cover, midX, y + high) -
        grassHeightAt(cover, midX, y + low)) /
      sideM;
    this.colourAt(colour, midX, midY, kind);
    buffer.array.set(
      [
        ...[x, middle - ((alongX + alongY) * sideM) / 2, -y, sideM],
        ...[alongX, -alongY],
        cover.latticeX + (x - cover.originX),
        cover.latticeY + (y - cover.originY),
        ...[colour.r, colour.g, colour.b, kind],
        ...[patch.fromM, patch.toM, patch.tufts],
      ],
      i * GRASS_FIELDS,
    );
    const nearM = patch.awayM - sideM * Math.SQRT1_2;
    this.nearestM = Math.min(this.nearestM, nearM);
  }

  /** Once per frame: the wind blows on, `atMs` on the frames' clock. */
  advance(atMs: number): void {
    const step = (atMs - (this.lastMs ?? atMs)) / 1000;
    this.lastMs = atMs;
    if (step > 0) {
      this.uniforms.grassTime.value += Math.min(step, LONGEST_STEP_S);
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Whether a patch lies in a bare tile: the cheapest way to skip a town. */
function grassNone(
  cover: GrassCover,
  x: number,
  y: number,
  sideM: number,
): boolean {
  // A patch never crosses a tile: 32 m is a multiple of every side.
  const col = Math.floor((x + sideM / 2 - cover.originX) / GRASS_TILE_M);
  const row = Math.floor((y + sideM / 2 - cover.originY) / GRASS_TILE_M);
  if (col < 0 || row < 0 || col >= cover.cols || row >= cover.rows) return true;
  return cover.tiles[row * cover.cols + col] === 0;
}
