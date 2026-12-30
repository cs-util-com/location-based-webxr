# `storage/session-folders.ts`

## Purpose

The Recorder's recording folders in OPFS as one list across both layouts, `gps-plus-slam/scenarios/<scenario>/<session>/` and the legacy flat `gps-plus-slam/sessions/<session>/`: listing, opening, counting, the Web Lock of a folder, and the one delete this app does to a recording.

## Public API

- `APP_DIR`, `SESSION_LOCK_PREFIX` (`gps-plus-slam/`).
- `SessionFolderRef`: `{ scenarioName, sessionName }`; `scenarioName` is `''` for the flat layout.
- `isFolderName(value)`: a safe single path part (non-empty, at most 200 characters, no slash, not `.` or `..`).
- `sessionLockKey(ref)`: `scenarios/<scenario>/<session>` or `sessions/<session>`.
- `holdSessionFolder(locks, ref)`: hold the folder's lock for the page's life (`holdFolderLock`); remembers the key as this page's own. False when it could not be had.
- `ownSessionLockKeys()`: the keys this page holds.
- `listSessionFolders(appDir)`: every recording folder, scenarios first, then the flat layout. A folder counts as a recording when it holds `actions/` or `session.json`.
- `openSessionFolder(appDir, ref)`, `openScenarioFolder(appDir, ref)`: the folder, or null when gone.
- `countFolderFiles(folder)`: how many files under it its zip has to hold: all but the browser's files of unfinished writes, by the same walk as `listSessionFiles`.
- `listSessionFiles(folder, onFile?)`: the same files as `{ relativePath, size, isImage }`, delegating the walk and relative-path mapping to `listDirectoryFiles` in `zip-export.ts`; calls `onFile(filesRead)` after each file's metadata is read.
- `measureFolder(folder)`: `{ images, bytes }` under it (images are `.jpg`, `.jpeg`, `.png`, `.webp`), for the unfinished-zips sheet's cards.
- `deleteSessionFolder(appDir, ref)`: `'deleted'` or `'absent'`; removes `<session>` from its parent with `recursive: true`, then `<session>.zip-only` beside it, and nothing else. The file goes last, also when the folder is gone already, so a delete cut short in between is finished by the next one.
- `openZipOnlyFile(appDir, ref, { create }?)`, `removeZipOnlyFile(appDir, ref)`: that file, which holds what only the recording's zip has (`zip-only-entries.ts`).

## Invariants and defensive measures

- The delete rejects a ref that is no session folder: a scenario's `refPoints/` (every session's reference points, read at each Start) or an unsafe name.
- `refPoints/`, a stray folder without `actions/` or `session.json`, the Tour Viewer's `tour-viewer/` and the list files are never listed.
- An unreadable folder is left out of the list: neither listed nor deleted, the safe direction.
- The lock is taken BEFORE the folder is created (`scenario-storage.ts`), so another tab never sees a live folder unlocked.

## Tests

`session-folders.test.ts`: only recordings listed, both layouts; exactly one folder deleted, `refPoints/` and unsafe names refused, everything beside it kept; the file with what only the zip has going with its folder; folders opened and counted, lock keys named.
