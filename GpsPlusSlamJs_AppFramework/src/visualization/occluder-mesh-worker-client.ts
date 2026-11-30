/**
 * Occluder mesh worker client — builds the {@link OccluderMeshDriver} backed by
 * an app's mesh worker (a ~10-line shell over `runMeshRequest`). Lifted from
 * the RecorderApp 2026-10-13 (Tour Viewer polish round M5a).
 *
 * The app passes the factory that creates its `Worker` (its URL resolves
 * against the app's source); this adapts it to the driver's
 * {@link MeshWorkerPoster} seam, and
 * degrades to the driver's **synchronous fallback** if a worker can't be
 * constructed (unsupported env / test). See
 * `2026-07-01-0733-occluder-worker-and-chunked-remesh-plan.md`.
 */

import type { MeshWorkerResponse } from '../ar/occlusion-mesh-worker';
import { createLogger } from '../utils/logger';
import {
  OccluderMeshDriver,
  type MeshWorkerPoster,
  type OccluderMeshStats,
} from './occluder-mesh-driver';

const log = createLogger('OccluderMeshWorker');

/**
 * Create an {@link OccluderMeshDriver} that meshes off the main thread. Returns
 * the driver plus a `dispose` that also terminates the worker. If the worker
 * can't be created (no support, or `createWorker` throws), the driver falls back
 * to synchronous main-thread meshing — the occluder still works, just on-thread.
 *
 * @param createWorker the app's worker (e.g. `new Worker(new URL(
 *   './occlusion-mesher.worker.ts', import.meta.url), { type: 'module' })`).
 */
export function createOccluderMeshWorker(createWorker: () => Worker): {
  driver: OccluderMeshDriver;
  dispose: () => void;
} {
  const { worker, poster } = tryCreateWorker(createWorker);
  const meshSummary = createMeshSummary((line) => log.debug(line));
  const driver = new OccluderMeshDriver(poster, {
    // A worker error means the in-flight job never replies; the driver clears
    // the wedge and retries the next snapshot, so the occluder stays a beat
    // staler at worst instead of freezing.
    onError: (err) => log.warn('Occluder mesh worker job failed', err),
    // The worker errored before ever meshing (a module load failure): the driver
    // has switched to synchronous meshing — terminate the dead worker.
    onWorkerUnusable: () => {
      log.warn('Occluder mesh worker unusable; meshing synchronously');
      worker?.terminate();
    },
    onMeshStats: (s) => meshSummary.add(s),
  });
  return {
    driver,
    dispose: () => {
      meshSummary.flush();
      driver.dispose();
      worker?.terminate();
    },
  };
}

/** One summary line covers this much time while meshes arrive. */
const MESH_SUMMARY_WINDOW_MS = 10_000;

/**
 * Freshness numbers for the occluder (its refresh latency and grid size),
 * one debug line per 10 s window instead of one per mesh: a phone meshes
 * about 4.5 times a second, which was half of a recording's session log.
 * The line counts every mesh and gives the cell range, the modes, the
 * average and longest build time and how many ran on the main thread. A
 * window closes at the first mesh 10 s after it opened, or at `flush`. The
 * settled-skip suppresses refreshes on an unchanged grid, so nothing is
 * logged while no new surface is meshed.
 */
function createMeshSummary(write: (line: string) => void): {
  add: (stats: OccluderMeshStats) => void;
  flush: () => void;
} {
  let batch: OccluderMeshStats[] = [];
  let openedAt = 0;
  const flush = (): void => {
    if (batch.length === 0) return;
    const cells = batch.map((s) => s.cellCount);
    const ms = batch.map((s) => s.durationMs);
    const minCells = Math.min(...cells);
    const maxCells = Math.max(...cells);
    const range =
      minCells === maxCells ? `${minCells}` : `${minCells}-${maxCells}`;
    const modes = [...new Set(batch.map((s) => s.mode))].join('/');
    const avg = ms.reduce((a, b) => a + b, 0) / ms.length;
    const sync = batch.filter((s) => s.synchronous).length;
    const seconds = Math.round((Date.now() - openedAt) / 1000);
    write(
      `Meshed ${batch.length} times in ${seconds} s: ${range} cells (${modes}), avg ${Math.round(avg)} ms, max ${Math.round(Math.max(...ms))} ms, ${sync} on the main thread`
    );
    batch = [];
  };
  return {
    add: (stats) => {
      if (batch.length === 0) openedAt = Date.now();
      batch.push(stats);
      if (Date.now() - openedAt >= MESH_SUMMARY_WINDOW_MS) flush();
    },
    flush,
  };
}

/** Create the worker + its poster adapter, or `{null, null}` on any failure. */
function tryCreateWorker(createWorker: () => Worker): {
  worker: Worker | null;
  poster: MeshWorkerPoster | null;
} {
  try {
    const worker = createWorker();
    const poster: MeshWorkerPoster = {
      postMessage: (message, transfer) =>
        worker.postMessage(message, transfer as Transferable[]),
      onmessage: null,
      onerror: null,
    };
    worker.onmessage = (event: MessageEvent): void => {
      poster.onmessage?.({ data: event.data as MeshWorkerResponse });
    };
    // Forward worker errors to the driver so it can recover the in-flight job
    // (clear the wedge, retry the latest snapshot, or fall back to synchronous
    // meshing on a load failure) instead of freezing. Logging happens in the
    // driver's onError.
    worker.onerror = (event: ErrorEvent): void => {
      poster.onerror?.(event.message ?? event);
    };
    worker.onmessageerror = (event): void => {
      poster.onerror?.(event);
    };
    return { worker, poster };
  } catch (err) {
    log.warn('Occluder mesh worker unavailable; meshing synchronously', err);
    return { worker: null, poster: null };
  }
}
