# occluder-mesh-worker-client.ts

Lifted here from the RecorderApp 2026-10-13 (Tour Viewer polish round M5a). The
app passes the factory that creates its `Worker` (`createOccluderMeshWorker(createWorker)`,
no default): a `new Worker(new URL(...))` resolves against the app's own source, so the
worker file and its URL stay in each app (a ~10-line shell over `runMeshRequest`).

## Purpose

App-side glue that builds the framework `OccluderMeshDriver` backed by the real `occlusion-mesher.worker` Web Worker. Creates the `Worker`, adapts it to the driver's `MeshWorkerPoster` seam, and degrades to the driver's **synchronous fallback** if a worker can't be constructed.

## Public API

- `flushOccluderMeshLogs(): void`: writes the open summary window of every live occluder now (see the freshness bullet). An app calls it when a recording stops, so the last window reaches that recording's log.
- `createOccluderMeshWorker(createWorker) → { driver, dispose }`: returns the driver plus a `dispose` that also `terminate()`s the worker. `createWorker` is required (no default: the worker's URL belongs to the app); tests pass a fake or a throwing factory. An app without a worker file passes no `createWorker` to the sink, which then meshes on the main thread.

## Invariants & assumptions

- **Graceful degradation (construction):** if `createWorker()` throws (no worker support / test env), `poster = null` ⇒ the driver meshes synchronously — the occluder still works, just on-thread.
- **Graceful degradation (async load failure):** `worker.onerror` **and** `worker.onmessageerror` are forwarded to `poster.onerror` so the driver can recover. On the driver's `onWorkerUnusable` (a worker that errored before ever meshing — almost always a module load failure) this client **terminates** the dead worker; the driver has already switched to synchronous meshing. A worker error is logged via the driver's `onError`. Net: a broken worker degrades to on-thread meshing instead of freezing the occluder.
- **Freshness instrumentation, one line per 10 s:** the driver's `onMeshStats` feeds a summary that writes one `log.debug` line per window, `Meshes: <count> in <s> s, <min>-<max> cells (<modes>), avg <ms> ms, max <ms> ms, <n> on the main thread`, with one cell number when min equals max, so an on-device walk reads the occluder's refresh latency and grid size off the log. A window opens at a mesh; a mesh 10 s or more after that closes it and opens the next, so after a long pause the old window keeps only its own meshes. The seconds run from the window's first mesh to its last (`performance.now()`). The open window is written by `dispose` (AR exit) or by `flushOccluderMeshLogs()`; the RecorderApp calls the latter at Stop right after the AR session ends, so the last window lands in the recording's session log, and a window still open at AR exit outside a recording lands in the page log only. One line per mesh was about 4.5 lines a second on a phone, half of a recording's session log. The settled-skip suppresses refreshes on an unchanged grid, so nothing is logged while no new surface is meshed.
- **The live-occluder table is module state on purpose:** `flushOccluderMeshLogs` reaches every occluder through a set that holds a summary from creation to `dispose`. It is a resource table, like a worker list, not app state, so it stays out of the store.
- **Wiring:** [`createOccluderSink`](occluder-sink.ts.md) creates one per active occluder through the app's `createWorker` dep (the RecorderApp's live AR and replay and the mesh cursor, all through [`createEnvironmentMesh`](../ar/environment-mesh.ts.md)) and, in the occupancy-grid `refresh`, calls `driver.request(grid.getOccupiedCells(minConf), cellSize, mode, grid.getCellPoint, (pos, idx) => occlusionMesh.applyMeshData(pos, idx))`. `getOccupiedCells` + `getCellPoint` stay main-thread (the grid lives there); only `meshOccupiedCells` runs off-thread. Disposed with the occluder.

## Tests

- `occluder-mesh-worker-client.test.ts`: a throwing factory → synchronous meshing matches a direct mesh; a fake worker → post → respond → callback, and `terminate()` on dispose; a pre-mesh `worker.onerror` → worker terminated and the next request meshes synchronously; meshes every 50 ms to 3 s over 30 s give the exact lines per window (counts, spans and main-thread counts worked out by hand; fake clock, asserted via the logger ring buffer); two meshes of 4 and 2 cells built in 10 and 30 ms give `2-4 cells`, avg 20 and max 30; a mesh after a long pause closes the old window with the span to its last mesh; an occluder disposed before it meshed writes nothing; `flushOccluderMeshLogs` writes each live occluder's open window once. (A disposed occluder leaves the table at `dispose`; that is a design note, not a tested claim, since `dispose` has already emptied its window.)
