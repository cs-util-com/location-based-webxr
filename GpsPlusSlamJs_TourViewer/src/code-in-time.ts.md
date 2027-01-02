# code-in-time.ts

## Purpose

The one limit for code that the AR page loads late: the editing in AR (`ar-edit-loader.ts`) and the Worker that makes a picture smaller (`ar-edit/ar-smaller-picture.ts`). On a weak signal a request can hang without an error, and whatever waits for it would stay disabled.

## Public API

- `LOADED_WITHIN_MS`: 20 000, the longest wait of one call.
- `inTime(work, late?)`: the answer of `work` or its own error, or a `HostOutOfReach` once the limit has passed; `late` runs just before that. `work` itself goes on, and what it brings later is the caller's to keep or to drop.
- `HostOutOfReach`: the error for "asking again can help": the host did not answer, or the code did not come in time.

## Invariants & assumptions

- It imports nothing. The loader brings `ar-edit/` by `import()`, so a module of `ar-edit/` that imported the loader would close a circle.
- No timer stays behind once `work` has ended.

## Example

```ts
const part = await inTime(import("./ar-edit/index.js"));
```

## Tests

`ar-edit-loader.test.ts` (an answer and code that do not come in time, the full wait of each call) and `ar-edit/ar-smaller-picture.test.ts` (the Worker's file and its page side stall, and nothing happens before the limit).
