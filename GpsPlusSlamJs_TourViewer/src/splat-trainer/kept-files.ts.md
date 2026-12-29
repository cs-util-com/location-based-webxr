# kept-files.ts

## Purpose

Reads what lies on the disk of a kept job. Changes nothing.

## Public API

- `OnDisk<T>` - a record's judgement (`kept-records.ts`), or `none` when the
  disk says that there is no such file, or `unreadable` for every other
  failure.
- `readRecord(store, key, readers, own?)` - any record, judged; the live page's run
  uses it too (`../splat-live/kept-run.ts`).
- `readJobRecord(store, contentKey)`,
  `readStretchRecord(store, contentKey, stretchKey)`.
- `filesOf(store, contentKey, stretchKey, record) -> FilesRead` - the splat
  and the picture (`StretchFiles`), or:
  - null when the splat is missing or has another size than recorded: the
    stretch is then not finished;
  - `unreadable` when the disk would not give the splat.

  A picture that is missing or of another size is left out (`look: null`)
  and the stretch stays. `lookUnreadable` says that there is one the disk
  would not give.

- `readStretch(store, contentKey, stretchKey) -> { record, files }` -
  `files` is `unreadable` also beside a record that is unreadable, newer or
  older: a stretch lies there and must not pass for one never kept.
- `readJob(store, contentKey) -> JobOnDisk | "unreadable"` - the job's
  record, every stretch's folder with its judgement, files and bytes, all
  keys, and `writtenBy`. `unreadable` when the files could not be listed.
  `writtenBy` is:
  - `newer` - one record of a newer page is enough for the whole job;
  - `unknown` - no newer one was seen, but a record could not be read;
  - `us` - every record was read, and none is newer.

## Invariants & assumptions

- **Never throws.**
- **"Could not be read" is never "not there".** What a failed read hides may
  be a finished stretch, or a newer page's record: nobody writes over it and
  nobody deletes beside it.
- `unreadable` is not `damaged`: a damaged record was read, and says
  nothing.
- `bytes` is too low when a file's size could not be read.
- The blobs are the browser's `File`s: their bytes are read when used, and
  a read fails once the file was deleted.

## Example

```ts
const found = await readJob(store, contentKey);
if (found !== "unreadable" && found.writtenBy === "us") show(found.stretches);
```

## Tests

Through `kept-stretches.test.ts` (torn files, sizes, unreadable and newer
records, bytes, and each single look at the disk failing in turn).
