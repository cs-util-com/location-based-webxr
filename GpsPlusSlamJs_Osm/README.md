# osm-h3

OpenStreetMap → H3 affordance index.

Fetches raw OSM data for the area around a user, indexes it per H3 cell, and
scores each cell against a **pluggable affordance rule table** — machine-readable
answers to "can you walk here / play here / safely spawn a virtual object here".

This package is **pure data**. Its core has no dependency on Three.js, on
`gps-plus-slam-app-framework`, or on `gps-plus-slam-js`. Persistence, Web
Workers and rendering are all injected or done by the consumer. The one
exception is opt-in: the `osm-h3/three` entry point turns a built
city into three.js objects (three.js is an optional peer, loaded only by that
entry), because two apps draw the same city (OsmDemo and the globe lab).

> **Status: the data layer is complete and not yet validated by eye.** Fetching,
> caching, cross-session merging, the rule table, cell coverage, indexing,
> scoring and regions all work end to end against real OSM data. What has _not_
> happened is anyone looking at the output on a map and judging whether the
> affordance vocabulary, the thresholds and the res-13 cell size suit a real
> place. Treat the numbers as arithmetically faithful to the C# reference and
> behaviourally unproven.
>
> The published rationale — the design, the iteration order and what is still
> open — is in [`ARCHITECTURE.md`](./ARCHITECTURE.md), which is the document to
> read next.

## Not an OpenStreetMap Foundation project

OpenStreetMap and OSM are trademarks of the OpenStreetMap Foundation. The
package name uses "OSM" because the package works with OpenStreetMap data, as
section 3.3.6 of the
[OSMF Trademark Policy](https://osmfoundation.org/wiki/Trademark_Policy)
permits. This project is not endorsed by or affiliated with the OpenStreetMap Foundation.

## Attribution — you must display this

OpenStreetMap data is licensed under the
[Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/).
**Any application using this package MUST visibly credit OpenStreetMap:**

```
© OpenStreetMap contributors
```

Every `OsmDataSource` exposes an `attribution` string for exactly this purpose,
and it is surfaced on every result. Rendering it is the consuming
application's responsibility — this package cannot do it for you.

If you additionally use the elevation providers, their sources carry their own
attribution requirements; display those alongside.

### A note on derivative databases

ODbL's share-alike provisions apply to "derivative databases". A cached OSM
extract clearly is one; a precomputed affordance index plausibly is one. This
matters the moment an application ships OSM-derived data _inside_ its bundle or
exports it to third parties. This package's design keeps OSM data on the user's
device, which avoids the question — if your application does otherwise, get
proper legal advice before shipping.

## Network usage — read this before deploying

By default this package fetches from the **public Overpass API**, which is
donated infrastructure shared by every OSM-based application in the world. Its
total capacity is roughly 1,000,000 requests/day globally; the informal safe
budget is **<10,000 queries/day** and **<5 GB/day** per consumer.

The package takes this seriously, and the measures are specific rather than
aspirational:

- **Large fetch tiles.** One res-7 cell (2.81 km across, ~5.2 km²) per request
  instead of a seven-tile ring — and the tiles actually needed are _derived_
  from the cells about to be scored, so a move costs 1 request in a tile's
  interior and at most 3 near a vertex.
- **Cache-first storage**, keyed by the fixed H3 cell rather than by the query
  bbox. A walking user produces a slightly different bbox every time, so a
  bbox-keyed cache never hits. `createCityTileSource` serves a stored cell
  at once at any age and refreshes one older than 30 days afterwards, for the
  next read;
  `trimStoredCells()`, called after the first picture, deletes the oldest map
  cells above 500 MB and touches nothing else in the store. A `CachingSource`
  built by hand has neither limit until it is given one.
- **A local slot budget.** `/api/status` is parsed and used to _correct_ the
  budget, never as a pre-flight gate — measured, it lags actual consumption
  badly enough to report a full allocation while queries are being 429'd. When
  the budget is spent the client serves cache rather than queueing.
- Single-in-flight-request-per-tile deduplication, bounded concurrency,
  exponential backoff honouring `Retry-After`, and server rotation.

**On self-hosting:** an earlier version of this file recommended it for any
meaningful deployment, on the strength of a measurement that turned out to be
wrong. Public instances handle a full res-7 tile in ~18 s; what had looked like
server saturation was a pathological **key-regex** query form, since replaced by
a union of exact-key statements. Self-hosting remains available through the
`OsmDataSource` seam and is the right answer at large scale — it is no longer
the recommendation at small scale.

Observed limits on the public pool (2026-07-28): **2 concurrent slots,
recovering in ~30 seconds**, refused as HTTP 429. All three pooled hostnames
share one client identity, so rotating between them buys failover, not quota.

## Using it

### Comparing Overpass query performance

The on-demand benchmark now supports matched map3d/production queries and
unfiltered spatial selection. Preview the exact requests without network I/O:

```sh
node scripts/benchmark-endpoints.mjs --compare-map3d --site cologne --res 10 --profiles full-production180,everything,everything-areal --repeats 2 --dry-run
```

Remove `--dry-run` and supply a new `--out <dated-name>.json` to run it. Requests
are serial, spaced per operator, and bounded by time and decoded-body budgets.
Failure rows are retained separately from valid payloads; network failures do
not measure query execution speed. See the [benchmark guide](scripts/benchmark-endpoints.mjs.md)
for parameter-isolation arms and the exact Manhattan rectangle. Offline tests
run through `pnpm run test:unit scripts/`; live requests never run in the gate.

The whole pipeline, end to end:

```ts
import {
  OverpassSource,
  CachingSource,
  MemoryBlobStore,
  ensureWorkingSetLoaded,
  mergeTiles,
  buildFeatureIndex,
  cellsOfChunks,
  scoreWorkingSet,
  toScoreChunk,
  loadRuleTable,
  scoreCells,
  cellsAboveThreshold,
  thresholdFor,
  connectedComponents,
  buildRegions,
} from "osm-h3";
import { latLngToCell } from "h3-js";
import { SCORE_CHUNK_RES } from "osm-h3";

const store = new MemoryBlobStore(); // or your own OPFS/IndexedDB implementation
const source = new CachingSource(
  new OverpassSource({ userAgent: "my-app/1.0 (+https://example.com)" }),
  store,
);

const { table } = await loadRuleTable({ store });

// 1. Fetch. Derives the 1-3 tiles the scoring working set actually needs.
const position = { lat: 50.9413, lng: 6.9583 };
const { loaded, deferred } = await ensureWorkingSetLoaded(source, position);

// 2. Merge overlapping / differently-aged tiles into one element set.
const merged = mergeTiles(loaded);

// 3. Index only the cells about to be scored — this bound is what keeps it fast.
const chunk = latLngToCell(position.lat, position.lng, SCORE_CHUNK_RES);
const cells = cellsOfChunks(scoreWorkingSet(chunk));
const index = buildFeatureIndex(merged.features.values(), {
  restrictTo: cells,
});

// 4. Score, and aggregate above-threshold cells into regions.
const scored = scoreCells(index, table);
const byCell = new Map(scored.cells.map((c) => [c.cell, c]));
const walkable = buildRegions(
  connectedComponents(
    cellsAboveThreshold(scored, "walkable", thresholdFor(table, "walkable")),
  ),
  "walkable",
  byCell,
);
```

Four things worth knowing before you rely on the output:

- **The 3D mesh frame is `(+x = east, +y = up, −z = NORTH)` — right-handed**,
  the same convention three.js and WebXR local-up spaces use. Drop the buffers
  into a north-aligned scene as they are; no transform, no group scale.
  - It emitted `+z = north` before 2026-07-29, which is left-handed and rendered
    a north-aligned scene mirrored north/south. If you were compensating for
    that (negating z, or scaling by `(1, 1, -1)`), **remove the compensation** —
    this is the breaking change behind the major version bump.

- **Scores are unbounded and NOT comparable across categories.** A cell
  overlapped by five mapped features scores far higher than the identical
  physical surface with one feature mapped — a data-completeness artefact, not a
  real signal. Threshold per category; never rank one category against another.
- **`deferred` is not an error.** It names tiles a rate limit postponed. Retry
  them once `source.budget.msUntilAvailable()` has elapsed. A caller that
  ignores it cannot tell "nothing is mapped here" from "not fetched yet".
- **Region ids identify a shape at a moment, not a place forever.** When two
  regions merge as more data loads, both ids change. Do not persist them as
  long-lived keys.

### Forests: tiles and their renderer

Trees are generated per zoom-16 tile, off the main thread, and drawn by one
renderer with a near ring of full crowns and a far ring of stand-ins.

```ts
import {
  buildForestTile,
  createForestFeatureIndex,
  forestTileCacheKey,
  forestTilesAround,
  DEFAULT_FOREST_TILE_OPTIONS,
} from "osm-h3";
import {
  createForestRenderer,
  forestRung,
  FOREST_FAR_M,
  FOREST_NEAR_M,
} from "osm-h3/three";

// In a worker: one tile per message, from the merged features.
const index = createForestFeatureIndex(merged.features.values());
const result = buildForestTile(
  key,
  { features: index.near(key), heightAt, loadedCells, window },
  DEFAULT_FOREST_TILE_OPTIONS,
);
// result.status: "ok" (cache it under forestTileCacheKey), "not-ready"
// (ask again when result.missingCells have loaded) or "outside-window".

// On the page: one renderer under a scene node, fed the "ok" tiles.
const forest = createForestRenderer({ parent: scene, frame });
for (const key of forestTilesAround(position, FOREST_FAR_M)) request(key);
forest.addTile(tile); // replaces a held tile of the same key in place
forest.setRung(forestRung(3)); // from the frame-time governor
// Every frame, before rendering, with the eye in the parent's space:
forest.setEye(parentLocalEye);
```

- A tile's trees are a pure function of its key, the features near it, the
  heights and the options, so a cached tile is the same bytes as a fresh one.
  Tiles are packed 16 B per tree: `packForestTrees` writes them and
  `decodeForestTree` reads one back.
- `addTile` and `removeTile` only mark the tile's batch; the batch is rebuilt
  once at the next `setEye`, `stats`, `rings` or `setFrame`.
- Every object the renderer adds carries `userData.cosmetic`, so a pick or a
  collision pass can skip it.
- `crowns: "detail"` swaps the near ring's crowns for two finer sets:
  close-up crowns within `detailM` of the eye (default `FOREST_DETAIL_M`,
  1200 m, with a dithered 0.8 to 1.2 hand-off) and mid crowns beyond. A
  rung whose near ring is smaller caps the close ring at it, and a rung may
  name a smaller close ring of its own (`detailM`). The
  default, `crowns: "plain"`, draws today's crowns at today's cost.

  ```ts
  createForestRenderer({ parent: scene, frame, crowns: "detail" });
  ```

- Two ready-made halves wire this up. `createForestProvider` (root entry,
  three-free) is a worker's tile queue and byte-bounded cache over
  `buildForestTile`: one tile per macrotask, none while the worker is busy,
  cached tiles re-heighted on a new heightfield. `createForestLayer`
  (`osm-h3/three`) is the page side: it asks for the tiles within `farM` of
  the camera target, nearest first, feeds the replies to a `ForestDrawer`
  (the renderer) and reports a settled state on the pane.
  `layer.stats().firstNearMs` records the clock when the renderer accepts
  the first tile with a tree in the initial near ring, even if other tiles
  lack data.

  ```ts
  // In the worker:
  const provider = createForestProvider({ world, schedule, now });
  const reply = await provider.request(key, priority, signal);
  // On the page:
  const layer = createForestLayer({
    client, // forestTile(key, priority, signal) answered by the provider
    drawer,
    pane,
    requestRender,
    farM: FOREST_FAR_M,
    nearM: FOREST_NEAR_M,
    now: () => performance.now(),
  });
  layer.setTarget(cameraTarget);
  ```

- `distanceMetres(from, to)` (root entry) is the great-circle distance in
  metres the layer ranks tiles by.

### The painted look

The painted ground's colours are one palette to spread over a colour
scheme; buildings, roads and trees keep the scheme's own colours.

```ts
import { DEFAULT_CITY_COLOUR_SCHEME, PAINTED_CITY_PALETTE } from "osm-h3";

const painted = { ...DEFAULT_CITY_COLOUR_SCHEME, ...PAINTED_CITY_PALETTE };
const city = buildCity(features, ground, { window, colours: painted });
```

## Installation

```bash
pnpm add osm-h3 h3-js
```

`h3-js` is a **peer dependency** (`>=4.2.1` — the version that first shipped `polygonToCellsExperimental`, which cell coverage requires) so that your application and this
package share one copy. Two copies of h3-js would produce two incompatible cell
index universes.

## Development

```bash
pnpm test              # the full gate: format, lint, cycles, typecheck, unit
pnpm run test:unit     # unit tests only (does NOT type-check — not a gate)
pnpm run bench         # comparison-harness benchmarks (not part of the gate)
pnpm run build         # tsdown -> dist/
```

`pnpm run test:unit` alone is **not** sufficient to call work done: vitest
transpiles without type-checking, so `tsc`-only errors pass locally and fail CI.
Run the full `pnpm test`.

**The source is served without a build, too.** The design system's labs import
it as TypeScript under `/osm-lib/`, through Node's type stripper, which only
erases types. So `tsconfig.app.json` sets `erasableSyntaxOnly` (no parameter
properties, enums or namespaces) and `verbatimModuleSyntax` (a type is
imported with `type`, or the stripped import asks the browser for a name that
does not exist), and relative imports carry `.js`. The labs' route table is
`GpsPlusSlamJs_DesignSystem/serve-routes.mjs`.

## Releasing

`.github/workflows/publish-osm-h3.yml` publishes the package to npm through
npm Trusted Publishing (OIDC, no token) when a GitHub Release with a tag
`osm-h3@<version>` is published. The tag must equal `osm-h3@` plus
`package.json#version`, or the workflow stops before publishing; a release
marked as a pre-release lands on the `next` dist-tag. Releases of the app
framework use `app-framework@` tags and `publish.yml`, so the two streams
never trigger each other.

The first version is published by hand (`pnpm publish --access public` in
this folder), because npm offers the trusted-publisher settings only for a
package that already exists. Then register the trusted publisher on npmjs.com
(osm-h3, Settings, Trusted Publisher: GitHub Actions, organization
`cs-util-com`, repository `location-based-webxr`, workflow
`publish-osm-h3.yml`, no environment). A new trusted-publisher entry must see
its first successful publish within 2 days, or it expires and has to be set up
again ([npm docs](https://docs.npmjs.com/trusted-publishers)), so register it
only when the next release is ready to go out.

## License

Apache-2.0 for the code in this package. The OpenStreetMap **data** it retrieves
is ODbL — see above.
