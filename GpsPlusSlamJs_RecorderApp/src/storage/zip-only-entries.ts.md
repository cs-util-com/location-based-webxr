# `storage/zip-only-entries.ts`

## Purpose

Keeps in the browser what only the zip of a recording has, before that zip is written to a second time. The QR anchors (`qr/`), the point model of the live scan (`sparse/`) and the log (`diagnostics/`) come from the memory of the page that recorded. If the second write breaks the zip, the browser copy alone could not give them back.

## Public API

- `keepZipOnlyEntries(appDir, ref, zip, { inDoubt }?) -> Promise<void>`: copies those entries of `zip` into one file beside the recording's folder, reads them back and compares every byte. A zip without any gives a file without entries. **Rejects when they are not all kept,** and the caller must not write to the zip then. What stays after a failure:
  - before an ordinary first write: no file. The zip was not touched, so nothing speaks against it.
  - with `inDoubt: true`, for a zip on the disk that was not as it should be: an empty file, which reads as `unreadable` and refuses the release. It is made before anything else, so that a page that dies on the way leaves it too, and a full storage has room for it. Without the recording's folder, or with a storage that cannot even make an empty file, there is none: a doubt is then forgotten with the page.
- `keptZipOnlyEntries(appDir, ref) -> Promise<KeptZipOnly>`. **Rejects when the storage cannot say whether there is a file;** the release then answers `storage-failed`, and trying again can help.
  - `{ kind: 'none' }`: nothing was ever kept.
  - `{ kind: 'kept', parts }`: the kept entries as parts of a new zip, one contributor for each folder.
  - `{ kind: 'unreadable' }`: the file is there and cannot be read. A zip completed without it may lack the places of the codes and the log, so the browser copy must stay.

## Invariants & assumptions

- **That the file is there is a sign of its own:** the zip may have been written to a second time, or was in doubt. A release then asks for the bytes of the zip (`recording/rewritten-zip.ts`), not only for names and sizes.
- An empty or cut off file reads as `unreadable`. A page that died while it kept the entries leaves one too, though its zip was not touched yet, and so does a zip in doubt whose entries could not be kept. They cannot be told apart, so the copy stays.
- **Beside the recording's folder, never in it:** `<session>.zip-only`, a small zip. A file more in the folder would refuse the release of the browser copy, which counts the files.
- **They go with the folder:** `deleteSessionFolder` (`session-folders.ts`) removes the folder first and this file after it, also when the folder is gone already. Only the repair of a list entry whose folder is gone removes this file alone, after a second look for the folder (`recording/unfinished-recordings.ts`), and a failed keep before an ordinary write.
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

`zip-only-entries.test.ts`: only those folders and every byte of them, nothing in the recording's folder, a zip without any, storage that refuses or keeps something else (one other byte included), before a write and for a zip in doubt, the file of a zip in doubt made first, and a file that cannot be read told from none and from a storage that did not answer. `complete-zip.test.ts` holds that a completion takes them over; `unfinished-recordings.test.ts` that they go with the browser copy.
