# zip-reader.ts

## Purpose

Production-ready utilities for reading recording session ZIP files exported by the RecorderApp. Extracts Redux action JSON files and session metadata, enabling replay, import, and validation workflows.

## Public API

### `ZipSource` (type) and `toZipReader(source: ZipSource): ZipReader`

`ZipSource = Uint8Array | Reader<unknown>` is the input accepted by `readZipEntries`, `loadActionsFromZip`, `loadSessionMetadata`, and `loadEntriesFromSubdir`: either the full zip bytes (original behavior, byte-identical results) or any zip.js `Reader` (e.g. a ranged reader over a file descriptor), so callers scanning many large archives read only the central directory + the entries they open instead of loading whole files into memory (added 2026-07-09, when loading whole archives breached a corpus gate's time budget).

- **Reader contract:** one Reader instance may back several helper calls concurrently (`loadRecording` fans out via `Promise.all`), so `init()` must be idempotent and `readUint8Array(index, length)` must support interleaved ranged reads. Helpers close their `ZipReader` wrappers but never the Reader's underlying resource — the caller owns that lifecycle. Lazy `getText()` on `ZipSubdirEntry` must keep working after the helper returned.
- **`toZipReader` is the runtime capability marker:** external consumers resolving this module from the published dist probe `typeof toZipReader === 'function'` before passing Readers (older published versions accept only `Uint8Array`). Renaming/removing it is a breaking API change.
- The zip.js `Reader` base class is deliberately not re-exported (lazy-reader implementers subclass it from `@zip.js/zip.js` directly; an unused re-export fails the workspace knip gate).

### `readZipEntries(data: ZipSource): Promise<Entry[]>`

Opens a ZIP file and returns all entries (directories and files), listed through `withCappedZipEntries` at `RECORDING_DIRECTORY_LIMITS`, so the directory is read under the recording directory caps. The reader is closed after enumeration.

- **Input:** ZIP bytes as `Uint8Array`, or a zip.js `Reader` (see `ZipSource`)
- **Output:** Array of `Entry` objects from `@zip.js/zip.js`
- **Errors:** Throws if the data is not a valid ZIP file, and `ArchiveLimitError` (`directory-bytes`, `entry-count`) when the directory passes `RECORDING_DIRECTORY_LIMITS.maxDirectoryBytes` or `.maxEntries`. `loadActionsFromZip` lists through it, so it refuses the same archives.

### `loadActionsFromZip(data: ZipSource, maxFileSize?: number, budget?: DecompressionBudget): Promise<ZipActionEntry[]>`

Extracts all action JSON files from the `actions/` directory in the ZIP, parses them, and returns them sorted by filename — chronological because `formatActionFilename` zero-pads the index to six digits (see the invariant below).

- **Input:** ZIP file bytes as `Uint8Array`; optional `maxFileSize` (defaults to `MAX_ACTION_FILE_SIZE` = 1 MB). It lists the archive's entries itself and then runs `loadActionsFromEntries` over them, reading each action entry with `readZipEntryText` under `budget`.
- **Output:** Array of `ZipActionEntry` objects, each containing:
  - `index` — 1-based numeric index from zero-padded filename (e.g., 1 from `000001.json`). Returns `NaN` for non-numeric filenames.
  - `filename` — original path within the ZIP (e.g., `actions/000001.json`)
  - `action` — parsed Redux action (`RecordedAction`: `{ type: string; payload?: unknown }`)
- **Warnings:** Logs a warning via `createLogger('ZipReader')` for any action file whose filename doesn't match the expected numeric pattern (e.g., `actions/my-notes.json`). The file is still processed and included in results. Also logs a warning for any action file that fails JSON parsing — the file is skipped, and remaining actions are still returned.
- **Decompression caps:** each action is inflated through `readZipEntryText` (`capped-zip-entries.ts`), which counts the bytes ACTUALLY produced against `maxFileSize` and charges them to `budget` - the archive's total allowance. The declared-size check below stays as the cheap early refusal, but a declared size is never the only guard: without the count, many entries each just under 1 MB declared (kilobytes deflated) would add up without any limit. Without a `budget` one is sized from the archive (`DecompressionBudget.forArchive`, after the listing so a lazy Reader knows its size; a Reader reporting no usable size is refused by the capped open before that, so none falls back to another allowance). The Tour Viewer passes its session's one budget, so the action stream and the content share a total.
- **Errors:** Throws if any action entry's `uncompressedSize` exceeds `maxFileSize` (DoS protection), and `ArchiveLimitError` when the inflated bytes pass a cap. Malformed JSON in individual action files is handled gracefully (skip + warn) rather than aborting the entire load — consistent with `loadGpsPathFromBlob`'s error-handling pattern.

### `loadActionsFromEntries(entries: readonly Entry[], read: (entry, maxBytes) => Promise<string>, maxFileSize?: number): Promise<ZipActionEntry[]>`

The same parse over an entry list the caller ALREADY HOLDS, each action entry read through `read` (given `maxFileSize`; its rejection is the parse's). For a caller that has checked its list and must not let a second directory read replace it: the Tour Viewer reads a signed tour's recording from the list tier 1 checked, every entry through its own capped and hashing read (re-listing a live range source could return another directory, with entries the check never saw). Directories in `entries` are skipped.

Every parsed action goes through `unpackDepthAction` (`depth-sample-codec.ts`, scan pass S2): a packed depth sample gets its points back, so every reader sees the action as it was dispatched, for recordings written before S2 and after it alike; a damaged packed grid is skipped with a warning naming the file and the reason, like malformed JSON.

### `loadSessionMetadata(data: Uint8Array, maxFileSize?: number): Promise<Record<string, unknown> | null>`

Reads `session.json` from the ZIP if present. Returns `null` when the file is absent (graceful degradation for recordings affected by bug F1 where `writeSessionMetadata` is never called in production).

- **Input:** ZIP file bytes as `Uint8Array`; optional `maxFileSize` (defaults to `MAX_ACTION_FILE_SIZE` = 1 MB)
- **Output:** Parsed metadata object, or `null` if `session.json` is missing
- **Errors:** Throws if `session.json` `uncompressedSize` exceeds `maxFileSize` (DoS protection), and `ArchiveLimitError` when the bytes actually inflated pass it (the declared size is not trusted alone) or when the directory passes the caps of `RECORDING_DIRECTORY_LIMITS` (it lists through `withCappedZipEntries`)

### `loadSessionMetadataFromBlob(blob: Blob, maxFileSize?: number): Promise<Record<string, unknown> | null>`

Memory-efficient variant of `loadSessionMetadata` that accepts a `Blob` (or `File`, since `File extends Blob`). Opens the Blob through `withCappedZipEntries` (ranged reads over a `LocalCacheByteSource`) so zip.js reads only the central directory and the `session.json` entry, **not** the entire file contents. This is critical for `discoverScenariosFromZipMetadata` which scans many potentially-large recording zips.

- **Input:** `Blob` or `File` containing ZIP data; optional `maxFileSize` (defaults to `MAX_ACTION_FILE_SIZE` = 1 MB)
- **Output:** Parsed metadata object, or `null` if `session.json` is missing
- **Errors:** the same as `loadSessionMetadata`: the declared-size refusal, and `ArchiveLimitError` for the directory caps and the inflated bytes

### `isSessionJsonEntryName(filename: string): boolean`

Is `filename` a recording's `session.json`: the name as a whole path segment, at the root or under a wrapping folder (`session.json`, `mytour/session.json`, `./session.json`), never a look-alike such as `backup-session.json`. The ONE rule for every reader and writer of the entry - both metadata loaders here and `zip-coverage-embed.ts`, which rewrites the entry this picks - so they never disagree about which file is the session.

### `RecordedAction` (type)

Canonical shape of a single recorded Redux action, shared across production and test code:

```typescript
type RecordedAction = { type: string; payload?: unknown };
```

### `ZipActionEntry` (type)

```typescript
interface ZipActionEntry {
  index: number;
  filename: string;
  action: RecordedAction;
}
```

### `MAX_ACTION_FILE_SIZE` (constant)

Maximum allowed uncompressed size (in bytes) for a single action or metadata JSON file: **1,048,576 bytes (1 MB)**. Entries exceeding this limit are rejected before decompression to prevent OOM from malicious or corrupted zip files.

### `loadGpsPathFromBlob(blob: Blob, maxFileSize?: number): Promise<GpsPathCoord[]>`

Memory-efficient GPS coordinate extractor for the replay preview map. Reads action JSON files from the zip under the archive caps (see Error handling), identifies the GPS actions - one point per `gpsData/recordGpsEvent`, one per event of a `gpsData/recordGpsEventBatch` (core 1.26; read through `utils/gps-event-actions.ts`, so a device fix sent with its keep-alive ring is never missing from the track) - and returns lightweight `{ lat, lng }` pairs; all other action data is discarded immediately. Each event is read the same way; one without numeric coordinates is skipped alone, and so is one that is not a device fix (the core's `gpsPointSourceOf`): a synthetic QR vote sits up to 30 m along its code's face, where nobody walked, and this path is both the replay preview's track and the Recorder's coverage backfill. A reading with an unknown stamp is left out too; one without a stamp is a device fix. Supports both new (`rawGpsPoint`) and old (`gpsPoint`) payload formats for backward compatibility.

- **Input:** `Blob` or `File` containing ZIP data; optional `maxFileSize` (defaults to `MAX_ACTION_FILE_SIZE` = 1 MB)
- **Output:** Array of `GpsPathCoord` in chronological order (sorted by action filename)
- **Error handling:** Returns `[]` for invalid/corrupted zips (no throw). Skips action files that exceed `maxFileSize` or fail JSON parsing.
- **Archive caps:** the replay picker opens any zip the user picks, so the path is read through `withCappedZipEntries` (the recording directory caps) and each action through `readZipEntryText` with `maxFileSize` as its per-entry cap, all under one `DecompressionBudget.forArchive(blob.size)`: 20 times the archive's size, at least 64 MiB, and never more than the absolute ceiling of 2048 MiB (`maxTotalBytes` of `DEFAULT_ARCHIVE_LIMITS`), however large the archive. This reader reads the whole action stream against that one total, as `loadActionsFromZip` does against its budget, so a recording whose action JSON inflates past 2048 MiB in all is refused by both. A cap's refusal keeps the function's contract: it returns `[]` and logs `GPS path not read: <reason>` as a warning, so the refusal shows in the console. The total allowance holds real recordings: stored ones inflate about 1.0x and re-deflated JSON about 10.4x; a ratio of 10 would refuse the latter.
- **How long a recording the GPS path read takes:** the Recorder writes every action stored (no compression), so the per-archive allowance (20 times the archive) is never what binds; only the 2048 MiB ceiling can refuse a recording, and with depth on, depth samples are nearly all of the action bytes. Measured in `zip-reader-gps-path-budget.test.ts` from synthetic actions serialised as the Recorder writes them (`JSON.stringify(packDepthAction(action))`), at one GPS fix a second carrying the orientation sensor's reading, as `buildRecordGpsEventPayload` writes it where the sensor reads (about 658 bytes each), counted with the optional pose read time `odomCapturedAt` that the builder does not fill (about 693 bytes, so the lengths below err slightly short for a recording without it: the field is about a fifth of the orientation reading's 180 bytes), an image every 2 s (the default; about 300 bytes per `gpsData/add2dImage` action) and a depth sample with colour, packed (about 5.8 KB on a 24 x 24 grid, 38.7 KB on 64 x 64). Each generator `satisfies` its `Required` payload type at every level (`RecordGpsEventPayload` with its `RawGpsPoint`, `source` aside, and `RawAbsoluteOrientation`; the `add2dImage` payload; `DepthSample` with its `DepthPoint`), so a field those types gain or rename fails the type check:
  - Shipped defaults (a sample every 200 ms on a 24 x 24 grid): about 103 MiB of actions an hour, depth 97 % of it, so the read is refused after about 20 hours.
  - The depth rate swept over the Recorder's range (100 to 5000 ms, grid 2 to 64): on a 24 grid, 10.1 h at 100 ms, 48 h at 500 ms, 90 h at 1000 ms, 302 h at 5000 ms; on a 32 grid, 5.9 h at 100 ms and 11.7 h at 200 ms; on a 48 grid, 2.7 h at 100 ms, 5.4 h at 200 ms, 13.3 h at 500 ms; on a 64 grid, 1.5 h at 100 ms (about 1 331 MiB an hour), 3.1 h at 200 ms, 7.6 h at 500 ms, 15.1 h at 1000 ms. Without the orientation reading (a browser whose sensor does not read) a fix is about 180 bytes smaller, so every length is longer: derived from the two fix sizes, not pinned, about 0.6 % at the defaults and up to about 10 % for the rows listed here (more at a smaller grid: over 20 % at 5000 ms on a grid of 2).
  - A recording written before the packed depth form carries each sample as JSON points (about 44.7 KB on a 24 x 24 grid), so at the default settings it is refused after about 2.7 hours.
  - So the GPS path is refused within 3 hours only at the densest settings (100 ms with a 48 or 64 grid; 200 ms with 64 at about 3 hours) and for recordings from before the packed form. Whether those cases need a larger ceiling for this one reader is open.
  - These are lengths at the nominal sample rate. The depth sampler takes at most one sample per XR frame and skips frames while a sample is due, so a device at a dense setting records fewer samples than nominal and reaches the ceiling later: the hours are a floor on the recording length, not an estimate of it. The test pins every number above to within 3 %, except the derived share without the orientation reading: it catches a change to the packed depth form, the depth defaults or the ceiling. A new payload field is caught by the type check above, not by these pins; the numbers are then re-derived with it.

### `isActionEntryName(filename: string): boolean`

- The one rule for which entries the parser replays as actions: a `.json` under an `actions/` path segment, never macOS metadata (see Invariants). Exported so a caller that checks a zip's action stream before parsing it (the Tour Viewer's walk, folder and `hasRecording` checks) uses the parser's own rule. Deep-imported (`gps-plus-slam-app-framework/storage/zip-reader`), not in the `storage` barrel, like `isSessionJsonEntryName`.

### `isMacOsMetadataName(filename: string): boolean`

- The one macOS re-zip rule: true for an entry under a `__MACOSX/` segment or a `._<name>` resource-fork file (`(?:^|\/)(?:__MACOSX\/|\._[^/]*$)`). `isActionEntryName` applies it, and the Tour Viewer's file key (`tour-file-key.ts`) imports it, so the key never counts an entry the parser skips. Deep-imported, like `isActionEntryName`.

### `RECORDING_DIRECTORY_LIMITS` (constant)

The directory caps a recording's zip is listed under: `ZIP_APPEND_DIRECTORY_LIMITS` of `archive-limits.ts` (the caps the in-place append checks: 200 000 entries, a 32 MiB directory), not the downloaded-tour default of `DEFAULT_ARCHIVE_LIMITS` (20 000 entries, 16 MiB). A recording holds one entry per action and per image, and a captured image writes two: its `images/frame-NNNNNN.jpg` and the `gpsData/add2dImage` action that names it. With about one GPS fix a second (3 600 actions an hour), that makes about 25 000 entries an hour at the shipped defaults (an image every 2 s: 3 600 entries; a depth sample every 200 ms: 18 000), about 5 000 at the slowest settings (720 for images every 10 s, 720 for depth every 5 s) and about 68 000 at the fastest (an image every 250 ms: 28 800; a depth sample every 100 ms: 36 000). QR detections add more while a code is in view, and the motion and quality filters (on by default) can defer a due image, so the image counts are upper bounds. So the default would refuse a long recording that the append still extends, and a recording at the fastest settings reaches the 200 000 entry cap after about 2.9 hours. Every reader here passes it, as do `zip-coverage-embed.ts`, the Recorder's ref-point and frame readers and the Tour Viewer's splat trainer (`splat-trainer/recording-reader.ts`), so these readers accept every file the append extends. Inflated bytes keep the default caps.

### `withCappedZipEntries(data: Blob | ZipSource, use, limits = DEFAULT_ARCHIVE_LIMITS): Promise<T>`

- The one capped open of an untrusted zip (a File, a Blob a page built, or any `ZipSource`): a `ZipReader` over `new ByteSourceReader(source, limits.maxDirectoryBytes)`, where `source` is a `LocalCacheByteSource` for a Blob, a slice view for `Uint8Array` bytes, or the zip.js `Reader` itself (after its `init()`), its entries walked by `listZipEntriesCapped(reader, limits.maxEntries)` and handed to `use`; the reader is closed once `use` settles, so entries are read inside `use` (under the caller's own `DecompressionBudget`), or after it only for bytes or a `Reader` the caller still holds. A `Reader` whose size is not a non-negative safe integer after `init()` is refused before any read, since every clamp of the capped reader would be `NaN`.
- **Errors:** `ArchiveLimitError` (`directory-bytes`, `entry-count`) at a cap; zip.js's own error for bytes that are no zip, and `use` is then never called; `use`'s rejection unchanged. Error wording is the caller's: the Tour Viewer's file-key read words a non-zip as "not a readable tour zip", the splat reader as a refusal, and only for a failure before `use` ran.
- **Callers:** this file's `readZipEntries` (and so `loadActionsFromZip`), both session metadata loaders and `loadGpsPathFromBlob`; the framework's `zip-rebuild.ts` (which words every failure as its own `ZipPackagingError`) and `zip-coverage-embed.ts`; the Recorder's `ref-point-zip-helpers.ts`; and the Tour Viewer's `zip-blob.ts`, `tour-integrity.ts` (the whole-archive check), `tour-session.ts` (the file's key) and `splat-trainer/recording-reader.ts`. An open whose reader must outlive one callback (a tour session's lazy entry reads, the Recorder's QR level read over a remote archive) builds its own reader over the same `ByteSourceReader` and `listZipEntriesCapped`.
- `loadEntriesFromSubdir` lists through `readZipEntries` too; its lazy `getText()` outlives the call (zip.js entries read after the reader closed, as before) and inflates each entry through `readZipEntryText` with `maxTextEntryBytes` as the per-entry cap, under one budget for the archive.

### `GpsPathCoord` (type)

```typescript
interface GpsPathCoord {
  readonly lat: number;
  readonly lng: number;
}
```

## Internal Helpers

### `sessionMetadataFromEntries(entries, maxFileSize)` (private)

Shared implementation for both `loadSessionMetadata` and `loadSessionMetadataFromBlob`. Finds `session.json` in the capped listing, validates its declared size, inflates it through `readZipEntryText` and parses it. Both public functions are one call to `withCappedZipEntries` with this helper, so they share the caps and the reader's lifecycle.

### `byteSourceOf(data)` (private)

Turns a `Blob` or `ZipSource` into the `ByteSource` the capped open reads through; see `withCappedZipEntries`.

## Invariants & Assumptions

- ZIP files follow the RecorderApp export format: `actions/NNNNNN.json` for actions, optional `frames/` for images, optional `session.json` for metadata.
- **Folder names are matched as path SEGMENTS.** An action entry is a `.json` under an `actions/` segment (`(?:^|/)actions/`), the session is a `session.json` segment (`isSessionJsonEntryName`). A wrapping folder reads (`mytour/actions/000001.json`, `mytour/session.json` - what re-zipping a folder or a cloud host's folder download produces); a sibling whose name only ENDS in the folder name (`myactions/`, `old-actions/`, `backup-session.json`) is ignored. Before 2026-10-21 both were bare substring/suffix matches, so such a sibling was replayed into the action stream (and drawn into the GPS path), and a look-alike sorted first was read as the session. `qr-level-archive.ts` and `tour-archive.ts` use the same `(?:^|/)` shape.
- **macOS metadata is never an action.** Zipping a folder on a Mac adds a `__MACOSX/` tree and a `._<name>` resource-fork file per entry; neither is JSON, so an action entry under `__MACOSX/` or named `._*` is skipped (`(?:^|\/)(?:__MACOSX\/|\._[^/]*$)`). The rule is exported as `isActionEntryName`, and the Tour Viewer's walk and folder checks import it rather than keep a copy.
- Action filenames use 6-digit zero-padded indices starting at 1 (e.g., `000001.json`).
- Actions are sorted by `filename.localeCompare()` which preserves numeric order for zero-padded names.
- The `Uint8Array` input works with both `fs.readFileSync()` (Node.js/tests) and `fetch().arrayBuffer()` (browser).
- `@zip.js/zip.js` is the only ZIP library dependency; its `Entry` type is re-exported for convenience.
- **Size guard**: Every entry is checked against `maxFileSize` (default 1 MB) before decompression. This prevents DoS from zip bombs or oversized entries.
- **Every listing is capped**: each reader here lists through `withCappedZipEntries`, directly or through `readZipEntries`, at `RECORDING_DIRECTORY_LIMITS`, so no read of a user-picked zip skips the directory caps, and none refuses a recording the append accepts.
- **No code duplication**: Session metadata extraction logic exists in a single private helper (`sessionMetadataFromEntries`), preventing copy-paste drift between the `Uint8Array` and `Blob` paths.

## Examples

```typescript
import { loadActionsFromZip, loadSessionMetadata } from './zip-reader';

// Node.js (tests)
const data = new Uint8Array(fs.readFileSync('recording.zip'));

// Browser
const resp = await fetch('recording.zip');
const data = new Uint8Array(await resp.arrayBuffer());

// Load actions for replay
const actions = await loadActionsFromZip(data);
for (const { action } of actions) {
  store.dispatch(action);
}

// Load session metadata (may be null)
const meta = await loadSessionMetadata(data);
```

## Tests

- Unit tests: `zip-reader.test.ts` - covering entry reading, action loading, index extraction, payload preservation, graceful null return for missing `session.json`, size-limit enforcement for both actions and session metadata, warning logging for non-numeric action filenames, malformed JSON resilience (skip + warn + return remaining valid actions), `loadSessionMetadataFromBlob` (Blob-based metadata reading), `loadGpsPathFromBlob` (GPS-only extraction including happy path, filtering, device fixes only (synthetic QR votes and unknown stamps left out), empty GPS, corrupted zip, File support, and chronological ordering), and the `ZipSource` lazy-Reader path (result equivalence vs `Uint8Array` for all four helpers, lazy `getText()` after helper return, concurrent triple use of one shared Reader instance, `toZipReader` capability-marker pin), and the decompression budget (the archive total, also when every action entry carries ONE name), and packed depth samples (the JSON and the packed form read to the same action; a damaged grid skipped with a warning), and the path-segment rule (a sibling `myactions/` / `old-actions/` / `rec/backup_actions/` neither replayed nor read through a caller's reader nor drawn into the GPS path, a wrapping folder still read; `session.json` taken over a look-alike sorted before it, a wrapped one read, a look-alike alone giving `null`; macOS metadata entries never read as actions), `isActionEntryName` directly (segments, extension, macOS metadata), and `withCappedZipEntries` (the entries handed over, both caps, a non-zip never calling `use`, `use`'s rejection passed on, the reader closed once on each of those paths), and `isMacOsMetadataName` (direct cases, the edge names `._`, `dir/._x`, `dir/__MACOSX/foo`, `a._b` and `my__MACOSX.json` pinned at the source, and parity with the rule the Tour Viewer file key held before it imported this one).
- `zip-reader-archive-caps.test.ts` - an over-cap archive refused with the existing error per reader: a crafted end record declaring a directory past the recording `maxDirectoryBytes` refused with `directory-bytes` by `readZipEntries`, `loadActionsFromZip` and both session metadata loaders; a subdir entry padded past `maxTextEntryBytes` refused by `getText()` with `entry-bytes`; GPS actions padded past the archive's total read as `[]`; and a `Reader` reporting no size refused before any read; a recording of 20 001 entries (one past the default entry cap, a directory-only zip from `test-utils/zip-central-directory.ts`) listed by `readZipEntries` and read as a recording without `session.json` by `loadSessionMetadataFromBlob`, and one past the recording entry cap still refused with `entry-count`.
- `zip-reader-gps-path-budget.test.ts` - the measurement above: a zipped minute at the default rates read by `loadGpsPathFromBlob` (every fix back; the bytes charged to its one `DecompressionBudget`, summed over every read so an entry read twice counts twice, equal the counted bytes), the hours to the ceiling at the defaults, swept over the depth interval and grid, and for a default recording from before the packed depth form; every per-action size and row stated above.
- `zip-reader-session-count.test.ts` - the `session.json` count alone stopping an entry that understates its size. It replaces zip.js's reader with one that inflates without zip.js's own declared-size check, because with zip.js 2.11.2 that check (or the declared-size refusal) always fires first, so no real archive can show the count working (K0 milestone review R11).
- Integration consumer: `recording-replay.integration.test.ts` — uses `loadActionsFromZip` and `loadSessionMetadata` for full replay verification.
- Test data: produced programmatically via `produceTestZip()` from `test-utils/zip-round-trip-helpers.ts` — no static test zip files.
