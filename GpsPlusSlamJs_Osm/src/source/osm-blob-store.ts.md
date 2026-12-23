# `source/osm-blob-store.ts`

## Purpose

The persistence seam: a minimal string-keyed blob store, injected by the
consumer.

## Public API

`OsmBlobStore` — `get(key)`, `put(key, value)`, `delete(key)`, `keys()`, all
promise-returning.

- `listEntries?(prefix)`: the matching entries as `StoredEntry` (`key`,
  `bytes`, `modifiedAt`). Optional, and the only thing the clean-up of old map
  cells needs; without it nothing is ever cleaned up. An implementation leaves
  out an entry it is not certain about.

## Invariants & assumptions

- **Injected, never imported.** This package runs in Node (tests, the
  investigation harness), on a browser main thread, and inside a Web Worker;
  none of those share a storage API. The consumer supplies OPFS- or
  IndexedDB-backed storage, tests supply `MemoryBlobStore`.
- **Known limitation, accepted deliberately:** a blob shape has no indexes, no
  cursors, no partial reads and no transactional multi-store writes. "Every
  feature tagged X across all cached tiles" means loading and parsing whole
  tiles. That is fine for this package's access patterns, which are always
  "the tiles around the user" — and if it stops being fine, a consumer can back
  the interface with IndexedDB without this package changing.
- **Implementations may throw and callers must survive it.** Quota-exceeded and
  permission-revoked both throw on read; `CachingSource` treats a throwing store
  as a cache miss.

- **`put` and `delete` do not say whether they worked.** An implementation may
  hide a failure, as the framework's browser store does (it logs a failed write
  itself). Then the entry is simply missing or still there; callers' counters
  (`CachingSource.stats.stores`, `TrimReport`) can be too high, and no caller
  may rely on them for more than a report.

## Tests

`caching-source.test.ts` covers the throwing-store path and the corrupt-entry
paths through `MemoryBlobStore` plus spies.
