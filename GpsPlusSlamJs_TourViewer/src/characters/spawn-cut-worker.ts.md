# spawn-cut-worker.ts

**Purpose:** the one place that starts `character-cut.worker.ts`. The character maker and the theater's cast page cut with the same Worker.

## Public API

- `spawnCutWorker() -> CutWorker` - a new Worker each time, for `createCutClient(spawnCutWorker)`. Whoever holds the client ends it with `close()`.

## Invariants

- The bundler looks for `new Worker(new URL("...", import.meta.url), ...)` with the path written out. Both arguments stay in this one expression.
- It throws where the browser refuses Workers; the client hands that on as a rejected cut.

- **Errors of the worker** are reported by the page with the worker's stack
  (`reportWorkerErrors`, the framework's `utils/app-monitor.ts.md`).

## Tests

None: it needs a real Worker. `cut-client.test.ts` and `sheet-figure.test.ts` put a fake in its place. `character-maker.spec.js` and `theater-cast.spec.js` (Playwright) run it.
