/**
 * The occupancy stack - grid + optional debug cubes + optional persistent
 * occluder + the store wiring that feeds them - built ONCE for the live AR
 * scene (`ar/wire-ar-scene.ts`) and for the replay scene
 * (`replay/replay-mode.ts`).
 *
 * The two sites differ in exactly two inputs, and those are parameters here:
 * whether the debug cubes render (live: the `occupancyCubes` toggle; replay:
 * always, so a recording can be inspected), and the log context. Everything else -
 * the noise floor of the grid, the cubes and the occluder, the occluder's
 * settings, the refresh throttle and the camera-move epsilon - is one expression, so it cannot drift.
 *
 * Two things deliberately stay at the call sites: WHERE the options come
 * from (live snapshots them at Enter-AR; replay re-reads them per replay so
 * an old recording re-quantizes at the current setting), and publishing the
 * grid to non-visualizer consumers via `occupancy-grid-provider` (only the
 * LIVE grid feeds the COLMAP export, and the provider is a module-level
 * singleton the replay must not clobber).
 *
 * See `occupancy-stack.ts.md`.
 */

import type * as THREE from 'three';
import {
  createEnvironmentMesh,
  type EnvironmentGrid,
  type EnvironmentMesh,
} from 'gps-plus-slam-app-framework/ar/environment-mesh';
import type { OccupancyGrid } from 'gps-plus-slam-app-framework/ar/occupancy-grid';
import { ViewCoverage } from 'gps-plus-slam-app-framework/ar/view-coverage';
import { OccupancyCubesVisualizer } from 'gps-plus-slam-app-framework/visualization/occupancy-cubes-visualizer';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type { RecorderStore } from '../state/recorder-store';
import type { RecordingOptions } from '../state/recording-options';
import { createOccluderMeshWorker } from './occluder-mesh-worker-client';
import {
  wireViewCoverage,
  type ViewCoverageDeps,
  type ViewCoverageHandle,
} from './wire-view-coverage';
import { wireOccupancyGridSubscribers } from './wire-occupancy-grid-subscribers';

const log = createLogger('Recorder');

/**
 * Chunk edge in cells: with any camera-relative window active, a settled grid
 * must still re-render when the camera moves this far (2.4 m at the 0.15 m
 * default). See the wirer's revision-guard docs (Step 2 correctness detail).
 */
const CAMERA_MOVE_EPSILON_CELLS = 16;

/**
 * The least time between two new meshes of the coverage lines. Each one costs
 * the main thread a pause, and once a second is often enough to see the
 * surface grow. Depth goes into the grid at its own rate all the same, and
 * the levels change with every photo.
 */
const COVERAGE_MESH_INTERVAL_MS = 1000;

export interface OccupancyStackDeps {
  /** The alignment-riding parent (NOT the scene root): cells are raw WebXR. */
  readonly arWorldGroup: THREE.Group;
  readonly store: RecorderStore;
  /** The occupancy options group, as the call site sourced it. */
  readonly occupancy: RecordingOptions['occupancy'];
  /** `depth.intervalMs` - the refresh throttle follows the sample cadence, but
   *  the coverage lines are meshed at most once a second. */
  readonly depthIntervalMs: number;
  /**
   * Render the debug cubes? The grid is always built and fed either way,
   * because non-visualizer consumers read it; OFF wires a no-op sink so no
   * InstancedMesh is allocated.
   */
  readonly showCubes: boolean;
  /**
   * Draw the occluder's surface as lines that turn green once enough photos
   * saw a spot from several sides, whatever `occluderDebugStyle` says (default off). The
   * options stay as they are, because a recording carries them. Without the
   * persistent occluder there is no surface and nothing is counted.
   */
  readonly viewCoverage?: boolean | undefined;
  /** Appended to the grid-update error log, e.g. `'during replay'`. */
  readonly logContext?: string;
}

export interface OccupancyStackHandle {
  /** The live grid, for the call site to publish or export. */
  readonly grid: OccupancyGrid;
  /** Tell the lines of a photo; null unless `viewCoverage` draws them. */
  readonly onCapture: ViewCoverageHandle['onCapture'] | null;
  /** Stops the feed, then releases the visualizer and the occluder it fed. */
  dispose(): void;
}

/**
 * Draw order of the cubes: before every other see-through overlay (0 or
 * later), or cubes behind a compass cube or a GPS marker are painted over it.
 * After a replay's accuracy ellipsoids (-1).
 */
const CUBES_RENDER_ORDER = -0.5;

/** A visualizer-shaped sink that renders nothing (cubes toggle OFF). */
const NO_CUBES = { refresh: (): void => {}, clear: (): void => {} };

export function wireOccupancyStack({
  arWorldGroup,
  store,
  occupancy,
  depthIntervalMs,
  showCubes,
  viewCoverage,
  logContext,
}: OccupancyStackDeps): OccupancyStackHandle {
  // Noise filter: only render voxels seen >= minConfidence times.
  const cubes = showCubes
    ? new OccupancyCubesVisualizer(arWorldGroup, {
        minObservations: occupancy.minConfidence,
        renderOrder: CUBES_RENDER_ORDER,
      })
    : null;

  const anyWindowedConsumer =
    showCubes ||
    (occupancy.persistentOcclusion && occupancy.occluderRadiusM > 0);
  const suffix = logContext ? ` ${logContext}` : '';
  // Both call sites treat a throw from here as best-effort (log and go on)
  // and never receive the handle, so the cubes already attached to
  // `arWorldGroup` must be released HERE or they leak per attempt; the
  // framework does the same for the occluder's mesh and Web Worker.
  // Same guard as `wireFrameTileStack`.
  const coverage =
    viewCoverage && occupancy.persistentOcclusion ? new ViewCoverage() : null;
  try {
    const environment = createEnvironmentMesh({
      parent: arWorldGroup,
      cellSizeM: occupancy.cellSizeM,
      // The SAME noise floor the cubes use (clamped 1-10): any voxel solid
      // enough to be shown can no longer be erased by one deeper reading.
      minConfidence: occupancy.minConfidence,
      // Persistent depth-only occluder (ON by default): re-meshes the grid on
      // the same throttle as the cubes and writes depth (no colour) under
      // arWorldGroup so real geometry hides virtual content placed behind it.
      mesh: occupancy.persistentOcclusion
        ? {
            meshMode: occupancy.occluderMeshMode,
            radiusM: occupancy.occluderRadiusM,
            ...occluderSkin(occupancy, coverage),
          }
        : null,
      createWorker: () => createOccluderMeshWorker(),
      feed: (grid, sink) => {
        const unsubscribe = wireOccupancyGridSubscribers({
          store,
          grid,
          visualizer: cubes ?? NO_CUBES,
          occluder: occupancy.persistentOcclusion ? sink : undefined,
          refreshOnCameraMoveM: anyWindowedConsumer
            ? CAMERA_MOVE_EPSILON_CELLS * occupancy.cellSizeM
            : undefined,
          // Tie the cube-refresh throttle to the depth-sample cadence so a
          // faster `depth.intervalMs` is not capped at a hardcoded 1 Hz.
          refreshIntervalMs: coverage
            ? Math.max(depthIntervalMs, COVERAGE_MESH_INTERVAL_MS)
            : depthIntervalMs,
          onError: (err) => {
            log.warn(`Occupancy grid update failed${suffix}`, err);
          },
          // Cells-over-time telemetry: one line per ~30 s so a log export
          // correlates grid growth with the stats overlay's fps trend.
          onGridSize: (cells) => {
            log.info(`[OccupancyGrid] ${cells} cells`);
          },
        });
        // The cubes end with the feed that refreshes them.
        return () => {
          unsubscribe();
          cubes?.dispose();
        };
      },
    });
    return withCoverageLines(environment, coverage, {
      store,
      minConfidence: occupancy.minConfidence,
      onError: (err) => log.warn(`View coverage update failed${suffix}`, err),
    });
  } catch (err) {
    cubes?.dispose();
    throw err;
  }
}

/** The occluder's skin: the lines of the coverage, else the debug style. */
function occluderSkin(
  occupancy: RecordingOptions['occupancy'],
  coverage: ViewCoverage | null
) {
  return coverage
    ? {
        debugStyle: 'view-coverage' as const,
        cellLevel: (key: number) => coverage.level(key),
      }
    : { debugStyle: occupancy.occluderDebugStyle };
}

/** Feeds the coverage and redraws its lines, for as long as the stack lives. */
function withCoverageLines(
  environment: EnvironmentGrid | EnvironmentMesh,
  coverage: ViewCoverage | null,
  deps: Pick<ViewCoverageDeps, 'store' | 'minConfidence' | 'onError'>
): OccupancyStackHandle {
  const { grid } = environment;
  if (coverage === null || !('occlusionMesh' in environment)) {
    return { grid, onCapture: null, dispose: environment.dispose };
  }
  // After the grid's own feed, so that a photo finds the latest surface.
  const lines = wireViewCoverage({
    ...deps,
    grid,
    coverage,
    onChanged: () => environment.occlusionMesh().refreshCellLevels(),
  });
  return {
    grid,
    onCapture: lines.onCapture,
    dispose: () => {
      lines.dispose();
      environment.dispose();
    },
  };
}
