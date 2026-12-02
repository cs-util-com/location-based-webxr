# `storage/zip-append.ts`

## Purpose

In-place ZIP appender built directly on the ZIP binary format (PKWARE APPNOTE, independent of `@zip.js/zip.js` internals). Lets a caller append missing files to an existing ZIP via `FileSystemFileHandle.createWritable({ keepExistingData: true })` and `seek()`, avoiding recompression and keeping peak disk space near 2x the archive size instead of ~3x.

## Public API

- `inspectZipDirectory(file: Blob): Promise<InspectZipDirectoryResult>`:
  - Reads the tail EOCD record (and Zip64 locator + Zip64 EOCD when present) and parses the central directory without inflating any entry.
  - Returns `{ kind: 'ok', fileSize, cdOffset, cdSize, cdBytes, entryCount, entries, isZip64 }` where `entries` maps each normalized file path (no leading `./`) to its unique `uncompressedSize` (`null` on duplicate path with conflicting sizes).
  - Returns `{ kind: 'fallback', reason, message }` for:
    - `'unreadable-directory'` (missing EOCD, truncated/invalid CDFH, trailing bytes, or exceeds 200 000 entries / 32 MiB directory cap);
    - `'encrypted'` (general purpose bit 0 or 6 set, or WinZip AES method 99);
    - `'split-archive'` (multi-disk archive);
    - `'zip64-mismatch'` (Zip64 sentinels without locator, invalid/truncated Zip64 EOCD or extra field, or disagreement between Zip64 EOCD and standard EOCD).
- `appendEntriesToZipFile(fileHandle, dir, newEntries, options?): Promise<AppendEntriesResult>`:
  - Opens `fileHandle.createWritable({ keepExistingData: true })` and `seek(dir.cdOffset)`.
  - If `createWritable({ keepExistingData: true })` or `seek()` is unavailable or rejected by the browser, aborts and returns `{ kind: 'fallback', reason: 'unsupported-writable', message }`.
  - Otherwise writes each new entry's store-mode local file header + bytes (with IEEE 802.3 CRC-32 and UTF-8 flag), copies `dir.cdBytes` byte for byte, appends the new central directory headers, writes updated end records (Zip64 when the original used Zip64 or counts/offsets require it), truncates if shorter than the old file (e.g. a long old archive comment), and closes.
  - Any write error after `seek()` calls `writable.abort()` and rethrows, leaving the original file unchanged.

## Invariants and defensive measures

- Never reads or modifies any byte before `dir.cdOffset`: every existing local header and compressed payload remains byte-identical.
- Old central directory records are copied byte for byte so existing compression methods, timestamps, and extra fields stay untouched.
- Every new entry path is validated through `assertSafeZipEntryPaths`.
- `abort()` is always called on failure so the browser discards its swap file.

## Tests

- `zip-append.test.ts`: in-place append preserving old bytes before `cdOffset`, every fallback reason (`unreadable-directory`, `encrypted`, `split-archive`, `zip64-mismatch`, `unsupported-writable`), and mid-write abort leaving the original file unchanged.
- `zip-append.property.test.ts`: fast-check property test over random old zips (stored and deflated entries, with and without Zip64) and random sets of appended files asserting zip.js reads every entry, bytes before `cdOffset` are byte-identical, and appended entries match input bytes.
