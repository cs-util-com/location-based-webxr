# revisit-correction.worker.ts

## Purpose

The entire app-side worker code for the revisit correction: a shell that hands the worker's global scope to the library's `runRevisitWorker`. All logic lives in the library, reached through `gps-plus-slam-app-framework/ar/revisit-worker`.

## How it works

- Vite bundles this module when referenced as `new Worker(new URL('../workers/revisit-correction.worker.ts', import.meta.url), { type: 'module' })` (see `../ar/wire-revisit-correction.ts`).
- `runRevisitWorker(self)` does nothing until the client's first message brings a valid license key; the client then posts captures, render poses and resets, and the worker posts check records and corrections back.
- `self` satisfies the scope `runRevisitWorker` takes (`postMessage`, `onmessage`) as it is.

## Invariants & assumptions

- Pure pass-through: no state, no DOM, no THREE here.
- The framework's `ar/revisit-worker` entry must be built; it is a separate entry so the worker bundle never pulls in the main-thread side.

- **Errors:** what nobody caught here goes to the page with its stack
  (`forwardWorkerErrors`, the framework's `utils/worker-errors.ts.md`).

## Tests

- Exercised indirectly via `../ar/wire-revisit-correction.test.ts` (a fake worker stands in) and the framework's `ar/revisit-correction-feed.test.ts`. The real worker runs only in a browser.
