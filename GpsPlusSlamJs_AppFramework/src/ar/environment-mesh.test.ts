/**
 * The environment mesh: grid, mesh and depth feed as one unit.
 *
 * Why these tests matter: the physics demo, the recorder and the mesh cursor
 * all get their reconstructed surface from this one function, so what each
 * hand-built copy had to get right is pinned once: carving and meshing at
 * the same confidence floor, no mesh or worker left behind when the feed
 * fails to start, the feed stopped before what it feeds is released, and a
 * replaced mesh that is never empty. Real grid, mesher and mesh; the feed is
 * driven by hand.
 */
import { describe, expect, it, vi } from 'vitest';
import { Group } from 'three';

import {
  makeWorldPointSample,
  surfacePatch,
} from '../test-utils/synthetic-depth-samples.js';
import type { OccluderSink } from '../visualization/occluder-sink.js';
import type { ViewerPose } from '../visualization/viewer-pose.js';
import {
  createEnvironmentMesh,
  type EnvironmentMeshLook,
  type EnvironmentMeshOptions,
} from './environment-mesh.js';
import {
  DEFAULT_OCCUPANCY_CELL_SIZE_M,
  DEFAULT_OCCUPANCY_MIN_OBSERVATIONS,
  type OccupancyGrid,
} from './occupancy-grid.js';

const CAMERA: [number, number, number] = [0, 1.6, 0];
/** 13 x 13 cells of floor, one point at each cell centre: one sample is
 *  exactly one observation of each. */
const floorOf = (cellSizeM: number) =>
  surfacePatch(() => 0, 6 * cellSizeM, cellSizeM);
const FLOOR = floorOf(DEFAULT_OCCUPANCY_CELL_SIZE_M);
const LOOK: EnvironmentMeshLook = {
  meshMode: 'smooth',
  debugStyle: 'off',
  radiusM: 0,
};

function setup(
  options: Partial<EnvironmentMeshOptions> & { mesh?: EnvironmentMeshLook } = {}
) {
  const parent = new Group();
  const stop = vi.fn();
  let fed: { grid: OccupancyGrid; sink: OccluderSink } | null = null;
  const env = createEnvironmentMesh({
    parent,
    mesh: LOOK,
    feed: (grid, sink) => {
      fed = { grid, sink };
      return stop;
    },
    ...options,
  });
  const { grid, sink } = fed!;
  return {
    env,
    parent,
    stop,
    sink,
    /** See the floor `times` times from `cameraPos`, then re-mesh. */
    see(times = DEFAULT_OCCUPANCY_MIN_OBSERVATIONS, cameraPos = CAMERA) {
      const sample = makeWorldPointSample(CAMERA, floorOf(grid.cellSizeM));
      for (let i = 0; i < times; i += 1) grid.addSample(sample);
      sink.refresh(grid, { cameraPos, cameraRot: [0, 0, 0, 1] });
    },
  };
}

const pose = (
  cameraPos: [number, number, number],
  cameraRot: [number, number, number, number] = [0, 0, 0, 1]
): ViewerPose => ({ cameraPos, cameraRot });

/** The wide floor's cameras are 0.5 m up, so that the 1 m window holds some. */
const WIDE_CELL_M = 0.3;
const WIDE_HALF_M = 9;

/** A floor that reaches far past every window, seen often enough to mesh. */
function wideFloor(radiusM: number) {
  const s = setup({
    cellSizeM: WIDE_CELL_M,
    minConfidence: 1,
    mesh: { ...LOOK, radiusM },
  });
  s.env.grid.addSample(
    makeWorldPointSample(
      [0, 8, 0],
      surfacePatch(() => 0, WIDE_HALF_M, WIDE_CELL_M)
    )
  );
  return {
    ...s,
    /** The distance from `point` to the farthest vertex of the mesh. */
    reachFrom(point: [number, number, number]): number {
      const { positions } = s.env.occlusionMesh().getTriangles()!;
      let reach = 0;
      for (let i = 0; i < positions.length; i += 3) {
        reach = Math.max(
          reach,
          Math.hypot(
            positions[i]! - point[0],
            positions[i + 1]! - point[1],
            positions[i + 2]! - point[2]
          )
        );
      }
      return reach;
    },
  };
}

describe('createEnvironmentMesh', () => {
  // An app without a worker file must still get its surface, by the refresh.
  it('feeds its grid and meshes it on the main thread without a worker', () => {
    const s = setup();
    expect(s.env.triangleCount()).toBe(0);
    s.see();
    // Synchronously: the refresh itself built the mesh.
    expect(s.env.triangleCount()).toBeGreaterThan(0);
    expect(s.parent.children).toEqual([s.env.mesh()]);
    expect(s.env.occlusionMesh().getMesh()).toBe(s.env.mesh());
    s.env.dispose();
  });

  // Apps that name no numbers must get the same surface as each other.
  it("uses the framework's cell size and confidence floor by default", () => {
    const s = setup();
    expect(s.env.grid.cellSizeM).toBe(DEFAULT_OCCUPANCY_CELL_SIZE_M);
    s.see(DEFAULT_OCCUPANCY_MIN_OBSERVATIONS - 1);
    expect(s.env.triangleCount()).toBe(0);
    s.see(1);
    expect(s.env.triangleCount()).toBeGreaterThan(0);
    s.env.dispose();
  });

  // One floor for both: a cell solid enough to be drawn must not be erased by
  // a single deeper reading.
  it.each([1, 3, 5])(
    'carves and meshes at the same confidence floor (%i)',
    (minConfidence) => {
      const s = setup({ cellSizeM: 0.2, minConfidence });
      expect(s.env.grid.cellSizeM).toBe(0.2);
      s.see(minConfidence - 1);
      expect(s.env.triangleCount()).toBe(0);
      s.see(1);
      expect(s.env.triangleCount()).toBeGreaterThan(0);
      s.see(1);
      const deeper = floorOf(0.2).map(
        ([x, , z]) => [x, -1.5, z] as [number, number, number]
      );
      s.env.grid.addSample(makeWorldPointSample(CAMERA, deeper));
      // The cell under the camera, which the reading straight down went
      // through; the slanted ones miss most of the others.
      expect(s.env.grid.getOccupiedCells(minConfidence)).toContainEqual([
        0, 0, 0,
      ]);
      s.env.dispose();
    }
  );

  // The caller never receives a handle then, so nobody else could free them.
  it('releases the mesh and the worker when the feed fails to start', () => {
    const parent = new Group();
    const worker = { driver: { request: vi.fn() }, dispose: vi.fn() };
    expect(() =>
      createEnvironmentMesh({
        parent,
        mesh: LOOK,
        createWorker: () => worker,
        feed: () => {
          throw new Error('no store');
        },
      })
    ).toThrow('no store');
    expect(parent.children).toHaveLength(0);
    expect(worker.dispose).toHaveBeenCalledTimes(1);
  });

  // A feed that still runs would refresh a mesh whose buffers are gone, and
  // every teardown path of an app may call dispose.
  it('stops the feed before it releases the mesh, once', () => {
    const s = setup();
    s.stop.mockImplementation(() => {
      expect(s.parent.children).toHaveLength(1);
    });
    s.env.dispose();
    s.env.dispose();
    expect(s.stop).toHaveBeenCalledTimes(1);
    expect(s.parent.children).toHaveLength(0);
    // A late mode switch must not put a mesh back that nobody would free.
    s.env.rebuild('greedy');
    expect(s.parent.children).toHaveLength(0);
  });

  // Otherwise one failed unsubscribe leaks the mesh and its worker for good.
  it('releases the mesh even when stopping the feed throws', () => {
    const s = setup();
    s.stop.mockImplementation(() => {
      throw new Error('already gone');
    });
    expect(() => s.env.dispose()).toThrow('already gone');
    expect(s.parent.children).toHaveLength(0);
  });

  // Without a worker a mode change must not leave the scene without its
  // surface until the next sample, nor keep the old mesh beside the new one.
  it('rebuild replaces the mesh in the given mode and fills it at once', () => {
    const s = setup();
    s.see();
    const before = s.env.occlusionMesh();
    const smooth = before.getTriangles();
    s.env.rebuild('greedy');
    expect(s.env.occlusionMesh()).not.toBe(before);
    expect(s.parent.children).toEqual([s.env.mesh()]);
    const greedy = s.env.occlusionMesh().getTriangles();
    expect(greedy).not.toBeNull();
    expect(greedy).not.toEqual(smooth);
    // Without a mode it keeps the current one, not the first one.
    s.env.rebuild();
    expect(s.env.occlusionMesh().getTriangles()).toEqual(greedy);
    s.env.dispose();
  });

  // A worker left behind by each mode change would run until the page closes.
  it('rebuild ends the old worker and starts another', () => {
    const workers: { dispose: ReturnType<typeof vi.fn> }[] = [];
    const s = setup({
      createWorker: () => {
        const worker = { driver: { request: vi.fn() }, dispose: vi.fn() };
        workers.push(worker);
        return worker;
      },
    });
    s.env.rebuild();
    expect(workers).toHaveLength(2);
    expect(workers[0]!.dispose).toHaveBeenCalledTimes(1);
    expect(workers[1]!.dispose).not.toHaveBeenCalled();
    s.env.dispose();
    expect(workers[1]!.dispose).toHaveBeenCalledTimes(1);
  });

  // Outside a refresh there is no pose, and an unwindowed mesh would bring
  // back the whole walk for one frame.
  it('remesh and rebuild keep the window of the last refresh', () => {
    const s = setup({ mesh: { ...LOOK, radiusM: 3 } });
    s.see(2, [20, 1.6, 0]);
    expect(s.env.grid.size).toBeGreaterThan(0);
    expect(s.env.triangleCount()).toBe(0);
    s.env.remesh();
    expect(s.env.triangleCount()).toBe(0);
    s.env.rebuild();
    expect(s.env.triangleCount()).toBe(0);
    s.env.dispose();
  });

  // While tracking is broken a sample arrives without a usable camera
  // position. An unwindowed mesh would then occlude far behind the radius, and
  // cost a mesh of the whole walk.
  describe.each([1, 3, 6])('with a radius of %i m', (radiusM) => {
    const NAN_POSITION = pose([NaN, 0.5, 0]);
    const UNUSABLE: [string, ViewerPose | undefined][] = [
      ['a NaN position', NAN_POSITION],
      ['an infinite position', pose([2, 0.5, -Infinity])],
      ['no pose', undefined],
    ];

    it.each(UNUSABLE)('keeps the last window on %s', (_name, unusable) => {
      const s = wideFloor(radiusM);
      s.sink.refresh(s.env.grid, pose([2, 0.5, 0]));
      const windowed = s.env.occlusionMesh().getTriangles();
      expect(s.reachFrom([2, 0, 0])).toBeGreaterThan(0);
      expect(s.reachFrom([2, 0, 0])).toBeLessThanOrEqual(radiusM + WIDE_CELL_M);

      s.sink.refresh(s.env.grid, unusable);
      expect(s.reachFrom([2, 0, 0])).toBeLessThanOrEqual(radiusM + WIDE_CELL_M);
      expect(s.env.occlusionMesh().getTriangles()).toEqual(windowed);
      // Neither may a mesh outside a refresh fall back to the whole grid.
      s.env.remesh();
      expect(s.env.occlusionMesh().getTriangles()).toEqual(windowed);
      s.env.rebuild();
      expect(s.env.occlusionMesh().getTriangles()).toEqual(windowed);
      s.env.dispose();
    });

    // The kept window must not stick: once tracking is back the surface has
    // to be where the user is now.
    it('follows the camera again once its position is usable', () => {
      const s = wideFloor(radiusM);
      s.sink.refresh(s.env.grid, pose([2, 0.5, 0]));
      s.sink.refresh(s.env.grid, NAN_POSITION);
      s.sink.refresh(s.env.grid, pose([-2, 0.5, 0]));
      expect(s.reachFrom([-2, 0, 0])).toBeGreaterThan(0);
      expect(s.reachFrom([-2, 0, 0])).toBeLessThanOrEqual(
        radiusM + WIDE_CELL_M
      );
      s.env.dispose();
    });

    // The window is a sphere around the position: a broken orientation says
    // nothing against it, and must not hold the window back.
    it('follows a usable position whose orientation is NaN', () => {
      const s = wideFloor(radiusM);
      s.sink.refresh(s.env.grid, pose([2, 0.5, 0]));
      s.sink.refresh(s.env.grid, pose([-2, 0.5, 0], [NaN, NaN, NaN, NaN]));
      expect(s.reachFrom([-2, 0, 0])).toBeGreaterThan(0);
      expect(s.reachFrom([-2, 0, 0])).toBeLessThanOrEqual(
        radiusM + WIDE_CELL_M
      );
      s.env.dispose();
    });

    // With no window to keep, a surface that is too large beats none at all:
    // a pick needs one. The first usable position then bounds it.
    it.each(UNUSABLE)(
      'meshes the whole grid on %s before any usable one',
      (_name, unusable) => {
        const s = wideFloor(radiusM);
        s.sink.refresh(s.env.grid, unusable);
        expect(s.reachFrom([0, 0, 0])).toBeGreaterThan(WIDE_HALF_M);
        s.sink.refresh(s.env.grid, pose([2, 0.5, 0]));
        expect(s.reachFrom([2, 0, 0])).toBeLessThanOrEqual(
          radiusM + WIDE_CELL_M
        );
        s.env.dispose();
      }
    );
  });

  // The old pose is in the frame a tracking restart ended: windowed by it,
  // the new room could be cut away.
  it('clear forgets the window of the last refresh', () => {
    const s = setup({ mesh: { ...LOOK, radiusM: 3 } });
    s.see(2, [20, 1.6, 0]);
    s.env.clear();
    const sample = makeWorldPointSample(CAMERA, FLOOR);
    s.env.grid.addSample(sample);
    s.env.grid.addSample(sample);
    s.env.remesh();
    expect(s.env.triangleCount()).toBeGreaterThan(0);
    s.env.dispose();
  });

  // A throttled feed remembers a pose and may have a refresh waiting: both
  // belong to the old frame, so they must go before anything is emptied, or
  // the feed could refresh in between.
  it.each([
    ['with a mesh', LOOK],
    ['without one', null],
  ])('clear resets the feed first, %s', (_name, mesh) => {
    let cellsAtReset = -1;
    const env = createEnvironmentMesh({
      parent: new Group(),
      mesh,
      feed: (grid) => {
        grid.addSample(makeWorldPointSample(CAMERA, FLOOR));
        return Object.assign(() => undefined, {
          reset: () => {
            cellsAtReset = grid.size;
          },
        });
      },
    });
    env.clear();
    expect(cellsAtReset).toBeGreaterThan(0);
    expect(env.grid.size).toBe(0);
    env.dispose();
  });

  // The skin and the mode are two separate choices of the user: changing one
  // must not reset the other.
  it('keeps the picked skin through a rebuild', () => {
    const s = setup();
    s.env.setDebugStyle('wireframe');
    expect(s.parent.children).toHaveLength(2);
    s.env.rebuild();
    expect(s.parent.children).toHaveLength(2);
    s.env.setDebugStyle('off');
    s.env.rebuild();
    expect(s.parent.children).toEqual([s.env.mesh()]);
    s.env.dispose();
  });

  // A pick target that occludes nothing must not start to when its skin or
  // its mode changes: a new skin is added visible by the mesh itself.
  it('stays hidden with occlude: false, whatever the skin and mode', () => {
    const s = setup({ mesh: { ...LOOK, occlude: false } });
    const visible = () => s.parent.children.map((child) => child.visible);
    expect(visible()).toEqual([false]);
    s.env.setDebugStyle('matcap');
    expect(visible()).toEqual([false, false]);
    s.env.rebuild('greedy');
    expect(visible()).toEqual([false, false]);
    s.env.dispose();
  });

  // After a tracking restart the old cells sit in a frame that is gone.
  it.each(['env', 'sink'] as const)('%s.clear empties the mesh', (which) => {
    const s = setup();
    s.see();
    if (which === 'env') s.env.clear();
    else s.sink.clear();
    expect(s.env.triangleCount()).toBe(0);
    // Only the environment's own clear owns the grid too; a feed clears the
    // grid it was given itself.
    expect(s.env.grid.size === 0).toBe(which === 'env');
    s.env.dispose();
  });

  // The recorder's occlusion switch: the grid still feeds its point export.
  it('without a mesh feeds the grid and builds nothing else', () => {
    const parent = new Group();
    const createWorker = vi.fn();
    const stop = vi.fn();
    const env = createEnvironmentMesh({
      parent,
      mesh: null as EnvironmentMeshLook | null,
      createWorker,
      feed: (grid, sink) => {
        grid.addSample(makeWorldPointSample(CAMERA, FLOOR));
        sink.refresh(grid);
        return stop;
      },
    });
    expect(env.grid.size).toBeGreaterThan(0);
    expect(parent.children).toHaveLength(0);
    expect(createWorker).not.toHaveBeenCalled();
    env.clear();
    expect(env.grid.size).toBe(0);
    env.dispose();
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
