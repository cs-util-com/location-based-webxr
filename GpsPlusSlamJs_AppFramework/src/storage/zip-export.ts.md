# ZIP Export Module

## Purpose

Exports OPFS session data as downloadable ZIP files. Also provides periodic sync to external file handles for crash safety during recording.

## Why ZIP?

1. **Universal format**: Readable by all OS archive utilities
2. **Single file**: Easier to share than folder of files
3. **Store mode**: No compression needed (images already compressed), fast packaging

## Library Choice: @zip.js/zip.js

Migrated from `fflate` to `@zip.js/zip.js` because:

1. **Streaming support**: Needed for periodic sync to external file handles
2. **Actively maintained**: Regular updates, good TypeScript support
3. **Web Worker support**: Built-in for non-blocking compression
4. **Append support**: Can prepend existing ZIPs for incremental updates

## Public API

### Types

```typescript
/** Result of a ZIP export operation (Issue #2+#3, 2026-02-06) */
interface ZipExportResult {
  blob: Blob; // The ZIP blob ready for download or sharing
  fileCount: number; // Number of files packaged in the ZIP
}
```

### List directory files with the zip writer's path mapping

`listDirectoryFiles(dirHandle): Promise<DirectoryFile[]>`

- Walks `dirHandle` depth first and returns `{ dirHandle, name, relativePath }` for every file using the exact relative-path mapping (`basePath/name`, no leading `/`) that `exportSessionHandleAsZip` and `streamSessionZipToFile` write into a session archive. Exported so callers that compare an OPFS session folder against a zip share one path-mapping implementation.
- Leaves out names that end in `.crswap`: Chromium lists the file a running `createWritable()` writes into beside the real one and renames it on close. A recording is packed while it writes, so such a name can be gone when it is read, which failed the whole archive with a `NotFoundError`.

### Stream a session ZIP into a file

`streamSessionZipToFile(sessionHandle, fileHandle, options?): Promise<StreamedZipResult>`

- Writes the session directory, then the contributors, then `options.carryOver` (`CarriedZipEntry { path, read() }[]`), each carried entry only when the rebuild did not write that path, and read only then (an older archive's images, which the rebuild writes again, are never inflated): what an older archive holds that cannot be produced again (`sparse/`, `qr/`, `diagnostics/`).
- Streams: zip.js writes each chunk to the file's writable through an adapter stream, so no whole-archive Blob is held. The writable itself is never handed to zip.js, because a locked stream cannot be aborted.
- Any failure aborts the writable (the browser discards the swap file and the file keeps its earlier content) and rethrows; only `close()` commits.
- `StreamedZipResult { fileCount, bytes, carried }`: `bytes` is what was handed to the file, which the caller compares with the file's size read back before it treats the archive as written.

### Export Session (flat layout)

```typescript
import { exportSessionAsZip } from './zip-export';

// Export a flat-layout session under sessions/ — returns blob + file count
const { blob, fileCount } = await exportSessionAsZip(
  'recording-2026-01-26_10-00-00utc'
);
```

### Export an already-resolved session handle

`exportSessionHandleAsZip(sessionHandle, options?)` is the layout-agnostic core.
Consumers with their own on-disk layout (e.g. the recorder, which nests sessions
under a named bucket) resolve their session directory handle themselves and call
this directly, so the framework owns the ZIP schema without knowing how the
handle was located.

```typescript
import { exportSessionHandleAsZip } from './zip-export';

const { blob, fileCount } = await exportSessionHandleAsZip(sessionHandle, {
  contributors: [myRefPointsContributor], // app-specific subdir, optional
});
```

### Download a file

```typescript
import { downloadZip, downloadBlob, PDF_FILE_TYPE } from './zip-export';

// Trigger browser download
const saved = await downloadZip(zipBlob, 'recording-2026-01-26.zip');
// false: the user dismissed the save picker and nothing was written

// Anything else: same picker-then-anchor path, a different filter
await downloadBlob(pdfBlob, 'tour-codes-3x-16cm.pdf', PDF_FILE_TYPE);
```

`downloadBlob(blob, filename, fileType, onWriteFailed?)` is the general form
(`onWriteFailed` tells that the picked file could not be written and a download
was started in its place, so the caller's own copy should stay);
`downloadZip` is the zip-shaped call its existing callers already make.
It was generalised when a second kind of file needed the same save path
(the Tour Viewer's printable sheet of QR codes): the picker's type filter
was the only zip-specific thing in it, and a second copy of the
picker-then-anchor dance is exactly the duplication this repo keeps
finding. `DownloadFileType` is `{ description, mimeType, extension }`;
`JSON_FILE_TYPE`, `PDF_FILE_TYPE` and `ZIP_FILE_TYPE` are all exported: the zip one was
private while `downloadZip` was its only caller, and stopped being so when
`share-or-download.ts` and the recorder needed to name the type without
going through `downloadZip`.

**`downloadZip` has no production callers left** (the Tour Viewer moved to
`shareOrDownloadZip`, the recorder to `shareOrDownloadBlob`). It stays
because it is part of the published package's surface, not because
anything here uses it.

### Sync to External File Handle

```typescript
import { syncToExternalZip } from './zip-export';

// Sync a flat-layout session to the user's chosen file — returns blob + file count
const handle = await window.showSaveFilePicker({ ... });
const { blob, fileCount } = await syncToExternalZip(handle, 'recording-...');
```

**This has no production caller.** It was written for periodic crash-safe syncing and the recorder's `storage/sync-manager.ts` never adopted it - that module imports only a logger. The sibling `downloadZip` is in the same position and says so a few lines above; both are kept for now as a deliberate decision to record rather than a live path to rely on.

## ZIP Structure

The exported ZIP mirrors the framework-owned OPFS session structure, plus any
subdirs written by caller-supplied extension contributors:

```
{session}.zip
├── session.json          # Session metadata
├── actions/
│   ├── 000001.json       # Redux actions
│   ├── 000002.json
│   └── ...
├── images/               # Captured images (legacy recordings: frames/)
│   ├── frame-000001.jpg
│   ├── frame-000002.jpg
│   └── ...
└── {contributor-subdir}/ # e.g. the recorder's refPoints/ — see ZipExportContributor
    └── ...
```

App-specific sections (e.g. the recorder's `refPoints/`) are written through the
`ZipExportContributor` seam (`options.contributors`), so the framework's ZIP code
never needs to know about them.

### Progress while packaging

`options.onProgress` is called after each session-directory file is added,
with `{ filesDone, filesTotal, bytesDone }` (`ZipExportProgress`). The
recorder uses it to show "Packaging N / M files" while the zip packs in the
background after Stop.

```typescript
await exportSessionHandleAsZip(sessionHandle, {
  onProgress: ({ filesDone, filesTotal }) => render(filesDone, filesTotal),
});
```

## Invariants

1. Uses @zip.js/zip.js library with `level: 0` (store mode, no compression)
2. File paths in ZIP match OPFS paths (relative to session root)
3. Binary data (frames) is preserved exactly
4. Download uses `showSaveFilePicker` when available, falls back to `<a download>`. The dialog's rejection is read by `classifyPickerRejection` ([picker-errors.ts](picker-errors.ts.md)): an error named `AbortError` is a dismissal (`false`, nothing written), anything else falls back. A write into the picked file that fails is read as before the pick and the write were split: named `AbortError`, `false`; otherwise the file is downloaded as well (pinned in `download-blob.test.ts`).
5. `syncToExternalZip` writes to the external file handle through
   `writeFileOrAbort` (a failed write is aborted, so the last good ZIP stays);
   so does `downloadBlob`'s save-picker path (Tour Viewer M6 E2 plan review
   #7, DEC-A3: both were hand-rolled without `abort()`).
6. Files are streamed one at a time into the ZipWriter (not accumulated in memory first). This keeps peak memory proportional to a single file, avoiding OOM on large recordings with many frames.
7. App-specific subdirs are appended via the `ZipExportContributor` seam after the framework-owned files; each contributor is confined to its declared subdir.
8. The session directory is listed first, then each file is added, so a progress report's `filesTotal` is exact from the first report without a second walk. The order of entries is the directory's own depth-first iteration order, as before. Contributor files are not counted and produce no report, so `filesDone` never exceeds `filesTotal`.
9. A throwing `onProgress` listener is logged and ignored: the archive is the product, the report only decoration.

## Error Modes

| Error                     | Cause                                                                                          | Recovery                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| "Session not found"       | Invalid session name                                                                           | Check session exists                                |
| AbortError                | User cancelled save dialog                                                                     | `downloadZip` resolves `false`; nothing was written |
| "relative path is unsafe" | A contributor path fails `assertSafeZipEntryPaths` ([zip-entry-path.ts](zip-entry-path.ts.md)) | Fix the contributor; no partial archive is kept     |

## Dependencies

- `@zip.js/zip.js`: ZIP library (actively maintained; supports streaming, Web Worker integration, and incremental updates)

## Tests

- Unit tests: `zip-export.test.ts` (including the `onProgress` reports, contributor files excluded, a throwing listener)
- Streamed write: `zip-export-stream.test.ts` (session, contributor and carried entries in the file, a carried path the rebuild produced not duplicated, `bytes` equal to the stored size; a failed write aborted with the earlier content kept)
- Property tests: `zip-export.property.test.ts` (for random session trees: +1 per file, one exact total, byte sum, archive entries unchanged)
- Uses OPFS mocks to populate session data
- Verifies ZIP structure by unzipping with `@zip.js/zip.js`
