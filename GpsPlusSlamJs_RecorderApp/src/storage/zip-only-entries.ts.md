# `storage/zip-only-entries.ts`

## Purpose

Keeps in the browser what only the zip of a recording has, before that zip is written to a second time. The QR anchors (`qr/`), the point model of the live scan (`sparse/`) and the log (`diagnostics/`) come from the memory of the page that recorded. If the second write breaks the zip, the browser copy alone could not give them back.

## Public API

- `keepZipOnlyEntries(appDir, ref, zip) -> Promise<void>`: copies those entries of `zip` into one file beside the recording's folder, reads them back and compares every byte. A zip without any gives an empty file. **Rejects when they are not all kept;** nothing half written stays then, and the caller must not write to the zip.
- `keptZipOnlyEntries(appDir, ref) -> Promise<KeptZipOnly>`. **Never rejects.**
  - `{ kind: 'none' }`: nothing was ever kept.
  - `{ kind: 'kept', parts }`: the kept entries as parts of a new zip, one contributor for each folder.
  - `{ kind: 'unreadable' }`: something was kept and cannot be read. A zip completed without it may lack the places of the codes and the log, so the browser copy must stay.

## Invariants & assumptions

- **That the file is there is a sign of its own:** the zip may have been written to a second time, or was found damaged. A release then asks for the bytes of the zip (`recording/rewritten-zip.ts`), not only for names and sizes.
- An empty or cut off file reads as `unreadable`. A page that died while it kept the entries leaves one too, though its zip was not touched yet; the two cannot be told apart, so the copy stays.
- **Beside the recording's folder, never in it:** `<session>.zip-only`, a small zip. A file more in the folder would refuse the release of the browser copy, which counts the files.
- **They go with the folder:** `deleteSessionFolder` (`session-folders.ts`) removes the folder first and this file after it, also when the folder is gone already. Nothing else removes them once they are kept.
- `sparse/` can be calculated from the browser copy, but a replay is never better than the live scan's model.
- The entries are read whole into memory. The largest is the log: about 2 MB, at most 80 MB.
- Reads are bounded by the framework's archive caps for recordings.

## Example

```ts
await keepZipOnlyEntries(appDir, ref, zip); // throws: do not write to the zip
const kept = await keptZipOnlyEntries(appDir, ref);
if (kept.kind === 'kept') contributors.push(...kept.parts);
```

## Tests

`zip-only-entries.test.ts`: only those folders and every byte of them, nothing in the recording's folder, a zip without any, storage that refuses or keeps something else (one other byte included), and a file that cannot be read told from none. `complete-zip.test.ts` holds that a completion takes them over; `unfinished-recordings.test.ts` that they go with the browser copy.
