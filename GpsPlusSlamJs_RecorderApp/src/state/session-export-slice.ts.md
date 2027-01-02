# `state/session-export-slice.ts`

## Purpose

The store state of the end of a recording: which step of Stop is running,
and the background packaging of the session zip (packaging, ready, failed),
with its progress and the finished zip's stats. The Stop button label and the
summary's numbers of the zip (`ui/session-export-view.ts`) and its actions
(`ui/end-page-model.ts`) are drawn from it, so every view reads one source.

## Public API

- `STOP_STEPS` / `StopStep`: `'stopping' | 'saving' | 'closingAr' | 'done'`.
- `PackagingStatus` (module-private type): `'idle' | 'packaging' | 'ready' | 'failed'`.
- `SessionExportState`: `stopStep`, `packaging`, `sessionName`, `zipFilename`,
  `filesDone`, `filesTotal`, `zipSizeBytes`, `zipFileCount`, `qrAnchors`,
  `error`, `delivered`, `shared`, `doubted`.
- Actions:
  - `stopStepReached(step)`: moves forward only; an unknown step is ignored.
  - `stopReset()`: back to no step (a Stop that threw).
  - `packagingStarted({ sessionName, zipFilename })`: only from `idle` or
    `failed` (a retry), both names non-empty; resets the counts.
  - `packagingProgressed({ filesDone, filesTotal })`: integers, monotonic,
    `filesDone <= filesTotal`, only while packaging.
  - `packagingSucceeded({ zipSizeBytes, zipFileCount, qrAnchors })`: valid
    counts only, only while packaging.
  - `packagingFailed({ error })`: an empty error becomes `Unknown error`.
  - `zipExtended({ sessionName, zipSizeBytes, zipFileCount })`: the ready zip of
    that session has more in it now (the photo positions); ignored otherwise.
  - `zipDelivered(sessionName)`: the ready zip of `sessionName` left the
    device (a delivered share or download, or the picked save file);
    ignored unless `ready` and unless it names the slice's session (a
    share resolves long after its tap, and a late one must never mark
    another recording's zip delivered). A new
    packaging clears it. `ui/session-export-view.ts` asks before leaving a
    ready summary until this is set.
  - `zipShared(sessionName)`: the same, by the Share button (a share or the
    download in its place); sets `shared` too. A write to the picked save file
    sets only `delivered`, so a page never says "shared" of a zip nobody shared.
  - `zipDoubted(sessionName)`: the browser kept its copy, because the written
    file did not prove to hold all of it; sets `doubted`, under the same
    conditions. It takes nothing of `delivered` back. The page after the
    recording then keeps Share as its main button.
- `sessionExportReducer`, and `selectSessionExport(state)`, which returns the
  initial state when the slice is missing (test stores, early reads).

## Invariants and defensive measures

- Every reducer validates its payload and ignores what it cannot accept, so a
  bad dispatch never puts the UI in a state the view cannot draw.
- `ready` is reachable only from `packaging`: Share is never enabled for a
  zip that was not built in this run.
- `delivered` is true only while `ready`, and only after a delivery naming
  the slice's session, so leaving the summary without a question always
  means THIS built zip left the device.
- The Blob is NOT in the store (not serialisable); it lives in
  `SessionRuntime.keptZip` tagged with the session it was built from, and
  the share handler refuses it when that name differs from the slice's.
- The slice is not persisted (not in the store's persisted prefixes): it
  describes this page's work, and a reload has no job in flight. Pinned by a
  test in `recorder-store.test.ts`.

## Example

```ts
store.dispatch(packagingStarted({ sessionName, zipFilename }));
store.dispatch(packagingProgressed({ filesDone: 3, filesTotal: 40 }));
store.dispatch(packagingSucceeded({ zipSizeBytes, zipFileCount, qrAnchors }));
selectSessionExport(store.getState()).packaging; // 'ready'
```

## Tests

- `session-export-slice.test.ts`: each action's accepted and refused inputs,
  forward-only steps, retry from `failed`, a late delivery naming another
  session ignored, a share told from another delivery, a doubted file.
- `session-export-slice.property.test.ts`: random action sequences keep the
  progress in range and monotonic, reach `ready` only via `packaging`, and
  move the steps forward only, and mark a zip delivered only while ready
  and only by a delivery naming its session.
