# key-value-db.ts

## Purpose

A string-keyed store in the browser's IndexedDB: one database with one object store, for pages that keep a few values across reloads. In the Tour Viewer the editor's scan memory keeps file handles in it (`editor/scan-memory.ts`) and the feature matching check (`checks/feature-match/feature-match-store.ts`) keeps its run plan's photos; the Recorder keeps the handle of each recording's picked zip in it (`storage/picked-zip-handles.ts`). One implementation for both apps, so it lives in the framework.

## Public API

- `interface KeyValueStore` - `get`, `put`, `delete` by string key and `keys()`; every call may reject.
- `indexedDbKeyValueStore(factory: IDBFactory | undefined, name, storeName): KeyValueStore | null`
  - database `name` (version 1) with one object store `storeName` (out-of-line keys), created at the upgrade;
  - opened on first use and reused across calls; a failed or blocked open rejects and is tried again at the next call;
  - drops the cached connection on `close`, and closes then drops it on `versionchange` (a connection left open blocks another tab's upgrade or delete; closing it unblocks that); the next call opens again, and a newer schema version then rejects with `VersionError`. Only the currently cached connection's event clears the cache, so a late `close` from an older connection never drops a newer one;
  - one transaction per call, settled once: resolved at the transaction's `complete`, rejected at the request's `error`, or at the transaction's `abort` when the request itself had not failed;
  - a failed call rejects with the browser's own error, so a caller tells failures apart by `name`:
    - `QuotaExceededError`: the storage is full; the value was not stored. It arrives the same way whether the request failed or only the commit did;
    - `AbortError`: the transaction was aborted while the request was pending (the browser closing the connection, for example), or without a reason of its own. It says nothing about the storage being full;
    - any other name the browser gives a failed request or commit, passed on unchanged (`UnknownError`, for example);
    - `DataCloneError`: the value cannot be stored by structured clone;
    - from opening: the open request's error, or a plain `Error` when another tab blocks it;
  - `keys()` is `getAllKeys` as strings;
  - null where the browser has no IndexedDB.

## Invariants and assumptions

- A write that failed never resolves, and a call whose request fails does not wait for an event that may not come. The request's own `error` event rejects the call:
  - the transaction's `error` property is still null when that event reaches the transaction, so the reason would be lost there;
  - when the browser closes the connection by force (site data cleared), Chromium may send no `abort` after it, so waiting for `abort` would leave the call pending for ever. A call whose request had succeeded and whose commit was under way does get its `abort`, and calls that wait for the database to open get the open's error, so none of the calls pending at that moment stays pending (checked in Chromium 159 by clearing the site data during up to 400 calls);
  - when that error's default is prevented, the transaction ends in `complete` without the failed request; the call has rejected by then.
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

`key-value-db.test.ts`, on a small hand-written IndexedDB stand-in: null without IndexedDB, the database and one-time upgrade, one open for many calls, a named database listing its keys, a failed open tried again, a blocked open rejecting, dropping and reopening after `close` or `versionchange` (closing the handle on `versionchange`), and keeping a newer cached connection when a stale connection fires `close`. For every method, how each end of a transaction settles the call (once, with which error name, and after which event): a failed request, a connection closed by force (one call at a time, and several pending together), a commit that fails without a failed request, an abort before and after the request is done, a prevented request error, and success. The stand-in fires these events in the order measured in Chromium, where a full storage is a failed commit. The Tour Viewer's `editor/scan-memory.test.ts` checks that its scan database is opened by name.
