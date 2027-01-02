# osm-h3

OpenStreetMap → H3 affordance index.

Fetches raw OSM data for the area around a user, indexes it per H3 cell, and
scores each cell against a **pluggable affordance rule table**: machine-readable
answers to "can you walk here / play here / safely spawn a virtual object here".

- **The core is pure data.** It has no dependency on Three.js, on
  `gps-plus-slam-app-framework`, or on `gps-plus-slam-js`. Persistence, Web
  Workers and rendering are injected or done by the consumer.
- **Three.js is opt-in.** The `osm-h3/three` entry point turns a built city into
  three.js objects, because two apps draw the same city (OsmDemo and the globe
  lab). three.js is an optional peer, loaded only by that entry.
- **Places are opt-in, too.** The `osm-h3/allocate` entry point decides from
  plain rules which place stands where, the same on every device
  ([Places](#places-the-same-for-everyone)).
- **Two duties come with it.** Your application MUST visibly credit
  OpenStreetMap ([Attribution](#attribution-you-must-display-this)), and by
  default it queries donated public servers
  ([Network usage](#network-usage-read-this-before-deploying)).

> **Status: the data layer is complete and not yet validated by eye.** Fetching,
> caching, cross-session merging, the rule table, cell coverage, indexing,
> scoring and regions all work end to end against real OSM data. Nobody has yet
> looked at the output on a map and judged whether the affordance vocabulary,
> the thresholds and the res-13 cell size suit a real place. Treat the numbers
> as arithmetically faithful to the C# reference and behaviourally unproven.

The design, the iteration order and what is still open are in
[`ARCHITECTURE.md`](./ARCHITECTURE.md), the document to read next.

## Installation

```bash
pnpm add osm-h3 h3-js
```

`h3-js` is a **peer dependency** so that your application and this package share
one copy: two copies would produce two incompatible cell index universes. It
must be `>=4.2.1`, the version that first shipped `polygonToCellsExperimental`,
which cell coverage requires. For `osm-h3/three`, also add `three`
(`>=0.170.0`).

## Using it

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
  SCORE_CHUNK_RES,
} from "osm-h3";
import { latLngToCell } from "h3-js";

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

// 3. Index only the cells about to be scored: this bound is what keeps it fast.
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

- **The 3D mesh frame is `(+x = east, +y = up, −z = NORTH)`, right-handed**, the
  same convention three.js and WebXR local-up spaces use. Drop the buffers into
  a north-aligned scene as they are: no transform, no group scale, no negated z.
- **Scores are unbounded and NOT comparable across categories.** A cell
  overlapped by five mapped features scores far higher than the identical
  physical surface with one feature mapped: a data-completeness artefact, not a
  real signal. Threshold per category; never rank one category against another.
- **`deferred` is not an error.** It names tiles a rate limit postponed. Retry
  them once `source.budget.msUntilAvailable()` has elapsed. A caller that
  ignores it cannot tell "nothing is mapped here" from "not fetched yet".
- **Region ids identify a shape at a moment, not a place forever.** When two
  regions merge as more data loads, both ids change. Do not persist them as
  long-lived keys.

## Attribution: you must display this

OpenStreetMap data is licensed under the
[Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/).
**Any application using this package MUST visibly credit OpenStreetMap:**

```
© OpenStreetMap contributors
```

Every `OsmDataSource` exposes an `attribution` string for exactly this purpose,
and it is surfaced on every result. Rendering it is the consuming application's
responsibility; this package cannot do it for you.

If you additionally use the elevation providers, their sources carry their own
attribution requirements; display those alongside.

### A note on derivative databases

ODbL's share-alike provisions apply to "derivative databases". A cached OSM
extract clearly is one; a precomputed affordance index plausibly is one. This
matters the moment an application ships OSM-derived data _inside_ its bundle or
exports it to third parties. This package's design keeps OSM data on the user's
device, which avoids the question. If your application does otherwise, get
proper legal advice before shipping.

## Network usage: read this before deploying

By default this package fetches from the **public Overpass API**, which is
donated infrastructure shared by every OSM-based application in the world. Its
total capacity is roughly 1,000,000 requests/day globally; the informal safe
budget is **<10,000 queries/day** and **<5 GB/day** per consumer.

Observed limits on the public pool (2026-07-28): **2 concurrent slots,
recovering in ~30 seconds**, refused as HTTP 429. All three pooled hostnames
share one client identity, so rotating between them buys failover, not quota.

What the package does to stay within that:

- **Large fetch tiles.** One res-7 cell (2.81 km across, ~5.2 km²) per request
  instead of a seven-tile ring. The tiles needed are _derived_ from the cells
  about to be scored, so a move costs 1 request in a tile's interior and at most
  3 near a vertex.
- **Cache-first storage**, keyed by the fixed H3 cell rather than by the query
  bbox. A walking user produces a slightly different bbox every time, so a
  bbox-keyed cache never hits. `createCityTileSource` serves a stored cell at
  once at any age and refreshes one older than 30 days afterwards, for the next
  read. Its `trimStoredCells()`, called after the first picture, deletes the
  oldest map cells above 500 MB and touches nothing else in the store. A
  `CachingSource` built by hand has neither limit until it is given one.
- **A local slot budget.** `/api/status` is parsed and used to _correct_ the
  budget, never as a pre-flight gate: measured, it lags actual consumption badly
  enough to report a full allocation while queries are being 429'd. When the
  budget is spent the client serves cache rather than queueing.
- **Restraint per request.** Single-in-flight-request-per-tile deduplication,
  bounded concurrency, exponential backoff honouring `Retry-After`, and server
  rotation.

**Self-hosting** is available through the `OsmDataSource` seam. It is the right
answer at large scale and not needed at small scale: public instances handle a
full res-7 tile in ~18 s. If you write your own query, select by a union of
exact-key statements; a **key-regex** form is pathologically slow and looks like
a saturated server.

## Places: the same for everyone

`osm-h3/allocate` spreads places of several kinds over the map. An app says as
plain data how often a kind occurs, how large its ground is, what the ground has
to be like, how far apart places stay, and which kind every region is promised.
The map is cut into fields of about 130 m, and a field holds at most one place.
No server is asked: the same version of this package, rules, seed, rating table
and map data give the same places, in whatever order the map came in. An update
of the package can move places, and the table is loaded apart from the map, so an
app whose users have to see equal places pins one version of each.

```ts
import { cellToParent } from "h3-js";
import { createH3AllocationGrid } from "osm-h3";
import { checkRules, createAllocation, findSpots } from "osm-h3/allocate";
import { createHouseMap } from "osm-h3/houses";

const checked = checkRules({
  kinds: [
    {
      kind: "kiosk",
      priority: 1,
      groundSizeM: 12,
      oneFieldIn: 3,
      distanceToSameM: 150,
      ratingColumn: "walkable",
    },
  ],
});
if (!checked.ok) throw new Error(checked.mistakes[0]?.message);

const setup = {
  rules: checked.rules,
  seed: 7,
  grid: createH3AllocationGrid(),
};
const allocation = createAllocation(setup);
const nothingKnown = { ratingOf: () => undefined };

// `index` is an `AffordanceIndex` that holds the map tiles so far, and `table`
// the rule table it rates by.
const houses = createHouseMap({ index, table });

// `fetchTile` gets one more, after which the app asks again.
function placeIn(field: string) {
  const answer = allocation.decide(field);
  if (answer.state !== "undecided") return answer;
  // Neighbours share small cells, so rating them together saves work.
  const groups = new Map<string, string[]>();
  for (const near of answer.fields) {
    const parent = cellToParent(near, 9);
    groups.set(parent, [...(groups.get(parent) ?? []), near]);
  }
  for (const fields of groups.values()) {
    const cells = fields.flatMap((near) => {
      const first = findSpots(setup, near, nothingKnown);
      return first.known ? [] : first.unratedCells;
    });
    const ratings = index.settledRatings(cells);
    if (ratings.missingTiles.length > 0) {
      for (const tile of ratings.missingTiles) fetchTile(tile);
      continue;
    }
    for (const near of fields) {
      const { ratingOf } = ratings;
      const spots = findSpots(setup, near, { ratingOf, houses });
      if (spots.known) allocation.learn(spots.found);
    }
    for (const tile of houses.takeMissingTiles()) fetchTile(tile);
  }
  return allocation.decide(field);
}
```

- **"Undecided" is an answer.** It means that a map tile is missing which could
  still change the place. Once a field is decided, no tile that comes later
  changes it. Use `settledRatings`, not the ratings on the screen: those may
  still change.
- **Better ground comes up more often,** by the root of its rating: 9 gives 3
  lots and 2,000 gives 45. With `bestGroundFirst` a kind takes the best of its
  tries instead.
- **Nothing is placed in a house.** With `houses` in the facts the middle of
  every ground lies outside; without them nobody looks. There is one exception:
  an area that lies in one house to at least 70 %, such as a market in its hall,
  is used when nothing fits outside in the same field. What stands under a mere
  roof is outside. `createHouseMap` answers the same for any small cell, so an
  app with its own way of choosing keeps to the same rule:
  [`house-map.ts.md`](./src/houses/house-map.ts.md) has an example.
- **Keep the groups per call small.** `settledRatings` clips the map once per
  chunk (about 50 m wide), so that a rating does not hang on what else is asked
  for. For seven fields (79 chunks) that took 36 % and 41 % longer than one box
  for all of them, on two stored sites, and up to 3.2 times as long where one
  large outline covers everything. A whole region or map tile per call costs
  much more: 343 fields (2,647 chunks) took 1.7 to 4.2 seconds on sites mapped in
  their middle only.
- **A promise reaches far.** A region that is promised a place looks at all its
  fields, and at those within the largest distance around it. Choose a small
  region and short distances where that costs too much. `checkRules` refuses
  rules that reach farther than 3,000 m: the largest distance of each kind and
  the widest promised region together. That limit is provisional.
- **A large area around a map tile is not seen.** The map server names what
  crosses the box of a tile, not what only encloses it. The middle of a large
  lake is therefore rated as open ground, for everyone alike.
- **Two browsers could differ where a number lies exactly at a limit.** They may
  round the last bit of a sine differently. That takes a distance within about a
  millionth of a millimetre of the one the rules ask for.
- **At 180 degrees nothing is decided.** The box of a map tile cannot cross that
  line, so a strip of fields along it, some kilometres wide, stays undecided. So
  does the ground around each pole.
- **Changed rules or map data need a new allocation.** Spots found with
  `everyKind` can be handed to it again when only shares, distances, priorities
  or promises changed. Anything else can move a spot, so stored spots are keyed
  by all of it: the version of this package, the rating table and its columns,
  the contents of the map tiles, the grid, the seed, the app's own rows and
  outlines (`rowFor`, `outlineFor`), the ground it keeps free (`isKeptFree`), the
  slopes, whether `houses` were given, and of each kind its name, `groundSizeM`, `ratingColumn`, `minRating`,
  `maxSlopePercent` and `bestGroundFirst`.
- **A wrong number is an error.** `findSpots` throws a `RangeError` for a rating
  that is no finite number, a slope below 0 and the like, and `decide` throws one
  for a wrong number of `rowFor`. "Not known yet" is `undefined`.

## Regions of the Earth: climate and building

What grows at a place and how its houses look follow from where it lies, with no
list of cities. Every answer is coarse, the same at every visit, and mixed near
a border, so no line runs through a town.

```ts
import { buildingRegionAt, climateAt, drynessAt } from "osm-h3";

climateAt({ lat: 36.17, lng: -115.14 }); // "desert"
buildingRegionAt({ lat: 35.68, lng: 139.77 }); // "japan"
drynessAt({ lat: 51.51, lng: -0.13 }); // 0: a lawn is green without water
```

- Ask `climateAt` and `buildingRegionAt` per tree or house. For an area as a
  whole take `climateSharesAt`, `buildingRegionSharesAt` or `drynessAt`: they
  change smoothly.
- `climateAt` takes an `elevationM` where the height above the sea is known:
  above the tree line it answers `"polar"`.
- The climates come from a published raster under the BSD 3-Clause License. An
  app that bundles this package passes on its `THIRD-PARTY-NOTICES.txt`.

## Natural ground

The ground is one colour per land use by default. As natural ground it is
meadow, field, wood, garden, sand and rock with soft borders, in the colours of
the place's climate. Beside paths the grass is worn, steep slopes are rock,
hollows are lush.

```ts
import { applyGroundTint, createNaturalGround } from "osm-h3/three";

// In the worker:
const city = buildCity(features, context, {
  window,
  groundTint: true,
  groundDetail: true,
  builtUpGround: true,
});
// On the page; `sun.value` is the direction to the sun in the scene:
const natural = createNaturalGround(sun);
natural.setOrigin(origin);
applyGroundTint(groundMaterial, city.groundTint, { natural });
```

- Each kind is one file in `src/three/natural-ground/kinds/`
  ([`kinds.md`](./src/three/natural-ground/kinds.md)).
- Give the ground's mesh the attribute `groundHollow` from `groundHollows` for
  lush and dry places.

## Forests: tiles and their renderer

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
  default is `crowns: "plain"`, one crown set for the whole near ring.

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

## The painted look

The painted ground's colours are one palette to spread over a colour
scheme; buildings, roads and trees keep the scheme's own colours.

```ts
import { DEFAULT_CITY_COLOUR_SCHEME, PAINTED_CITY_PALETTE } from "osm-h3";

const painted = { ...DEFAULT_CITY_COLOUR_SCHEME, ...PAINTED_CITY_PALETTE };
const city = buildCity(features, ground, { window, colours: painted });
```

## Development

```bash
pnpm test              # the full gate: format, lint, cycles, typecheck, unit
pnpm run test:unit     # unit tests only
pnpm run bench         # comparison-harness benchmarks (not part of the gate)
pnpm run build         # tsdown -> dist/
```

`pnpm run test:unit` alone is **not** sufficient to call work done: vitest
transpiles without type-checking, so `tsc`-only errors pass locally and fail CI.

**The source is served without a build, too.** The design system's labs import
it as TypeScript under `/osm-lib/`, through Node's type stripper, which only
erases types. So `tsconfig.app.json` sets `erasableSyntaxOnly` (no parameter
properties, enums or namespaces) and `verbatimModuleSyntax` (a type is
imported with `type`, or the stripped import asks the browser for a name that
does not exist), and relative imports carry `.js`. The labs' route table is
`GpsPlusSlamJs_DesignSystem/serve-routes.mjs`.

### Comparing Overpass query performance

An on-demand benchmark compares matched map3d/production queries and unfiltered
spatial selection. Preview the exact requests without network I/O:

```sh
node scripts/benchmark-endpoints.mjs --compare-map3d --site cologne --res 10 --profiles full-production180,everything,everything-areal --repeats 2 --dry-run
```

Remove `--dry-run` and supply a new `--out <dated-name>.json` to run it. Requests
are serial, spaced per operator, and bounded by time and decoded-body budgets.
Failure rows are retained separately from valid payloads; network failures do
not measure query execution speed. See the [benchmark guide](scripts/benchmark-endpoints.mjs.md)
for parameter-isolation arms and the exact Manhattan rectangle. Offline tests
run through `pnpm run test:unit scripts/`; live requests never run in the gate.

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

## Not an OpenStreetMap Foundation project

OpenStreetMap and OSM are trademarks of the OpenStreetMap Foundation. The
package name uses "OSM" because the package works with OpenStreetMap data, as
section 3.3.6 of the
[OSMF Trademark Policy](https://osmfoundation.org/wiki/Trademark_Policy)
permits. This project is not endorsed by or affiliated with the OpenStreetMap Foundation.

## License

Apache-2.0 for the code in this package. The OpenStreetMap **data** it retrieves
is ODbL, see [Attribution](#attribution-you-must-display-this).
