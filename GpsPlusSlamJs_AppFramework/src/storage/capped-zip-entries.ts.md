# capped-zip-entries.ts

## Purpose

Read an untrusted zip under the entry-count and inflated-bytes caps of
`archive-limits.ts`. The Tour Viewer reads every tour entry through it;
`zip-reader.ts`'s action and session readers count through it too.

## Public API

- `listZipEntriesCapped(reader, maxEntries?)`: the central directory's
  entries, walked with zip.js's `getEntriesGenerator` and refused with
  `ArchiveLimitError('entry-count')` one entry past the cap (default
  `DEFAULT_ARCHIVE_LIMITS.maxEntries`). zip.js has read the directory's
  bytes whole by then, so the count bounds entry OBJECTS, not those bytes:
  build the reader with the single-read cap
  (`new ByteSourceReader(source, limits.maxDirectoryBytes)`). The listing's
  file records are then checked for overlaps once
  (`overlappingRecords`, `zip-entry-overlaps.ts`); the verdict is kept per
  entry for the readers below. Directory records are never read, so they
  are left out (a test zip that lists 20 001 names at offset 0 still
  lists).
- `class DecompressionBudget`
  - `new DecompressionBudget({ maxEntryBytes, maxTotalBytes })` -
    `RangeError` for a cap that is not a positive safe integer.
  - `DecompressionBudget.forArchive(archiveSize, limits?)` - the per-entry
    cap and the total allowance (`totalBytesAllowance`) for one archive.
  - `totalBytes` - distinct inflated bytes charged so far.
  - `charge(key, written, entryCap)` - called by the readers below as
    bytes arrive; throws `ArchiveLimitError('entry-bytes' | 'total-bytes')`.
- `readZipEntryBlob(entry, budget, mimeType, maxEntryBytes?)` - one entry
  inflated to a Blob of the given type. Throws zip.js's
  `ERR_OVERLAPPING_ENTRY` message for an entry its listing found
  overlapping another record, before any byte is read.
- `readZipEntryText(entry, budget, maxEntryBytes?)` - one entry inflated and
  decoded as UTF-8 (pass `maxTextEntryBytes` for JSON); refuses an
  overlapping entry the same way.

## Invariants

- **The bytes zip.js actually produces are counted** in a pass-through
  stream (`byte-counting-stream.ts`) that zip.js writes into; the declared
  `uncompressedSize` is never consulted. zip.js 2.11 checks output against the declared size,
  which stops a small lie (declared 100 B, inflates to 8 MiB); a huge lie
  (declared 3 GB) passes that check, and only this count stops it.
- The read stops at the first output chunk that passes the cap (the
  chunk size is the inflater's own, not zip.js's 64 KiB input chunk; the
  test shows an 8 MiB bomb stopping well before full inflation); nothing
  past the cap is delivered to the caller.
- **The total counts DISTINCT data**: a re-read of an entry (the gallery,
  the image planes, a retry) charges only bytes beyond its largest earlier
  read, so showing a photo twice never exhausts the budget.
- **An entry is known by its local header OFFSET, never its name**: a
  crafted directory can list one name thousands of times, each copy its
  own data, and keyed by name every copy after the first was free. One budget therefore serves ONE archive (several
  readers of the same bytes agree on offsets; two archives collide).
- **Two records the directory SHOWS over one payload are refused**, not
  charged as a re-read: one offset under two names, or a record whose
  header starts inside another record's data (the shared-kernel bomb), fails with zip.js's
  `ERR_OVERLAPPING_ENTRY` message before inflating. Without it, keying on
  the offset would have made thousands of records at ONE offset free.
  - An entry listed by `listZipEntriesCapped` was checked with its whole
    listing, sorted by offset (O(n log n)), from the directory alone: each
    record spans at least its 30-byte local header plus its compressed
    data, a lower bound, so a well-formed zip is never refused. Two records
    at one offset are always refused, and so is any overlap within the
    header plus the compressed size. Both records of an overlapping pair
    are refused, since which one is real is not knowable. Its read passes
    `checkOverlappingEntry: false`.
  - What the listing's check does not see: an overlap only through a local
    name, extra field or data descriptor (zip.js's per-read range runs from
    the data offset, after the local name and extra field, to the end of
    the data descriptor). Each read of such a record is charged in full
    under its own offset, so the total inflated stays under the archive's
    allowance; a test pins that for two records whose data start at one
    byte. Refusing them too would need a per-read check after the local
    header read (follow-up note in `docs/`).
  - Any other entry (listed with zip.js's own `getEntries`) gets zip.js's
    per-read `checkOverlappingEntry`, which compares each read with every
    earlier read of the same `ZipReader`: n(n-1)/2 comparisons for n reads.
    Measured on an i7-1185G7 under Node 24 (Windows 11, other work running
    on the machine), reading the 60 000 stored action entries of one
    archive (about 200 bytes of padding each) directly with `getData`:
    107 s with the check, 17 s without it. The GPS path read of the same
    archive (`loadGpsPathFromBlob`) took 125.7 s with it and 14.8 s with
    this listing's check. So every production listing goes through the
    capped one.
- The cap error is rethrown as itself even when zip.js reports the
  aborted stream with an error of its own.
- **Nothing is collected in page memory**: zip.js
  writes into the counter's writable (`getData` accepts a
  `WritableStream`), and the counter's readable feeds
  `Response.blob()` (a browser assembles it outside the JS heap) or
  `Response.text()`. A stream was possible, so no Blob-from-parts writer
  was needed. Text still lands on the heap whatever reads it; the caller's
  tighter cap (`maxTextEntryBytes`) is what bounds it.

## Example

```ts
const reader = new ZipReader(new ByteSourceReader(opened.source));
const entries = await listZipEntriesCapped(reader);
const budget = DecompressionBudget.forArchive(opened.size);
const text = await readZipEntryText(
  manifestEntry,
  budget,
  DEFAULT_ARCHIVE_LIMITS.maxTextEntryBytes
);
```

## Tests

`capped-zip-entries.test.ts` builds real deflated zips (an 8 MiB zip bomb in
about 8 KB): the entry-count walk, ordinary text and Blob reads, the bomb
stopped at the per-entry cap long before full inflation, the declared-size
lies (understated above the cap: the cap fires before zip.js's own check
would; understated below it: zip.js's check fires first, pinned so an
upgrade that drops it is noticed; huge), a tighter per-call cap, many small bombs stopped at
the total, duplicate NAMES charged separately, two records at one offset
refused (by zip.js's per-read check for entries it listed; by the listing's
check, both records, for entries listed here), a record whose header
starts inside another record's data refused by the listing's check, two
records whose data start at one byte only through a long local extra
field (which the listing's check does not see) each charged in full, a
listed entry read without zip.js's per-read scan (and zip.js pinned to
skip that scan when told to), a crafted end record declaring a 32 MiB directory refused before
it is read (and the 32 MiB read the uncapped reader makes), re-reads not
double-charged, `forArchive`, cap validation, and
the uncapped zip.js read it replaces inflating the whole bomb.
`zip-reader.test.ts` covers `loadActionsFromZip` under a budget.
