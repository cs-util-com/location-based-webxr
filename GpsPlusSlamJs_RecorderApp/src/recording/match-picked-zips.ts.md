# `recording/match-picked-zips.ts`

## Purpose

Matches recording folders in browser storage (OPFS) against zip files picked from the phone (either a read-only folder via `showDirectoryPicker({ mode: 'read' })` or multiple files via `showOpenFilePicker({ multiple: true })`), without reading whole zips into memory or modifying any file.

## Public API

- `collectZipSourcesFromDirectory(dir, signal?)`: walks `.zip` files in `dir` and nested folders (up to depth 3), returning read-only `PickedZipSource` items with `writableHandle: null`.
- `zipSourcesFromPickedFiles(handles)`: wraps handles returned by `showOpenFilePicker({ multiple: true })` with `writableHandle` preserved so "Complete" can ask write permission on the matched file first.
- `matchPickedZips(sessions, zips, options?)`: indexes sessions by `actions/000001.json` (`readSessionFirstAction` from `complete-zip.ts`), opens each zip once under `PICKED_ZIP_LIMITS`, inflates only `actions/000001.json` (`readZipFirstAction`), verifies byte equality (`matchFirstAction`), and compares every file of a matched session folder (`listSessionFiles`) against the central directory's `uncompressedSize` (`zipEntrySizes` from `complete-zip.ts`, the map the in-place append also checks its parser against). Reports progress during session indexing, while reading matched session files, and per zip via `onProgress`, emits upgrades via `onMatch`, stops cleanly when `signal` aborts (each pending session open and zip read is raced against the signal, so a read that never answers cannot hold a cancelled scan, and what it answers later is dropped, `onMatch` included), and returns `comparedKeys` plus `uncomparable`. `comparedKeys` is an indexing result, not proof that a zip was compared: it holds every session indexed by a readable first action, whether or not a zip of its own was found. It does not say every picked zip was read: an unreadable zip is skipped and counted in `unreadable`, and a cancelled scan returns with `cancelled: true` before its later zips, so a caller settles cards from `comparedKeys` only for a finished, uncancelled scan (the recorder's sheet does). `uncomparable` holds the sessions skipped, with reason `'folder-unreadable'`, `'no-first-action'`, or `'ambiguous'` when more than one session shares byte-equal first actions. A session whose folder read fails moves from `comparedKeys` to `'folder-unreadable'`, and the zip being checked is skipped for it; its next zip reads the folder again. At the end of an uncancelled scan the session moves back only when its best match is a full `complete` (not end-marker-only), which the skipped zip cannot beat; with a lesser match the skipped zip may have been better, so the session stays `'folder-unreadable'` and its card is not settled by this scan. Each `ZipMatchOutcome` carries the `source` it was read from, so a caller can read the same zip again (the sheet does before Free).

## Invariants and defensive measures

- Content identity only: filenames are never used for matching. A zip without `actions/000001.json` or a session whose own `actions/000001.json` is missing, empty, or unreadable never matches.
- Exact size comparison: a zip entry with the right relative path (`zip-export.ts` mapping) counts as found only when its central-directory `uncompressedSize` equals the OPFS file's `size`, and duplicate paths with conflicting sizes never match. Completeness is a central-directory metadata check (end-of-archive record, entry path, and uncompressed size), not a payload CRC or content read. A zip that misses only the highest-numbered `actions/NNNNNN.json` (the zip has no entry under that path; an entry with another size does not count as missing) whose content parses as `{ type: endSession.type }` with no extra keys counts as `complete` with `endMarkerOnly: true`.
- Read-only: matching never writes to any picked file or deletes any OPFS folder. Zips from a picked directory never carry a `writableHandle`.
- Best match wins: if multiple picked zips belong to one session, a complete match always beats an incomplete one, and more matched files beat fewer.
- Bounded reads: each zip is opened under `PICKED_ZIP_LIMITS` and `DecompressionBudget.forArchive(file.size)`; invalid or unreadable zips are counted in `unreadable` and skipped, whereas an OPFS read failure in `listSessionFiles` is logged and isolated to that session without marking the zip unreadable.

## Tests

- `match-picked-zips.test.ts`:
  - classifies complete, missing-images, missing-files (including wrong size), unmatched, and missing-first-action sessions;
  - tests older recorder zip layouts (`frames/`, `scenarioName`, wrapped root directory, `actions.jsonl`) without breaking or false-matching;
  - keeps the complete match regardless of zip order when multiple zips share a session identity;
  - reports per-zip progress and stops cleanly on cancel while keeping earlier matches;
  - settles a cancelled scan at once while a session open or a zip read never answers, and drops a match whose zip read answers after Cancel;
  - keeps directory-picked zips read-only (`writableHandle: null`) and preserves handles from multi-file picks;
  - verifies via a `File.slice` spy that matching a multi-megabyte zip reads only central directory and `actions/000001.json` slices (< 128 KiB, never touching the image payload);
  - isolates `listSessionFiles` OPFS failures to the failing session without marking the zip unreadable or skipping sibling sessions, restores a session to `comparedKeys` when a later folder read gives a complete match, and keeps it uncompared when a complete zip was skipped and the later zip is incomplete or misses only the end marker;
  - round-trips a fake session through the real `exportSessionHandleAsZip` writer and expects `matchPickedZips` to report it complete;
  - covers end-marker-only matches and rejections (extra keys, non-final end marker, second missing file, size-mismatched end marker, missing earlier action while highest is bare end marker, and two filenames sharing the highest action number) as well as `allExistingSizesMatch`.
- `match-picked-zips.property.test.ts`:
  - fast-check property test (with fixed seed) driving `createUnfinishedSheetActions` (`matchFolder`, `askFreeComplete`, `confirmFreeComplete`) over random sets of fake OPFS sessions and fake picked zips (complete, missing-end-marker with bare-end / extra-keys / non-final-end / gps, missing-end-marker-and-image, missing image, missing action, wrong size, other session, older layout, unreadable, without `actions/000001.json`, confirmed vs unconfirmed) asserting that a folder is deleted only when its matched zip holds every file with equal size (or misses only the bare highest-numbered `recording/endSession` marker), metadata exists, and the user confirmed through the sheet's dialog.
