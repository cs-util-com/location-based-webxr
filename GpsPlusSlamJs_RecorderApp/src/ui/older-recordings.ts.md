# `older-recordings.ts`

## Purpose

The recordings of the opened folder. It reads them into the store's `startScreen.older` one by one and keeps what a store cannot hold: the file handles, the running read and the ways read so far, by a recording's `id`.

## Public API

- `createOlderRecordings(getStore)` returns:
  - `read(folder)`: reads the zips in the folder itself and those in its scenario subfolders. A read still running is aborted. Never rejects: a failure becomes `folderFailed`.
  - `entryOf(id)`: the file of a listed recording, null for an id of a folder that is no longer open.
  - `wayOf(id)`: the recorded GPS way, read from the zip once. Empty when there is none, or the zip cannot be read.
  - `writeMapData()`: writes the map data into the zips that lack it (`storage/coverage-backfill.ts`). A no-op while one runs. A refused right and a failure land in `mapData`. Call it from a tap: the browser asks for the right to write.
  - `stop()`: drops a running read, for example when a replay starts.

## Invariants & assumptions

- An `id` is the place in this module's list, so ids and handles always belong to the same read. What an aborted read still delivers is ignored.
- Zips are only read. The one exception is `writeMapData`, which touches only zips lying in the folder itself: the writer finds a file by its name there.

## Example

```ts
const recordings = createOlderRecordings(() => store);
store.dispatch(folderReading(folder.name));
await recordings.read(folder);
```

## Tests

- `older-recordings.test.ts`: both places a zip can lie in, a failed read, a second folder during a read, the cached and the broken way, and writing map data (which zips, a refused right, a failure, one run at a time).
