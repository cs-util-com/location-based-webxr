# zip-entry-overlaps.ts

## Purpose

Find the records of a zip's central directory that overlap one another, in
one pass over the records sorted by offset. `listZipEntriesCapped`
(`capped-zip-entries.ts`) runs it once per listing in place of zip.js's
per-read `checkOverlappingEntry`, which compares each read with every
earlier one.

## Public API

- `interface ZipRecordSpan { offset; compressedSize }`: what the check reads
  of a record; zip.js's `Entry` has both.
- `overlappingRecords(records)`: a `Set` of every record that overlaps at
  least one other record, plus every record whose `offset` or
  `compressedSize` is not a non-negative safe integer. Never throws; the
  input is not modified.

## Invariants & assumptions

- A record spans `[offset, offset + 30 + compressedSize)`: the fixed 30-byte
  local header plus its data. The local name, extra field and data
  descriptor come on top, so this is a lower bound read from the directory
  alone. Records of a well-formed zip, written one after another, never
  overlap under it; two records at one offset, or one whose header starts
  inside another's data, always do. A record that reaches further only
  through a longer local header than the directory shows is not found;
  such a record still has its own offset, so the decompression budget
  still charges it separately.
- Touching records (one ends where the next starts) do not overlap.
- An unusable value (NaN, negative, fractional, infinite) would compare
  false with everything and so never overlap; such a record is flagged
  instead.
- O(n log n) time for the sort, O(n) for the sweep and the result.

## Example

```ts
const flagged = overlappingRecords([
  { offset: 0, compressedSize: 1000 },
  { offset: 500, compressedSize: 10 }, // inside the first record
]);
// flagged holds both records
```

## Tests

- `zip-entry-overlaps.test.ts`: back-to-back records, two at one offset,
  a record inside another in any order, the 30-byte header of an empty
  record, unusable values flagged.
- `zip-entry-overlaps.property.test.ts`: the sweep matches the pairwise
  definition for random layouts.
- `capped-zip-entries.test.ts`: crafted zips refused through the listing.
