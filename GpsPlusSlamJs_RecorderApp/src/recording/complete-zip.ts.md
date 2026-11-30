# `recording/complete-zip.ts`

## Purpose

Completes an unfinished recording's zip: writes the whole recording from its browser copy (OPFS) into the zip file on the phone, so the zip no longer misses what the last 60 s sync did not reach. The caller deletes the browser copy only on the proof this returns (`recording/unfinished-recordings.ts`).

## Public API

- `zipIdentity(picked, sessionHandle)`: `'empty' | 'same' | 'other'`.
  - `same`: the picked zip holds an `actions/000001.json` byte-equal to the session's own.
  - `other`: anything else, a file that is no zip and a session without a first action included.
- `completeZip(target, request)`: `CompleteOutcome`. Never rejects. Call it in the user's click (the permission request and the pickers need the gesture).
  - `target` `same-file`: the kept handle's `requestPermission({ mode: 'readwrite' })` first; then the open dialog (`pickWritableFile`); where the browser has no open dialog, the save dialog.
  - `target` `new-file`: the save dialog (`pickSaveFile`) with `request.suggestedName`.
  - `request`: `sessionHandle`, `storedHandle`, `suggestedName`, `contributors` (the same sections the 60 s sync writes, `zip-contributors.ts`), `prepare` (run before the build: the orphan `session.json` rebuild, empty-file drops), `onProgress`, `win`.
- `CompleteOutcome`:
  - `written`: `{ handle, fileName, bytes, sizeReadBack, verified }`; `verified` is `sizeReadBack === bytes && bytes > 0`.
  - `wrong-file`: the picked file holds another recording's zip; nothing was written.
  - `cancelled`, `unavailable`: no file; nothing was written.
  - `failed`: `{ message }`; the picked file keeps its old content.

## Invariants and defensive measures

- Never another recording's zip: the identity check runs on the picked file before anything is written; `other` writes nothing.
- Never poorer than before: every entry of the old zip that the rebuild does not write (`sparse/`, `qr/`, `diagnostics/`, anything else) is carried over, read lazily from the old zip only when its path was not written.
- The zip is streamed into the file's writable (`streamSessionZipToFile`), which aborts on any failure, so the browser discards its swap file and the old zip stays as it was.
- The old zip is read while the new one is written: the browser writes into a swap file and replaces the file only at close.
- The picked zip's directory is read under `PICKED_ZIP_LIMITS` (200 000 entries, 32 MiB of directory): a recording's own zip holds one entry per image and per action, above the framework's default for downloaded tours, while a file that is no recording still cannot exhaust memory.

## Tests

- `complete-zip.test.ts`:
  - the identity of an empty file, the own zip, another zip, a zip without actions, a file that is no zip, and a session without a first action;
  - another recording's zip refused and byte-identical after;
  - `sparse/`, `qr/` and `diagnostics/` carried over, the size read back equal to the bytes written, progress reported;
  - the kept handle used before any dialog; the open dialog, then the save dialog, when its permission is refused;
  - a dismissed dialog is `cancelled`; a failed write is `failed` and keeps the old zip; a size read back that differs is not `verified`.
- `unfinished-recordings.property.test.ts` drives it with random sequences (see there).
