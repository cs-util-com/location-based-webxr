# spz-spawn.ts

## Purpose

Makes a splat's SPZ in a worker that ends with the work.

## Public API

- `spzOf(ply: Blob) -> Promise<Blob>` - rejects with the reason when the worker does not
  start, fails, or gives no answer in 60 s of seen time.

## Invariants & assumptions

- The library (1.1 MB, 0.3 packed) is fetched with the worker, so only when somebody
  saves or exports.
- The worker is ended in every case, and its memory goes back.

## Tests

`spz-spawn.test.ts`: the address, each way to fail, the end of the worker.
