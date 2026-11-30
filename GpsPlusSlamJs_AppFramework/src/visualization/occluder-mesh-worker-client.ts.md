# occluder-mesh-worker-client.ts

Lifted here from the RecorderApp 2026-10-13 (Tour Viewer polish round M5a). The
app passes the factory that creates its `Worker` (`createOccluderMeshWorker(createWorker)`,
no default): a `new Worker(new URL(...))` resolves against the app's own source, so the
worker file and its URL stay in each app (a ~10-line shell over `runMeshRequest`).

## Purpose

App-side glue that builds the framework `OccluderMeshDriver` backed by the real `occlusion-mesher.worker` Web Worker. Creates the `Worker`, adapts it to the driver's `MeshWorkerPoster` seam, and degrades to the driver's **synchronous fallback** if a worker can't be constructed.

## Public API

- `createOccluderMeshWorker(createWorker) → { driver, dispose }` — returns the driver plus a `dispose` that also `terminate()`s the worker. `createWorker` is required (no default: the worker's URL belongs to the app); tests pass a fake or a throwing factory, and an app without a worker file may pass a throwing one to mesh on the main thread.

## Invariants & assumptions

- **Graceful degradation (construction):** if `createWorker()` throws (no worker support / test env), `poster = null` ⇒ the driver meshes synchronously — the occluder still works, just on-thread.
- **Graceful degradation (async load failure):** `worker.onerror` **and** `worker.onmessageerror` are forwarded to `poster.onerror` so the driver can recover. On the driver's `onWorkerUnusable` (a worker that errored before ever meshing — almost always a module load failure) this client **terminates** the dead worker; the driver has already switched to synchronous meshing. A worker error is logged via the driver's `onError`. Net: a broken worker degrades to on-thread meshing instead of freezing the occluder.
- **Freshness instrumentation, one line per 10 s:** the driver's `onMeshStats` feeds a summary that writes one `log.debug` line per window, `Meshed <count> times in <s> s: <min>-<max> cells (<modes>), avg <ms> ms, max <ms> ms, <n> on the main thread`, so an on-device walk reads the occluder's refresh latency and grid size off the log. A window opens at a mesh and closes at the first mesh 10 s later, or at `dispose`, which writes the partial window. One line per mesh was about 4.5 lines a second on a phone, half of a recording's session log. The settled-skip suppresses refreshes on an unchanged grid, so nothing is logged while no new surface is meshed.
- **Wiring:** [`createOccluderSink`](occluder-sink.ts.md) creates one per active occluder through the app's `createWorker` dep (the RecorderApp's live AR and replay via its adapter, the Tour Viewer's mesh cursor) and, in the occupancy-grid `refresh`, calls `driver.request(grid.getOccupiedCells(minConf), cellSize, mode, grid.getCellPoint, (pos, idx) => occlusionMesh.applyMeshData(pos, idx))`. `getOccupiedCells` + `getCellPoint` stay main-thread (the grid lives there); only `meshOccupiedCells` runs off-thread. Disposed with the occluder.

## Tests

- `occluder-mesh-worker-client.test.ts` — a throwing factory → synchronous meshing matches a direct mesh; a fake worker → post → respond → callback, and `terminate()` on dispose; a pre-mesh `worker.onerror` → worker terminated and the next request meshes synchronously; meshes every 50 ms to 3 s over 30 s give at most one line per 10 s window, whose counts add up to every mesh, in the summary format (fake clock, asserted via the logger ring buffer); `dispose` writes the partial window.
