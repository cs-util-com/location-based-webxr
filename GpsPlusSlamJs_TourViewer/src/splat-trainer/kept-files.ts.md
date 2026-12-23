# kept-files.ts

## Purpose

Reads what lies on the disk of a kept job. Changes nothing.

## Public API

- `OnDisk<T>` - a record's judgement (`kept-records.ts`), or `none`, or
  `unreadable`: listed, but the disk would not give it.
- `readJobRecord(store, contentKey)`,
  `readStretchRecord(store, contentKey, stretchKey)`.
- `filesOf(store, contentKey, stretchKey, record) -> StretchFiles | null` -
  null when the splat is missing or has another size than recorded: the
  stretch is then not finished. A picture of another size is left out
  (`look: null`) and the stretch stays.
- `readJob(store, contentKey) -> JobOnDisk` - the job's record, every
  stretch's folder with its judgement, files and bytes, all keys, and
  `newer`: one record of a newer page is enough for the whole job.

## Invariants & assumptions

- **Never throws:** a file that cannot be read is `unreadable` or missing.
- `unreadable` is not `damaged`: it may be a newer page's record, so
  nobody writes over it. The store answers a file it cannot open like one
  that is not there; the listing tells them apart.
- The blobs are the browser's `File`s: their bytes are read when used, and
  a read fails once the file was deleted.

## Example

```ts
const { newer, stretches } = await readJob(store, contentKey);
```

## Tests

Through `kept-stretches.test.ts` (torn files, sizes, unreadable and newer
records, bytes).
