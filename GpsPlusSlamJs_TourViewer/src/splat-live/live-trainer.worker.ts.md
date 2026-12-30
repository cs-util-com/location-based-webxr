# live-trainer.worker.ts

## Purpose

Ties `live-trainer.ts` to the graphics card, the photo decoder and the clock.

## Public API

None: a module Worker that hears `ToLive` and posts `FromLive`.

## Invariants & assumptions

- Started from its own address (`worker-src 'self'`). It loads nothing from
  another site.
- A large photo is halved until it is less than twice too large, as in Splat.js.

- **Errors:** what nobody caught here goes to the page with its stack
  (`forwardWorkerErrors`, the framework's `utils/worker-errors.ts.md`).

## Tests

`live-trainer.worker.test.ts`: it loads nothing of the library, whose code and WebAssembly
would lie in memory beside the training. The rest needs a graphics card: run in the browser.
