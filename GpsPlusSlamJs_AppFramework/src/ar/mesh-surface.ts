/**
 * The depth mesh supplies the centre cursor and raw screen taps.
 * One session owns the grid, mesher and optional depth-only occluder.
 *
 * @see mesh-surface.ts.md
 */

import {
  Matrix4,
  Raycaster,
  type Camera,
  type Intersection,
  type Object3D,
} from 'three';
import {
  DEFAULT_OCCUPANCY_CELL_SIZE_M,
  DEFAULT_OCCUPANCY_MIN_OBSERVATIONS,
  OccupancyGrid,
} from './occupancy-grid.js';
import {
  DEFAULT_RECONSTRUCTION_DEPTH_GRID_SIZE,
  DEFAULT_RECONSTRUCTION_DEPTH_INTERVAL_MS,
  type DepthSamplerConfig,
} from './depth-sampler.js';
import {
  subscribeReplayOccupancy,
  type DepthSampleStore,
} from '../state/replay-occupancy-subscriber.js';
import { raycastPointer, type Ndc } from '../visualization/pointer-picking.js';
import {
  createOccluderSink,
  type OccluderSinkHandle,
} from '../visualization/occluder-sink.js';
import { createOccluderMeshWorker } from '../visualization/occluder-mesh-worker-client.js';
import type { SurfacePoint } from './hit-test-reticle-driver.js';
import {
  createFrameTimes,
  type FrameTimesSummary,
} from '../utils/frame-times.js';
import { createLogger } from '../utils/logger.js';
import { neighbourhoodNormal } from './mesh-neighbourhood-normal.js';
import { createSurfaceSmoother } from './surface-smoothing.js';

const log = createLogger('MeshSurface');

/** Depth at the reconstruction density (the framework's, as the
 *  RecorderApp and the physics demo use it): 16 x 16 at 1 Hz, the
 *  troubleshooting recording's, is too sparse for a mesh. */
export const MESH_DEPTH: Partial<DepthSamplerConfig> = {
  intervalMs: DEFAULT_RECONSTRUCTION_DEPTH_INTERVAL_MS,
  gridSize: DEFAULT_RECONSTRUCTION_DEPTH_GRID_SIZE,
  rgb: false,
};

/** Mesh only around the camera - a cursor needs the surfaces near the
 *  screen centre, and a brute-force raycast runs every frame against
 *  whatever is meshed (12 m outdoors can mean tens of thousands
 *  of triangles). Farther away, the hit-test drives the ring. */
const MESH_RADIUS_M = 6;
/** Re-mesh at most once a second: depth arrives at 5 Hz, a cursor surface
 *  does not need its mesh rebuilt as often. */
const REFRESH_INTERVAL_MS = 1000;
/** How many frame gaps the readout keeps (about two seconds at 60 Hz). */
const FRAME_GAPS_KEPT = 120;

/** The screen centre, as normalised device coordinates. */
const SCREEN_CENTRE = { x: 0, y: 0 };

/** A tap from plain JavaScript may be null or not an object at all. */
function validTap(ndc: Ndc): boolean {
  if (ndc === null || typeof ndc !== 'object') return false;
  const { x, y } = ndc;
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    Math.abs(x) <= 1 &&
    Math.abs(y) <= 1
  );
}

/** The world point and the world normal of a raycast hit, or null. */
export function surfacePointFromHit(
  hit: Intersection | null
): SurfacePoint | null {
  if (hit === null || hit.face === null || hit.face === undefined) return null;
  const normal = hit.face.normal
    .clone()
    .transformDirection(hit.object.matrixWorld);
  return { position: hit.point.clone(), normal };
}

export interface MeshSurfaceStats {
  /** Frame gaps measured between centre picks (one pick per frame). */
  frame: FrameTimesSummary | null;
  /** Triangles in the current mesh. */
  triangles: number;
}

export interface MeshSurface {
  /** Smoothed centre or raw tap in NDC. Null for a miss or invalid coordinates. */
  pick(ndc?: Ndc): SurfacePoint | null;
  stats(): MeshSurfaceStats;
  /** Start again from nothing: the grid and the mesh are cleared (a
   *  tracking origin reset left their cells in a frame that no longer
   *  exists), and the ring's smoothing forgets where it
   *  was; the next samples build it anew. */
  reset(): void;
  /** Stop feeding, free the mesh and the worker (idempotent). */
  dispose(): void;
}

/** The framework's occluder, set up as the cursor's surface: smooth (the
 *  vertices on the measured points - corner-fit kept the cube's thickness
 *  and sat half a cell above the surface). Hidden unless occlusion is requested. */
function createCursorSink(
  parent: Object3D,
  createWorker: (() => Worker) | undefined,
  occlude: boolean
): OccluderSinkHandle {
  return createOccluderSink(
    parent,
    {
      meshMode: 'smooth',
      debugStyle: 'off',
      radiusM: MESH_RADIUS_M,
      minConfidence: DEFAULT_OCCUPANCY_MIN_OBSERVATIONS,
      occlude,
    },
    {
      createWorker: () =>
        createOccluderMeshWorker(
          createWorker ??
            (() => {
              throw new Error('no mesh worker: meshing on the main thread');
            })
        ),
    }
  );
}

export function createMeshSurface(deps: {
  /** The world group the mesh hangs under (it rides the alignment). */
  parent: Object3D;
  /** The store whose `recording.latestDepthSample` is folded in. */
  store: DepthSampleStore;
  getCamera: () => Camera | null;
  /** The app's mesh worker (`new Worker(new URL(...))`); absent: the
   *  mesher runs on the main thread (the driver's fallback). */
  createWorker?: () => Worker;
  /** Write depth with the pick mesh. Hidden by default. */
  occlude?: boolean;
  /** Injectable for tests. */
  createSink?: (parent: Object3D) => OccluderSinkHandle;
  subscribe?: typeof subscribeReplayOccupancy;
  now?: () => number;
}): MeshSurface {
  const now = deps.now ?? (() => performance.now());
  // The framework's defaults, with carving guarded at the same floor the
  // mesh needs. Unguarded carving leaves floating fragments for the
  // ring to snap to.
  const grid = new OccupancyGrid({
    cellSizeM: DEFAULT_OCCUPANCY_CELL_SIZE_M,
    carveConfidenceThreshold: DEFAULT_OCCUPANCY_MIN_OBSERVATIONS,
  });
  const handle =
    deps.createSink?.(deps.parent) ??
    createCursorSink(deps.parent, deps.createWorker, deps.occlude === true);
  const unsubscribe = (deps.subscribe ?? subscribeReplayOccupancy)({
    store: deps.store,
    grid,
    onRefresh: (pose) => {
      handle.sink.refresh(grid, pose);
    },
    refreshIntervalMs: REFRESH_INTERVAL_MS,
    onError: (err) => {
      log.warn('Mesh cursor: a depth sample could not be meshed', err);
    },
  });
  let disposed = false;
  let lastPickAt: number | null = null;
  /** When the smoother last took a point; null after a pick that gave
   *  none (a hole: the hit-test drew the ring, so the smoother forgot it). */
  let lastSmoothedAt: number | null = null;
  const smoother = createSurfaceSmoother();
  /** World to the parent's own frame, refreshed per pick (no allocation). */
  const toParent = new Matrix4();
  const frames = createFrameTimes(FRAME_GAPS_KEPT);
  // One raycaster for every frame's pick (no per-frame allocation).
  const raycaster = new Raycaster();

  function noteFrame(): number {
    const at = now();
    if (lastPickAt !== null) frames.push(at - lastPickAt);
    lastPickAt = at;
    return at;
  }

  /** The ring has no point this frame: the driver falls back to the RAW
   *  hit-test pose, so the smoother forgets the ring and the mesh re-enters
   *  on its own raw point - resuming from the stale one would jump the ring
   *  back for a frame. */
  function forget(): void {
    smoother.reset();
    lastSmoothedAt = null;
  }

  /**
   * The hit as the ring's point: the neighbourhood's normal, smoothed in
   * the PARENT's frame and handed back in world. The mesh,
   * the camera and the reticle all hang under the world group, which the
   * alignment eases every frame; smoothed in world, each such step would
   * be a lag and the ring would slide over a still surface. In the
   * parent's frame a still surface under a still phone is a still target.
   * Assumes the parent's world matrix is rigid (the alignment is); a
   * singular one turns the normal to zero, which the smoother takes as no
   * sample (the hit-test then drives the ring).
   */
  function smoothed(hit: Intersection | null, at: number): SurfacePoint | null {
    const raw = surfacePointFromHit(hit);
    if (hit === null || raw === null) return null;
    const normal = neighbourhoodNormal(hit) ?? raw.normal;
    const toWorld = deps.parent.matrixWorld;
    toParent.copy(toWorld).invert();
    const dtS =
      lastSmoothedAt === null
        ? Number.POSITIVE_INFINITY
        : (at - lastSmoothedAt) / 1000;
    const local = smoother.update(
      {
        position: raw.position.applyMatrix4(toParent),
        normal: normal.transformDirection(toParent),
      },
      dtS,
      hit.distance
    );
    if (local === null) return null;
    lastSmoothedAt = at;
    return {
      position: local.position.applyMatrix4(toWorld),
      normal: local.normal.transformDirection(toWorld),
    };
  }

  return {
    pick(ndc) {
      if (disposed) return null;
      if (ndc !== undefined && !validTap(ndc)) return null;
      const at = ndc === undefined ? noteFrame() : null;
      const camera = deps.getCamera();
      const hit =
        camera === null
          ? null
          : raycastPointer(
              camera,
              ndc ?? SCREEN_CENTRE,
              [handle.mesh()],
              raycaster
            );
      if (at === null) return surfacePointFromHit(hit);
      const point = smoothed(hit, at);
      if (point === null) forget();
      return point;
    },
    stats() {
      return {
        frame: frames.summary(),
        triangles: handle.triangleCount(),
      };
    },
    reset() {
      if (disposed) return;
      grid.clear();
      handle.sink.clear();
      forget();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      handle.dispose();
    },
  };
}
