/**
 * occluder-mesh-worker-client — the app-side glue that backs the driver with a
 * real Worker. Tested via an injectable worker factory: a throwing factory must
 * degrade to synchronous meshing (occluder still works), and a fake worker must
 * be driven (post → respond → callback) and terminated on dispose.
 */

import { describe, it, expect, vi } from 'vitest';
import { createOccluderMeshWorker } from './occluder-mesh-worker-client';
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

  // Why: one line per mesh was about 4.5 lines a second on a phone, half of
  // a recording's session log. The developer still reads the occluder's
  // refresh latency and grid size, so one line per 10 s window carries the
  // count, the cell range, the mode and the average and longest build time,
  // and no mesh goes uncounted. Swept over mesh intervals from 50 ms to 3 s.
  it.each([50, 220, 1000, 3000])(
    'logs one summary per 10 s window that counts every mesh (a mesh every %i ms)',
    (intervalMs) => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(0);
        clearLogBuffer();
        const { driver, dispose } = createOccluderMeshWorker(() => {
          throw new Error('no worker in this env');
        });
        const meshes = Math.ceil(30_000 / intervalMs);
        for (let i = 0; i < meshes; i++) {
          driver.request(CELLS, CELL, 'per-face', undefined, () => {});
          vi.advanceTimersByTime(intervalMs);
        }
        dispose();

        const lines = getLogBuffer()
          .filter((e) => e.tag === 'OccluderMeshWorker')
          .map((e) => e.message)
          .filter((m) => m.startsWith('Meshed'));
        expect(lines.length).toBeGreaterThanOrEqual(1);
        expect(lines.length).toBeLessThanOrEqual(30_000 / 10_000 + 1);
        const counted = lines.reduce(
          (sum, m) => sum + Number(/^Meshed (\d+) times/.exec(m)![1]),
          0
        );
        expect(counted).toBe(meshes);
        expect(lines[0]).toMatch(
          /^Meshed \d+ times in \d+ s: 4 cells \(per-face\), avg \d+ ms, max \d+ ms, \d+ on the main thread$/
        );
      } finally {
        vi.useRealTimers();
      }
    }
  );

  // Why: the last window of a session (or a short one) must not be lost when
  // the occluder goes away before 10 s have passed.
  it('writes the partial window at dispose', () => {
    clearLogBuffer();
    const { driver, dispose } = createOccluderMeshWorker(() => {
      throw new Error('no worker in this env');
    });
    for (let i = 0; i < 3; i++) {
      driver.request(CELLS, CELL, 'greedy', undefined, () => {});
    }
    const meshLines = () =>
      getLogBuffer().filter(
        (e) => e.tag === 'OccluderMeshWorker' && e.message.startsWith('Meshed')
      );
    expect(meshLines()).toHaveLength(0);
    dispose();
    expect(meshLines().map((e) => e.message)).toEqual([
      expect.stringMatching(/^Meshed 3 times in \d+ s: 4 cells \(greedy\), /),
    ]);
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
