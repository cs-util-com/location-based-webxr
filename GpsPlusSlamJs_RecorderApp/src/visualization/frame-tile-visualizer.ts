/**
 * Frame-tile visualizer — renders captured camera frames as textured
 * 3D planes anchored at their capture pose. Each entry surfaced by
 * `selectFrameTilesInWebXR` becomes one `THREE.Mesh` (one
 * `PlaneGeometry` for all tiles, per-tile `MeshBasicMaterial` with the
 * frame's image as its texture).
 *
 * Gives the operator a visible 3D breadcrumb of what the camera
 * already captured along the recording path so they can spot bad
 * tracking quality during live recording and audit coverage during
 * replay.
 *
 * Coordinate space: `selectFrameTilesInWebXR` converts the library's
 * NUE-stored `odometryPath.points` to **raw WebXR**. Those poses must
 * therefore ride the camera's `alignment × WEBXR_TO_NUE` chain, so the
 * visualizer parents every tile under an internal basis node that holds
 * the constant `WEBXR_TO_NUE` matrix (mirroring `webxr-session`'s
 * `basisChangeNode`), itself a child of the injected **AR-space node**
 * (`arWorldGroup`, which receives the alignment matrix). Parenting at
 * the scene root instead leaves tiles East/North axis-swapped and
 * detached from alignment (see the hit-test-reticle / occupancy-cube
 * entries in lessons-learned). `selectFrameTilesInWebXR` is the sole source.
 *
 * The AR-space node is injected explicitly (no `getArWorldGroup()` call)
 * so the class stays unit-testable and obeys the P3 rule used by
 * `syncGpsAnchoredMeshes`, `ref-point-visualizer`, and
 * `OccupancyCubesVisualizer`.
 *
 * Two ways to keep the picture memory under `maxTiles`, both enforced here:
 * `addTile` drops the oldest tile for good (live), `placeFrame` with
 * `nextToLoad` and `showTile` keeps the tiles nearest the newest frame and
 * brings a dropped one back (replay). See `frame-tile-visualizer.ts.md`.
 *
 * Texture decoding is **out of scope** for this class — callers
 * (`wireFrameTileSubscribers`, F3.4) own blob → `THREE.Texture`
 * decoding so the visualizer can be exercised in jsdom without
 * `createImageBitmap`.
 */

import * as THREE from 'three';
import type { ArImageCapture } from 'gps-plus-slam-app-framework/core';
// Deep subpath on purpose (same rationale as occupancy-cubes-visualizer):
// the /ar barrel eagerly evaluates heavy module-level deps; webxr-nue-basis
// depends only on three.
import { WEBXR_TO_NUE } from 'gps-plus-slam-app-framework/ar/webxr-nue-basis';

/**
 * Pose-carrying frame descriptor consumed by the visualizer. Matches
 * the shape produced by `selectFrameTilesInWebXR` (one
 * `ArImageCapture` per captured frame), which is the sole source.
 */
type FrameTile = ArImageCapture;

export interface FrameTileVisualizerOptions {
  /**
   * Length of the tile's **longer** edge in meters. The shared unit
   * `PlaneGeometry(1, 1)` is scaled **non-uniformly** to the frame's
   * `width`/`height` aspect ratio so the tile footprint matches the true
   * image shape (the longer edge equals this value, the shorter edge is
   * `sizeMeters × shorter/longer`). Frames without persisted dimensions
   * (legacy recordings) fall back to a square `sizeMeters × sizeMeters`
   * tile. Defaults to 0.1 m (10 cm) so floating captured-frame tiles do not
   * feel like the camera is zooming in. Plane-size only: this does NOT reduce
   * per-tile texture memory; the separate display-resolution divisor does.
   */
  readonly sizeMeters?: number;
  /**
   * Most tiles that hold a picture at once, which bounds draw calls and GPU
   * texture memory for arbitrarily long sessions: `addTile` over the cap
   * removes the OLDEST, `showTile` over the cap drops the picture of the
   * FARTHEST. `0`, omitted, or any non-finite/negative value = unlimited.
   * Live and replay both pass `frameTileDisplay.maxTiles`.
   */
  readonly maxTiles?: number;
  /**
   * Called once per added tile, right after it joined the scene with its
   * raw capture pose, with the frame's capture time (`undefined` for a
   * frame recorded without one). The AR-space correction hooks in here: a
   * tile drawn after a relocalization from a pose captured before it must
   * still receive that relocalization.
   */
  readonly onPlaced?: (
    tile: THREE.Object3D,
    capturedAt: number | undefined
  ) => void;
}

const DEFAULT_SIZE = 0.1;
const NAME_PREFIX = 'frame-tile';
/** Name of the internal `WEBXR_TO_NUE` basis node tiles hang off. */
const BASIS_NODE_NAME = 'frame-tile-basis';

interface Tile {
  readonly frame: FrameTile;
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
}

export class FrameTileVisualizer {
  private readonly arSpaceNode: THREE.Object3D;
  private readonly sizeMeters: number;
  /** Cap on tiles with a picture; `Infinity` = unlimited (see the option's docs). */
  private readonly maxTiles: number;
  private readonly onPlaced: FrameTileVisualizerOptions['onPlaced'];
  /** 1 m x 1 m base plane of every tile, scaled per tile. */
  private readonly geometry = new THREE.PlaneGeometry(1, 1);
  /** What a tile without a picture carries; such a tile is never drawn. */
  private readonly noPicture = new THREE.MeshBasicMaterial();
  /** Insertion-ordered (JS `Map` guarantee): `addTile` evicts the first. */
  private readonly tiles = new Map<string, Tile>();
  /** How many tiles hold a picture. */
  private shown = 0;
  /** The tile of the frame placed last: where the recording is now. */
  private current: Tile | null = null;
  /**
   * Static basis-change node carrying the constant `WEBXR_TO_NUE` matrix,
   * parented under the AR-space node. Tiles (raw WebXR poses) are added
   * here so each tile's world pose = `alignment × WEBXR_TO_NUE × pose`,
   * the same chain as the camera (mirrors `webxr-session`'s
   * `basisChangeNode`).
   */
  private readonly basisNode: THREE.Group;
  private disposed = false;

  /**
   * @param arSpaceNode - the node whose local space is AR-odometry NUE
   *   and which receives the alignment matrix (`arWorldGroup` live,
   *   `replaySceneState.arWorldGroup` in replay) — NOT the scene root.
   */
  constructor(
    arSpaceNode: THREE.Object3D,
    options: FrameTileVisualizerOptions = {}
  ) {
    this.arSpaceNode = arSpaceNode;
    this.sizeMeters = options.sizeMeters ?? DEFAULT_SIZE;
    this.onPlaced = options.onPlaced;
    // 0 / negative / non-finite ⇒ unlimited (defensive: a corrupt cap must
    // never evict everything or throw — it just degrades to legacy behaviour).
    const cap = options.maxTiles ?? 0;
    this.maxTiles =
      Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : Infinity;

    this.basisNode = new THREE.Group();
    this.basisNode.name = BASIS_NODE_NAME;
    // matrixAutoUpdate=false so three never overwrites the basis matrix
    // from position/quaternion/scale decomposition.
    this.basisNode.matrixAutoUpdate = false;
    this.basisNode.matrix.copy(WEBXR_TO_NUE);
    this.arSpaceNode.add(this.basisNode);
  }

  /**
   * Add a textured tile for `frame`. Keyed by `frame.imageFile`; a
   * second call with the same `imageFile` is a no-op (append-only
   * mirror of the slice — frames are never re-published). The pose is
   * applied as the tile's *local* transform under the basis node; the
   * basis node supplies the WebXR→NUE conversion. A `texture` that gets no
   * tile is disposed.
   */
  addTile(frame: FrameTile, texture: THREE.Texture): void {
    if (this.disposed || this.tiles.has(frame.imageFile)) {
      texture.dispose();
      return;
    }
    const tile = this.createTile(frame);
    this.setPicture(tile, texture);
    this.register(tile);
    // Evict oldest-first so draw calls / GPU textures stay bounded while the
    // recent path keeps its breadcrumb.
    while (this.shown > this.maxTiles) {
      const oldest = this.tiles.values().next().value;
      if (!oldest) break; // unreachable: shown > cap ≥ 1 implies an entry
      this.dropPicture(oldest);
      this.basisNode.remove(oldest.mesh);
      this.tiles.delete(oldest.frame.imageFile);
    }
  }

  /**
   * Place `frame` without its picture and make it the current position. The
   * tile is in the scene but not drawn, and holds nothing on the graphics
   * card; content corrections move it like any other, so its picture later
   * appears where it belongs. A frame placed before only becomes the current
   * position again (a replay played from the start).
   */
  placeFrame(frame: FrameTile): void {
    if (this.disposed) return;
    const known = this.tiles.get(frame.imageFile);
    this.current = known ?? this.createTile(frame);
    if (!known) this.register(this.current);
  }

  /**
   * The next frame that needs its picture: the nearest one to the current
   * position among the `maxTiles` nearest, `skip` left out; null when all of
   * them have theirs.
   */
  nextToLoad(skip: ReadonlySet<string>): FrameTile | null {
    const usable = this.nearestFirst().filter(
      (tile) => !skip.has(tile.frame.imageFile)
    );
    const next = usable
      .slice(0, this.maxTiles)
      .find((tile) => !this.hasPicture(tile));
    return next?.frame ?? null;
  }

  /**
   * Give a placed frame its picture. Over the cap, the tile farthest from
   * the current position loses its own. A `texture` that has no tile to go
   * to is disposed.
   */
  showTile(imageFile: string, texture: THREE.Texture): void {
    const tile = this.tiles.get(imageFile);
    if (!tile || this.hasPicture(tile)) {
      texture.dispose();
      return;
    }
    this.setPicture(tile, texture);
    if (this.shown <= this.maxTiles) return;
    const farthest = this.nearestFirst()
      .reverse()
      .find((t) => this.hasPicture(t));
    if (farthest) this.dropPicture(farthest);
  }

  /**
   * Remove every tile and dispose its per-tile texture + material,
   * keeping the basis node so the visualizer can be reused after a
   * new recording (the wirer calls `clear()` then keeps adding tiles).
   */
  clear(): void {
    for (const tile of this.tiles.values()) {
      this.dropPicture(tile);
      this.basisNode.remove(tile.mesh);
    }
    this.tiles.clear();
    this.current = null;
  }

  /**
   * End-of-life teardown: clear all tiles, free the plane and detach the
   * basis node from the AR-space node so re-entering AR doesn't leak an empty group each
   * cycle. Mirrors `OccupancyCubesVisualizer.dispose()`.
   */
  dispose(): void {
    if (this.disposed) return;
    this.clear();
    this.geometry.dispose();
    this.noPicture.dispose();
    this.arSpaceNode.remove(this.basisNode);
    this.disposed = true;
  }

  /** How many tiles hold a picture (and so a texture). */
  getCount(): number {
    return this.shown;
  }

  /** A tile at the frame's pose, without a picture and not in the scene. */
  private createTile(frame: FrameTile): Tile {
    const mesh = new THREE.Mesh(this.geometry, this.noPicture);
    mesh.visible = false;
    mesh.name = `${NAME_PREFIX}-${frame.imageFile}`;
    mesh.position.fromArray(frame.position);
    mesh.quaternion.fromArray(frame.rotation);
    this.scaleToFrame(mesh, frame.width, frame.height);
    return { frame, mesh };
  }

  /** Put the tile in the scene and report it (once, with its raw pose). */
  private register(tile: Tile): void {
    this.basisNode.add(tile.mesh);
    this.tiles.set(tile.frame.imageFile, tile);
    this.onPlaced?.(tile.mesh, tile.frame.capturedAt);
  }

  private hasPicture(tile: Tile): boolean {
    return tile.mesh.material !== this.noPicture;
  }

  private setPicture({ frame, mesh }: Tile, texture: THREE.Texture): void {
    mesh.material = new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.DoubleSide,
      transparent: false,
      depthWrite: true,
      depthTest: true,
    });
    // Dimension precedence: persisted frame.width/height -> decoded
    // texture.image dimensions -> square. The bitmap fallback closes the
    // legacy-recording gap (records predating the persisted fields) without a
    // schema change; persisted dims stay authoritative where present.
    this.scaleToFrame(
      mesh,
      frame.width ?? bitmapDim(texture, 'width'),
      frame.height ?? bitmapDim(texture, 'height')
    );
    mesh.visible = true;
    this.shown++;
  }

  /** Free the tile's texture and material; it stays placed, undrawn. */
  private dropPicture(tile: Tile): void {
    if (!this.hasPicture(tile)) return;
    const { mesh } = tile;
    mesh.material.map?.dispose();
    mesh.material.dispose();
    mesh.material = this.noPicture;
    mesh.visible = false;
    this.shown--;
  }

  /**
   * Non-uniform scale to the frame's aspect ratio so a non-square JPEG is
   * not stretched onto a square plane. The longer edge is sizeMeters.
   */
  private scaleToFrame(
    mesh: THREE.Mesh,
    width: number | undefined,
    height: number | undefined
  ): void {
    const { x, y } = tileScaleXY(this.sizeMeters, width, height);
    mesh.scale.set(x, y, this.sizeMeters);
  }

  /**
   * Every tile, nearest to the current position first, the newer first
   * where the distance is equal (a recording that stood still). Measured
   * between the tiles as they stand now, corrections included.
   */
  private nearestFirst(): Tile[] {
    const { current } = this;
    if (!current) return [];
    return [...this.tiles.values()]
      .reverse()
      .map((tile) => ({
        tile,
        distance: tile.mesh.position.distanceToSquared(current.mesh.position),
      }))
      .sort((a, b) => a.distance - b.distance)
      .map(({ tile }) => tile);
  }
}

/**
 * Per-tile X/Y scale for the shared unit plane so the tile reproduces the
 * source image's aspect ratio. The longer edge is `sizeMeters`; the shorter
 * edge is scaled down by the aspect ratio. Falls back to a square
 * (`sizeMeters × sizeMeters`) when dimensions are missing or non-positive
 * (legacy recordings / degenerate input) so a tile can never collapse or
 * distort. Z is handled by the caller (the plane lies in XY; Z scale is
 * cosmetic).
 */
function tileScaleXY(
  sizeMeters: number,
  width: number | undefined,
  height: number | undefined
): { x: number; y: number } {
  if (!width || !height || width <= 0 || height <= 0) {
    return { x: sizeMeters, y: sizeMeters };
  }
  const aspect = width / height;
  return aspect >= 1
    ? { x: sizeMeters, y: sizeMeters / aspect } // landscape: width is the long edge
    : { x: sizeMeters * aspect, y: sizeMeters }; // portrait: height is the long edge
}

/**
 * Read a positive, finite pixel dimension from a decoded texture's `.image`
 * (DA-1 legacy fallback). In production the texture wraps an `ImageBitmap`
 * whose `.width`/`.height` are the authoritative rendered pixel dimensions —
 * the data Finding A falls back to for legacy recordings that predate the
 * persisted `width`/`height` fields. The `.image` shape is **not** guaranteed
 * (`ImageBitmap` | `HTMLImageElement` | `HTMLCanvasElement` | a bare jsdom
 * stub | `null`), so read defensively: never assume `instanceof ImageBitmap`,
 * and return `undefined` when the axis is absent, non-finite, or non-positive
 * so the caller falls through to the square (`tileScaleXY`'s last resort).
 */
function bitmapDim(
  texture: THREE.Texture,
  axis: 'width' | 'height'
): number | undefined {
  const image = texture.image as
    { width?: unknown; height?: unknown } | null | undefined;
  if (!image) return undefined;
  const value = image[axis];
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}
