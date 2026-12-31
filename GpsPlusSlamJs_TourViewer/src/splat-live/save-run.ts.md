# save-run.ts

## Purpose

Saves a run as one file, and says whether that file is known to be there.

## Public API

- `saveRun(run, log, download?) -> Promise<SaveOutcome>`
  - `true` - the file is saved, and the run was told so (`saved()`).
  - `false` - the person closed the browser's dialog.
  - `"unproven"` - the file they chose could not be written, and a download was started in its place.
  - It rejects where there is nothing to save or the browser refuses.

## Invariants & assumptions

- **After an unproven save everything that is stored stays:** the download can fail unseen, and the
  splat may be in no file.
- A browser without a file dialog for saving can only start a download. That is its normal way and
  counts as saved, because nothing more will ever be known there.

## Example

`const done = await saveRun(run, log);`

## Tests

`live-scan.test.ts` and `live-scan.property.test.ts` (with a file that cannot be written),
`live-page.test.ts` (what the page says of each answer).
