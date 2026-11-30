/**
 * occluder-mesh-worker-client — the app-side glue that backs the driver with a
 * real Worker. Tested via an injectable worker factory: a throwing factory must
 * degrade to synchronous meshing (occluder still works), and a fake worker must
 * be driven (post → respond → callback) and terminated on dispose.
 */

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import {
  createOccluderMeshWorker,
  flushOccluderMeshLogs,
} from './occluder-mesh-worker-client';
import { meshOccupiedCells } from '../ar/occupancy-mesher';
import {
  runMeshRequest,
  type MeshWorkerRequest,
} from '../ar/occlusion-mesh-worker';
import type { GridCell } from '../ar/bresenham3d';
import { clearLogBuffer, getLogBuffer } from '../utils/logger';

const CELL = 0.15;
const CELLS: GridCell[] = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 0, 1],
  [1, 0, 1],
];

describe('createOccluderMeshWorker', () => {
  it('falls back to synchronous meshing when the worker cannot be created', () => {
    const { driver, dispose } = createOccluderMeshWorker(() => {
      throw new Error('no worker in this env');
    });
    let indices: Uint32Array | null = null;
    driver.request(CELLS, CELL, 'per-face', undefined, (_p, i) => {
      indices = i;
    });
    const direct = meshOccupiedCells(CELLS, CELL);
    expect(indices).not.toBeNull();
    expect(Array.from(indices!)).toEqual(Array.from(direct.indices));
    dispose();
  });

  it('drives a real-ish worker: posts a request, applies the response, terminates on dispose', () => {
    const posted: MeshWorkerRequest[] = [];
    const fakeWorker = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      postMessage: (message: MeshWorkerRequest): void => {
        posted.push(message);
      },
      terminate: vi.fn(),
    };
    const { driver, dispose } = createOccluderMeshWorker(
      () => fakeWorker as unknown as Worker
    );

    let done = 0;
    driver.request(CELLS, CELL, 'greedy', undefined, () => {
      done++;
    });
    expect(posted).toHaveLength(1);
    expect(done).toBe(0); // async — nothing delivered until the worker responds

    // Simulate the worker computing + posting back.
    const { response } = runMeshRequest(posted[0]!);
    fakeWorker.onmessage?.({ data: response });
    expect(done).toBe(1);

    dispose();
    expect(fakeWorker.terminate).toHaveBeenCalledTimes(1);
  });

  /** The summary lines the occluder wrote, oldest first. */
  const meshLines = (): string[] =>
    getLogBuffer()
      .filter((e) => e.tag === 'OccluderMeshWorker')
      .map((e) => e.message)
      .filter((m) => m.startsWith('Meshes:'));

  /** A mesher whose worker the test answers, so it sets each build time. */
  function fakeWorkerMesher() {
    const posted: MeshWorkerRequest[] = [];
    const fakeWorker = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      postMessage: (message: MeshWorkerRequest): void => {
        posted.push(message);
      },
      terminate: vi.fn(),
    };
    const mesher = createOccluderMeshWorker(
      () => fakeWorker as unknown as Worker
    );
    const mesh = (cells: GridCell[], buildMs: number): void => {
      mesher.driver.request(cells, CELL, 'greedy', undefined, () => {});
      vi.advanceTimersByTime(buildMs);
      fakeWorker.onmessage?.({ data: runMeshRequest(posted.at(-1)!).response });
    };
    return { mesh, dispose: mesher.dispose };
  }

  const syncMesher = () =>
    createOccluderMeshWorker(() => {
      throw new Error('no worker in this env');
    });

  describe('the mesh log', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      clearLogBuffer();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    // Why: one line per mesh was about 4.5 lines a second on a phone, half
    // of a recording's session log. One line per 10 s window keeps what a
    // developer reads (refresh latency, grid size) and counts every mesh,
    // the main-thread ones included. Swept over mesh intervals from 50 ms
    // to 3 s across 30 s; the counts and spans are worked out by hand from
    // the rule "a mesh 10 s or more after the window opened starts the
    // next window".
    it.each([
      { intervalMs: 50, counts: [200, 200, 200], spans: [10, 10, 10] },
      { intervalMs: 220, counts: [46, 46, 45], spans: [10, 10, 10] },
      { intervalMs: 1000, counts: [10, 10, 10], spans: [9, 9, 9] },
      { intervalMs: 3000, counts: [4, 4, 2], spans: [9, 9, 3] },
    ])(
      'writes one line per 10 s window with a mesh every $intervalMs ms',
      ({ intervalMs, counts, spans }) => {
        const { driver, dispose } = syncMesher();
        const meshes = Math.ceil(30_000 / intervalMs);
        for (let i = 0; i < meshes; i++) {
          driver.request(CELLS, CELL, 'per-face', undefined, () => {});
          vi.advanceTimersByTime(intervalMs);
        }
        dispose();

        expect(meshLines()).toEqual(
          counts.map(
            (n, i) =>
              `Meshes: ${n} in ${spans[i]} s, 4 cells (per-face), avg 0 ms, max 0 ms, ${n} on the main thread`
          )
        );
      }
    );

    // Why: the line must give the range of grid sizes and both the average
    // and the longest build, each from its own numbers.
    it('gives the cell range, the average and the longest build of a window', () => {
      const { mesh, dispose } = fakeWorkerMesher();
      mesh(CELLS, 10);
      mesh(CELLS.slice(0, 2), 30);
      dispose();
      expect(meshLines()).toEqual([
        'Meshes: 2 in 0 s, 2-4 cells (greedy), avg 20 ms, max 30 ms, 0 on the main thread',
      ]);
    });

    // Why: a window covers its own meshes only. After a long pause the old
    // window is written when the next mesh comes, with the span up to its
    // last mesh, and that mesh opens a new window.
    it('closes a window at a mesh after a pause, with the span to its last mesh', () => {
      const { driver, dispose } = syncMesher();
      for (const atMs of [0, 1000, 2000]) {
        vi.setSystemTime(atMs);
        driver.request(CELLS, CELL, 'per-face', undefined, () => {});
        vi.advanceTimersByTime(atMs === 2000 ? 298_000 : 1000);
      }
      expect(meshLines()).toEqual([]);
      driver.request(CELLS, CELL, 'per-face', undefined, () => {});
      expect(meshLines()).toEqual([
        'Meshes: 3 in 2 s, 4 cells (per-face), avg 0 ms, max 0 ms, 3 on the main thread',
      ]);
      dispose();
      expect(meshLines()).toHaveLength(2);
      expect(meshLines()[1]).toMatch(/^Meshes: 1 in 0 s, /);
    });

    // Why: an occluder that never meshed has nothing to report.
    it('writes nothing for an occluder disposed before it meshed', () => {
      syncMesher().dispose();
      expect(meshLines()).toEqual([]);
    });

    // Why: the occluder lives until AR exit, so a recording's log would
    // never hold its last window; the app flushes at Stop. A flush writes
    // each live occluder's open window once, and a disposed occluder is no
    // longer reached.
    it('flushOccluderMeshLogs writes the open window of each live occluder', () => {
      const first = syncMesher();
      first.driver.request(CELLS, CELL, 'per-face', undefined, () => {});
      first.dispose();
      expect(meshLines()).toHaveLength(1);
      const second = syncMesher();
      second.driver.request(CELLS, CELL, 'per-face', undefined, () => {});
      second.driver.request(CELLS, CELL, 'per-face', undefined, () => {});

      flushOccluderMeshLogs();
      expect(meshLines()).toHaveLength(2);
      expect(meshLines()[1]).toMatch(/^Meshes: 2 in 0 s, /);
      flushOccluderMeshLogs();
      second.dispose();
      expect(meshLines()).toHaveLength(2);
    });
  });

  it('recovers to synchronous meshing when the worker errors before ever meshing (module load failure)', () => {
    const fakeWorker = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onmessageerror: null as ((event: unknown) => void) | null,
      postMessage: vi.fn(),
      terminate: vi.fn(),
    };
    const { driver, dispose } = createOccluderMeshWorker(
      () => fakeWorker as unknown as Worker
    );

    // First job goes to the worker; the worker's module then fails to load →
    // onerror before any successful mesh.
    driver.request(CELLS, CELL, 'per-face', undefined, () => {});
    // The client's `worker.onerror` handler (assigned over `fakeWorker.onerror`)
    // reads `.message`, mirroring a real ErrorEvent.
    fakeWorker.onerror?.({ message: 'load failed' });
    // Driver declared the worker unusable → the client terminated it.
    expect(fakeWorker.terminate).toHaveBeenCalledTimes(1);

    // The next request now meshes synchronously (occluder keeps working).
    let indices: Uint32Array | null = null;
    driver.request(CELLS, CELL, 'per-face', undefined, (_p, i) => {
      indices = i;
    });
    const direct = meshOccupiedCells(CELLS, CELL);
    expect(indices).not.toBeNull();
    expect(Array.from(indices!)).toEqual(Array.from(direct.indices));

    dispose();
  });

  it('recovers to synchronous meshing when the worker errors before the FIRST request (module load failure before any post)', () => {
    const fakeWorker = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onmessageerror: null as ((event: unknown) => void) | null,
      postMessage: vi.fn(),
      terminate: vi.fn(),
    };
    const { driver, dispose } = createOccluderMeshWorker(
      () => fakeWorker as unknown as Worker
    );

    // Realistic module-load-failure ordering: the module fails to load within a
    // few ms of construction — BEFORE the first refresh posts any job. The
    // driver must give up on the worker now (a load-failed worker silently
    // discards posts), so the client terminates it and the first request meshes
    // synchronously instead of wedging forever.
    fakeWorker.onerror?.({ message: 'load failed' });
    expect(fakeWorker.terminate).toHaveBeenCalledTimes(1);
    expect(fakeWorker.postMessage).not.toHaveBeenCalled();

    let indices: Uint32Array | null = null;
    driver.request(CELLS, CELL, 'per-face', undefined, (_p, i) => {
      indices = i;
    });
    const direct = meshOccupiedCells(CELLS, CELL);
    expect(indices).not.toBeNull();
    expect(Array.from(indices!)).toEqual(Array.from(direct.indices));
    expect(fakeWorker.postMessage).not.toHaveBeenCalled();

    dispose();
  });
});
