/**
 * Occupancy view — the demo's single reconstructed mesh, used for BOTH the visual
 * occlusion AND the physics collider (user feedback: same framework building
 * block): the framework's `createEnvironmentMesh`, fed by the store's
 * `recordDepthSample` stream (via `subscribeReplayOccupancy`).
 *
 * Matches the RecorderApp's mesh UI:
 * - **mesh mode** (`MeshMode`) — Surface nets (default) / Cubes blocky / Corner-fit —
 *   is fixed when a mesh is built, so `setMeshMode` recreates the occluder and
 *   re-meshes from the (persisted) grid.
 * - **debug style** (`OccluderDebugStyle`) — the visible skin — is live via
 *   `setDebugStyle`; default `depth-shaded-wireframe` (the combined shader). The
 *   depth-only occluder always writes depth, so occlusion is on in every style.
 *
 * `getTriangles()` reads the CURRENT occluder (a stable indirection across
 * `setMeshMode` recreation), so the physics runtime always builds its trimesh
 * collider from the live geometry.
 */

import type { Mesh, Object3D } from "three";
import { createEnvironmentMesh } from "gps-plus-slam-app-framework/ar/environment-mesh";
import type {
  OccluderDebugStyle,
  OcclusionMesh,
  OcclusionMeshTriangles,
} from "gps-plus-slam-app-framework/visualization/occlusion-mesh";
import type { MeshMode } from "gps-plus-slam-app-framework/ar/occupancy-mesher";
import {
  subscribeReplayOccupancy,
  type DepthSampleStore,
} from "gps-plus-slam-app-framework/state/replay-occupancy-subscriber";

export interface OccupancyViewOptions {
  /** Voxel edge (m). Default `DEFAULT_OCCUPANCY_CELL_SIZE_M` (0.16 — framework reconstruction tuning). */
  readonly cellSizeM?: number;
  /** Noise floor (min observations). Default `DEFAULT_OCCUPANCY_MIN_OBSERVATIONS` (2 — framework default; the decay carve guard keeps phantom colliders low at this floor). */
  readonly minObservations?: number;
  /** Mesher mode. Default `'smooth'` (Surface nets — the RecorderApp default). */
  readonly meshMode?: MeshMode;
  /** Visible debug skin. Default `'depth-shaded-wireframe'` (combined shader). */
  readonly debugStyle?: OccluderDebugStyle;
  /** The clock that stamps depth samples (ms). Default `performance.now`. */
  readonly now?: () => number;
}

/** The depth stream as the grid saw it, for the status line. */
interface DepthStats {
  /** Depth samples folded into the grid so far. */
  readonly samples: number;
  /** When the last one arrived (the view's clock), or null before the first. */
  readonly lastSampleAtMs: number | null;
}

export interface OccupancyView {
  /** The current occluder `THREE.Mesh`. */
  getMesh(): Mesh;
  /** Its triangles for the physics collider, or null while it is empty. */
  getTriangles(): OcclusionMeshTriangles | null;
  /** The current occluder itself (the AR shadows give it their receiver). */
  getOcclusionMesh(): OcclusionMesh;
  /** Recreate the occluder with a new mesher mode and re-mesh from the grid. */
  setMeshMode(mode: MeshMode): void;
  /**
   * Recreate the occluder in the CURRENT mode, exactly as a mode change
   * does (a new occluder, so the shadows give it a new receiver), and
   * re-mesh it from the grid: the first-visit rebuild (r753 report).
   */
  rebuild(): void;
  /** Change the visible debug skin (live). */
  setDebugStyle(style: OccluderDebugStyle): void;
  /**
   * Re-mesh the current occluder from the grid now, as every depth refresh
   * does. The paused replay has no depth stream, so the shadow probe calls
   * this to reach the state a phone reaches on its next refresh.
   */
  remesh(): void;
  /** The depth samples folded in so far (status-line diagnostics). */
  depthStats(): DepthStats;
  dispose(): void;
}

export function createOccupancyView(
  arWorldGroup: Object3D,
  store: DepthSampleStore,
  options: OccupancyViewOptions = {},
): OccupancyView {
  let meshMode: MeshMode = options.meshMode ?? "smooth";
  // Counts what reaches the grid: the status line's depth diagnostics.
  const now = options.now ?? (() => performance.now());
  let samples = 0;
  let lastSampleAtMs: number | null = null;

  const environment = createEnvironmentMesh({
    parent: arWorldGroup,
    cellSizeM: options.cellSizeM,
    minConfidence: options.minObservations,
    mesh: {
      meshMode,
      debugStyle: options.debugStyle ?? "depth-shaded-wireframe",
      // No window: a ball keeps resting where the camera no longer is.
      radiusM: 0,
    },
    feed: (grid, sink) =>
      subscribeReplayOccupancy({
        store,
        grid: {
          addSample(sample) {
            samples += 1;
            lastSampleAtMs = now();
            return grid.addSample(sample);
          },
          clear: () => grid.clear(),
        },
        onRefresh: (pose) => sink.refresh(grid, pose),
      }),
  });

  return {
    getMesh: () => environment.occlusionMesh().getMesh(),
    getOcclusionMesh: () => environment.occlusionMesh(),
    getTriangles: () => environment.occlusionMesh().getTriangles(),
    setMeshMode(mode: MeshMode): void {
      if (mode === meshMode) return;
      meshMode = mode;
      environment.rebuild(mode);
    },
    rebuild: () => environment.rebuild(),
    setDebugStyle: (style) => environment.setDebugStyle(style),
    remesh: () => environment.remesh(),
    depthStats: () => ({ samples, lastSampleAtMs }),
    dispose: () => environment.dispose(),
  };
}
