# globe-city-worker.js

- Purpose: loads and builds the globe's city off the main thread from the
  Osm library's public API only (the city validates that the library serves
  a second app).
  Loaded through the worker view (`/w/`, `serve-routes.mjs`), because the
  library imports packages by name and import maps do not apply in a
  worker.
- Protocol (one load at a time; a new `load` or an `abort` stops the one
  before; every reply carries its `id`):
  - in: `{ kind: "load", id, target: { lat, lng }, zoom, heightsUrl?, firstRings? }`
    (`zoom` the relief's, `GLOBE_TERRAIN.maxZoom`, so the two cannot drift;
    `heightsUrl` the relief's height source, AWS Terrarium when absent;
    `firstRings` default 1); `{ kind: "abort", id }`;
  - out: `{ kind: "progress", counts, progress, landing }` after each
    settled job (`landing`: the library's `landingProgress`, the first
    delivery's jobs only, what the flight paces on, DEC-AW-1)
    (the library's `cityLoadProgress`, the counts as the pin's status line
    reads them);
  - out: `{ kind: "city", ok: true, stage, buildings, trees, roads, counts,
groundM }` per delivery (`first` after the first ring, `full`, `retry`),
    the buildings' and roads' typed arrays transferred; `counts` carries
    `features`, `tiles`, `missingTiles`, `volumes`, `barriers`, `trees`,
    `roads` and `buildMs` (the worker's `buildCity` time);
  - out: `{ kind: "settled", ... }` once every job was tried once (the
    library's `firstPass`: what the flight waits for), then
    `{ kind: "finished", outcome, counts, missingTiles, missingHeights,
elapsedMs }` after the retries; before it `{ kind: "city", ok: false,
message }` when no city was delivered (heights still missing, no tile).
    A target that is not finite, a zoom outside 1-15 or a height template
    without `{z}`/`{x}`/`{y}` is a failed reply, never a throw.
- Steps: the store (the framework's
  `openPersistentOsmStore`, or memory without OPFS); the library's
  `cityDataPlan` for the target with the relief's heights (the relief's
  own source at its zoom, R13, the Globe's `globe-city-heights.ts`, loaded
  through the worker view as `/w/globe/globe-city-heights.js`: since G1 1d the
  template comes with the load, so a Mapterhorn relief gets a city on
  Mapterhorn heights, where a template fixed here put it on AWS heights up
  to 12 m apart in towns; one source, never OsmDemo's Mapterhorn-first
  race); the
  library's `loadCityData` through its `createCityTileSource` (the globe's
  user agent, and the project's tile host `OSM_TILES_BASE_URL` as its
  `staticTiles` option: each tile is read from the host first: a 200 is
  the tile and the race is never asked; a 404 (the host then stores the
  tile by itself, for later), an error or a timeout hands it to the
  Overpass race at once. After no answer at all the host is not asked
  anything for 10 minutes: one source serves every load; it stores a
  downloaded tile after the first built city, held back by the library's
  `WriteHold` for 30 seconds at most, so no picture waits for the store) and `createCachingTileFetch` (tiles and heights side by side,
  the first ring delivered first, a 20 s deadline per height tile, retries
  after 10, 30 and 60 s); `buildCity` within the terrain window (R12) with
  the roads, on each delivery, with the delivery's `window` (the loaded
  tiles' box) as its build window, the cosmetic woods off until objects
  M2b, no street furniture and no invented roofs (as the Globe package's
  worker core, whose sidecar has the warm-delivery measurement).
- Invariants & assumptions:
  - The warm-up and the build are one load, so they read the same tiles and
    the same heights by construction (validation finding F6).
  - Nothing is built while any height is missing, mean-filled posts
    included (the library's guard; the previous worker counted only
    `missing`, which reads 0 over a failed tile whose neighbours answered).
  - After a built city the source's `trimStoredCells()` deletes the oldest map
    cells above the library's limit (500 MB), once, and nothing else in the
    store; a cell older than 30 days is shown at once and refreshed after the
    build, for the next visit (the library's limit too).
  - The data parse (a cold res-7 tile is about 21 MB of JSON) runs here,
    never on the page's main thread.
  - It identifies itself to Overpass as `gps-plus-slam-globe`.
  - The tile host is always on, with no switch: the worker's URL must stay
    a literal for the look-dev build (`globe-lab.js`), so a flag on it is
    not an option, and a hash flag would need a new field in the load
    message for a debugging aid OsmDemo already has (`tiles=off`). The
    library falls back to the race on its own.
- Tests: `globe-city-worker.test.mjs` (its source: the host is the Osm
  library's constant and reaches the tile source; the clean-up of old cells
  comes after the posted city; the worker imports the
  library by its package name, which `node --test` here cannot load);
  through `globe-city.smoke.spec.mjs` (fixture buildings, walls and
  roads routed, the tile host answering 404, asked before Overpass, the
  relief's synthetic heights) and
  `globe-arrival.smoke.spec.mjs` (the load as the pin's warm-up); the
  loader itself through the library's `city-data.test.ts`.
