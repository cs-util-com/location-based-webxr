# `recording/unfinished-recordings-app.ts`

## Purpose

Binds `unfinished-recordings.ts` to this page: the app's OPFS folder (`gps-plus-slam/`), the list store, `navigator.locks`, this page's own folder locks, the kept file handles (IndexedDB) and the storage's current session.

## Public API

- `loadUnfinishedRecordings()`: `loadUnfinished` over the page (the setup screen's list loads through it).
- `releaseRecordingFolder(ref, proof)`: `releaseUnfinished` over the page. Never rejects.
- `bindRecordingActive(probe)`: `main.ts` binds whether the page is recording now (from the recorder store), so a release refuses the folder it is recording into. Until bound, the page counts as not recording.
- `countRecordingFiles(ref)`: the folder's file count, or null when it cannot be read (Stop takes it before the zip is built, as the proof's `filesInZip`).
- `keepZipOnly(ref, zip, { inDoubt }?)`, `recallZipOnly(ref)`: `storage/zip-only-entries.ts` over the page: keep what only the zip of `ref` has (rejects when it is not all kept; with `{ inDoubt: true }` a sign stays then), and give it to a completion (never rejects; empty also when it cannot be read or looked for, and the release looks again).
- `openRecording(ref)`: the recording's folder and its scenario folder (null for the flat layout), or null when the folder is gone; the unfinished-zips sheet builds a completion from it.

## Invariants

- The current session is the one `scenario-storage.ts` records into; its handles are dropped through the framework's `resetSessionHandles` before its folder is deleted.

## Tests

- `unfinished-recordings-app.test.ts`: `inDoubt` reaches the storage, so that a sign stays when nothing can be kept, and `recallZipOnly` gives nothing when the storage does not answer.
- The rules are tested in `unfinished-recordings.test.ts` and its property test; the callers mock this module (`recording-session-handlers.test.ts`, `pending-export-marks.test.ts`).
