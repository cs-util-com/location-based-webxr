# `storage/pending-exports.ts`

## Purpose

The durable list of recordings whose zip is not known to be complete.
Start adds the recording when its folder exists, Stop refreshes it before
the summary shows, and it is removed only when the recording's browser
copy is released: after a size-verified write of its whole zip to a picked
file, or after the user confirmed the loss (see
`recording/unfinished-recordings.ts`). A share or download does not remove
it. A page that closes or crashes at any point leaves the recording listed.
The setup screen's unfinished-zips sheet reads it (`recording/unfinished-sheet-actions.ts`, through `unfinished-recordings.ts`).

The list is one JSON file in OPFS, `gps-plus-slam/pending-exports.json`:
`{ "version": 1, "entries": [{ "sessionName", "scenarioName", "recordedAt", "fileName"?, "released"? }] }`.

## Public API

- `PendingExport`: `{ sessionName, scenarioName, recordedAt, fileName?, released? }`.
  `recordedAt` is the start time written at Start, replaced by the end time
  at Stop (an entry of a recording interrupted before Stop keeps the start
  time). `scenarioName` is `''` for a recording of the legacy flat
  `sessions/` layout; only an entry marked `released` on its way out
  names one (such a recording is otherwise listed by the folder scan
  alone). `fileName` is the name of the zip file the user picked (its
  handle is kept in `picked-zip-handles.ts`). `released` marks a release
  under way: its proof was given, and the next load finishes it.
- `PENDING_EXPORTS_FILE`: the file name.
- `isPendingExport(value)`: the shape check (names follow `isFolderName`
  of `session-folders.ts`, the one path-part rule; `recordedAt` is a
  finite epoch ms, at least 0).
- `readPendingExportsFile(text | null)`: `{ entries, intact }`. Never
  throws. `intact` is false when text is there but is not a list file (not
  JSON, or no `entries` array); invalid entries inside an intact file are
  dropped.
- `parsePendingExports(text | null)`: just the entries.
- `corruptCopyName(at)`: `pending-exports.corrupt-<at>.json`.
- `withPendingExport(list, entry)` / `withoutPendingExport(list, ref)`:
  pure updates (one entry per recording, newest last, at most 200). A
  recording is its scenario and session name together (`sessionLockKey`):
  two scenarios may hold a session of one name. Reading a file keeps at
  most 200 too, and dedupes the same way (the last note of a recording
  wins and moves to the end, newest last) in one linear pass, so a file
  of any size reads quickly.
- `withReleasedExport(list, entry)`: the entry marked released (added when
  the recording had none). A later note of the same recording drops the
  mark.
- `createPendingExportStore(getAppDir, now?)`: `{ list, add, markReleased, remove }`
  over a directory handle. `add` rejects an invalid entry; `remove` takes
  a `{ scenarioName, sessionName }` ref.
- `pendingExportStore`: the app's instance over the OPFS root.

## Invariants and defensive measures

- Read-modify-writes are serialised on one promise chain, so a removal that
  races an add cannot drop it.
- A missing file reads as an empty list; other read errors reject, so the
  caller can show them instead of silently treating the list as empty.
- Names are validated before they are trusted as folder names, since the
  file can be edited or left over from another build.
- An unreadable file is not silently overwritten: before the next write
  replaces it, its text is copied to `corruptCopyName(now())` and a warning
  is logged, so entries it may hold can still be found. A failed copy is
  logged as an error and the write goes ahead (the recording being noted
  would otherwise be the one lost).
- The list is capped at 200 entries, far above any real backlog. Dropping
  the oldest at the cap (on a note, or on reading an oversized file) is
  never silent: one warning names the 10 newest dropped sessions (just
  below the cut, the likeliest still wanted), oldest first, and counts the
  older ones before the names ("N older not named, then <names>"), so the
  count cannot be read as "older than the last name" and the warning's
  length stays bounded; their files stay in OPFS. Reading does not rewrite
  the file, so an oversized file warns again on every read (each store
  swap reloads the list) until the next note rewrites it capped. A file
  over the cap is not expected in practice, so the repeat is accepted
  rather than tracked.
- Writes go through the framework's `writeFileOrAbort`, which aborts the
  writable on failure so no half-written file replaces the old one.

## Example

```ts
await pendingExportStore.add({
  sessionName,
  scenarioName,
  recordedAt: endTime,
});
// ... a release goes through recording/unfinished-recordings.ts, which
// marks the entry released, deletes the folder, then removes the entry.
```

## Tests

- `pending-exports.test.ts`: parsing drops malformed entries, one entry per
  session, the last note of a session wins on read, a 20 000-entry file
  read fast and capped with a bounded warning, the cap and its one warning
  naming the dropped entries, add / list / remove through a fake directory, concurrent writes,
  a failed write, an invalid entry, a corrupt or foreign file kept aside
  (and the write when the copy fails), the intact flag, the picked file
  name kept, the released mark set and dropped by a new note.
- `pending-exports.property.test.ts`: one entry per session against a
  reference set, round-trips; reading a file equals noting its entries in
  order, with junk and valid entries broken in exactly one field mixed in,
  once on short files (the dedupe cases) and once on files that always hold
  more than 200 distinct sessions (the cap, by construction); a valid
  entry broken in one field is rejected and never read; parse never throws
  on arbitrary text.
