# free-storage.ts

## Purpose

One reading of `navigator.storage.estimate()` for every low-storage warning: the Tour Viewer's warning before an authoring recording, and the Recorder's space check before Start and before it rewrites a zip.

## Public API

- `freeStorageBytes(estimate: StorageEstimate | undefined): number | null`
  - `quota - usage`, never below 0;
  - null when either number is missing or not finite.

## Invariants and assumptions

- The estimate is this origin's quota, not the disk's free space, so callers only warn on it and never block.
- Null means "nothing known": the caller says nothing rather than raise a false alarm.

## Example

```ts
const free = freeStorageBytes(await navigator.storage.estimate());
if (free !== null && free < needed) showWarning();
```

## Tests

`free-storage.test.ts`: the difference, the floor at 0, and null for a missing, partial or non-finite estimate.
