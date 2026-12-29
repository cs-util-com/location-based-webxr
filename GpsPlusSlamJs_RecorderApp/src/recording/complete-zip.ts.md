# `recording/complete-zip.ts`

## Purpose

Completes an unfinished recording's zip: writes the whole recording from its browser copy (OPFS) into the zip file on the phone, so the zip no longer misses what the last 60 s sync did not reach. The caller deletes the browser copy only on the proof this returns (`recording/unfinished-recordings.ts`).

## Public API

- `PICKED_ZIP_LIMITS`, `isFileEntry`, `readSessionFirstAction`, `readZipFirstAction`, `matchFirstAction`, `zipEntrySizes` (each path of a zip's file entries to its uncompressed size, null when the path occurs twice with different sizes): the shared identity primitives that both `zipIdentity` and batch zip matching (`match-picked-zips.ts`) use so one rule decides zip ownership everywhere.
- `zipIdentity(picked, sessionHandle)`: `'empty' | 'same' | 'other' | 'unknown' | 'unreadable'`.
  - `same`: the picked zip holds an `actions/000001.json` byte-equal to the session's own.
  - `other`: any other zip, including a zip without a first action.
  - `unknown`: a readable zip for a session whose own `actions/000001.json` is missing, empty or unreadable, so the recorder cannot tell whether the zip is the recording's own.
  - `unreadable`: a non-empty file that does not read as a zip. It may be this recording's own zip, damaged, so it is told apart from `other`; it is not overwritten either.
- `completeZip(target, request)`: `CompleteOutcome`. Never rejects. Call it in the user's click (the permission request and the pickers need the gesture).
  - `target` `same-file`: the kept handle's `requestPermission({ mode: 'readwrite' })` first (skipped when its file is gone: a `NotFoundError` from a zip copied off the phone and deleted there); then the open dialog (`pickWritableFile`); where the browser has no open dialog, the save dialog.
  - `target` `new-file`: the save dialog (`pickSaveFile`) with `request.suggestedName`. When the file it gives is empty, the kept handle is read, without asking a permission, as the old zip to carry over; only when it reads and is this recording's own.
  - `request`: `sessionHandle`, `storedHandle`, `suggestedName`, `contributors` (the same sections the 60 s sync writes, `zip-contributors.ts`), `zipOnly` (what only the recording's zip had, when the browser kept it before that zip was written to again: written like the contributors, and instead of one for the same folder), `prepare` (run before the build: the orphan `session.json` rebuild, empty-file drops), `onProgress`, `win`.
- `CompleteOutcome`:
  - `written`: `{ handle, fileName, bytes, sizeReadBack, filesInZip, verified, carriedOver }`.
    - `carriedOver`: an old zip's entries, or what was kept of them (`zipOnly`), went into the file. False when it was written from the browser copy alone: the new file still holds `refPoints/` and derived `sparse/` from the sheet's contributors, but can still lack `qr/` and the in-memory session log (`diagnostics/`) that only the old zip holds, so the caller tells the user to keep both.
    - `filesInZip`: the session folder's file count, taken after `prepare` and before the zip is built. It is the release proof's `filesInZip`; a count taken by the caller before the call would miss the `session.json` that `prepare` writes, and the release would be refused as `grown`.
    - `verified`: `bytes > 0`, the size read back equals `bytes`, and the file, opened again, lists as many file entries as the build wrote. The size alone proves little (the bytes are counted at the sink, so they equal the size by construction); the entry count also proves the end-of-archive record is there.
  - `wrong-file`: the picked file holds another recording's zip; nothing was written.
  - `unknown-identity`: the session lacks a readable first action, so the picked zip cannot be verified; nothing was written.
  - `unreadable-file`: the picked file does not read as a zip; nothing was written.
  - `cancelled`, `unavailable`: no file; nothing was written.
  - `failed`: `{ message }`; the picked file keeps its old content.

## Invariants and defensive measures

- Never another recording's zip: the identity check runs on the picked file before anything is written; `other` writes nothing.
- Never poorer than before: when the picked file already holds this recording's zip, its central directory parses cleanly (`inspectZipDirectory` in `zip-append.ts`), both parsers count the same number of file records and map the same names to the same uncompressed sizes (zip.js names an entry from a Unicode Path extra field and counts a DOS directory attribute as a folder, the append parser reads neither, so any difference falls back; equal names alone are not enough, since two swapped names keep both name sets equal while each name has the other entry's size), and every entry the rebuild would write that is already present has the same uncompressed size, `completeZip` appends only the missing entries in place (`appendEntriesToZipFile` with `createWritable({ keepExistingData: true })` and `seek()`), preserving all old local headers, compressed bytes, and extra sections untouched. When the existing zip already holds `sparse/`, the `sparse` contributor is skipped on both the append path and the fallback rebuild so the zip's own recorded `sparse/` model is carried over unchanged; `sparse/` is derived only when the target zip has none. A `sparse/` from `zipOnly` is never skipped: it is the zip's own model, and the one in the zip may have been damaged since, which a new file would take over each time. In every other case (size mismatch, encrypted/split/unreadable/Zip64-mismatched directory, an entry whose header or data reaches the old central directory, `keepExistingData`/`seek` unsupported or refused, or a writable without `truncate`) it logs the reason and falls back to `streamSessionZipToFile` with carry-over. One case fails instead: when the file read again no longer has the size and `lastModified` the identity check read (`verifyZipFileSnapshot` in `zip-append.ts`, `stale-file`), it may now be another recording's zip, so `completeZip` returns `failed` and writes nothing. The append checks this after its writable opens and before an empty append answers; the rebuild checks it right before it opens its writable, on the fallback after an append and on an empty target alike.
- Both paths abort their writable on any failure, so the browser discards its swap file and the old zip stays as it was, and both verify via `readBack(handle)` (size read back and entry count).
- The old zip is read while the new one is written: the browser writes into a swap file and replaces the file only at close.
- The picked zip's directory is read under `PICKED_ZIP_LIMITS`, which is the framework's `ZIP_APPEND_DIRECTORY_LIMITS` (200 000 entries, 32 MiB of directory), so matching and the in-place append accept the same files: a recording's own zip holds one entry per image and per action, above the framework's default for downloaded tours, while a file that is no recording still cannot exhaust memory.

## Known limits

- An empty or missing first action file (for example a killed tab's unfinished first write) leaves the browser copy without a readable first action, so it has no identity: every readable non-empty zip is then `unknown`, and only "Save as a new file" or Accept loss remain for it. (The repair drops an empty file.)

## Tests

- `complete-zip.test.ts`:
  - the identity of an empty file, the own zip, another zip, a zip without actions, a file that is no zip, and a session without a first action;
  - another recording's zip refused and byte-identical after; a file that is no zip refused as `unreadable-file`, unchanged;
  - `filesInZip` counted after a `prepare` that writes `session.json`;
  - a file read back with the right size but no zip directory is not `verified`;
  - `sparse/`, `qr/` and `diagnostics/` carried over, the size read back equal to the bytes written, progress reported;
  - the kept handle used before any dialog; the open dialog, then the save dialog, when its permission is refused; the open dialog when the kept file is gone;
  - what the browser kept of the recording's zip (`zipOnly`) goes into a new file when that zip no longer reads, instead of a rebuilt `sparse/`, with `carriedOver: true`; a kept `sparse/` instead of the one of a zip that still reads;
  - a new file gets the kept zip's `qr/` and `diagnostics/` when the kept zip reads, and `carriedOver: false` when it does not;
  - a dismissed dialog is `cancelled`; a failed write is `failed` and keeps the old zip; a size read back that differs is not `verified`.
  - in-place append of only the missing entries; the rebuild when an entry differs in size, when the browser refuses `keepExistingData`, or when an archive comment holds a second end record; a file that changes after the identity check fails unchanged, on the append and on the rebuild after a refused append; an existing `sparse/` kept byte-identical, on the append and on the rebuild after the append fell back, without calling the `sparse` contributor;
  - the rebuild when zip.js and the append parser disagree: a Unicode Path field renaming the first action or another entry, the same names counted differently, different names for the same count (which would otherwise free the browser copy of a file zip.js cannot find), and two swapped names that give each name another size in each parser.
- `unfinished-recordings.property.test.ts` drives it with random sequences (see there), a `prepare` that rebuilds `session.json` included; every completion that writes cleanly must give a proof its release accepts.
