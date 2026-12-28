# photo-poses-worker.ts

## Purpose

The worker side of the photo poses for an app's worker shell. It re-exports the library's `gps-plus-slam-js/photo-poses-worker` entry, so an app depends on the framework only, and the calculation never lands in a page's bundle.

## Public API

- `runPhotoPosesWorker(scope)`: makes the calling worker the photo pose worker. An app's module worker calls it once with `self`. It does nothing until the page's message brings a valid license key.
- The scope it takes is the part of a worker's global scope it uses (`postMessage`, `onmessage`); `self` in a module worker satisfies it as it is.

## Invariants & assumptions

- A pure re-export with no logic of its own. It is a dist entry (`config/tsdown.config.ts`), so an app's deep import resolves at runtime.
- **Start the worker from an address of its own, not from a `blob:`.** A `blob:` worker inherits the page's security policy, which can switch WebAssembly off in it without an error; the calculation then takes several times as long.
- The page's half is [photo-poses.ts.md](photo-poses.ts.md).

## Examples

```ts
// the app's photo-poses.worker.ts
import { runPhotoPosesWorker } from 'gps-plus-slam-app-framework/ar/photo-poses-worker';
runPhotoPosesWorker(self);
```

## Tests

- None of its own: it holds no logic. `photo-poses.test.ts` checks that the page's half does not import it.
