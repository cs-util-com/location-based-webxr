# Key-value IndexedDB store connection edge cases: follow-up

## Where it stands

`GpsPlusSlamJs_AppFramework/src/storage/key-value-db.ts` caches its opened
`IDBDatabase` promise across calls, drops it on `close`, closes and drops it
on `versionchange`, and clears the cache when `open` rejects (`onerror` or
`onblocked`). Two low-frequency browser edge cases remain outside that event
path:

- **Forced close before `close` event dispatch.** When the browser forces an
  IndexedDB connection closed (for example while clearing site data), the
  connection's close-pending state can become visible before the `close` task
  runs. A `get`, `put`, `delete`, or `keys` call in that narrow window hits
  `database.transaction(...)`, which throws `InvalidStateError` and rejects
  that single call; the subsequent `close` event then clears the cache so
  later calls reopen.
- **Blocked open that later succeeds.** An `IDBOpenDBRequest` that fires
  `onblocked` is not cancelled by the browser. Once the blocking tab closes
  its handle, the same request still fires `onsuccess`; because the adapter's
  promise already rejected on `onblocked`, the opened `IDBDatabase` is never
  resolved to a caller and remains open until garbage collection or
  `versionchange`.

## What to do

1. Decide whether a `database.transaction(...)` `InvalidStateError` on a
   closing handle should drop the cached promise (when `db === opened`) and
   retry the open once, or keep rejecting the in-flight call as today. If
   retried, add a stand-in test that closes a connection without firing
   `onclose` first and confirms the call succeeds on the reopened handle.
2. In `open()`, track whether the promise has already settled (for example
   via `onblocked`); if `onsuccess` arrives after rejection, call
   `request.result.close()` immediately without caching or resolving it, and
   cover that sequence in `key-value-db.test.ts`.

## Why it was not done in the same change

Both items extend the adapter's open and transaction contracts beyond
dropping dead connections on `close` and `versionchange`, and `onblocked`
handling already behaved this way. A single rejected call is reported once.
A rejected write keeps its record: the feature match check holds the photo
in memory, sets `photoStoreFailing` and writes it again when the next
record comes or a photo or result write succeeds, so a photo is lost only
if the page reloads before a retry succeeds. A rejected read at restore has
nothing to hold: the shot stays, the page says storage is failing, and the
next start reads again; a failed log read stops this load's log writes.
The database version is fixed at 1, so `onblocked` is rare.

## Related

- [key-value-db.ts.md](../src/storage/key-value-db.ts.md): public API and
  invariants of the IndexedDB key-value store.
