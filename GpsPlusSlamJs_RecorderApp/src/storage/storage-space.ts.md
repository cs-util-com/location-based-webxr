# `storage/storage-space.ts`

## Purpose

Whether the browser storage has room for what comes next: rewriting a recording's zip, and the next recording. It warns, never blocks: `navigator.storage.estimate()` reports this origin's quota, not the phone's disk, so refusing on it could cost a recording that would have fit.

## Public API

- `ZIP_REWRITE_FACTOR` (3.2): the browser copy (S) plus the swap file the new zip is written into (S) plus an old zip up to S until the swap, plus a fifth for zip headers and carried entries.
- `RECORDING_BYTES_PER_MINUTE` (30 MB): a generous round figure for images at the default capture rate; a high one warns early, a low one would stay silent on a phone that then fills up mid-walk.
- `PLANNED_RECORDING_MINUTES` (20): a typical walk, not the longest.
- `bytesToRewrite(zipBytes, oldZipBytes?)`: `ceil(zipBytes * 2 + oldZipBytes)` when `oldZipBytes` is known (browser copy + new zip + old zip, omitting a separate header allowance on the new swap file), else `ceil(zipBytes * 3.2)`.
- `bytesToAppend(browserBytes, oldZipBytes)`: `ceil(oldZipBytes * 2 + max(0, browserBytes - oldZipBytes))` (about 2x the zip's size: existing zip + browser's swap copy + appended tail).
- `spaceForCompletion(estimate, zipBytes, oldZipBytes?)`: a `SpaceShortfall` `{ freeBytes, neededBytes }`, or null when there is room or no usable estimate.
- `spaceBeforeStart(estimate, unfinishedZipBytes)`: the next walk (600 MB) plus the largest pending completion (each entry is a byte count or `{ browserBytes, oldZipBytes?, mode? }`, using `bytesToAppend` for `mode: 'append'` and `bytesToRewrite` for fallback rebuilds); completions run one at a time and each frees its copy, so they do not add up.
- `requestPersistentStorage(storage)`: `navigator.storage.persist()`, resolving with the answer or null. Never rejects.

## Verdicts across the range

- Completion, 2 GB free: warns for a zip above 640 MB (2 GB / 3.2) when old zip size is unknown; with an empty picked file (`oldZipBytes = 0`) the threshold is 1 GB (2 GB / 2), and with an old zip as large as the new one (`oldZipBytes = S`) it is about 683 MB (2 GB / 3).
- Before Start, 1.5 GB free: no warning while the largest unfinished zip is under about 288 MB ((1.5 GB - 600 MB) / 3.2) when old zip size is unknown; the count of unfinished recordings (1 to 50 tested) never changes the verdict.

## Tests

`storage-space.test.ts`: the boundary one byte either side (both unknown factor and known old zip sizes from 0 to 600 MB), silence without an estimate, the zip-size sweep (50 MB to 3 GB), the walk plus the largest rewrite, the count sweep, and `persist` with and without the API.
