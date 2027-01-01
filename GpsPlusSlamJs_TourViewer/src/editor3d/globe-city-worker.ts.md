# globe-city-worker.ts

## Purpose

The globe editor's city worker shell: the Globe package's worker core
(`createCityWorkerCore` from `gps-plus-slam-globe/city-worker`) wired to
the Osm library's city API, to the browser's persistent tile store
(`openPersistentOsmStore`, an in-memory store where none opens), to the
project's tile host (`OSM_TILES_BASE_URL` of the Osm library, passed as
the core's `staticTilesBaseUrl`) and to the worker's `postMessage`. The
data parse and the city's build run here, off the page's main thread.

## Public API

- `CITY_WORKER_USER_AGENT` - how the editor identifies itself to the
  Overpass operators.
- The worker's messages are the core's: `{ kind: "load", id, target,
zoom, heightsUrl?, firstRings?, water? }` and `{ kind: "abort", id }`; replies
  `progress`, `city`, `water` (after each `city`, the editor asks for it), `settled`, `finished` (see the core's sidecar in the
  Globe package).

## Invariants & assumptions

- Made by `editor3d-globe.ts` as
  `new Worker(new URL("./globe-city-worker.ts", import.meta.url), { type: "module" })`,
  so Vite bundles it with its imports.
- All logic and validation are the core's; this file only wires it. The
  build window (the delivery's loaded-tile box) is set in the core too; the
  core invents no trees (`buildCity` has no woods).
- Each city tile is asked of the tile host first (the library's
  `StaticTileSource`): a 200 is the tile, and the Overpass race is never
  asked for it; a 404 (the host then stores the tile by itself, for
  later), an error or a timeout hands the tile to the race at once. After
  no answer at all (a network error or a timeout) the host is not asked
  anything for 10 minutes: the core keeps one source for the worker's
  life, so a later load within that time goes straight to the race.
- A downloaded tile is stored after the first built city, or after 30 seconds
  if the build takes longer (the core's hold on the library's cache writes), so
  no picture waits for the store.
- A stored tile older than 30 days is shown at once, and the library tries to
  refresh it after the build, for a later read. After the first built city the
  oldest map cells are deleted until the rest fits in 500 MB; cells this visit
  asked for stay, and nothing else in the store is touched. Both are the
  library's limits; the core asks for the clean-up.
- The host is always on, with no switch (OsmDemo's `tiles=off`). The
  worker's deps are fixed when it starts and it cannot read the page's
  URL, so a switch would need a new field in the core's load message, for
  a debugging aid OsmDemo already offers on the same library code; the
  library's own fallback covers a host that is down.

## Examples

```ts
const worker = new Worker(new URL("./globe-city-worker.ts", import.meta.url), {
  type: "module",
});
worker.postMessage({ kind: "load", id: 1, target: { lat, lng }, zoom: 12 });
```

## Error reporting

`worker-monitor-start.ts` is the first import: the page's reports do not reach a worker, so it reports its uncaught errors and its logger's warnings and errors itself, under the app name `tour-editor` with the tag `thread: worker`, when the page named it `reports-on` (the framework's `utils/app-monitor.ts.md`). It neither throws nor waits. An error caught here and sent back in a reply is reported once, by the page.

## Tests

`globe-city-worker.test.ts` (the real shell, core and library, only
`fetch` stubbed): the shell answers a load whose target is no place with
the core's refusal; a city tile is asked of the tile host before the
Overpass race, once, and on a 404 the race takes it; a stored tile (200) is read from the host alone. The full path
(the host answering 404, Overpass and heights routed) runs in
`../../playwright-tests/editor3d-globe-buildings.spec.js`, which also
checks the host was asked.
