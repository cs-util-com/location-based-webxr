# spz-spawn.ts

## Purpose

Makes a splat's SPZ, or one PLY of several pieces, in a worker that ends with the work.

## Public API

- `spzOf(ply: Blob) -> Promise<Blob>` - rejects with the reason when the worker does not
  start, fails, or gives no answer in 60 s of seen time; more for a file above 62 MB, by its
  size.
- `joinedOf(pieces, line) -> Promise<Blob>` - the pieces as one PLY (`joined-splat.ts`), turned
  for editors (`../splat-view/editor-frame.ts`). Rejects in the same way, after 30 s a piece.

## Invariants & assumptions

- The library (1.1 MB, 0.3 packed) is fetched with the worker, so only when somebody
  saves or exports.
- The worker is ended in every case, and its memory goes back.

- **Errors of the worker** are reported by the page with the worker's stack
  (`reportWorkerErrors`, the framework's `utils/app-monitor.ts.md`).

## Tests

`spz-spawn.test.ts`: the address, each way to fail, the end of the worker.
