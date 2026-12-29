# `recording/add-photo-positions.ts`

## Purpose

Adds the calculated photo positions (`photo-positions/1.json`) to the zip of a finished recording, in the chosen file. The recording cannot be made again, so this module writes only when nothing is in doubt, reads the whole file back afterwards, and answers whether the browser copy may go.

## Public API

- `WrittenZip`: the file's `handle`, its `size` and `lastModified` read back after Stop wrote it, and the `blob` that was written.
- `addPhotoPositions(zip, text, { estimate, keepZipOnly }) -> Promise<AddPositionsOutcome>`. **Never rejects.**
  - `text`: the file's content, from the framework's `writePhotoPositions`.
  - `estimate`: `navigator.storage.estimate`, or an answer of `undefined`.
  - `keepZipOnly(zip)`: keeps what the browser copy lacks of the zip (`storage/zip-only-entries.ts`). It is asked right before the write, and rejects when it could not keep all of it. Asked with `{ inDoubt: true }` before the comparison of a zip whose list of files cannot be read; a rejection does not end that comparison.
  - `{ kind: 'added', file, fileCount }`: written and read back. `file` is the zip as it is on the disk now.
  - `{ kind: 'not-written', why }`: the file is as it was.
  - `{ kind: 'doubtful', why }`: the file is not known to be whole. **The browser copy and the zip in memory must stay.**
- `comparedWhole(zip, why, signal?) -> Promise<AddPositionsOutcome>`: reads all of the file; `not-written` for `why` when every byte is what Stop wrote, else `doubtful`, also when `signal` stops it. For whenever reading the file went wrong once. Never rejects.
- `unchangedFile(zip) -> Promise<File | null>`: the file, when it still has that size and time. Never rejects.

## Before the write

Nothing is written, and the answer is `not-written` unless another is named, when:

- the file has another size or time than after Stop, is gone or cannot be read (`doubtful`: what was proven about it no longer holds);
- the zip would grow past `DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes`, since the splat page would then refuse a recording it could open before;
- there is less room than the size of the zip with the new entry, or the browser does not say how much (it writes into a copy of the whole file);
- the zip cannot be appended to (`inspectZipDirectory` or `appendEntriesToZipFile` answers `fallback`). It is never built anew for this. The file is then compared with what Stop wrote: another byte anywhere means `doubtful`;
- its list of files on the disk is not the one Stop wrote (`doubtful`): the append builds the new list from it;
- it has the entry already. The append itself does not check that;
- what only the zip has could not be kept in the browser.

## After the write

- **After a write that failed,** the file is compared byte by byte with what Stop wrote. Equal: `not-written`. Anything else: `doubtful`.
- **After a write that reports success,** all of the file is read back: its size, every byte of the recording and every old record of the directory against the zip that Stop built, never against what was on the disk before the write, and then the new entry's text through zip.js, which shares no code with the writer.

## Invariants & assumptions

- The browser writes into a copy and puts it in place at the end, so a failed write leaves the old file; the comparison above checks that. **On Android the last step copies the bytes over the old file, so a page that dies in it can leave a broken one.** The browser copy and what `keepZipOnly` kept give the whole recording back then.
- The files are compared in parts (`storage/same-bytes.ts`), so no whole zip is read into memory.
- `navigator.storage.estimate()` tells this site's share of the disk, not the disk's free space, so a write can still run out of room. It then fails, which leaves the old file.
- The recording lies at the top of its zip, without a folder around it, as the recorder writes it.

## Example

```ts
const outcome = await addPhotoPositions(zip, text, {
  estimate: () => navigator.storage.estimate(),
  keepZipOnly: (built) => keepZipOnly(ref, built),
});
if (outcome.kind !== 'doubtful') releaseBrowserCopy();
```

## Tests

`add-photo-positions.test.ts`: the whole recording unchanged beside the new entry; one test for each refusal, each with the file untouched; a wrong byte in the list of files and a zip that no longer opens before the write, the doubt noted before that one is compared; a write that fails at each step; a failed write that did change the file, by its length and by one byte; and damage of each part of the file after a write that reported success.
