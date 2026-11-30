# revisit-worker.ts

## Purpose

The worker side of the revisit correction for an app's worker shell. It re-exports the library's `gps-plus-slam-js/revisit-worker` entry, so an app depends on the framework only, and a worker bundle never pulls in the main-thread side.

## Public API

- `runRevisitWorker(scope)`: makes the calling worker the revisit correction worker. An app's module worker calls it once with `self`. It does nothing until the client's first message brings a valid license key.
- The scope it takes is the part of a worker's global scope it uses (`postMessage`, `onmessage`); `self` in a module worker satisfies it as it is.

## Invariants & assumptions

- A pure re-export with no logic of its own. It is a dist entry (`config/tsdown.config.ts`), so an app's deep import resolves at runtime.
- The main-thread half is [revisit-correction-feed.ts.md](revisit-correction-feed.ts.md).

## Examples

```ts
// the app's revisit-correction.worker.ts
import { runRevisitWorker } from 'gps-plus-slam-app-framework/ar/revisit-worker';
runRevisitWorker(self);
```

## Tests

- None of its own: it holds no logic. The library tests the worker host; the feed tests and the RecorderApp's `ar/wire-revisit-correction.test.ts` use a fake worker in its place.
