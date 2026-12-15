# `worker/demo-worker.ts`

## Purpose

The worker entry point: everything expensive in the demo, off the UI thread. Owns
the data source, the OPFS tile cache, the rule table, the affordance index, the
mesh build, the DEM sampling and `explainCell`.

## Public API

None — it is an entry point, not a module. It registers one `message` listener and
is reached only through `worker/protocol.ts`.

**It is listed in `knip.json` under `GpsPlusSlamJs_OsmDemo.entry`**, because knip's
Vite detection finds `src/main.ts` through `index.html` but does not follow
`new Worker(new URL(...))`. Without that entry the whole file reads as dead code.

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
  - **A foreground download is posted as it starts.** The source's
    `onForegroundDownload` posts the `WorkerNotice` `downloadStarted`
    (`protocol.ts.md`) whenever a fetch someone waits on goes past the cache.
    A cache hit and a ring warm post nothing, so the page's overlay can say
    "Building the map…" for local work and name a download only for a real one.
    It is posted for any foreground OSM fetch through that source, a geo-event
    fetch included, not only `update`'s.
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
  (`obstacle-index-cache.ts`, DEC-R11-19 amending DEC-R11-16). The corpus
  measurement put a res-13 sweep at ~1 900–2 700 covered cells and a few hundred
  milliseconds per extract, on extracts smaller than the demo's own working set,
  so building it inside `buildMesh` would slow every publish for a feature most
  sessions never use. It is keyed on `pipeline.loadedTileCount()` rather than on
  the mesh planner's key, because that key also carries the terrain's stamp and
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

The worker starts its own error reporting, `startWorkerErrorReporting({ app: "osm-demo", prod: import.meta.env.PROD })` (the framework's `utils/sentry-options.ts`), because the page's does not reach a worker's global scope: its uncaught errors and its logger warnings and errors are reported from here, tagged `thread: worker`. An error it catches and sends back in a reply is reported by the page that logs it, not twice. Production builds only.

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

- `buildCity` takes a required `window`:
  `fetchedWindow(loadedTiles, plateClip)`, the loaded tiles' boxes cut to the
  drawn ground, falling back to the plate clip when no loaded tile reaches
  the plate. It invents no trees: the forests are tiles of their own.
- `forestTile` requests go to osm-h3's `createForestProvider`. The worker supplies:
  - the merged features, re-indexed when `loadedTileCount` changes;
  - a loaded fetch cell's generation, a constant 1 (cells are only added);
  - the heights (`forest-ground.ts`): the held grid sampled by lat/lng in
    `terrainFrameOrigin`, the frame origin it was sampled in, with a stamp
    that moves when that grid is replaced, so a new grid re-heights cached
    tiles;
  - the window: the same `fetchedWindow`, recorded after each `update`;
  - the busy flag (`forest-hold.ts`): a count of running `update` and
    `terrain` handlers, kept in the message listener; when it returns to
    zero the listener calls `resume()`. `terrainUpgrade` is not counted: it
    idles in the DEM race (up to its 30 s deadline) and then describes the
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

`buildCity` is asked for `groundTint: true` on every full pass, over the same
window as the city; the page switches it with a uniform, so the layer switch
never costs a rebuild. Its class buffer is copied, not transferred (the
`colors` lesson in `transferablesOf`). It is asked for no field parcels
(`parcels: false`): the deployed tint stays the plain class tint until the
painted look ships whole.

The options `buildCity` gets are built by `demoCityOptions`
([`city-options.ts`](city-options.ts.md)) from the pass's choices (window,
scheme, tint, invented roofs, markings), so a test pins them; this file
cannot be imported by one.

## The colour scheme

The `update` handler checks the request's scheme name against
`colour-schemes.ts` before any work, hands it to the planner (part of the
build key) and to `buildCity` as `colours` (even the default, which the
library's identity test proves byte-identical), and stamps the mesh with it.
A full build that throws is answered as a `failed` mesh update carrying the
message, the stack and the build's choices (`failedBuild`), beside the pass's
snapshot, so the page keeps the map and can tell its own switch's failure from
an Overpass error without reading the message. (It was a thrown
`MeshBuildError`, which rejected the whole update and lost the snapshot; an
unknown scheme name, checked before any work, still is one.) Every failure
reply carries the error's `stack`. One building that cannot be built no longer
fails the build at all (`buildings.ts.md` in the Osm package): it is counted,
and the mesh carries the count as `fallbackBuildings`.

Full build or regions only is `needsFullBuild(inputs, drawnBuildKey)` from
`mesh-planner.ts`: the page sends the `buildKey` of the mesh it draws, and
every full mesh carries its own, so a reply dropped on the way (an aborted
pass) is rebuilt on the next pass instead of answered with slabs.

The land-use ground tint is built on every full pass unless the request sends
`groundTint: false`, which the page does while AR runs: AR draws no ground
plane, and the tint at the demo's window is a ~4 MB class raster costing
~85 ms in this worker and ~20 ms of texel expansion on the page
(`osm-h3` `ground-tint.bench.ts`). On desktop it is built whatever
the tint layer switch says, because that switch is a uniform and skipping the
tint while it is off would make switching it on cost a full rebuild. The flag
is one of the build choices (`meshBuildChoices`), so leaving AR rebuilds the
city with the tint.

## Zebras and pedestrian areas

The `update` handler passes `markings ?? true` to the planner's choices and
to `buildCity` as `roads: { markings }`, and echoes it on the mesh. The
obstacle index ignores it: paint and squares are no obstacle.

## Invented roofs

The `update` handler passes `inventedRoofs ?? true` to the planner's choices
and to `buildCity`, and echoes it on the mesh. `planRoute` asks the obstacle
cache with the same flag, so routes climb over the roofs the city draws and,
switched off, over the flat lids; the cache rebuilds when the flag flips.

## The time-of-day blend

A full update with the scheme `"timeofday"` builds with `lookBuildOf`: the
city baked in its four looks at once, look 0 being the colours. The look
colour buffers move to the page with the geometry
(`worker/mesh-transfer.ts`).

## The neighbour ring

- **Built when `init` says `ring: true`**, which the page sends unless the
  link says `ring=off`; otherwise `state.ring` is undefined and only the
  index is drawn.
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
- **Moves before the fetch.** Each `update` first calls `leaveBehind`, which
  moves the ring to the new position and then `prefetch.retain`s its
  neighbours, so a request the move aborted is not taken for a wanted cell
  while the user's own fetch runs.
- **Follows the target.** After the visible work, each `update` calls `ring.follow(position, ...)`,
  which re-centres, releases the cells that left the ring (or that the index
  took in) and returns the centre when the index lacks it, then the cells
  still to fetch, nearest first; that list,
  not `neighbourTilesFor`, goes to `prefetch.replace`, which aborts a tile
  in flight that is no longer wanted.
- **What it draws.** The full build reads `ringAwareWorld(pipeline, ring)`
  and the drawn tiles (`drawnTiles`: the loaded ones plus the ring's), and
  the ring's `version` is part of the mesh key (`mesh-planner.ts`), so an
  arriving or released cell rebuilds. The forest provider reads the same
  world, so a forest tile over a ring cell answers from its data, and the
  forest window spans the drawn tiles. Both stay cut to the ground square.
- **What it leaves alone.** Scoring, regions, routes, the obstacle index and
  `explainCell` read the index only.
- **Memory.** With `reportMemory` the reply carries `workerMemory(...)`:
  the worker's JS heap where `performance.memory` exists there, the
  index's and the ring's feature counts, and what the last full build took
  ([`build-memory.ts`](build-memory.ts.md)). Without it nothing is measured.
