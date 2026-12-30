# `worker/demo-worker.ts`

## Purpose

The worker entry point: everything expensive in the demo, off the UI thread. Owns
the data source, the OPFS tile cache, the rule table, the affordance index, the
mesh build, the DEM sampling and `explainCell`.

## Public API

None — it is an entry point, not a module. It registers one `message` listener and
is reached only through `worker/protocol.ts`.
Once it listens it posts `WORKER_STARTED`, which the page waits for
([`worker-start.ts`](worker-start.ts.md)).

**It is listed in `knip.json` under `GpsPlusSlamJs_OsmDemo.entry`**, because knip's
Vite detection finds `src/main.ts` through `index.html` but does not follow
the worker's address (`?worker&url`). Without that entry the whole file reads as dead code.

## Invariants & assumptions

- **Never import this from a test.** It calls `self.addEventListener` at import
  time, so importing it into a vitest run wires a worker message handler onto the
  main thread. That is why `describeTerrain` lives in `terrain-note.ts` — the
  test needed it and could not reach in here for it.
- **Every request path replies.** An exception in a worker rejects nothing on the
  main thread; a request whose failure is not turned into a message is a promise
  that never settles. Both `then` arms post, and both check `signal.aborted` first
  so a superseded request stays superseded.
- **The heightfield is held here, not passed in per request.** Buildings, trees
  and (later) the ground layers must stand on the _same_ surface, and the surface
  is per-position while the mesh is also rebuilt on a category change. One owner
  means the main thread cannot hand back a stale field — the exact bug
  `terrain-cycle.ts` was written to prevent when both lived on the main thread.
  - The loads themselves, the ground beyond the near square and the upgrade
    are [`terrain-loads.ts`](./terrain-loads.ts.md)'s; this file builds it in
    `init` and settles the terrain gate after each load. Beside the globe
    (`besideGlobe`) it also hands them a provider at `RIM_DEM_ZOOM`
    (`createRimDemProvider`), so the ground's rim is brought to the globe's
    heights ([`rim-blend.ts`](./rim-blend.ts.md)); without the globe that
    gives none.
  - A DEM outage stores `undefined`, deliberately, so a later mesh build cannot
    silently stand on the **previous** position's relief.
- **OPFS works here, and is better here.** `navigator.storage.getDirectory()` is
  available in workers, and OPFS offers synchronous access handles only off the
  main thread. The tile cache moved with the fetching rather than staying behind.
  - **One store, three tenants**: Overpass tiles (`osm/v{n}/…`), the rule table
    (`rules/v1/…`) and — since the Mapterhorn composition — DEM tile bytes,
    keyed by full request URL through `createCachingTileFetch`. The key
    families cannot collide, so a second OPFS directory would buy nothing.
  - **The store and the Overpass source are built in
    [`osm-tile-cache.ts`](../osm-tile-cache.ts.md)** (`openOsmStore`,
    `createOsmTileSource`), the one place the globe's arrival prefetch builds
    them too, so the prefetch warms exactly the cache this worker reads.
  - **A downloaded cell is stored after the `update` that needed it.** The
    source writes when `cellWriteHold` (the library's `WriteHold`) lets it, and
    every running `update` holds it (each write for 30 seconds at most), so the first picture never waits for
    turning a cell of tens of MB into text and storing it. Until its write has
    ended the cell is served from memory. A tab closed before the write loses
    that one cache entry: the cell is downloaded again next time.
  - **Old cells are deleted once per visit**, after the first answered `update`
    and its cell writes: `trimStoredCells()` of the library's source deletes
    the oldest ones until the rest fits in 500 MB. It keeps every cell this visit asked for and
    never touches the other two tenants. A cell older than 30 days is
    drawn at once and refreshed after the build, for the next read; that
    download posts no `downloadStarted`.
  - **A foreground download is posted as it starts.** The source's
    `onForegroundDownload` posts the `WorkerNotice` `downloadStarted`
    (`protocol.ts.md`) whenever a fetch someone waits on goes past the cache.
    A cache hit and a ring warm post nothing, so the page's overlay can say
    "Building the map…" for local work and name a download only for a real one.
    It is posted for any foreground OSM fetch through that source, a geo-event
    fetch included, not only `update`'s.
- **Every start asks the rule sheet, and `init` waits for the answer** (at most
  the loader's 8 s), because nothing can be scored without the table. The map
  cell of `startAt` is fetched meanwhile
  ([`early-cell.ts`](./early-cell.ts.md)) and handed to the first `update`. It
  is not stored before that update holds the writes, and its
  `downloadStarted` is posted when the update takes it: before, the page has
  no refresh to announce.
- **The DEM provider is composed in [`dem-provider.ts`](../dem-provider.ts.md)**
  (Mapterhorn primary, AWS Terrarium fallback, one shared caching fetch), not
  inline in `init` — `init` needs `navigator.storage` and `OffscreenCanvas`, so
  wiring built there is untestable by construction. `init` supplies only the
  browser-bound pieces (the store, `browserPngDecoder()`) and records the
  provider's `sourceId`, which every `terrain` reply carries back as
  `TerrainResult.demSourceId` so the page labels a field with the provider
  that actually sampled it. Each reply also snapshots the provider's
  cumulative serving counters into `TerrainResult.demStats` (copied, so the
  page's snapshot cannot mutate under a later batch) — the aggregate answer
  to "which member of the composition actually served", which the AR readout
  renders as the primary's share.
- **The merged features never leave.** They are ~21 MB. `explainCell` and the
  mesh build both run here _because_ that is where the features are; answering
  either on the main thread would mean shipping them across.
- **The obstacle index is held here too, and is built LAZILY** — on the first
  `planRoute` request of a feature set, not on the publish path
  (`obstacle-index-cache.ts`). The corpus
  measurement put a res-13 sweep at ~1 900–2 700 covered cells and a few hundred
  milliseconds per extract, on extracts smaller than the demo's own working set,
  so building it with the city would slow every publish for a feature most
  sessions never use. It is keyed on `pipeline.loadedTileCount()` rather than on
  the key of a city part, because that key also carries the terrain's stamp and
  terrain does not change what blocks an agent.
- **`planRoute` is the one SYNCHRONOUS long handler**, so it delays the next
  `update`. Its expansion cap (`agent-route.ts`) is therefore a publish-latency
  bound as well as a click-freeze bound, and `abort` cannot preempt it — the
  search never yields to check the signal. This is the one place where the
  `inFlight` cancellation below does not actually stop work.
- **`inFlight` maps request id → `AbortController`**, which is what makes `abort`
  stop real work rather than just discard a reply.
  - **The signal has to go INTO the work, not only be checked after it.** Both
    long paths now do: `pipeline.update(..., signal)` and
    `terrainField.ensureAround(..., signal)`. Terrain was the outlier until #270
    — the `signal.aborted` check after it meant nothing stale was ever applied,
    but it could only run once the whole DEM batch had been pulled, so every
    superseded load was paid for in full. An unsignalled call is worse than
    merely uncancellable there: `InFlightRequests` marks it `pinned`, which pins
    the request for every other joiner too. **A post-hoc check is a correctness
    guard, never a cost one.**
- **This is the first consumer to exercise `osm-h3`'s worker-safety.**
  The package documents the claim in six places and shapes its public types around
  it; nothing had ever tested it. Treat it as newly verified rather than
  long-established.

## Examples

Not called directly. The shape of one handler:

```ts
case "explain": {
  const scored = pipeline.scoreFor(cell);          // provenance map, not geometry
  if (scored === undefined) return undefined;
  const covering = Object.keys(scored.contributors[category] ?? {}) /* … */;
  return explainCell(cell, covering, table, category);
}
```

## Error reporting

`worker-monitor-start.ts` is the first import: the page's reports do not reach a worker, so it reports its uncaught errors and its logger's warnings and errors itself, under the app name `osm-demo` with the tag `thread: worker`, when the page named it `reports-on` (the framework's `utils/app-monitor.ts.md`). It neither throws nor waits, so the page gets `WORKER_STARTED` in time. An error caught here and sent back in a reply is reported once, by the page.

## Tests

No direct unit test — see the import warning above. It is covered by the e2e
suite, all 24 tests of which now run through it (notably the OPFS cache-hit test,
the terrain test and the details-panel test, which exercise the three non-trivial
handlers). `worker-round-trip.test.ts` and `rpc-client.test.ts` cover the boundary
it sits behind.

## `workerTimings` — stages 6 and 7

The `update` handler reports `terrainWaitMs`, `meshMs` and its own
`workerTotalMs` beside the snapshot, plus
`prefetchMs` (queueing the neighbour ring) and `queueMs` (post-to-dispatch).

- **Beside the snapshot, not on it.** `DemoPipeline.update` builds the snapshot
  before either stage has happened; the terrain join and the mesh build are this
  handler's work. Putting them on the snapshot would mean mutating it after the
  fact.
- **`terrainWaitMs` is the stage the plan's first enumeration missed.** W3 runs
  the terrain load concurrently with the fetch and the scoring, so the join
  costs nothing when those are slow — and a fully cached refresh is exactly when
  they are not, which is the corner where a concurrent load becomes a visible
  wait. Legitimately zero on a category change or a widening ring.
- **`workerTotalMs` exists so the page can derive the clone cost** without
  subtracting a worker timestamp from a page one. See `click-timings.ts.md`.

- **`queueMs` is the one measurement that crosses the boundary**, and
  deliberately: it is post-to-dispatch, which neither side can see alone. The
  page stamps `nowEpochMs()` into the request; the handler subtracts it from its
  own. `performance.timeOrigin` makes that a real duration rather than an
  offset, and this worker also runs the concurrent DEM load (W3), so an `update`
  can sit here behind ~55 000 heightfield samples. Until this existed that time
  was folded into the page-side term and read as structured-clone cost — a
  completely different remedy.
- **`prefetchMs`** — queueing the background neighbour ring. Small and
  synchronous, enumerated because an unenumerated step in this handler is
  exactly what the residual exists to catch.

## The build window and the forest tiles

- `buildCity` takes a required `window`; which one a part and the ground paint
  get is [`city-builder.ts`](city-builder.ts.md)'s. It invents no trees: the
  forests are tiles of their own.
- `forestTile` requests go to osm-h3's `createForestProvider`. The worker supplies:
  - the merged features, re-indexed when `loadedTileCount` changes;
  - a loaded fetch cell's generation, a constant 1 (cells are only added);
  - the heights (`forest-ground.ts`): the held grid sampled by lat/lng in
    `TerrainLoads.frameOrigin`, the frame origin it was sampled in, with a stamp
    that moves when that grid is replaced, so a new grid re-heights cached
    tiles;
  - the window: the boxes of the held cells cut to the drawn ground
    (`fetchedWindow`), recorded after each `update` and each `cityPart`;
  - the busy flag (`forest-hold.ts`): a count of running `update`,
    `cityPart` and `terrain` handlers, kept in the message listener; when it returns to
    zero the listener calls `resume()`. `terrainUpgrade` is not counted: it
    idles in the DEM race (up to its 45 s deadline) and then describes the
    held field in one synchronous turn.
- The provider starts at the library's default density; an `init` carrying
  `forestDensityPerHa` (the page's `forestdensity` knob) replaces it with
  one at that density before any tile is asked.
- Each tile is one macrotask through a `MessageChannel`, not `setTimeout`,
  whose nested-timer clamp would add about 4 ms a tile.

## Street furniture (objects M5, 2026-11-11)

- `buildCity` gets `furniture: ["lamp", "bollard"]`: the POI layer already
  draws benches and bins. Built whatever the layer switch says (the switch
  filters at draw time); the mesh carries `furniture` (`City.furniture`).

## The land-use tint

One picture over all held cells, painted apart from the buildings
(`buildCityGroundTint`), and only when the held data, the window, the frame or
the scheme changed; the page switches it with a uniform, so the layer switch
never costs a rebuild. Its class buffer is copied, not transferred (the
`colors` lesson in `transferablesOf`). It is asked for field parcels only in
the `oldtown` and `warmworld` schemes; every other look keeps the plain class tint.

The options `buildCity` gets are built by `demoCityOptions`
([`city-options.ts`](city-options.ts.md)) from the pass's choices (window,
scheme, tint, invented roofs, markings, softening strength), so a test pins them; this file
cannot be imported by one.

## The colour scheme

The `update` handler checks the request's scheme name against
`colour-schemes.ts` before any work and hands it to the city's builder: it is
part of every part's key, goes to `buildCity` as `colours` (even the default,
which the library's identity test proves byte-identical), and is stamped on the
part. A city build that throws is answered as `city.failed` carrying the cell,
the message, the stack and the build's choices (`failedBuild`), beside the
pass's snapshot, so
the page keeps the map and can tell its own switch's failure from an Overpass
error without reading the message. An unknown scheme name, checked before any
work, rejects the whole update with a `MeshBuildError`. Every failure
reply carries the error's `stack`. One building that cannot be built no longer
fails the build at all (`buildings.ts.md` in the Osm package): it is counted,
and the part carries the count as `fallbackBuildings`.

## The city, one cell at a time

What is built is [`city-builder.ts`](city-builder.ts.md)'s decision: the page
sends the keys of what it draws (`drawn`), and every part carries its own, so a
reply dropped on the way (an aborted pass) is built again.

- **`update` answers in steps** ([`update-pass.ts`](update-pass.ts.md)): the
  scored areas first, then the build. One pass of a refresh builds, the last
  one unless a wider ring waits for a download.
- **`update` builds at most the cell under the user**, and says how many more
  are owed. The areas and the below-surface outlines come with every
  `update`.
- **`cityPart` builds one more cell** and answers `built`, or `busy` while an
  `update` runs. It scores nothing and fetches nothing. Between two of them
  the worker answers whatever else came.
- **A build rests** every 250 ms ([`in-pieces.ts`](in-pieces.ts.md)): waiting
  messages are answered, and an aborted build ends there. The ground paint, the
  water and the details near the camera are one step each, so a tap waits for at
  most one of those.

The land-use ground tint is left out when the request sends
`groundTint: false`, which the page does while AR runs: AR draws no ground
plane, and the tint at the demo's window is a ~4 MB class raster costing
~85 ms in this worker and ~20 ms of texel expansion on the page
(`osm-h3` `ground-tint.bench.ts`). On desktop it is built whatever
the tint layer switch says, because that switch is a uniform and skipping the
tint while it is off would make switching it on cost a repaint. Leaving AR
paints it again and rebuilds no cell for it.

## Zebras and pedestrian areas

`markings ?? true` is part of every part's key, goes to `buildCity` as
`roads: { markings }`, and is echoed on the part. The
obstacle index ignores it: paint and squares are no obstacle.

## Invented roofs

`inventedRoofs ?? true` is part of every part's key, goes to `buildCity`, and is
echoed on the part. `planRoute` asks the obstacle
cache with the same flag, so routes climb over the roofs the city draws and,
switched off, over the flat lids; the cache rebuilds when the flag flips.

## The time-of-day blend

With the scheme `"timeofday"` a part is built with `lookBuildOf`: its geometry
baked in its four looks at once, look 0 being the colours. The look
colour buffers move to the page with the geometry
(`worker/mesh-transfer.ts`).

## The neighbour ring

- **Built when `init` says `ring: true`**, which the page sends unless the
  link says `ring=off` or the data saver is on; otherwise `state.ring` is
  undefined and only the index is drawn. The plain prefetch still warms the
  neighbours then, unless `init` says `skipNeighbours` (the data saver).
- **Filled from the prefetch, never a second fetch.** The prefetch queue's
  `fetchTile` still goes through the caching source with `speculative: true`;
  with the ring the queue is `createRingPrefetch`'s (`ring-prefetch.ts`),
  whose `ringPrefetchFetch` (`ring-cells.ts`) hands the
  result to `ring.accept` (or a failure to `ring.fail`) and posts
  `ringChanged` when that changed the ring. An aborted prefetch is a move,
  not a failure; its data is still taken if the ring wants the cell again,
  and after an aborted rejection of a cell still wanted the queue is given
  the wanted list again. The notice carries `ring.status()`. Without the ring the queue's `fetchTile`
  is the plain speculative fetch. `isLoaded` counts a held ring
  cell as loaded, so the queue never asks for it again.
- **A refused cell is asked for again** after 30, 60 and 120 s without a
  move, through the same queue. A pause that ends while an update runs waits
  for its end (the dispatch's `finally` calls `updatesDone()` once none runs).
- **The user's own cell is asked for again too**, with or without a ring, by
  [`own-cell-retry.ts`](own-cell-retry.ts.md): each `update` calls
  `follow(cells)` before its fetch, with the cells the widest scoring at the
  position needs, and the dispatch's `finally` calls `updatesDone()`. With
  `skipNeighbours` the update also reports its `missingTiles` (`missed`), so a
  neighbour needed near the border is asked for again as well. When the cell comes, the notice `ownCellArrived` makes the
  page refresh, which reads it from the cache.
- **Moves before the fetch.** Each `update` first calls `leaveBehind`, which
  moves the ring to the new position and then `prefetch.retain`s its
  neighbours, so a request the move aborted is not taken for a wanted cell
  while the user's own fetch runs.
- **Follows the target.** After the visible work, each `update` calls `ring.follow(position, ...)` (through `prefetchList`),
  which re-centres, releases the cells that left the ring (or that the index
  took in) and returns the cells still to fetch, nearest first; that list,
  not `neighbourTilesFor`, goes to `prefetch.replace`, which aborts a tile
  in flight that is no longer wanted.
- **What it draws.** The city's builder chooses its cells from `drawnTiles` (the
  loaded ones plus the ring's) and builds each from its own data, so an arriving
  cell costs its own build and the others stay as they are. The forest provider
  reads `ringAwareWorld(pipeline, ring)`, so a forest tile over a ring cell
  answers from its data, and the forest window spans the drawn tiles. Both stay
  cut to the ground square.
- **What it leaves alone.** Scoring, regions, routes, the obstacle index and
  `explainCell` read the index only.
- **Memory.** With `reportMemory` the reply carries `workerMemory(...)`:
  the worker's JS heap where `performance.memory` exists there, the
  index's and the ring's feature counts, and what the last city build took
  ([`build-memory.ts`](build-memory.ts.md)). Without it no memory is measured.
- **Step times.** With `reportMemory` the reply also carries `stepTimes`: the last
  terrain load, each cell build and the last ground paint
  ([`worker-times.ts`](worker-times.ts.md)), and the writes of downloaded cells
  to the store as the tile source counted them.
