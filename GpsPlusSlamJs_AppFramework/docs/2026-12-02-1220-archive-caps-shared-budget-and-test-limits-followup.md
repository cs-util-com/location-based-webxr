# Archive caps: one budget per recording load, and caps tests on kilobytes - followup

Status: open. Filed 2026-12-02, from the review of the change that put every
read of a user-picked zip under the archive caps (see
`2026-10-04-0529-recorder-recording-readers-uncapped-followup.md`, now done).
Both items are improvements, not defects, so they were not folded into that
change.

## 1. `loadRecording` reads one archive under two totals

- `loadRecording` (`GpsPlusSlamJs_RecorderApp/src/storage/recording-loader.ts`)
  runs `loadActionsFromZip`, `loadSessionMetadata` and `loadEntriesFromSubdir`
  (through `readSidecarRefPoints`) over the same zip in `Promise.all`.
  - `loadActionsFromZip` and `loadEntriesFromSubdir` each size their own
    `DecompressionBudget` (`budgetFor`), so the load as a whole may inflate up
    to about twice the archive total `archive-limits.ts` documents.
  - Not a regression: before the caps change the sidecar reads had no
    inflated-byte cap at all.
- Suggested fix:
  - give `loadEntriesFromSubdir` an optional `budget?: DecompressionBudget`,
    mirroring `loadActionsFromZip`;
  - have `loadRecording` build one budget and pass it to both.
- Why it needs a decision first: `loadRecording` accepts a zip.js `Reader`
  whose size may be known only after `init()`. `budgetFor` handles that inside
  each helper, after the listing; a budget built up front in `loadRecording`
  needs the same rule (init first, or the absolute ceiling), and `budgetFor`
  is private today.

## 2. The caps tests materialize real megabytes

- No reader lets a caller tighten the caps, so each over-cap test builds 16 to
  76 MiB of text to cross one.
- Measured on the dev machine: the new over-cap specs add about 4 s in total
  across both packages (the largest about 1.1 s for the GPS path and about
  1 s for the ref-point archive-total test). Not material today.
- Suggested seam if it grows: thread an optional `limits`
  (`Partial<ArchiveLimits>`) through `loadGpsPathFromBlob`,
  `loadEntriesFromSubdir`, `createZipFrameBlobSource` and
  `extractRefPointEntriesFromZip`, as `withCappedZipEntries` already takes
  one, so the tests can run on kilobytes. Production callers keep the
  defaults.

## Related

- `../src/storage/archive-limits.ts.md`
- `../src/storage/capped-zip-entries.ts.md`
- `../src/storage/zip-reader.ts.md`
