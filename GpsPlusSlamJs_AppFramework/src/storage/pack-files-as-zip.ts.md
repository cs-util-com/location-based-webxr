# pack-files-as-zip.ts

## Purpose

Write a set of in-memory entries (text, bytes or Blobs at caller-supplied
paths) into an uncompressed (STORE-mode) zip Blob. The one store-mode writer
for archives built from bytes the caller already holds; `zip-rebuild.ts`
and `zip-coverage-embed.ts` write through it, and the Tour Viewer's starter
zip is a one-entry call. Absorbed from community PR #321 and hardened per
its private review (2026-08-26).

## Public API

- `packFilesAsZip(entries: readonly ZipEntrySource[], options?: PackZipOptions): Promise<Blob>`
  - Returns an `application/zip` Blob with every entry written at its
    path, method STORE (`level: 0`). An empty list yields a valid empty
    archive.
  - Throws `ZipPackagingError` when any path is unsafe, colliding or
    duplicated (see [zip-entry-path.ts](zip-entry-path.ts.md); checked
    BEFORE any bytes are written or any lazy entry loaded), when a
    payload is not writable (an eager one checked before writing, a lazy
    one when it loads), or when a load or the underlying writer fails
    (the partial archive is abandoned, never returned). A failing load is
    reported as `loading entry '<path>' failed: <message>`, with the
    thrown value as `cause`.
- `interface ZipEntryInput { path: string; data: Blob | Uint8Array | string }`
- `interface LazyZipEntryInput { path: string; load: () => Blob | Uint8Array | string }` -
  an entry whose payload is made only when the writer reaches it, after
  the entries before it are written, so a caller with large payloads
  (the burst lab's PNGs) holds one at a time.
- `type ZipEntrySource = ZipEntryInput | LazyZipEntryInput`.
- `interface PackZipOptions { timeless?: boolean }` - `timeless` stamps
  every entry 1980-01-01 00:00 (the DOS date's first day, local time) and
  leaves out the extended time field, so the archive carries no clock time
  and the same entries pack to the same bytes. Default off: entries carry
  the time they were packed, as before.
- `class ZipPackagingError extends Error` - `cause` carries the original.
- `assertWritableZipEntries(entries, caller)` - the pre-write checks, and
  a composition of the two below. Use it unless a caller needs only one
  half.
- `assertSafeNewZipPaths(entries, caller)` - the NAME half: paths through
  `assertSafeZipEntryPaths`, i.e. shape, traversal and duplication.
- `assertWritableZipData(entries, caller)` - the PAYLOAD half: every
  payload a string, `Uint8Array` or `Blob` - an `undefined` from
  `JSON.stringify` of an unserialisable value is caught here, before any
  write.
- The split exists because `zip-rebuild.ts` must relax the name rules for
  a name it read out of the input archive, while keeping every payload
  rule. Filtering those entries out of the composed assertion skipped both
  halves, which is the hole this shape removes (PR #438 review).
- `writeStoreZip(entries, caller, options?)` - the writer WITHOUT validation
  (a lazy payload is still checked when it loads), for a
  caller that validated its own inputs (`zip-rebuild.ts` validates only
  its new entries).

## Invariants & assumptions

- Built on `@zip.js/zip.js` (`ZipWriter`), the library every other zip
  module here uses. The output goes to a `SegmentedBlobWriter`: it
  gathers the archive into Blob segments of about 8 MB as it is written
  and joins them at the end. zip.js's `BlobWriter` keeps every chunk
  until close and then copies them, so a large archive is held twice
  while it closes. Measured in Node on a 92 MB archive of 18 entries:
  `BlobWriter` 186 to 281 MB live, the segmented writer 99 to 104 MB. A
  browser can move each segment out of the page's heap.
- Path safety is delegated entirely to `assertSafeZipEntryPaths`; this
  module adds only the payload-type check. There are no reserved names (a
  manifest is an ordinary entry, which is what lets the rebuild replace it
  by path).
- Entries are written in list order; the central directory preserves it.
- No compression ever: a range reader depends on `compressedSize ===
uncompressedSize` per entry.

## Examples

```ts
const starter = await packFilesAsZip([
  { path: 'tour.json', data: serializeTourManifest(createEmptyTourManifest()) },
]);
```

## Tests

`pack-files-as-zip.test.ts` - text/binary entries round-trip through a real
zip read; STORE mode verified from the bytes by the hand-rolled
central-directory reader in `test-utils/zip-central-directory.ts`
(independent of zip.js); the empty list; unsafe and duplicate paths
rejected before writing, and so is an `undefined` payload; a mid-write
failure surfaced as `ZipPackagingError`; a `timeless` pack gives the same
bytes at two clock times, the default does not; lazy entries load as the
writer reaches them (loads interleave with writes) and round-trip; a bad
lazy payload, a failing load and an unsafe lazy path are refused as
`ZipPackagingError` (the unsafe path before any load; the failing load
names its path and keeps its cause); entries spanning
several segments read back byte for byte and pass the independent
central-directory reader; a timeless archive that spans segments is
byte-identical to what zip.js's `BlobWriter` writes from the same entries
and options.
