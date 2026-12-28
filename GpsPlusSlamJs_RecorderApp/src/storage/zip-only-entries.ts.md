# `storage/zip-only-entries.ts`

## Purpose

Keeps in the browser what only the zip of a recording has, before that zip is written to a second time. The QR anchors (`qr/`), the point model of the live scan (`sparse/`) and the log (`diagnostics/`) come from the memory of the page that recorded. If the second write breaks the zip, the browser copy alone could not give them back.

## Public API

- `keepZipOnlyEntries(appDir, ref, zip) -> Promise<void>`: copies those entries of `zip` into one file beside the recording's folder and reads them back. A zip without any keeps nothing. **Rejects when they are not all kept;** nothing half written stays then, and the caller must not write to the zip.
- `keptZipOnlyEntries(appDir, ref) -> Promise<ZipExportContributor[]>`: the kept entries as parts of a new zip, one contributor for each folder. Empty when none are kept or they cannot be read. **Never rejects.**

## Invariants & assumptions

- **Beside the recording's folder, never in it:** `<session>.zip-only`, a small zip. A file more in the folder would refuse the release of the browser copy, which counts the files.
- **They go with the folder:** `deleteSessionFolder` (`session-folders.ts`) removes the folder first and this file after it, also when the folder is gone already. Nothing else removes them once they are kept.
- `sparse/` can be calculated from the browser copy, but a replay is never better than the live scan's model.
- The entries are read whole into memory. The largest is the log: about 2 MB, at most 80 MB.
- Reads are bounded by the framework's archive caps for recordings.

## Example

```ts
await keepZipOnlyEntries(appDir, ref, zip); // throws: do not write to the zip
const parts = await keptZipOnlyEntries(appDir, ref);
```

## Tests

`zip-only-entries.test.ts`: only those folders and every byte of them, nothing in the recording's folder, a zip without any, storage that refuses or keeps something else, and a file that cannot be read. `complete-zip.test.ts` holds that a completion takes them over; `unfinished-recordings.test.ts` that they go with the browser copy.
