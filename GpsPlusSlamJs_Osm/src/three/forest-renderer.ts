/**
 * Draws forest tiles (`mesh/forest-tiles.ts`) straight from their packed
 * 16-byte trees, with no per-tree matrix: crowns as geometry in a near ring
 * around the eye, camera-facing lit stand-ins beyond it out to `farM`. Each
 * tree is drawn by at most one ring, decided per tree on the GPU by the same
 * decode and the same dithered hand-off distance in both shaders
 * (`forest-geometry.ts`).
 *
 * @see forest-renderer.ts.md
 */

import * as THREE from "three";

import {
  DEFAULT_CITY_COLOUR_SCHEME,
  MAX_CITY_LOOKS,
} from "../mesh/colour-scheme.js";
import type { EnuFrame } from "../mesh/enu.js";
import { FOREST_TREE_WORDS } from "../mesh/forest-tile-pack.js";
import { forestTileTransform, type ForestTile } from "../mesh/forest-tiles.js";
import {
  FOREST_TONE_SLOTS,
  FOREST_TREE_GLSL,
  forestCrownGeometry,
  forestExtentSphere,
  forestPlacementUniform,
  forestStandInQuad,
  forestTileExtent,
  forestTreeRing,
  mixForestTones,
  type ForestLook,
  type ForestRing,
  type ForestTileExtent,
} from "./forest-geometry.js";

/** The near ring's default radius: crowns as geometry out to here. */
export const FOREST_NEAR_M = 400;
/** The stand-ins' default far edge. */
export const FOREST_FAR_M = 2500;
/** Near tiles are those whose box comes within this many `nearM` of the eye. */
export const FOREST_NEAR_PICK = 1.25;
/**
 * A near tile stays near until its box is this many `nearM` away, so an eye
 * that jitters on the pick edge does not rebuild the tile every frame.
 */
export const FOREST_NEAR_DROP = 1.35;
/** The tiles of one stand-in batch: a zoom-14 parent holds 4 x 4 zoom-16 tiles. */
const FOREST_BATCH_SLOTS = 16;

export interface ForestRendererOptions {
  /** The object the forest is added to; its space is the frame's. */
  readonly parent: THREE.Object3D;
  readonly frame: EnuFrame;
  /** Default `FOREST_NEAR_M`. */
  readonly nearM?: number;
  /** Default `FOREST_FAR_M`; at least `nearM`. */
  readonly farM?: number;
  /** 1..`MAX_CITY_LOOKS` looks; default the default scheme's tones. */
  readonly looks?: readonly ForestLook[];
  /** Stand-ins sample the far shadow map (default true). */
  readonly standInShadows?: boolean;
}

/** A density rung: the near radius, the far thinning and the share drawn. */
export interface ForestRung {
  readonly nearM: number;
  /** 0..1, the share of the drawn trees the stand-ins keep. */
  readonly farDensity: number;
  /** 0..1, the share of each run drawn at all. */
  readonly share: number;
}

export interface ForestRendererStats {
  readonly tiles: number;
  readonly nearTiles: number;
  /** Trees the near ring draws (CPU mirror of the shaders). */
  readonly nearTreesDrawn: number;
  /** Trees the stand-ins draw (CPU mirror of the shaders). */
  readonly standInsDrawn: number;
  /** Draw calls after culling against `camera` (every visible one without). */
  readonly draws: number;
  /** Bytes of tree records on the GPU: 16 x (resident + near-resident). */
  readonly gpuBytes: number;
}

export interface ForestRenderer {
  /** The group under `parent` holding every forest object. */
  readonly object: THREE.Group;
  /**
   * Adds a tile, replacing one of the same key. Its stand-in batch is
   * rebuilt at the next `setEye` (call it before each render), `stats`,
   * `rings` or `setFrame`, so a run of adds uploads each batch once.
   */
  addTile(tile: ForestTile): void;
  /** Removes a tile; false when none had the key. */
  removeTile(key: string): boolean;
  setRung(rung: ForestRung): void;
  setLookWeights(weights: readonly number[]): void;
  setVisible(on: boolean): void;
  /** The eye in the frame (scene coordinates), every frame. */
  setEye(eye: THREE.Vector3Like): void;
  /** Re-anchors: new placements and uniforms, no buffer touched. */
  setFrame(frame: EnuFrame): void;
  stats(camera?: THREE.Camera): ForestRendererStats;
  /** Which ring draws each tree of each tile (the CPU mirror). */
  rings(): ReadonlyMap<string, readonly ForestRing[]>;
  dispose(): void;
}

interface NearObjects {
  readonly material: THREE.MeshLambertMaterial;
  readonly meshes: readonly (THREE.Mesh | undefined)[];
}

interface Entry {
  tile: ForestTile;
  readonly batch: string;
  readonly slot: number;
  extent: ForestTileExtent | undefined;
  localSphere: THREE.Sphere | undefined;
  readonly placement: THREE.Vector4;
  near: NearObjects | undefined;
}

interface Batch {
  readonly mesh: THREE.Mesh<
    THREE.InstancedBufferGeometry,
    THREE.ShaderMaterial
  >;
  readonly slots: THREE.Vector4[];
}

const SHARED_CROWN_ATTRIBUTES = ["position", "normal", "color"] as const;

/**
 * A forest renderer under `options.parent`. RangeError for a `nearM` or
 * `farM` that is not finite and above 0, a `farM` below `nearM`, or looks
 * outside 1..`MAX_CITY_LOOKS`.
 */
export function createForestRenderer(
  options: ForestRendererOptions,
): ForestRenderer {
  const nearM = options.nearM ?? FOREST_NEAR_M;
  const farM = options.farM ?? FOREST_FAR_M;
  checkDistance("nearM", nearM);
  checkDistance("farM", farM);
  if (farM < nearM) {
    throw new RangeError(`farM ${farM} must be at least nearM ${nearM}`);
  }
  const looks = options.looks ?? [DEFAULT_CITY_COLOUR_SCHEME];
  if (looks.length < 1 || looks.length > MAX_CITY_LOOKS) {
    throw new RangeError(
      `the forest takes 1-${MAX_CITY_LOOKS} looks, got ${looks.length}`,
    );
  }
  return new Forest(options, nearM, farM, looks);
}

function checkDistance(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be finite and above 0, got ${value}`);
  }
}

class Forest implements ForestRenderer {
  readonly object = new THREE.Group();
  private readonly entries = new Map<string, Entry>();
  private readonly batches = new Map<string, Batch>();
  /**
   * Batches whose tiles changed since they were last built. A run of adds to
   * one zoom-14 parent rebuilds and uploads it once, at the next `setEye`,
   * `stats`, `rings` or `setFrame`, not once per add.
   */
  private readonly dirty = new Set<string>();
  private frame: EnuFrame;
  private readonly eye = new THREE.Vector3();
  private readonly uniforms: SharedUniforms;
  private share = 1;
  private readonly standInShadows: boolean;
  private disposed = false;

  private readonly looks: readonly ForestLook[];

  constructor(
    options: ForestRendererOptions,
    nearM: number,
    farM: number,
    looks: readonly ForestLook[],
  ) {
    this.looks = looks;
    this.frame = options.frame;
    this.standInShadows = options.standInShadows ?? true;
    this.uniforms = {
      forestEye: { value: this.eye },
      forestRing: { value: new THREE.Vector4(nearM, farM, 256, 0) },
      forestTones: { value: new Float32Array(2 * FOREST_TONE_SLOTS * 3) },
    };
    mixForestTones(
      looks,
      looks.map((_, k) => (k === 0 ? 1 : 0)),
      this.uniforms.forestTones.value,
    );
    this.object.name = "forest";
    this.object.userData["cosmetic"] = true;
    // Its trees are placed by its own vertex shader, which an override
    // material (the AO's normal pass) does not run.
    this.object.userData["aoNormals"] = false;
    options.parent.add(this.object);
  }

  private get nearM(): number {
    return this.uniforms.forestRing.value.x;
  }

  private get farRankLimit(): number {
    return this.uniforms.forestRing.value.z;
  }

  addTile(tile: ForestTile): void {
    this.checkLive("addTile");
    checkCounts(tile);
    const held = this.entries.get(tile.key);
    if (held !== undefined) {
      this.replaceTile(held, tile);
      return;
    }
    const { batch, slot } = batchOf(tile.key);
    const extent = forestTileExtent(tile);
    const entry: Entry = {
      tile,
      batch,
      slot,
      extent,
      localSphere: extent && forestExtentSphere(extent),
      placement: forestPlacementUniform(
        forestTileTransform(tile.key, this.frame),
      ),
      near: undefined,
    };
    this.entries.set(tile.key, entry);
    this.dirty.add(batch);
    this.pickNear(entry);
  }

  /**
   * Swaps a tile's trees in place: the placement, the near material and the
   * batch stay, so no program is released and the batch is rebuilt once.
   */
  private replaceTile(entry: Entry, tile: ForestTile): void {
    entry.tile = tile;
    entry.extent = forestTileExtent(tile);
    entry.localSphere = entry.extent && forestExtentSphere(entry.extent);
    if (entry.near !== undefined) {
      const material = entry.near.material;
      this.releaseNearMeshes(entry.near);
      entry.near = this.makeNear(entry, material);
    }
    this.dirty.add(entry.batch);
    this.pickNear(entry);
  }

  private checkLive(what: string): void {
    if (this.disposed) {
      throw new Error(`forest renderer: ${what} after it was disposed`);
    }
  }

  removeTile(key: string): boolean {
    const entry = this.entries.get(key);
    if (entry === undefined) return false;
    this.dropNear(entry);
    this.entries.delete(key);
    this.dirty.add(entry.batch);
    return true;
  }

  setRung(rung: ForestRung): void {
    checkDistance("rung nearM", rung.nearM);
    for (const [name, v] of [
      ["farDensity", rung.farDensity],
      ["share", rung.share],
    ] as const) {
      if (!(v >= 0 && v <= 1)) {
        throw new RangeError(`rung ${name} must be 0..1, got ${v}`);
      }
    }
    if (rung.nearM > this.uniforms.forestRing.value.y) {
      throw new RangeError(
        `rung nearM ${rung.nearM} must be at most farM ${this.uniforms.forestRing.value.y}`,
      );
    }
    this.share = rung.share;
    const ring = this.uniforms.forestRing.value;
    ring.x = rung.nearM;
    ring.z = Math.min(256, Math.ceil(256 * rung.share * rung.farDensity));
    for (const entry of this.entries.values()) {
      this.pickNear(entry);
      if (entry.near !== undefined) this.setNearCounts(entry, entry.near);
    }
  }

  setLookWeights(weights: readonly number[]): void {
    mixForestTones(this.looks, weights, this.uniforms.forestTones.value);
  }

  setVisible(on: boolean): void {
    this.object.visible = on;
  }

  setEye(eye: THREE.Vector3Like): void {
    this.flush();
    this.eye.set(eye.x, eye.y, eye.z);
    for (const entry of this.entries.values()) this.pickNear(entry);
  }

  setFrame(frame: EnuFrame): void {
    this.checkLive("setFrame");
    this.flush();
    this.frame = frame;
    for (const entry of this.entries.values()) {
      forestPlacementUniform(
        forestTileTransform(entry.tile.key, frame),
        entry.placement,
      );
      if (entry.near !== undefined) placeNear(entry, entry.near);
    }
    for (const [key, batch] of this.batches) {
      batch.mesh.geometry.boundingSphere = this.batchSphere(key);
    }
  }

  rings(): ReadonlyMap<string, readonly ForestRing[]> {
    this.flush();
    const ring = {
      nearM: this.nearM,
      farM: this.uniforms.forestRing.value.y,
      farRankLimit: this.farRankLimit,
    };
    const out = new Map<string, ForestRing[]>();
    for (const [key, entry] of this.entries) {
      const { words, broadleafCount } = entry.tile;
      const counts = entry.near && this.nearCounts(entry.tile);
      const list: ForestRing[] = [];
      for (let i = 0; i < words.length / FOREST_TREE_WORDS; i++) {
        const inRun = i < broadleafCount ? i : i - broadleafCount;
        const drawn = counts?.[i < broadleafCount ? 0 : 1] ?? 0;
        list.push(
          forestTreeRing(
            words,
            i,
            entry.placement,
            this.eye,
            ring,
            inRun < drawn,
          ),
        );
      }
      out.set(key, list);
    }
    return out;
  }

  stats(camera?: THREE.Camera): ForestRendererStats {
    this.flush();
    let nearTreesDrawn = 0;
    let standInsDrawn = 0;
    for (const list of this.rings().values()) {
      for (const r of list) {
        if (r === "near") nearTreesDrawn++;
        else if (r === "far") standInsDrawn++;
      }
    }
    let gpuBytes = 0;
    let nearTiles = 0;
    const meshes: THREE.Mesh[] = [];
    for (const batch of this.batches.values()) {
      meshes.push(batch.mesh);
      gpuBytes += treeBytes(batch.mesh.geometry);
    }
    for (const entry of this.entries.values()) {
      if (entry.near === undefined) continue;
      nearTiles++;
      for (const mesh of entry.near.meshes) {
        if (mesh === undefined) continue;
        meshes.push(mesh);
        gpuBytes += treeBytes(mesh.geometry);
      }
    }
    return {
      tiles: this.entries.size,
      nearTiles,
      nearTreesDrawn,
      standInsDrawn,
      draws: this.countDraws(meshes, camera),
      gpuBytes,
    };
  }

  dispose(): void {
    for (const entry of this.entries.values()) this.dropNear(entry);
    for (const batch of this.batches.values()) {
      batch.mesh.removeFromParent();
      releaseGeometry(batch.mesh.geometry, ["position"]);
      batch.mesh.material.dispose();
    }
    this.entries.clear();
    this.batches.clear();
    this.dirty.clear();
    this.object.removeFromParent();
    this.disposed = true;
  }

  private countDraws(
    meshes: readonly THREE.Mesh[],
    camera?: THREE.Camera,
  ): number {
    if (!this.object.visible) return 0;
    let frustum: THREE.Frustum | undefined;
    if (camera !== undefined) {
      this.object.updateWorldMatrix(true, true);
      camera.updateMatrixWorld();
      frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse,
        ),
      );
    }
    let draws = 0;
    for (const mesh of meshes) {
      const g = mesh.geometry as THREE.InstancedBufferGeometry;
      if (!mesh.visible || g.instanceCount === 0) continue;
      if (frustum === undefined || frustum.intersectsObject(mesh)) draws++;
    }
    return draws;
  }

  /** Makes or drops the entry's near objects for the current eye and rung. */
  private pickNear(entry: Entry): void {
    const limit =
      this.nearM *
      (entry.near === undefined ? FOREST_NEAR_PICK : FOREST_NEAR_DROP);
    const wanted =
      entry.extent !== undefined &&
      boxDistance(entry.extent, entry.placement, this.eye) <= limit;
    if (wanted && entry.near === undefined) {
      entry.near = this.makeNear(entry);
    } else if (!wanted) {
      this.dropNear(entry);
    }
  }

  /** The drawn prefix of each run: broadleaf, conifer. */
  private nearCounts(tile: ForestTile): readonly [number, number] {
    const drawn = (first: number, count: number): number =>
      Math.max(
        Math.ceil(count * this.share),
        ranksBelow(tile.words, first, count, this.farRankLimit),
      );
    return [
      drawn(0, tile.broadleafCount),
      drawn(tile.broadleafCount, tile.needleCount),
    ];
  }

  private makeNear(
    entry: Entry,
    material = nearMaterial(this.uniforms, entry.placement),
  ): NearObjects {
    const tile = entry.tile;
    const runs = [
      [0, tile.broadleafCount],
      [tile.broadleafCount, tile.needleCount],
    ] as const;
    const meshes = runs.map(([first, count], k) => {
      if (count === 0) return undefined;
      const geometry = new THREE.InstancedBufferGeometry();
      const crown = forestCrownGeometry(k === 1);
      for (const name of SHARED_CROWN_ATTRIBUTES) {
        const a = crown.getAttribute(name);
        if (a !== undefined) geometry.setAttribute(name, a);
      }
      geometry.setAttribute(
        "forestTree",
        new THREE.InstancedBufferAttribute(
          tile.words.subarray(
            first * FOREST_TREE_WORDS,
            (first + count) * FOREST_TREE_WORDS,
          ),
          FOREST_TREE_WORDS,
        ),
      );
      geometry.boundingSphere = entry.localSphere?.clone() ?? null;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `forest-near ${tile.key} ${k === 1 ? "needle" : "broad"}`;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.userData["cosmetic"] = true;
      mesh.userData["aoNormals"] = false;
      mesh.userData["forest"] = {
        kind: "near",
        tile: tile.key,
        needle: k === 1,
      };
      this.object.add(mesh);
      return mesh;
    });
    const near = { material, meshes };
    placeNear(entry, near);
    this.setNearCounts(entry, near);
    return near;
  }

  private setNearCounts(entry: Entry, near: NearObjects): void {
    const counts = this.nearCounts(entry.tile);
    near.meshes.forEach((mesh, k) => {
      if (mesh === undefined) return;
      (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount =
        counts[k] ?? 0;
    });
  }

  private dropNear(entry: Entry): void {
    const near = entry.near;
    if (near === undefined) return;
    this.releaseNearMeshes(near);
    near.material.dispose();
    entry.near = undefined;
  }

  /** Frees a near tile's meshes and their own buffers, not its material. */
  private releaseNearMeshes(near: NearObjects): void {
    for (const mesh of near.meshes) {
      if (mesh === undefined) continue;
      mesh.removeFromParent();
      releaseGeometry(mesh.geometry, SHARED_CROWN_ATTRIBUTES);
    }
  }

  /** Rebuilds the batches changed since the last flush. */
  private flush(): void {
    for (const key of this.dirty) this.rebuildBatch(key);
    this.dirty.clear();
  }

  /** Rebuilds a batch's one buffer from the tiles it now holds. */
  private rebuildBatch(key: string): void {
    const members = [...this.entries.values()]
      .filter((e) => e.batch === key)
      .sort((a, b) => (a.tile.key < b.tile.key ? -1 : 1));
    const total = members.reduce((n, e) => n + e.tile.words.length, 0);
    let batch = this.batches.get(key);
    if (total === 0) {
      if (batch !== undefined) {
        batch.mesh.removeFromParent();
        releaseGeometry(batch.mesh.geometry, ["position"]);
        batch.mesh.material.dispose();
        this.batches.delete(key);
      }
      return;
    }
    const words = new Uint32Array(total);
    let at = 0;
    for (const e of members) {
      words.set(e.tile.words, at);
      for (
        let i = at + 3;
        i < at + e.tile.words.length;
        i += FOREST_TREE_WORDS
      ) {
        words[i] = (((words[i] ?? 0) & 0x00ffffff) | (e.slot << 24)) >>> 0;
      }
      at += e.tile.words.length;
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", forestStandInQuad());
    geometry.setAttribute(
      "forestTree",
      new THREE.InstancedBufferAttribute(words, FOREST_TREE_WORDS),
    );
    geometry.instanceCount = total / FOREST_TREE_WORDS;
    if (batch === undefined) {
      batch = this.makeBatch(key, geometry);
      this.batches.set(key, batch);
    } else {
      releaseGeometry(batch.mesh.geometry, ["position"]);
      batch.mesh.geometry = geometry;
    }
    for (let s = 0; s < FOREST_BATCH_SLOTS; s++) {
      batch.slots[s] =
        members.find((e) => e.slot === s)?.placement ?? new THREE.Vector4();
    }
    geometry.boundingSphere = this.batchSphere(key);
  }

  private makeBatch(
    key: string,
    geometry: THREE.InstancedBufferGeometry,
  ): Batch {
    const slots = Array.from(
      { length: FOREST_BATCH_SLOTS },
      () => new THREE.Vector4(),
    );
    const material = standInMaterial(this.uniforms, slots, this.standInShadows);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `forest-stand-ins ${key}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.userData["cosmetic"] = true;
    mesh.userData["aoNormals"] = false;
    mesh.userData["forest"] = { kind: "stand-in", batch: key };
    this.object.add(mesh);
    return { mesh, slots };
  }

  /** The batch's tiles' spheres in the frame, as one sphere. */
  private batchSphere(key: string): THREE.Sphere | null {
    const box = new THREE.Box3();
    for (const e of this.entries.values()) {
      if (e.batch !== key || e.localSphere === undefined) continue;
      const s = frameSphere(e.localSphere, e.placement);
      box.expandByPoint(s.center.clone().addScalar(-s.radius));
      box.expandByPoint(s.center.clone().addScalar(s.radius));
    }
    return box.isEmpty() ? null : box.getBoundingSphere(new THREE.Sphere());
  }
}

/** A tile's batch (its zoom-14 parent) and its slot there (0-15). */
export function batchOf(key: string): { batch: string; slot: number } {
  const [, xs, ys] = key.split("/");
  const x = Number(xs);
  const y = Number(ys);
  return { batch: `14/${x >> 2}/${y >> 2}`, slot: (x & 3) + 4 * (y & 3) };
}

/** RangeError unless the run counts are whole and cover the records exactly. */
function checkCounts(tile: ForestTile): void {
  const n = tile.words.length / FOREST_TREE_WORDS;
  const { broadleafCount: b, needleCount: c } = tile;
  if (
    !Number.isInteger(n) ||
    !Number.isInteger(b) ||
    !Number.isInteger(c) ||
    b < 0 ||
    c < 0 ||
    b + c !== n
  ) {
    throw new RangeError(
      `forest tile ${tile.key}: ${b} + ${c} trees do not match ${tile.words.length} words`,
    );
  }
}

/** How many of the `count` trees from `first` have a rank below `limit`. */
function ranksBelow(
  words: Uint32Array,
  first: number,
  count: number,
  limit: number,
): number {
  // Each run is sorted by rank, so the trees below the limit are a prefix.
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const rank =
      ((words[(first + mid) * FOREST_TREE_WORDS + 3] ?? 0) >>> 8) & 0xff;
    if (rank < limit) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The distance from the eye to a tile's box in the frame: the box of the
 * feet across, the lowest ground to the highest crown top up. It is never
 * more than the distance to any foot, so a pick by it misses no tree the
 * 3D hand-off draws near.
 */
function boxDistance(
  e: ForestTileExtent,
  placement: THREE.Vector4,
  eye: THREE.Vector3,
): number {
  const x0 = e.minX * placement.w + placement.x;
  const x1 = e.maxX * placement.w + placement.x;
  const z0 = -e.maxNorth + placement.z;
  const z1 = -e.minNorth + placement.z;
  const y0 = e.minGround + placement.y;
  const y1 = e.maxTop + placement.y;
  const dx = Math.max(0, x0 - eye.x, eye.x - x1);
  const dy = Math.max(0, y0 - eye.y, eye.y - y1);
  const dz = Math.max(0, z0 - eye.z, eye.z - z1);
  return Math.hypot(dx, dy, dz);
}

function frameSphere(
  local: THREE.Sphere,
  placement: THREE.Vector4,
): THREE.Sphere {
  return new THREE.Sphere(
    new THREE.Vector3(
      local.center.x * placement.w + placement.x,
      local.center.y + placement.y,
      local.center.z + placement.z,
    ),
    local.radius * Math.max(1, placement.w),
  );
}

/** Places a near tile's objects by its placement: offset, x scale. */
function placeNear(entry: Entry, near: NearObjects): void {
  const p = entry.placement;
  for (const mesh of near.meshes) {
    if (mesh === undefined) continue;
    mesh.position.set(p.x, p.y, p.z);
    mesh.scale.set(p.w, 1, 1);
  }
}

function treeBytes(geometry: THREE.BufferGeometry): number {
  return geometry.getAttribute("forestTree")?.array.byteLength ?? 0;
}

/** Disposes a geometry's own buffers, never the shared attributes it borrows. */
function releaseGeometry(
  geometry: THREE.BufferGeometry,
  borrowed: readonly string[],
): void {
  for (const name of borrowed) geometry.deleteAttribute(name);
  geometry.dispose();
}

/** The uniforms every forest material shares (one object each). */
interface SharedUniforms {
  readonly forestEye: THREE.IUniform<THREE.Vector3>;
  readonly forestRing: THREE.IUniform<THREE.Vector4>;
  readonly forestTones: THREE.IUniform<Float32Array>;
}

/** The near program's cache key: one program for every near tile. */
export const FOREST_NEAR_PROGRAM = "forest-near-v1";
/** The stand-in programs' cache keys, with and without the far shadow map. */
export const FOREST_STAND_IN_PROGRAM = "forest-stand-in-v1";
export const FOREST_STAND_IN_SHADOW_PROGRAM = "forest-stand-in-far-shadow-v1";

function insertAfter(source: string, include: string, code: string): string {
  if (!source.includes(include)) {
    throw new Error(`forest near crowns: the shader has no ${include}`);
  }
  return source.replace(include, `${include}\n${code}`);
}

/**
 * The near crowns' material: a Lambert patched to read the packed tree,
 * placing the crown in the tile's object space (x divided by the tile's x
 * scale, so the object's scale leaves the crown round), tinting it by its
 * tone, and collapsing a tree beyond its hand-off. Receives shadows.
 */
function nearMaterial(
  shared: SharedUniforms,
  placement: THREE.Vector4,
): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, {
      forestTile: { value: placement },
    });
    let v = insertAfter(
      shader.vertexShader,
      "#include <common>",
      `${FOREST_TREE_GLSL}\nuniform vec4 forestTile;`,
    );
    v = insertAfter(
      v,
      "#include <color_vertex>",
      `ForestTree forestT = forestDecode(forestTree, forestTile);
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
vColor.rgb *= forestToneOf(forestT);
#endif`,
    );
    v = insertAfter(
      v,
      "#include <beginnormal_vertex>",
      `objectNormal = forestYaw(forestT, normalize(vec3(objectNormal.x / forestT.width, objectNormal.y / forestCrownHeight(forestT), objectNormal.z / forestT.width)));
objectNormal.x *= forestTile.w;`,
    );
    v = insertAfter(
      v,
      "#include <begin_vertex>",
      `transformed = forestYaw(forestT, vec3(transformed.x * forestT.width, forestCrownLift(forestT) + transformed.y * forestCrownHeight(forestT), transformed.z * forestT.width));
transformed.x /= forestTile.w;
transformed += forestT.local;`,
    );
    v = insertAfter(
      v,
      "#include <project_vertex>",
      "if (!forestNearDraws(forestT)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);",
    );
    shader.vertexShader = v;
  };
  material.customProgramCacheKey = () => FOREST_NEAR_PROGRAM;
  return material;
}

const STAND_IN_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
${FOREST_TREE_GLSL}
uniform vec4 forestSlots[${FOREST_BATCH_SLOTS}];
varying vec2 vForestQuad;
varying vec3 vForestTone;
varying float vForestCone;
varying vec3 vForestR;
varying vec3 vForestU;
varying vec3 vForestF;
void main() {
  ForestTree t = forestDecode(forestTree, forestSlots[(forestTree.w >> 24u) & 15u]);
  float ch = forestCrownHeight(t);
  vec3 c = (modelMatrix * vec4(t.base + vec3(0.0, forestCrownLift(t) + 0.5 * ch, 0.0), 1.0)).xyz;
  vec3 f = normalize(cameraPosition - c);
  vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), f));
  vec3 u = cross(f, r);
  float hx = 0.5 * t.width;
  float hy = 0.5 * ch;
  vec3 w = c + r * position.x * hx * 1.08 + u * position.y * hy * 1.04 + f * max(hx, hy) * 0.4;
  vec4 worldPosition = vec4(w, 1.0);
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  if (!forestFarDraws(t)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vForestQuad = position.xy;
  vForestTone = forestToneOf(t);
  vForestCone = t.needle ? 1.0 : 0.0;
  vForestR = normalize((viewMatrix * vec4(r, 0.0)).xyz);
  vForestU = normalize((viewMatrix * vec4(u, 0.0)).xyz);
  vForestF = normalize((viewMatrix * vec4(f, 0.0)).xyz);
  vec3 transformedNormal = vForestF;
  #include <shadowmap_vertex>
  #include <fog_vertex>
}
`;

const STAND_IN_FRAGMENT = /* glsl */ `
#include <common>
#include <packing>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
varying vec2 vForestQuad;
varying vec3 vForestTone;
varying float vForestCone;
varying vec3 vForestR;
varying vec3 vForestU;
varying vec3 vForestF;
void main() {
  vec2 p = vForestQuad;
  vec3 n;
  float shade;
  if (vForestCone > 0.5) {
    float half_ = (1.0 - p.y) * 0.5;
    if (abs(p.x) > half_) discard;
    float sx = p.x / max(half_, 1e-3);
    n = normalize(vForestR * sx * 0.9 + vForestU * 0.45 + vForestF * sqrt(max(0.0, 1.0 - sx * sx)) * 0.7);
    shade = 0.75 + 0.35 * (p.y * 0.5 + 0.5);
  } else {
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    n = normalize(vForestR * p.x + vForestU * p.y + vForestF * sqrt(1.0 - r2));
    shade = 0.72 + 0.36 * (p.y * 0.5 + 0.5);
  }
  float farShadow = 1.0;
#if defined( FOREST_FAR_SHADOW ) && defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS >= 2
  DirectionalLightShadow forestFar = directionalLightShadows[ 1 ];
  farShadow = receiveShadow ? getShadow( directionalShadowMap[ 1 ], forestFar.shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, forestFar.shadowBias, forestFar.shadowRadius, vDirectionalShadowCoord[ 1 ] ) : 1.0;
#elif defined( FOREST_FAR_SHADOW ) && defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 1
  DirectionalLightShadow forestSun = directionalLightShadows[ 0 ];
  farShadow = receiveShadow ? getShadow( directionalShadowMap[ 0 ], forestSun.shadowMapSize, forestSun.shadowIntensity, forestSun.shadowBias, forestSun.shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;
#endif
  vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
#if NUM_HEMI_LIGHTS > 0
  for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
    irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], n );
  }
#endif
#if NUM_DIR_LIGHTS > 0
  for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
    float ndl = max( dot( n, directionalLights[ i ].direction ), 0.0 );
    irradiance += directionalLights[ i ].color * ndl * ( i == 0 ? farShadow : 1.0 );
  }
#endif
  gl_FragColor = vec4( vForestTone * shade * RECIPROCAL_PI * irradiance, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/**
 * The stand-ins' material for one batch: a camera-facing lit sphere
 * and cone, lit by the scene's ambient, hemisphere and directional lights,
 * the sun (directional light 0) shadowed by the far shadow map (directional
 * shadow 1) when `farShadow`, fogged.
 */
function standInMaterial(
  shared: SharedUniforms,
  slots: THREE.Vector4[],
  farShadow: boolean,
): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    lights: true,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.lights,
      THREE.UniformsLib.fog,
    ]),
    vertexShader: STAND_IN_VERTEX,
    fragmentShader: STAND_IN_FRAGMENT,
    defines: farShadow ? { FOREST_FAR_SHADOW: "" } : {},
  });
  Object.assign(material.uniforms, shared, { forestSlots: { value: slots } });
  material.customProgramCacheKey = () =>
    farShadow ? FOREST_STAND_IN_SHADOW_PROGRAM : FOREST_STAND_IN_PROGRAM;
  return material;
}
