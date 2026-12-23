/**
 * The environment mesh an app reconstructs from depth: the occupancy grid,
 * the mesh built from it and the depth feed, as one unit with one lifetime.
 *
 * The feed is a callback, not a set of options: the apps differ in which
 * subscriber they use, how often it re-meshes and what else it drives, while
 * what goes wrong in a hand-built copy is everything around it - the two
 * confidence floors, the release after a failed start, the teardown order.
 *
 * @see environment-mesh.ts.md
 */

import type { Object3D } from 'three';

import {
  createOccluderSink,
  type OccluderMeshWorker,
  type OccluderSink,
  type OccluderSinkHandle,
  type OccluderSinkOptions,
} from '../visualization/occluder-sink.js';
import {
  latestUsablePose,
  type ViewerPose,
} from '../visualization/viewer-pose.js';
import type {
  OccluderDebugStyle,
  OcclusionMesh,
} from '../visualization/occlusion-mesh.js';
import {
  DEFAULT_OCCUPANCY_CELL_SIZE_M,
  DEFAULT_OCCUPANCY_MIN_OBSERVATIONS,
  OccupancyGrid,
} from './occupancy-grid.js';
import type { MeshMode } from './occupancy-mesher.js';

/** How the mesh is built and drawn; its confidence floor is the grid's. */
export type EnvironmentMeshLook = Omit<OccluderSinkOptions, 'minConfidence'>;

/**
 * What `feed` returns: call it to stop. `reset`, when the feed has one, drops
 * what it remembers of the frame so far (a pose, a refresh that waits).
 */
export type EnvironmentFeed = (() => void) & { readonly reset?: () => void };

export interface EnvironmentMeshOptions {
  /** The world group the mesh hangs under (it rides the alignment). */
  readonly parent: Object3D;
  /** Voxel edge in metres. Default `DEFAULT_OCCUPANCY_CELL_SIZE_M`. */
  readonly cellSizeM?: number | undefined;
  /**
   * How often a cell must be seen to be meshed, and from when a single deeper
   * reading can no longer erase it: one number, so that what is drawn does not
   * flicker away. Default `DEFAULT_OCCUPANCY_MIN_OBSERVATIONS`.
   */
  readonly minConfidence?: number | undefined;
  /** The mesh, or null for a grid that is fed without one. */
  readonly mesh: EnvironmentMeshLook | null;
  /** The app's mesh worker; absent, the mesh is built on the main thread. */
  readonly createWorker?: (() => OccluderMeshWorker) | undefined;
  /**
   * Start feeding `grid` and refreshing `sink`; returns what stops it. Called
   * once, after the mesh exists, so it may refresh at once.
   */
  readonly feed: (grid: OccupancyGrid, sink: OccluderSink) => EnvironmentFeed;
  /** Injectable for tests. */
  readonly createSink?: typeof createOccluderSink | undefined;
}

/** The part that exists with or without a mesh. */
export interface EnvironmentGrid {
  readonly grid: OccupancyGrid;
  /** Start again from nothing: empties the grid and the mesh, resets the feed. */
  readonly clear: () => void;
  /** Stop the feed, then release the mesh and its worker (idempotent). */
  readonly dispose: () => void;
}

export interface EnvironmentMesh extends EnvironmentGrid {
  /** The current mesh, for a raycast. `rebuild` replaces it: do not keep it. */
  readonly mesh: () => Object3D;
  /** The current mesh's owner (triangles, shadow receiver). Do not keep it. */
  readonly occlusionMesh: () => OcclusionMesh;
  readonly triangleCount: () => number;
  /**
   * Replace the mesh, in `meshMode` or the current mode, and fill it from the
   * grid: before this returns without a worker, when the worker answers with
   * one (the new mesh is empty until then). The mode is fixed when a mesh is
   * built, so this is how it changes. No-op once disposed.
   */
  readonly rebuild: (meshMode?: MeshMode) => void;
  /** Change the visible debug skin; it survives a `rebuild`. */
  readonly setDebugStyle: (style: OccluderDebugStyle) => void;
  /** Mesh the grid now, in the window of the last usable camera position. */
  readonly remesh: () => void;
}

export function createEnvironmentMesh(
  options: EnvironmentMeshOptions & { readonly mesh: EnvironmentMeshLook }
): EnvironmentMesh;
export function createEnvironmentMesh(
  options: EnvironmentMeshOptions
): EnvironmentGrid;
export function createEnvironmentMesh(
  options: EnvironmentMeshOptions
): EnvironmentGrid | EnvironmentMesh {
  const minConfidence =
    options.minConfidence ?? DEFAULT_OCCUPANCY_MIN_OBSERVATIONS;
  const grid = new OccupancyGrid({
    cellSizeM: options.cellSizeM ?? DEFAULT_OCCUPANCY_CELL_SIZE_M,
    carveConfidenceThreshold: minConfidence,
  });
  if (options.mesh === null) {
    const stop = options.feed(grid, NO_MESH);
    return {
      grid,
      clear() {
        stop.reset?.();
        grid.clear();
      },
      dispose: once(stop),
    };
  }

  let look = options.mesh;
  const build = (): OccluderSinkHandle =>
    (options.createSink ?? createOccluderSink)(
      options.parent,
      { ...look, minConfidence },
      { createWorker: options.createWorker }
    );
  let current = build();
  let disposed = false;
  /**
   * The last pose with a usable position: the window of a refresh without one,
   * and of a later `remesh`. Meshing the whole grid instead would occlude far
   * behind the radius for as long as tracking is broken.
   */
  let lastPose: ViewerPose | undefined;
  // Forwards to the current mesh, so a feed keeps one sink across rebuilds.
  const sink: OccluderSink = {
    refresh(source, pose) {
      lastPose = latestUsablePose(lastPose, pose);
      current.sink.refresh(source, lastPose);
    },
    clear() {
      lastPose = undefined;
      current.sink.clear();
    },
  };
  let stop: EnvironmentFeed;
  try {
    stop = options.feed(grid, sink);
  } catch (err) {
    // The caller gets no handle to release the mesh and the worker with.
    current.dispose();
    throw err;
  }
  const remesh = (): void => current.sink.refresh(grid, lastPose);

  return {
    grid,
    mesh: () => current.mesh(),
    occlusionMesh: () => current.occlusionMesh(),
    triangleCount: () => current.triangleCount(),
    rebuild(meshMode = look.meshMode) {
      if (disposed) return;
      look = { ...look, meshMode };
      current.dispose();
      current = build();
      remesh();
    },
    setDebugStyle(debugStyle) {
      look = { ...look, debugStyle };
      const mesh = current.occlusionMesh();
      mesh.setDebugStyle(debugStyle);
      // A new skin is added visible, also over a hidden mesh.
      if (look.occlude === false) mesh.setVisible(false);
    },
    remesh,
    clear() {
      // First, so that no refresh with a pose from before follows.
      stop.reset?.();
      grid.clear();
      sink.clear();
    },
    dispose: once(() => {
      disposed = true;
      try {
        stop();
      } finally {
        current.dispose();
      }
    }),
  };
}

/** What a feed refreshes when there is no mesh. */
const NO_MESH: OccluderSink = {
  refresh: () => undefined,
  clear: () => undefined,
};

function once(run: () => void): () => void {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    run();
  };
}
