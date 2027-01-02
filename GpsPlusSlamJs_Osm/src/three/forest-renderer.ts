/**
 * Draws forest tiles (`mesh/forest-tiles.ts`) straight from their packed
 * 16-byte trees, with no per-tree matrix: crowns as geometry in a near ring
 * around the eye, camera-facing lit stand-ins beyond it out to `farM`. Each
 * tree is drawn by at most one ring, decided per tree on the GPU by the same
 * decode and the same dithered hand-off distance in both shaders
 * (`forest-geometry.ts`).
 *
 * The near ring wears one of two crown sets. `plain` draws each tile's two
 * runs (broadleaf, conifer) over the tile's own words with today's crowns.
 * `detail` adds a close ring inside it: each tree within its dithered
 * `detailM` hand-off wears a close-up crown, every other near tree a mid
 * one, and each shape draws only its own instance list, so a tree costs the
 * vertex work of the shape it shows and no more.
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
  forestCrownMatrix,
  forestExtentSphere,
  forestHandOffM,
  forestPlacementUniform,
  forestStandInQuad,
  forestTileExtent,
  forestTreeInFrame,
  forestTreeRing,
  mixForestTones,
  partitionForestRun,
  type ForestCrownShape,
  type ForestLook,
  type ForestRing,
  type ForestSortedList,
  type ForestTileExtent,
} from "./forest-geometry.js";
import { insertAfterAnchor } from "./shader-anchor.js";
import { setShadowSource, type ShadowSource } from "./small-shadows.js";

/**
 * The near ring's default radius: crowns as geometry out to here. A fifth
 * over `FOREST_DETAIL_M`, so that each tree changes from the close-up to the
 * mid crown before it becomes a stand-in.
 */
export const FOREST_NEAR_M = 1440;
/**
 * How far around the camera's target a page asks for forest tiles. A near
 * ring wider than that would ask for crowns no tile can give. Not a distance
 * from the eye: see `FOREST_DRAW_M`.
 */
export const FOREST_FAR_M = 3500;
/**
 * The stand-ins' default far edge, from the eye. Longer than the tile radius
 * because a camera stands up to its own distance away from its target: with
 * one radius for both, zooming out emptied the tiles it still held. 4800 m is
 * OsmDemo's far plane at its draw-distance dial's default; a longer dial
 * shows ground beyond it, without trees.
 */
export const FOREST_DRAW_M = 4800;
/** Near tiles are those whose box comes within this many `nearM` of the eye. */
export const FOREST_NEAR_PICK = 1.25;
/**
 * A near tile stays near until its box is this many `nearM` away, so an eye
 * that jitters on the pick edge does not rebuild the tile every frame.
 */
export const FOREST_NEAR_DROP = 1.35;
/**
 * The `detail` set's default close ring: close-up crowns out to here. At 300
 * and 800 m the swap from close-up to mid crowns was plain to see when
 * zooming out.
 */
export const FOREST_DETAIL_M = 1200;
/**
 * How far the eye moves before the `detail` set sorts its near trees into
 * the close and mid lists again. Below it the lists stand, so an eye that
 * jitters by centimetres never moves a tree between shapes or re-uploads a
 * list.
 */
export const FOREST_DETAIL_STEP_M = 4;
/**
 * How many trees one frame sorts between close and mid crowns before it
 * leaves the rest to the next frames. In a solid wood the default close
 * ring has some 30 000 trees in the tiles its edge crosses, and sorting
 * them all costs a slow phone most of a frame at every step of the eye.
 */
export const FOREST_SORT_TREES = 8000;
/**
 * How far a tile's box must lie clear of the hand-off band to be taken whole
 * (m): more than any rounding between the box and the packed feet.
 */
const FOREST_BOX_SLACK_M = 0.5;
/** The near ring's crown sets: today's crowns, or close-up and mid ones. */
export type ForestCrownSet = "plain" | "detail";
/** In a shadow map wider than this to each side the woods cast none, metres. */
const FOREST_SHADOW_M = 240;
/** The crown that casts: the near ring's plain one, a few triangles. */
const FOREST_SHADOW_CROWN: ForestCrownShape = "plain";
/** The tiles of one stand-in batch: a zoom-14 parent holds 4 x 4 zoom-16 tiles. */
const FOREST_BATCH_SLOTS = 16;

export interface ForestRendererOptions {
  /** The object the forest is added to; its space is the frame's. */
  readonly parent: THREE.Object3D;
  readonly frame: EnuFrame;
  /** Default `FOREST_NEAR_M`, or `farM` where that is nearer. */
  readonly nearM?: number;
  /** The stand-ins' far edge from the eye: default `FOREST_DRAW_M`, at least `nearM`. */
  readonly farM?: number;
  /** 1..`MAX_CITY_LOOKS` looks; default the default scheme's tones. */
  readonly looks?: readonly ForestLook[];
  /** Stand-ins sample the far shadow map (default true). */
  readonly standInShadows?: boolean;
  /** The near ring's crowns (default `plain`). */
  readonly crowns?: ForestCrownSet;
  /** The `detail` set's close ring (default `FOREST_DETAIL_M`). */
  readonly detailM?: number;
}

/** A density rung: the rings' radii, the far thinning and the share drawn. */
export interface ForestRung {
  readonly nearM: number;
  /**
   * The farthest the rung lets the `detail` set's close ring reach (m);
   * without it the ring asked for, like every rung's capped at `nearM`.
   */
  readonly detailM?: number;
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
  /**
   * The near draws' vertex work: instances x crown vertices over the draws
   * `draws` counts (a tree beyond its hand-off is collapsed, still shaded).
   */
  readonly nearVertices: number;
  /** Trees the near draws hold in close-up crowns (`detail` set only). */
  readonly nearCloseTrees: number;
  /** The close ring in force (m): the asked radius, capped at the rung and near ring. */
  readonly detailM: number;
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
  /**
   * The eye in the frame (scene coordinates), every frame. True while tiles
   * still wait to be sorted for it: a page that draws on demand then asks
   * for one more frame, or they keep the last eye's crowns.
   */
  setEye(eye: THREE.Vector3Like): boolean;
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
  /**
   * Whether the tile's trees are sorted into close and mid lists of their
   * own (`meshes` then holds close and mid per run, each over an owned
   * copy); otherwise each run draws over the tile's words with one shape.
   */
  readonly split: boolean;
  /**
   * A split tile's lists as they stand: the one crown all its trees wear, if
   * they do, and the drawn prefix of each run. While both hold, a sort would
   * give the same lists.
   */
  sorted?: {
    readonly crown: "close" | "mid" | undefined;
    readonly counts: readonly [number, number];
  };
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
 * `farM` that is not finite and above 0, a `farM` below a given `nearM`, or
 * looks outside 1..`MAX_CITY_LOOKS`.
 */
export function createForestRenderer(
  options: ForestRendererOptions,
): ForestRenderer {
  const farM = options.farM ?? FOREST_DRAW_M;
  checkDistance("farM", farM);
  const nearM = options.nearM ?? Math.min(FOREST_NEAR_M, farM);
  checkDistance("nearM", nearM);
  if (farM < nearM) {
    throw new RangeError(`farM ${farM} must be at least nearM ${nearM}`);
  }
  checkDistance("detailM", options.detailM ?? FOREST_DETAIL_M);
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
  private readonly crowns: ForestCrownSet;
  /** The close ring asked for; `detailM` is the one in force. */
  private readonly fullDetailM: number;
  /** The rung's cap on the close ring. */
  private rungDetailM = Number.POSITIVE_INFINITY;
  /** The eye the close and mid lists were last sorted from. */
  private readonly closeEye = new THREE.Vector3();
  /** False until the first `setEye`, and after a re-anchor. */
  private closeEyeSet = false;
  /** Near tiles whose lists were sorted from an earlier close eye. */
  private readonly waiting = new Set<Entry>();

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
    this.crowns = options.crowns ?? "plain";
    this.fullDetailM = options.detailM ?? FOREST_DETAIL_M;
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
    setShadowSource(this.object, this.shadows);
    options.parent.add(this.object);
  }

  /** The near crowns in the shadow map's square, as the near ring draws them. */
  private readonly shadows: ShadowSource = ({ halfWidthM, holds }, take) => {
    if (halfWidthM > FOREST_SHADOW_M) return;
    const at = new THREE.Matrix4();
    for (const { tile, placement, near } of this.entries.values()) {
      if (near === undefined) continue;
      const [broad, needle] = this.nearCounts(tile);
      for (const [first, count, isNeedle] of [
        [0, broad, false],
        [tile.broadleafCount, needle, true],
      ] as const) {
        const crown = forestCrownGeometry(isNeedle, FOREST_SHADOW_CROWN);
        for (let i = first; i < first + count; i++) {
          const foot = forestTreeInFrame(tile.words, i, placement);
          if (!holds(foot.x, foot.z)) continue;
          forestCrownMatrix(tile.words, i, placement, at);
          take(crown, at.elements, 0);
        }
      }
    }
  };

  private get nearM(): number {
    return this.uniforms.forestRing.value.x;
  }

  /**
   * The close ring in force: the one asked for, capped at the rung's own and
   * at the near ring. On a governor rung whose near ring lies inside it, a
   * close crown beyond a tree's near hand-off would be built only to be
   * collapsed to a stand-in (both hand-offs scale the same dither byte), and
   * a rung exists to save work. Rung 0 leaves the ring asked for whole.
   */
  private get detailM(): number {
    return Math.min(this.fullDetailM, this.rungDetailM, this.nearM);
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
    if (entry.near !== undefined) this.remakeNear(entry, entry.near);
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
    if (rung.detailM !== undefined) checkDistance("rung detailM", rung.detailM);
    this.share = rung.share;
    this.rungDetailM = rung.detailM ?? Number.POSITIVE_INFINITY;
    const ring = this.uniforms.forestRing.value;
    ring.x = rung.nearM;
    ring.z = Math.min(256, Math.ceil(256 * rung.share * rung.farDensity));
    for (const entry of this.entries.values()) {
      this.pickNear(entry);
      // The near ring moved the close ring with it: a tile may now be split
      // or whole, and a split tile's lists are sorted at the new radius.
      if (entry.near === undefined) continue;
      if (this.wantsSplit(entry, entry.near) !== entry.near.split) {
        this.remakeNear(entry, entry.near);
      } else {
        this.setNearCounts(entry, entry.near);
      }
    }
  }

  setLookWeights(weights: readonly number[]): void {
    mixForestTones(this.looks, weights, this.uniforms.forestTones.value);
  }

  setVisible(on: boolean): void {
    this.object.visible = on;
  }

  setEye(eye: THREE.Vector3Like): boolean {
    this.flush();
    this.eye.set(eye.x, eye.y, eye.z);
    const jumped = this.crowns === "detail" && this.moveCloseEye();
    for (const entry of this.entries.values()) this.pickNear(entry);
    this.sortWaiting(jumped ? Number.POSITIVE_INFINITY : FOREST_SORT_TREES);
    return this.waiting.size > 0;
  }

  /**
   * Takes the eye as the close eye once it has moved a step, and lists every
   * near tile to be sorted again: those still waiting from the last step
   * first, so none waits for ever while the eye keeps moving. True when the
   * eye jumped past the spread of the hand-off (0.4 `detailM`): whole tiles
   * would then wear the wrong crown until their turn came, so they are all
   * sorted at once.
   */
  private moveCloseEye(): boolean {
    const moved = this.closeEyeSet
      ? this.closeEye.distanceTo(this.eye)
      : Number.POSITIVE_INFINITY;
    if (moved < FOREST_DETAIL_STEP_M) return false;
    this.closeEye.copy(this.eye);
    this.closeEyeSet = true;
    for (const entry of this.entries.values()) {
      if (entry.near !== undefined) this.waiting.add(entry);
    }
    return moved > 0.4 * this.detailM;
  }

  /**
   * Sorts the waiting tiles until `budget` trees were read. What is left
   * over keeps its lists: each tree is still in exactly one, in the crown it
   * wore a few metres ago.
   */
  private sortWaiting(budget: number): void {
    let left = budget;
    for (const entry of this.waiting) {
      if (left <= 0) return;
      this.waiting.delete(entry);
      if (entry.near !== undefined) left -= this.resortNear(entry, entry.near);
    }
  }

  setFrame(frame: EnuFrame): void {
    this.checkLive("setFrame");
    this.flush();
    this.frame = frame;
    // The close eye is in the old frame; the next `setEye` sorts again.
    this.closeEyeSet = false;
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
    const { nearTreesDrawn, standInsDrawn } = ringCounts(this.rings());
    let gpuBytes = 0;
    let nearTiles = 0;
    const near = new Set<THREE.Mesh>();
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
        near.add(mesh);
        gpuBytes += treeBytes(mesh.geometry);
      }
    }
    const drawn = this.drawnMeshes(meshes, camera);
    const { nearVertices, nearCloseTrees } = nearCost(drawn, near);
    return {
      tiles: this.entries.size,
      nearTiles,
      nearTreesDrawn,
      standInsDrawn,
      draws: drawn.length,
      gpuBytes,
      nearVertices,
      nearCloseTrees,
      detailM: this.detailM,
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

  /** The meshes that draw: visible, with trees, inside `camera`'s view. */
  private drawnMeshes(
    meshes: readonly THREE.Mesh[],
    camera?: THREE.Camera,
  ): THREE.Mesh[] {
    if (!this.object.visible) return [];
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
    return meshes.filter((mesh) => {
      const g = mesh.geometry as THREE.InstancedBufferGeometry;
      if (!mesh.visible || g.instanceCount === 0) return false;
      return frustum === undefined || frustum.intersectsObject(mesh);
    });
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

  /**
   * Whether a near tile's trees are sorted into close and mid lists: the
   * `detail` set, and its box within the close ring's pick radius of the
   * close eye (held out to the drop radius, as the near tiles are). Every
   * tree within its close hand-off (at most 1.2 `detailM`) lies in such a
   * tile, so a tile not split holds mid crowns only.
   */
  private wantsSplit(entry: Entry, near?: NearObjects): boolean {
    if (this.crowns !== "detail" || entry.extent === undefined) return false;
    const limit =
      this.detailM *
      (near?.split === true ? FOREST_NEAR_DROP : FOREST_NEAR_PICK);
    return boxDistance(entry.extent, entry.placement, this.closeEye) <= limit;
  }

  private makeNear(
    entry: Entry,
    material = nearMaterial(this.uniforms, entry.placement),
  ): NearObjects {
    const tile = entry.tile;
    const split = this.wantsSplit(entry);
    const runs = [
      [0, tile.broadleafCount],
      [tile.broadleafCount, tile.needleCount],
    ] as const;
    const meshes = runs.flatMap(([first, count], k) => {
      const needle = k === 1;
      if (!split) {
        if (count === 0) return [undefined];
        const shape = this.crowns === "detail" ? "mid" : "plain";
        const words = tile.words.subarray(
          first * FOREST_TREE_WORDS,
          (first + count) * FOREST_TREE_WORDS,
        );
        return [this.nearMesh(entry, material, needle, shape, words)];
      }
      if (count === 0) return [undefined, undefined];
      return (["close", "mid"] as const).map((shape) =>
        this.nearMesh(
          entry,
          material,
          needle,
          shape,
          new Uint32Array(count * FOREST_TREE_WORDS),
        ),
      );
    });
    const near = { material, meshes, split };
    placeNear(entry, near);
    this.setNearCounts(entry, near);
    return near;
  }

  /** One near draw: a shared crown over `words`, which it may own. */
  private nearMesh(
    entry: Entry,
    material: THREE.Material,
    needle: boolean,
    shape: ForestCrownShape,
    words: Uint32Array,
  ): THREE.Mesh {
    const geometry = new THREE.InstancedBufferGeometry();
    const crown = forestCrownGeometry(needle, shape);
    for (const name of SHARED_CROWN_ATTRIBUTES) {
      const a = crown.getAttribute(name);
      if (a !== undefined) geometry.setAttribute(name, a);
    }
    const trees = new THREE.InstancedBufferAttribute(words, FOREST_TREE_WORDS);
    // three sends a new buffer whole and leaves the waiting range on it; the
    // next `upload` would join that range and send the whole list again.
    trees.onUpload(() => trees.clearUpdateRanges());
    geometry.setAttribute("forestTree", trees);
    geometry.boundingSphere = entry.localSphere?.clone() ?? null;
    const mesh = new THREE.Mesh(geometry, material);
    const form = needle ? "needle" : "broad";
    mesh.name = `forest-near ${entry.tile.key} ${form}${shape === "plain" ? "" : ` ${shape}`}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.userData["cosmetic"] = true;
    mesh.userData["aoNormals"] = false;
    mesh.userData["forest"] = {
      kind: "near",
      tile: entry.tile.key,
      needle,
      shape,
    };
    this.object.add(mesh);
    return mesh;
  }

  /**
   * The one crown every tree of a split tile wears: `close` when its box
   * lies wholly inside the closest hand-off (0.8 `detailM`), `mid` when it
   * lies wholly beyond the farthest (1.2), undefined when the band crosses
   * it and each tree has to be asked.
   */
  private oneCrown(entry: Entry): "close" | "mid" | undefined {
    const e = entry.extent;
    if (e === undefined) return undefined;
    const p = entry.placement;
    const eye = this.closeEye;
    const slack = FOREST_BOX_SLACK_M;
    if (
      farthestBoxDistance(e, p, eye) <
      forestHandOffM(this.detailM, 0) - slack
    )
      return "close";
    if (boxDistance(e, p, eye) > forestHandOffM(this.detailM, 255) + slack)
      return "mid";
    return undefined;
  }

  /**
   * Each run's drawn prefix: a whole run's instance count, or, split, its
   * trees sorted into the close list (within their close hand-off of the
   * close eye) and the mid list, each tree into exactly one. A tile that
   * wore one crown throughout and still does keeps its lists unread.
   * Returns how many trees it read.
   */
  private setNearCounts(entry: Entry, near: NearObjects): number {
    const counts = this.nearCounts(entry.tile);
    if (!near.split) {
      near.meshes.forEach((mesh, k) => {
        if (mesh === undefined) return;
        (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount =
          counts[k] ?? 0;
      });
      return 0;
    }
    const allOne = this.oneCrown(entry);
    const stands = near.sorted;
    if (
      allOne !== undefined &&
      stands?.crown === allOne &&
      stands.counts[0] === counts[0] &&
      stands.counts[1] === counts[1]
    ) {
      return 0;
    }
    near.sorted = { crown: allOne, counts };
    this.sortRun(entry, near, 0, counts[0]);
    this.sortRun(entry, near, 1, counts[1]);
    return counts[0] + counts[1];
  }

  /** Sorts the first `count` trees of run `k` (0 broadleaf, 1 needle). */
  private sortRun(
    entry: Entry,
    near: NearObjects,
    k: 0 | 1,
    count: number,
  ): void {
    const close = near.meshes[2 * k];
    const mid = near.meshes[2 * k + 1];
    if (close === undefined || mid === undefined) return;
    const closeTrees = treeAttribute(close);
    const midTrees = treeAttribute(mid);
    const { words, broadleafCount } = entry.tile;
    const first = k === 0 ? 0 : broadleafCount;
    const sorted = partitionForestRun(
      words.subarray(
        first * FOREST_TREE_WORDS,
        (first + count) * FOREST_TREE_WORDS,
      ),
      entry.placement,
      this.closeEye,
      this.detailM,
      closeTrees.array as Uint32Array,
      midTrees.array as Uint32Array,
    );
    upload(close, closeTrees, sorted.close);
    upload(mid, midTrees, sorted.mid);
  }

  /**
   * The close eye moved: a split tile sorts its lists again, and a tile that
   * crossed the close ring's pick or drop radius is rebuilt split or whole.
   * Returns how many trees it read.
   */
  private resortNear(entry: Entry, near: NearObjects): number {
    if (this.wantsSplit(entry, near) !== near.split) {
      this.remakeNear(entry, near);
      return entry.tile.words.length / FOREST_TREE_WORDS;
    }
    return near.split ? this.setNearCounts(entry, near) : 0;
  }

  /** Rebuilds a near tile's meshes, keeping its material (and program). */
  private remakeNear(entry: Entry, near: NearObjects): void {
    this.releaseNearMeshes(near);
    entry.near = this.makeNear(entry, near.material);
  }

  private dropNear(entry: Entry): void {
    this.waiting.delete(entry);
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

/** The distance from the eye to the farthest corner of the same box. */
function farthestBoxDistance(
  e: ForestTileExtent,
  placement: THREE.Vector4,
  eye: THREE.Vector3,
): number {
  const far = (a: number, b: number): number =>
    Math.max(Math.abs(a), Math.abs(b));
  return Math.hypot(
    far(
      e.minX * placement.w + placement.x - eye.x,
      e.maxX * placement.w + placement.x - eye.x,
    ),
    far(e.minGround + placement.y - eye.y, e.maxTop + placement.y - eye.y),
    far(-e.maxNorth + placement.z - eye.z, -e.minNorth + placement.z - eye.z),
  );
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

/** Trees in each ring, from `rings()`. */
function ringCounts(rings: ReadonlyMap<string, readonly ForestRing[]>): {
  nearTreesDrawn: number;
  standInsDrawn: number;
} {
  let nearTreesDrawn = 0;
  let standInsDrawn = 0;
  for (const list of rings.values()) {
    for (const r of list) {
      if (r === "near") nearTreesDrawn++;
      else if (r === "far") standInsDrawn++;
    }
  }
  return { nearTreesDrawn, standInsDrawn };
}

/** The drawn near meshes' vertex work and their close trees. */
function nearCost(
  drawn: readonly THREE.Mesh[],
  near: ReadonlySet<THREE.Mesh>,
): { nearVertices: number; nearCloseTrees: number } {
  let nearVertices = 0;
  let nearCloseTrees = 0;
  for (const mesh of drawn) {
    if (!near.has(mesh)) continue;
    const g = mesh.geometry as THREE.InstancedBufferGeometry;
    nearVertices += g.instanceCount * g.getAttribute("position").count;
    if (nearShapeOf(mesh) === "close") nearCloseTrees += g.instanceCount;
  }
  return { nearVertices, nearCloseTrees };
}

function treeAttribute(mesh: THREE.Mesh): THREE.InstancedBufferAttribute {
  return mesh.geometry.getAttribute(
    "forestTree",
  ) as THREE.InstancedBufferAttribute;
}

/**
 * Draws a sorted list and uploads the records that changed. A list that did
 * not change uploads nothing: WebGL2 reads an update range of length 0 as
 * "to the end", so three would send the whole buffer. A range still waiting
 * (the tile was out of view since the sort that asked for it) is joined, not
 * replaced: the GPU has not seen those records.
 */
function upload(
  mesh: THREE.Mesh,
  trees: THREE.InstancedBufferAttribute,
  list: ForestSortedList,
): void {
  (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = list.count;
  if (list.to === 0) return;
  let from = list.from * FOREST_TREE_WORDS;
  let to = list.to * FOREST_TREE_WORDS;
  for (const waiting of trees.updateRanges) {
    from = Math.min(from, waiting.start);
    to = Math.max(to, waiting.start + waiting.count);
  }
  trees.clearUpdateRanges();
  trees.addUpdateRange(from, to - from);
  trees.needsUpdate = true;
}

/** A near mesh's crown shape. */
function nearShapeOf(mesh: THREE.Mesh): ForestCrownShape | undefined {
  return (mesh.userData["forest"] as { shape?: ForestCrownShape } | undefined)
    ?.shape;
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
    const where = "forest near crowns: the vertex shader";
    let v = insertAfterAnchor(
      shader.vertexShader,
      "#include <common>",
      `\n${FOREST_TREE_GLSL}\nuniform vec4 forestTile;`,
      where,
    );
    v = insertAfterAnchor(
      v,
      "#include <color_vertex>",
      `\nForestTree forestT = forestDecode(forestTree, forestTile);
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
vColor.rgb *= forestToneOf(forestT);
#endif`,
      where,
    );
    v = insertAfterAnchor(
      v,
      "#include <beginnormal_vertex>",
      `\nobjectNormal = forestYaw(forestT, normalize(vec3(objectNormal.x / forestT.width, objectNormal.y / forestCrownHeight(forestT), objectNormal.z / forestT.width)));
objectNormal.x *= forestTile.w;`,
      where,
    );
    v = insertAfterAnchor(
      v,
      "#include <begin_vertex>",
      `\ntransformed = forestYaw(forestT, vec3(transformed.x * forestT.width, forestCrownLift(forestT) + transformed.y * forestCrownHeight(forestT), transformed.z * forestT.width));
transformed.x /= forestTile.w;
transformed += forestT.local;`,
      where,
    );
    v = insertAfterAnchor(
      v,
      "#include <project_vertex>",
      "\nif (!forestNearDraws(forestT)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);",
      where,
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
#ifdef ATM_CLOUD_SHADOW
varying vec3 vViewPosition;
#endif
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
#ifdef ATM_CLOUD_SHADOW
  vViewPosition = -mvPosition.xyz;
#endif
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
#ifdef ATM_CLOUD_SHADOW
varying vec3 vViewPosition;
#endif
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
    IncidentLight light;
    getDirectionalLightInfo( directionalLights[ i ], light );
    float ndl = max( dot( n, light.direction ), 0.0 );
    irradiance += light.color * ndl * ( i == 0 ? farShadow : 1.0 );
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
 * shadow 1) when `farShadow`, fogged. `userData.atmosphereHaze` tells an
 * app's distance haze that this shader has the chunks it patches: the near
 * crowns, three's own Lambert, get it unasked, and without it here the far
 * trees would stay dark on ground that fades. `userData.cloudShadow` asks an
 * app's cloud shadows the same way: the lights come through three's
 * `getDirectionalLightInfo`, which they wrap.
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
  material.userData["atmosphereHaze"] = true;
  material.userData["cloudShadow"] = true;
  return material;
}
