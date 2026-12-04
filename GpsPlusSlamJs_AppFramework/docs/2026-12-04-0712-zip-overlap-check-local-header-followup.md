# The listing's overlap check does not see the local header - followup

Status: open.

## What the check does

`listZipEntriesCapped` (`../src/storage/capped-zip-entries.ts`) checks the
file records of its listing for overlaps once, sorted by offset
(`../src/storage/zip-entry-overlaps.ts`), and the capped readers then skip
zip.js's per-read `checkOverlappingEntry`. The check reads the central
directory alone, so it spans each record as
`[offset, offset + 30 + compressedSize)`: the fixed local header plus the
compressed data, a lower bound.

## What it does not see

zip.js's per-read range runs from the data offset (after the local name and
extra field, which only the local header gives) to the end of the data
descriptor. An overlap that exists only through those parts passes the
listing's check, for example:

- record A at 0 with a 19-byte local name and `compressedSize` 100, record B
  at 140: B's header starts inside A's data, but past A's lower bound;
- two records whose long local extra fields make both data ranges start at
  the same byte.

## Why it is not a bomb

Every such record has its own local header offset, and the
`DecompressionBudget` keys on that offset, so each read is charged in full
and the archive total still bounds what is inflated. A test in
`../src/storage/capped-zip-entries.test.ts` pins this for the second
example: both reads succeed and the budget holds twice the inflated size.
The listing's check guarantees what the budget's key needs: no two records
at one offset.

## Suggested fix, if exact equivalence with zip.js's check is wanted

A check per read after zip.js has read the local header: the real range
`[dataOffset, dataOffset + compressedSize + dataDescriptorLength)` against
the ranges of the listing's other records, kept sorted so the lookup stays
O(log n) per read instead of zip.js's scan of every earlier read. zip.js
does not expose the data offset before it reads, so this needs either its
own local header read or a hook in zip.js.

## Related

- `../src/storage/zip-entry-overlaps.ts.md`
- `../src/storage/capped-zip-entries.ts.md`
