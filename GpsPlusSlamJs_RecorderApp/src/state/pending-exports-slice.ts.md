# `state/pending-exports-slice.ts`

## Purpose

The setup screen's view of the not-yet-packaged list: the entries loaded
from `storage/pending-exports.ts` and which one, if any, is being packaged
right now. Mounted as `pendingExports` in the recorder store and never
persisted into a recording.

## Public API

- `PendingExportsState`: `{ entries, busySession }`.
- `pendingExportsLoaded(entries)`: replace the entries (invalid ones are
  dropped). Clears `busySession` when that session is no longer listed.
- `recoveryStarted(sessionName)`: mark one row busy. Ignored while another
  row is busy or when the session is not listed.
- `recoveryEnded()`: clear the busy row.
- `selectPendingExports(state)`: the slice, or its initial state when the
  store has none.
- `pendingExportsReducer`.

## Invariants and defensive measures

- At most one row is busy, and only a listed one.
- The payload is checked with `isPendingExport`, so a bad file never puts a
  bad row on screen.

## Tests

- `pending-exports-slice.test.ts`: each action and its guards.
- `pending-exports-slice.property.test.ts`: over random action sequences,
  the busy row is null or listed, and every entry is valid.
