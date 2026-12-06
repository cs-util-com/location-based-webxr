# key-value-db.ts

## Purpose

A string-keyed store in the browser's IndexedDB: one database with one object store, for pages that keep a few values across reloads. In the Tour Viewer the editor's scan memory keeps file handles in it (`editor/scan-memory.ts`) and the feature matching check (`checks/feature-match/feature-match-store.ts`) keeps its run plan's photos; the Recorder keeps the handle of each recording's picked zip in it (`storage/picked-zip-handles.ts`). One implementation for both apps, so it lives in the framework.

## Public API

- `interface KeyValueStore` - `get`, `put`, `delete` by string key and `keys()`; every call may reject.
- `indexedDbKeyValueStore(factory: IDBFactory | undefined, name, storeName): KeyValueStore | null`
  - database `name` (version 1) with one object store `storeName` (out-of-line keys), created at the upgrade;
  - opened on first use and reused across calls; a failed or blocked open rejects and is tried again at the next call;
  - drops the cached connection on `close`, and closes then drops it on `versionchange` (a connection left open blocks another tab's upgrade or delete; closing it unblocks that); the next call opens again, and a newer schema version then rejects with `VersionError`. Only the currently cached connection's event clears the cache, so a late `close` from an older connection never drops a newer one;
  - one transaction per call, resolved at `complete`, rejected at `error` or `abort`;
  - `keys()` is `getAllKeys` as strings;
  - null where the browser has no IndexedDB.

## Invariants and assumptions

- Values go in by structured clone, so a `FileSystemFileHandle`, a `Blob` or typed arrays are stored as they are.
- The database version is fixed at 1: after another tab upgrades the schema to a newer version, an open tab rejects every later call with `VersionError` until it reloads newer code.
- The adapter never swallows a failure; each caller decides what a rejection means (the scan memory: nothing remembered; the feature match check: each failure reported once; a rejected write sets `photoStoreFailing` and keeps the record in memory, written again when the next record comes or a photo or result write succeeds, lost only on reload before a retry succeeds; a failed restore read keeps the shot and flags storage failing until it is retaken or a later start reads it; the Recorder: the zip is picked again).

## Example

```ts
const db = indexedDbKeyValueStore(indexedDB, 'my-db', 'items');
await db?.put('a', { n: 1 });
await db?.keys(); // ["a"]
```

## Tests

`key-value-db.test.ts`, on a small hand-written IndexedDB stand-in: null without IndexedDB, the database and one-time upgrade, one open for many calls, a named database listing its keys, a failed open tried again, a blocked open and a failed transaction rejecting, dropping and reopening after `close` or `versionchange` (closing the handle on `versionchange`), and keeping a newer cached connection when a stale connection fires `close`. The Tour Viewer's `editor/scan-memory.test.ts` checks that its scan database is opened by name.
