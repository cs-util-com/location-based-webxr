# `mesh/forest-provider.ts`

## Purpose

A worker's forest tiles. The page asks for one zoom-16 tile at a time (the
forest layer's `forestTile`, `three/forest-layer.ts`); the provider builds it
from the worker's features and heights with `buildForestTile`, queues it below
mesh and terrain jobs, and keeps it in a cache bounded by bytes. It is a pure
core with no three.js and no worker API, so it is exported from the root
entry: the app's worker only says where the inputs come from and when the
worker is busy.

## Public API

- `createForestProvider({ world, schedule, now, tileOptions?, cacheBytes?, onBuilt? })`
  returns a `ForestProvider`:
  - `request(key, priority, signal?)`: a promise of a `ForestTileReply`.
    - `ok`: `tile` (the caller's own copy of the words, free to transfer),
      `source` (`built`, `cached` or `reheighted`), `generationMs` (0 for a
      plain hit), `cacheBytes` and `provisional` (it plants trees in a park or
      cemetery that reaches into a cell not loaded yet: ask again after new data).
    - `not-ready` with `missingCells`: a covering fetch cell is not loaded.
    - `outside-window`: the tile is not wholly inside the worker's terrain
      window, or there is no window yet. Checked before the cache, so a
      tile cached under an earlier window is refused once the window moved
      off it (`forestTileOutsideWindow`), as a fresh build would be.
    - An abort before the tile runs rejects with an `AbortError`.
  - `resume()`: starts the queue again once `world.busy()` is false.
  - `cacheBytes()`: the bytes of the cached words.
- `ForestWorld`: `busy`, `featuresVersion`, `features`, `generationOf(cell)`,
  `heights()` (`{ stamp, heightAt(lat, lng) }`) and `window()`.

## Invariants & assumptions

- **One tile per macrotask** (`schedule`), the smallest priority first, ties
  in request order. A message that arrives behind a run of forest jobs waits
  for at most one tile.
- **No tile starts while `world.busy()`**, so a mesh build that awaits a tile
  load or the terrain gate is not stretched by forest tiles in its gaps. The
  worker keeps its own busy count (the jobs a forest tile must not stretch),
  and calls `resume()` when that returns to zero.
- **Readiness** is `buildForestTile`'s: a tile is built only
  when every fetch cell that overlaps its box grown by the exclusion reach is
  loaded and the tile lies inside the window. Neither `not-ready` nor
  `outside-window` is cached; the page asks again after new data.
- **The cache key** is `forestTileCacheKey`: the tile key, every generation
  option, the load generation of each covering cell and the parks and
  cemeteries without mapped trees the tile plants some in, so a cell that
  reloads, or a tree mapped in a cell farther off, makes the entry stale. A worker whose cells never reload can pass
  a constant generation for a loaded cell.
- **A new heightfield re-heights**: an entry built under an older height
  stamp (the worker moves it when its held height grid is replaced) is
  re-sampled with `reheightForestTile` (same trees, new grounds) and
  stored under the new stamp; it is not regenerated.
- **The cache keeps its own buffer**: every `ok` reply carries a slice, which
  the worker may transfer.
- **Least recently used goes first** past the byte bound (`cacheBytes`,
  `FOREST_CACHE_BYTES`, 8 MiB by default); the entry just stored always stays.
  The default holds every tile within 4800 m of a place that is all forest, at
  any latitude; a smaller bound than the asked radius needs would build its
  tiles over and over.
- **Features** are indexed once per `featuresVersion` with the library's
  `createForestFeatureIndex`, and each tile gets only the features that
  reach it.

## Examples

```ts
const provider = createForestProvider({
  world,
  schedule: (run) => setTimeout(run, 0),
  now: () => performance.now(),
});
const reply = await provider.request("16/34186/22009", 120, signal);
if (reply.status === "ok") self.postMessage(reply, [reply.tile.words.buffer]);
```

## Tests

`forest-provider.test.ts`, on a hand-run event loop:

- a tile whose covering cell is still loading answers `not-ready`, and after
  it loads gives the same bytes as a fully loaded world;
- a reloaded covering cell makes the cached tile stale;
- the cached buffer stays usable after a reply's copy was transferred;
- a new heightfield re-heights a cached tile without building it;
- least-recently-used eviction past the byte bound;
- the default bound against all-forest places at 0, 25, 50 and 65 degrees, out
  to 4800 m;
- `outside-window` beyond the window and with no window, never built;
- a cached tile refused once the window moved off it, and served again
  when the window holds it;
- the features re-indexed when the data changes;
- a cached tile built again when its own park has trees now, not when another
  has; `provisional` only while a cell of its park is missing;
- a mesh request behind five forest jobs runs after at most one tile;
- an awaiting build (a tile load, then the terrain gate) runs no tile in its
  gaps, and the queue resumes after it;
- the smallest priority first; a cancelled request never built and rejected
  as aborted; a tile over a never-loading cell answered at once.
