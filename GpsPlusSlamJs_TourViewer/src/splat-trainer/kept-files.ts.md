# kept-files.ts

## Purpose

Reads one record from the disk. Changes nothing.

## Public API

- `OnDisk<T>` - a record's judgement (`kept-records.ts`), or `none` when the
  disk says that there is no such file, or `unreadable` for every other
  failure.
- `readRecord(store, key, readers, own)` - the record under `key`, judged; `own` is the
  version its page writes.

## Invariants & assumptions

- **Never throws.**
- **"Could not be read" is never "not there".** What a failed read hides may
  be a finished splat, or a newer page's record: nobody writes over it.
- `unreadable` is not `damaged`: a damaged record was read, and says
  nothing.

## Example

```ts
const found = await readRecord(store, "record", RUN_READERS, RUN_VERSION);
```

## Tests

Through `../splat-live/run-keeper.test.ts` (torn files, unreadable and newer records).
