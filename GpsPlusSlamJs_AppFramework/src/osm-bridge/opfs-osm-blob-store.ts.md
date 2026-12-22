# `osm-bridge/opfs-osm-blob-store.ts`

## Purpose

OPFS-backed persistence for the `OsmBlobStore` that `osm-h3` asks a
consumer to inject.

## Public API

- `class OpfsOsmBlobStore implements OsmBlobStore` — `get`, `put`, `delete`,
  `keys`, `listEntries(prefix)`, plus `stats` (`gets`, `hits`, `puts`, `deletes`, `errors`).
  Constructed with `{ directory, warn? }`.
- `listEntries(prefix)`: `OsmBlobStoreEntry[]` (`key`, `bytes`,
  `modifiedAt`), which the library's clean-up of old map cells deletes from.
- `type OsmBlobStoreWarn = (message, details) => void` - where a failed write
  or listing is reported; defaults to `console.warn` with an
  `[OsmBlobStore]` prefix.
- `interface OsmBlobStore` — declared structurally, see below
- `openOsmStoreDirectory(root, name?): Promise<FileSystemDirectoryHandle>`
- `fileNameFor(key)`, `keyForFileName(name)`, `OSM_STORE_DIR`

## Why it imports no logger (2026-10-01)

The design system's no-build labs import this file as served TypeScript: the
globe lab warms this same OPFS cache during its fly-in so OsmDemo opens warm.
The served routes resolve only `.js` specifiers, and the
framework logger imports `@sentry/browser`, which no lab can resolve. So the
logger import is gone and warnings go to the injected `warn`.

Nothing is lost where it is constructed today: `log.warn` also reports a
Sentry Issue, so every existing production construction site passes
`warn: (m, d) => log.warn(m, d)`. That is one site, OsmDemo's worker
(`GpsPlusSlamJs_OsmDemo/src/worker/osm-store-warn.ts`, pinned by its
test). A page that cannot load the logger (the globe lab's arrival
prefetch) keeps the `console.warn` default.

## Invariants & assumptions

- **It takes NO dependency on `osm-h3`, and that is load-bearing.**
  The framework is published to npm and `osm-h3` is not, so any
  dependency on it — even an optional peer — makes `pnpm install` fail with a
  registry 404 for every framework consumer. `OsmBlobStore` is therefore declared
  structurally (small, stable). This module compiles, ships and installs
  standing alone.
  - **Consequence:** anything needing the OSM package's _runtime_ exports (an
    index/score worker) cannot live here until that package is published. It
    belongs in the consumer app meanwhile — which is where this repo puts worker
    shells regardless.
- **Every failure path is a cache MISS, never a throw.** `CachingSource`'s whole
  contract is that a corrupt or absent entry costs a network request rather than
  a session; a throwing store would turn a storage hiccup into a failed session.
  A failed `put` is warned and swallowed — the tile is already in hand, so losing
  the cache entry costs one future request, while propagating would throw away
  the data too.
- **Keys are escaped into FLAT filenames, not nested directories.** OSM keys
  contain slashes (`osm/v2/<cell>`, `rules/v1/table.csv`) and come from a library
  free to change their shape. Creating directories from a caller-supplied string
  is how a `..` segment becomes a traversal, and it turns `keys()` into a
  recursive walk for no benefit. `encodeURIComponent` is reversible, which
  `listCachedTiles()`'s prefix filter depends on.
- **`keys()` ignores files it did not write**, so the directory can be shared.
- **`listEntries()` is stricter, because things are deleted by it**: a file is
  on the list only if this store writes that very name, so another spelling of
  a key, a half-written `.crswap` file and a folder are left out, and so is a
  file that cannot be read. A listing that fails lists nothing.
- **The directory is injected**, so the store's constructor cannot fail and a
  consumer can place OSM data somewhere evictable separately from recordings.
- **Writing goes through
  [`writeFileOrAbort`](../storage/write-file-or-abort.ts.md)**, never a
  hand-rolled `createWritable`/`write`/`close`.
  - `close()` is what COMMITS the temp file, so closing on the failure path
    swaps a **truncated** blob over a previously good one. The earlier version
    closed in a `finally` and reasoned about a zero-length file being
    recoverable — but the realistic failure (quota exceeded mid-stream on a
    cache holding tens of MB of res-7 tiles) truncates rather than empties.
  - That distinction matters downstream: `CachingSource` only rejects entries
    that fail `JSON.parse`/`isTileResult`, so a truncated blob is a permanent
    miss on that tile until something evicts it.
  - The helper also reports the _write_ error rather than whatever `close()`
    threw on top of it.

## Examples

```ts
import { CachingSource } from 'osm-h3/source';
import {
  OpfsOsmBlobStore,
  openOsmStoreDirectory,
} from 'gps-plus-slam-app-framework/osm-bridge';

const store = new OpfsOsmBlobStore({
  directory: await openOsmStoreDirectory(appRootHandle),
});
const source = new CachingSource({ inner: overpass, store });
```

## Tests

`opfs-osm-blob-store.test.ts` — key round-tripping and flatness, listing keys in
their original form, ignoring foreign files, delete idempotence, the three
failure paths (read, write, list) each staying a miss, what `listEntries`
leaves out, and a part-way write
leaving the previous entry intact. The fake writable models the real temp-file
semantics — `close()` commits, `abort()` discards — because a fake with only
`close()` cannot tell a correct failure path from one that commits a truncated
file over good data. A fake
`FileSystemDirectoryHandle` is used because OPFS does not exist in the Node test
environment and because a real backend cannot be asked to fail on demand.
