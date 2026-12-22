# `recording/recording-size-warning.ts`

## Purpose

Joins the storage's byte count to the store and the one warning a recording
shows when it nears the size the tour viewer and the splat trainer open.

## Public API

- `countRecordingBytes(store, warn) -> (bytes) => void`: the listener for
  `ScenarioWrappingStorageBackend`'s `onBytesWritten`. Adds the bytes to the
  `recordingSize` slice and calls `warn` when `selectSizeWarningDue` says so,
  once per recording.
- `SIZE_WARNING_MESSAGE`: the text, with the limit from the framework's
  `DEFAULT_ARCHIVE_LIMITS`.

## Invariants

- Never blocks and never stops a recording.
- The rule (when, how often) lives in `state/recording-size-slice.ts`; this
  module holds no state.
- The warning is marked as shown before it is shown, so a `warn` that throws
  is not repeated at every file.

## Example

```ts
const count = countRecordingBytes(store, (message) =>
  showToast(message, { duration: TOAST_DURATION_ERROR })
);
new ScenarioWrappingStorageBackend({ onBytesWritten: count });
```

## Tests

`recording-size-warning.test.ts`, with the real store and storage backend on
a fake file system: written actions and photos are counted, one warning at
the write that nears the limit, the text. `main.test.ts` pins that the live
storage is counted in the live store.
