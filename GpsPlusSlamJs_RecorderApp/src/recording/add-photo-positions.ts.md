# `recording/add-photo-positions.ts`

## Purpose

Adds the calculated photo positions (`photo-positions/1.json`) to the zip of a finished recording, in the chosen file. The recording cannot be made again, so this module writes only when nothing is in doubt, reads the whole file back afterwards, and answers whether the browser copy may go.

## Public API

- `WrittenZip`: the file's `handle`, its `size` and `lastModified` read back after Stop wrote it, and the `blob` that was written.
- `addPhotoPositions(zip, text, estimate) -> Promise<AddPositionsOutcome>`. **Never rejects.**
  - `text`: the file's content, from the framework's `writePhotoPositions`.
  - `estimate`: `navigator.storage.estimate`, or an answer of `undefined`.
  - `{ kind: 'added', file, fileCount }`: written and read back. `file` is the zip as it is on the disk now.
  - `{ kind: 'not-written', why }`: the file is as it was.
  - `{ kind: 'doubtful', why }`: the file is not known to be whole. **The browser copy and the zip in memory must stay.**
- `unchangedFile(zip) -> Promise<File | null>`: the file, when it still has that size and time. Never rejects.

## Before the write

Nothing is written when:

- the file has another size or time than after Stop, is gone or cannot be read (`doubtful`: what was proven about it no longer holds);
- the zip would grow past `DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes`, since the splat page would then refuse a recording it could open before;
- there is less room than the size of the zip with the new entry, or the browser does not say how much (it writes into a copy of the whole file);
- the zip cannot be appended to (`inspectZipDirectory` or `appendEntriesToZipFile` answers `fallback`). It is never built anew for this;
- it has the entry already. The append itself does not check that.

## After the write

- **After a write that failed,** the file is compared byte by byte with what Stop wrote. Equal: `not-written`. Anything else: `doubtful`.
- **After a write that reports success,** all of the file is read back: its size, every byte of the recording and every old record of the directory against the zip that Stop built, and then the new entry's text through zip.js, which shares no code with the writer.

## Invariants & assumptions

- The browser writes into a copy and swaps it in at the end, so a failed write or a page that dies leaves the old file. The comparison above checks the first; the second is checked by a browser test, and on a phone only by hand.
- The files are compared in parts of 4 MiB, so no whole zip is read into memory.
- `navigator.storage.estimate()` tells this site's share of the disk, not the disk's free space, so a write can still run out of room. It then fails, which leaves the old file.
- The recording lies at the top of its zip, without a folder around it, as the recorder writes it.

## Example

```ts
const outcome = await addPhotoPositions(zip, text, () =>
  navigator.storage.estimate()
);
if (outcome.kind !== 'doubtful') releaseBrowserCopy();
```

## Tests

`add-photo-positions.test.ts`: the whole recording unchanged beside the new entry; one test for each refusal, each with the file untouched; a write that fails at each step; a failed write that did change the file, by its length and by one byte; and damage of each part of the file after a write that reported success.
