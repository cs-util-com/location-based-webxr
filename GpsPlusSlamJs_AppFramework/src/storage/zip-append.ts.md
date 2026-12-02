# `storage/zip-append.ts`

## Purpose

In-place ZIP appender built directly on the ZIP binary format (PKWARE APPNOTE, independent of `@zip.js/zip.js` internals). Lets a caller append missing files to an existing ZIP via `FileSystemFileHandle.createWritable({ keepExistingData: true })` and `seek()`, avoiding recompression and keeping peak disk space near 2x the archive size instead of ~3x.

## Public API

- `ZIP_APPEND_DIRECTORY_LIMITS`: the directory caps (200 000 entries, 32 MiB of directory). The recorder reads picked zips under these same caps, so a zip its matcher accepts is never refused here for size.
- `inspectZipDirectory(file: Blob): Promise<InspectZipDirectoryResult>`:
  - Reads the tail EOCD record (and Zip64 locator + Zip64 EOCD when present) and parses the central directory without inflating any entry.
  - Returns `{ kind: 'ok', fileSize, fileLastModified, cdOffset, cdSize, cdBytes, entryCount, fileEntryCount, entries, isZip64 }`. `entryCount` counts every central directory record, directory records such as `actions/` included; `fileEntryCount` counts file records only. `entries` maps each normalized file path (no leading `./`) to its unique `uncompressedSize` (`null` on duplicate path with conflicting sizes).
  - Returns `{ kind: 'fallback', reason, message }` for:
    - `'unreadable-directory'` (missing or ambiguous EOCD, truncated/invalid CDFH, trailing bytes, non-ASCII CP437 entry filename without the UTF-8 flag, an entry whose local header and data do not end before the central directory, or exceeds the directory caps);
    - `'encrypted'` (general purpose bit 0 or 6 set, or WinZip AES method 99);
    - `'split-archive'` (multi-disk archive);
    - `'zip64-mismatch'` (Zip64 sentinels without locator, invalid/truncated Zip64 EOCD or extra field, or disagreement between Zip64 EOCD and standard EOCD).
- `appendEntriesToZipFile(fileHandle, dir, newEntries, options?): Promise<AppendEntriesResult>`:
  - Checks that the projected output central directory stays within `ZIP_APPEND_DIRECTORY_LIMITS` (entry count and byte length), returning `{ kind: 'fallback', reason: 'unreadable-directory', message }` before opening a writable if either cap would be exceeded.
  - Opens `fileHandle.createWritable({ keepExistingData: true })`, re-reads `fileHandle.getFile()` and requires the same `size` and `lastModified` as the inspected snapshot (aborting and returning `{ kind: 'fallback', reason: 'stale-file', message }` otherwise), then calls `seek(dir.cdOffset)`.
  - If `createWritable({ keepExistingData: true })`, `seek()` or `truncate()` is unavailable, or the browser rejects one of the first two, aborts and returns `{ kind: 'fallback', reason: 'unsupported-writable', message }`.
  - Otherwise writes each new entry's store-mode local file header + bytes (with IEEE 802.3 CRC-32 and UTF-8 flag), copies `dir.cdBytes` byte for byte, appends the new central directory headers, writes updated end records (Zip64 when the original used Zip64 or counts/offsets require it), truncates if shorter than the old file (e.g. a long old archive comment), and closes. `truncate` is required up front because without it the old end record would stay in the tail and a reader would find the old directory.
  - The result's `fileCount` counts file entries only (old file records plus the appended ones), which is what a read-back that skips directories counts.
  - The old archive comment is not carried over: the new end records have no comment. A rebuild drops it as well.
  - Any write error after `seek()` calls `writable.abort()` and rethrows, leaving the original file unchanged.

## Invariants and defensive measures

- Never reads or modifies any byte before `dir.cdOffset`: every existing local header and compressed payload remains byte-identical. An entry whose local header offset plus the fixed header, its name and its compressed size passes `cdOffset` makes the directory unreadable for append, since the write would overwrite it while copying its record unchanged.
- Old central directory records are copied byte for byte so existing compression methods, timestamps, and extra fields stay untouched.
- Every new entry path is validated through `assertSafeZipEntryPaths`.
- `abort()` is always called on failure so the browser discards its swap file.

## Examples

```ts
const snapshot = await fileHandle.getFile();
const dir = await inspectZipDirectory(snapshot);
if (dir.kind === 'ok') {
  const result = await appendEntriesToZipFile(fileHandle, dir, [
    {
      path: 'actions/000002.json',
      size: blob.size,
      read: () => Promise.resolve(blob),
    },
  ]);
  if (result.kind === 'appended') {
    // result.bytes and result.fileCount feed read-back verification.
  }
}
```

## Tests

- `zip-append.test.ts`: in-place append preserving old bytes before `cdOffset`, every fallback reason (`unreadable-directory`, `encrypted`, `split-archive`, `zip64-mismatch`, `stale-file`, `unsupported-writable`), ambiguous EOCD inside an archive comment, non-ASCII CP437 filenames, output directory cap checks, truncation when the output is shorter than the old file, a local header offset at the central directory, entry data running into the central directory, a writable without `truncate`, `fileCount` on an old zip with directory records, and mid-write abort leaving the original file unchanged.
- `zip-append.property.test.ts`: fast-check property test (with fixed seed and `checkCrc32: true`) over random old zips (stored and deflated entries, with and without Zip64) and random sets of appended files asserting zip.js reads every entry, bytes before `cdOffset` are byte-identical, and appended entries match input bytes.
