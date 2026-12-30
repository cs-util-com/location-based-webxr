# `recording/photo-poses.worker.ts`

## Purpose

The pose worker of the recorder: a shell that hands the worker's global scope to the framework's `runPhotoPosesWorker` (`gps-plus-slam-app-framework/ar/photo-poses-worker`). The calculation is in this bundle only.

## Behaviour

Does nothing until the page's message arrives, takes one piece of the walk, and is ended by the page. `photo-positions-app.ts` starts it, and only with `?positions=exact` in the address.

- **Errors:** what nobody caught here goes to the page with its stack
  (`forwardWorkerErrors`, the framework's `utils/worker-errors.ts.md`).

## Tests

None of its own: it holds no logic. `playwright-tests/photo-positions.spec.js` puts a stand-in in its place, and the library tests the calculation.
