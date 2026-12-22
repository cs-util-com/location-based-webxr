# osm-tile-cache.ts - the OSM tile cache's store and source, built once

- Purpose: the one place OsmDemo's worker builds the OSM tile cache's store
  and its Overpass source, the latter through the Osm library's
  `createCityTileSource` (the globe's city uses the same construction;
  the globe's arrival prefetch once wrote this cache through this module).
- Public API:
  - `OSM_DEMO_USER_AGENT` - how the demo identifies itself to the Overpass
    operators (the `User-Agent` and `Referer` headers).
  - `openOsmStore({ storage?, warn? })` -> the framework's
    `openPersistentOsmStore` (`gps-plus-slam-app-framework/osm-bridge`; it
    lived here until 2026-10-06, when the globe's city became a third
    caller), or a `MemoryBlobStore` (the worker's store: it must start
    without OPFS). `warn` is where the store reports failures (the worker
    passes the framework logger, `worker/osm-store-warn.ts`; the default is
    `console.warn`).
  - `createOsmTileSource(store, { fetchImpl?, staticTiles?, onForegroundDownload?, writeTurn? })` -> the Osm library's
    `createCityTileSource` (`CachingSource` over `OverpassSource`, the one
    construction the globe's city uses too) with the demo's user agent.
    Every OsmDemo tile fetch (foreground or ring prefetch) goes through one
    of these. With
    `staticTiles: true` (the worker's init, unless the URL says `tiles=off`)
    the project's static tile host `OSM_TILES_BASE_URL` is asked first and
    any refusal falls back to the race at once (the library's
    `StaticTileSource`). `onForegroundDownload(tile)` is told when a fetch
    someone waits on goes past the cache (the library's `onCacheMiss`,
    filtered): never for a cache hit, never for a speculative ring warm.
    `writeTurn` goes to the library's option of that name: when a fetched
    tile may be written.
- Invariants & assumptions:
  - The cache key is the library's `osm/v{OVERPASS_SCHEMA_VERSION}/{tile}`
    and the directory is the framework's `OSM_STORE_DIR` (`osm`). Both are
    the libraries' own constants; this module only composes them.
  - The age limit of a stored cell (30 days) and the room for all of them
    (500 MB) are the library's, set by `createCityTileSource`: this module
    adds nothing. The worker calls the source's `trimStoredCells()`.
  - The framework's `openPersistentOsmStore` answers `undefined` instead of falling back,
    because a prefetch must know when nothing it fetches would outlive the
    page; the worker's `openOsmStore` falls back to memory instead.
  - It imports only `osm-h3` and
    `gps-plus-slam-app-framework/osm-bridge`.
- Examples:

  ```ts
  const store = await openOsmStore();
  const source = createOsmTileSource(store);
  const tile = await source.fetchTile("871fa199affffff", { signal });
  ```

- Tests: `osm-tile-cache.test.ts` - the worker's store falls back to memory
  and is the persistent one when OPFS is there (the opener's own tests moved
  to the framework's `open-osm-store.test.ts`), and the
  source writes the key OsmDemo reads while
  sending the demo's user agent; a foreground miss is reported, the cache hit
  after it and a speculative fetch are not; the clean-up of old cells, through
  the real store on a folder with other files in it, deletes the oldest cells
  only, and the worker calls it after an answered `update`.
