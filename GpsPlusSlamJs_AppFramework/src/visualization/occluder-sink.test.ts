// @vitest-environment node
/**
 * createOccluderSink — the shared persistent-occluder wiring, lifted from the
 * RecorderApp into the framework (Tour Viewer polish round M5a) so
 * the Tour Viewer's mesh cursor and the recorder share it.
 *
 * Why these tests matter: this factory replaced two structurally identical
 * blocks in main.ts and replay-mode.ts that had drifted once before (they had
 * to be edited in lockstep). The tests pin the policy BOTH sites now share,
 * windowed vs unbounded snapshots, degrade-on-bad-pose, debug-style application
 * and the new single-call teardown contract that replaced the "null two module
 * variables in every path" pattern.
 */

import { describe, it, expect, vi } from 'vitest';
import { Group } from 'three';
import { createOccluderSink, type OccluderSinkOptions } from './occluder-sink';

function makeOccupancy(
  overrides: Partial<OccluderSinkOptions>
): OccluderSinkOptions {
  return {
    meshMode: 'per-face',
    debugStyle: 'off',
    radiusM: 0,
    minConfidence: 2,
    ...overrides,
  };
}

function makeDeps() {
  const mesh = {
    applyMeshData: vi.fn(),
    clear: vi.fn(),
    dispose: vi.fn(),
    setDebugStyle: vi.fn(),
    getMesh: vi.fn(() => ({ name: 'the-occluder-mesh' })),
    getTriangleCount: vi.fn(() => 7),
    setVisible: vi.fn(),
  };
  const driver = { request: vi.fn() };
  const worker = { driver, dispose: vi.fn() };
  const createMesh = vi.fn(() => mesh);
  const createWorker = vi.fn(() => worker);
  return { mesh, driver, worker, createMesh, createWorker };
}

function makeGrid() {
  return {
    cellSizeM: 0.15,
    getOccupiedCellsFlat: vi.fn(() => new Int32Array([1, 2, 3])),
    getOccupiedCellsWithinFlat: vi.fn(() => new Int32Array([4, 5, 6])),
    getCellPoint: vi.fn(() => null),
  };
}

const PARENT = { name: 'ar-world-group' };

describe('createOccluderSink', () => {
  it('constructs the mesh under the given parent with the configured style knobs', () => {
    const d = makeDeps();
    createOccluderSink(
      PARENT as never,
      makeOccupancy({
        meshMode: 'corner-fit',
        debugStyle: 'matcap',
      }),
      {
        createMesh: d.createMesh as never,
        createWorker: d.createWorker,
      }
    );
    expect(d.createMesh).toHaveBeenCalledWith(PARENT, { mode: 'corner-fit' });
    expect(d.mesh.setDebugStyle).toHaveBeenCalledWith('matcap');
    expect(d.createWorker).toHaveBeenCalledTimes(1);
  });

  // Why (PR #609 review): a worker result requested before a clear (a
  // tracking restart) arrived after it and put the old frame's mesh back,
  // so a raycast picked a surface from before the restart.
  it('drops a mesh result requested before a clear, and applies one requested after', () => {
    const d = makeDeps();
    const grid = makeGrid();
    const { sink } = createOccluderSink(
      PARENT as never,
      makeOccupancy({ radiusM: 0 }),
      {
        createMesh: d.createMesh as never,
        createWorker: d.createWorker,
      }
    );
    sink.refresh(grid as never);
    const before = d.driver.request.mock.calls[0]?.[4] as (
      p: Float32Array,
      i: Uint32Array
    ) => void;
    sink.clear();
    before(new Float32Array(3), new Uint32Array(3));
    expect(d.mesh.applyMeshData).not.toHaveBeenCalled();
    sink.refresh(grid as never);
    const after = d.driver.request.mock.calls[1]?.[4] as (
      p: Float32Array,
      i: Uint32Array
    ) => void;
    after(new Float32Array(3), new Uint32Array(3));
    expect(d.mesh.applyMeshData).toHaveBeenCalledTimes(1);
  });

  it('refresh uses the UNBOUNDED flat snapshot when the radius is 0', () => {
    const d = makeDeps();
    const grid = makeGrid();
    const { sink } = createOccluderSink(
      PARENT as never,
      makeOccupancy({ radiusM: 0 }),
      {
        createMesh: d.createMesh as never,
        createWorker: d.createWorker,
      }
    );
    sink.refresh(grid as never, { cameraPos: [1, 2, 3] } as never);
    expect(grid.getOccupiedCellsFlat).toHaveBeenCalled();
    expect(grid.getOccupiedCellsWithinFlat).not.toHaveBeenCalled();
  });

  it('refresh windows around a usable camera pose when a radius is set, and degrades to unbounded on a non-finite pose', () => {
    const d = makeDeps();
    const grid = makeGrid();
    const occupancy = makeOccupancy({ radiusM: 25, minConfidence: 4 });
    const { sink } = createOccluderSink(PARENT as never, occupancy, {
      createMesh: d.createMesh as never,
      createWorker: d.createWorker,
    });

    sink.refresh(grid as never, { cameraPos: [1, 2, 3] } as never);
    expect(grid.getOccupiedCellsWithinFlat).toHaveBeenCalledWith(
      [1, 2, 3],
      25,
      4
    );

    // A tracking-glitch pose must never blank the occluder — unbounded fallback.
    sink.refresh(grid as never, { cameraPos: [NaN, 2, 3] } as never);
    expect(grid.getOccupiedCellsFlat).toHaveBeenCalledWith(4);
    // No pose at all → unbounded too.
    sink.refresh(grid as never, undefined);
    expect(grid.getOccupiedCellsFlat).toHaveBeenCalledTimes(2);
  });

  it('applies delivered geometry to the mesh, and clear() clears it', () => {
    const d = makeDeps();
    const grid = makeGrid();
    const { sink } = createOccluderSink(PARENT as never, makeOccupancy({}), {
      createMesh: d.createMesh as never,
      createWorker: d.createWorker,
    });
    sink.refresh(grid as never, undefined);
    const onMesh = d.driver.request.mock.calls[0]![4] as (
      p: Float32Array,
      i: Uint32Array
    ) => void;
    const positions = new Float32Array([1]);
    const indices = new Uint32Array([0]);
    onMesh(positions, indices);
    expect(d.mesh.applyMeshData).toHaveBeenCalledWith(positions, indices);
    sink.clear();
    expect(d.mesh.clear).toHaveBeenCalledTimes(1);
  });

  it('dispose() releases worker + mesh once (idempotent) and turns the callbacks into no-ops', () => {
    const d = makeDeps();
    const grid = makeGrid();
    const handle = createOccluderSink(PARENT as never, makeOccupancy({}), {
      createMesh: d.createMesh as never,
      createWorker: d.createWorker,
    });
    // Capture a pre-dispose onMesh callback (an in-flight worker response).
    handle.sink.refresh(grid as never, undefined);
    const onMesh = d.driver.request.mock.calls[0]![4] as (
      p: Float32Array,
      i: Uint32Array
    ) => void;

    handle.dispose();
    handle.dispose(); // idempotent
    expect(d.worker.dispose).toHaveBeenCalledTimes(1);
    expect(d.mesh.dispose).toHaveBeenCalledTimes(1);

    // Post-dispose: refreshes don't reach the worker, late responses don't
    // resurrect the disposed mesh, clear() is a no-op.
    handle.sink.refresh(grid as never, undefined);
    expect(d.driver.request).toHaveBeenCalledTimes(1);
    onMesh(new Float32Array([1]), new Uint32Array([0]));
    expect(d.mesh.applyMeshData).not.toHaveBeenCalled();
    handle.sink.clear();
    expect(d.mesh.clear).not.toHaveBeenCalled();
  });

  // Why (Tour Viewer polish round M5c): the mesh cursor casts the screen
  // centre against the occluder's mesh, which only the sink holds.
  it('hands out the mesh a cursor can raycast', () => {
    const d = makeDeps();
    const handle = createOccluderSink(PARENT as never, makeOccupancy({}), {
      createMesh: d.createMesh as never,
      createWorker: d.createWorker,
    });
    expect(handle.mesh()).toEqual({ name: 'the-occluder-mesh' });
  });

  // An app without a worker file gets the same mesh, built inside the
  // refresh; a mesh that cannot be built costs that refresh, not the feed.
  it('meshes on the main thread when no worker is given', () => {
    const handle = createOccluderSink(new Group(), makeOccupancy({}));
    const grid = makeGrid();
    handle.sink.refresh(grid as never);
    expect(handle.triangleCount()).toBe(12);
    expect(handle.occlusionMesh().getTriangles()!.indices).toHaveLength(36);
    grid.getOccupiedCellsFlat.mockReturnValueOnce(new Int32Array(2));
    expect(() => handle.sink.refresh(grid as never)).not.toThrow();
    expect(handle.triangleCount()).toBe(12);
    handle.dispose();
    handle.sink.refresh(grid as never);
    expect(handle.triangleCount()).toBe(0);
  });

  // Why (PR #599 review, F17): the Tour Viewer's mesh readout counted the
  // triangles through a structural cast of the mesh's geometry; the mesh
  // already knows its count, and after dispose there is no mesh to count.
  it('reports the mesh triangle count, and none once disposed', () => {
    const d = makeDeps();
    const handle = createOccluderSink(PARENT as never, makeOccupancy({}), {
      createMesh: d.createMesh as never,
      createWorker: d.createWorker,
    });
    expect(handle.triangleCount()).toBe(7);
    handle.dispose();
    expect(handle.triangleCount()).toBe(0);
  });

  // Why (Tour Viewer polish round M5 review #2): a mesh used only as a
  // cursor's pick target must not hide the scene behind reconstructed
  // surfaces; the raycaster hits a hidden mesh all the same.
  it('can keep the mesh as a hidden pick target that occludes nothing', () => {
    const d = makeDeps();
    createOccluderSink(PARENT as never, makeOccupancy({ occlude: false }), {
      createMesh: d.createMesh as never,
      createWorker: d.createWorker,
    });
    expect(d.mesh.setVisible).toHaveBeenCalledWith(false);
    const occluding = makeDeps();
    createOccluderSink(PARENT as never, makeOccupancy({}), {
      createMesh: occluding.createMesh as never,
      createWorker: occluding.createWorker,
    });
    expect(occluding.mesh.setVisible).not.toHaveBeenCalled();
  });
});
