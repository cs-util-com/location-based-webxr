# `state/pending-exports-slice.ts`

## Purpose

The setup screen's view of the not-yet-packaged list: the entries loaded
from `storage/pending-exports.ts` and which one, if any, is being packaged
right now. Mounted as `pendingExports` in the recorder store and never
persisted into a recording.

## Public API

- `PendingExportsState`: `{ entries, unlisted, busySession, readySession, progress, loadFailed }`.
  `loadFailed` is true after a load of the unfinished recordings failed:
  nothing is known about them then, which is not "nothing unfinished".
  `unlisted` is the recording folders in OPFS without a list entry
  (`UnlistedRecordingState`: `{ scenarioName, sessionName, recordedAt }`).
  `progress` is `{ filesDone, filesTotal }` of the busy row's zip build, or
  null.
  `readySession` is the row whose zip was packaged and waits for Share (the
  Blob is kept outside the store).
- `pendingExportsLoaded(entries)`: replace the entries (invalid ones and
  released ones are dropped). Clears `busySession` and `readySession` when
  that session is no longer listed or unlisted.
- `unlistedRecordingsFound(unlisted)`: replace the unlisted folders
- `unfinishedLoadFailed()`: set `loadFailed`; the rows on screen stay.
  (invalid ones dropped) and clear `loadFailed` (only a full load scans
  the folders). Clears
  `busySession` and `readySession` like `pendingExportsLoaded`.
- `recoveryStarted(sessionName)`: mark one row busy. Ignored while another
  row is busy or when the session is neither listed nor unlisted. Starting a row other than
  the ready one clears `readySession` (one kept zip at a time).
- `recoveryReady(sessionName)`: the busy row's zip is built; ignored for a
  row that is not busy.
- `recoveryProgressed({ sessionName, filesDone, filesTotal })`: the busy
  row's zip build moved on. Ignored unless `sessionName` is the busy row;
  integers only, `0 <= filesDone <= filesTotal`, never backwards.
  `recoveryStarted`, `recoveryEnded` and a busy row leaving the list
  clear it.
- `recoveryEnded(sessionName)`: clear the busy row and its progress; ignored
  unless `sessionName` is the busy row.
- `selectPendingExports(state)`: the slice, or its initial state when the
  store has none.
- `pendingExportsReducer`.

## Invariants and defensive measures

- At most one row is busy, and only a listed one; at most one is ready.
- The payload is checked with `isPendingExport`, so a bad file never puts a
  bad row on screen.
- The recovery outlives a store swap, so a job begun in an earlier store
  can report or end while another row is busy in the current one; naming
  the session in `recoveryProgressed` and `recoveryEnded` keeps that late
  job off the other row.

## Tests

- `pending-exports-slice.test.ts`: each action and its guards; unlisted
  folders kept apart from the entries, released entries hidden; a failed
  load marked until a full load clears it.
- `pending-exports-slice.property.test.ts`: over random action sequences,
  the busy row is null or listed, every entry is valid, and a progress is
  shown only on a busy row and always in range; an end or a progress that
  names another session than the busy one changes nothing.
