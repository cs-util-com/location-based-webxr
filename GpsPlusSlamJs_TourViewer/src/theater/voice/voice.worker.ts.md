# voice.worker.ts

## Purpose

The voice's module worker: `voice-service.ts` behind `postMessage`. The device seam, not unit-tested.

## Public API

- None: it speaks `voice-protocol.ts`. `voice-workshop.ts` opens it.

## Invariants & assumptions

- Only this file reaches the library, so a page downloads it with the first changed voice: 109 kB, 48 kB compressed.
- The Vite dev server finds the library only then, and with an empty cache reloads the page once.

## Example

```ts
new Worker(new URL("./voice.worker.ts", import.meta.url), { type: "module" });
```

- **Errors:** what nobody caught here goes to the page with its stack
  (`forwardWorkerErrors`, the framework's `utils/worker-errors.ts.md`).

## Tests

- None. `voice-service.test.ts` tests what it runs.
