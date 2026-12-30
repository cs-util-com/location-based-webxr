# globe-city-worker.js

- Purpose: the globe lab's city worker. A shell: it hands the Globe
  package's worker core (`createCityWorkerCore`,
  `GpsPlusSlamJs_Globe/src/globe-city-worker-core.ts`) the Osm library, the
  browser's tile store and the project's tile host, and passes the page's
  messages on. The messages, the replies, the error modes and the build
  itself are the core's: see its sidecar. The Tour Editor's
  `globe-city-worker.ts` is the same shell for a bundled app.
- Loaded through the worker view (`/w/`, `serve-routes.mjs`), because the
  library imports packages by name and import maps do not apply in a worker;
  the core is loaded by its route and so arrives as
  `/w/globe/globe-city-worker-core.js`.
- Invariants & assumptions:
  - No city logic here: a line added to this file is a line the Tour Editor
    does not get. `globe-city-worker.test.mjs` holds it to that.
  - The store is the framework's `openPersistentOsmStore`, or memory where
    the browser has no OPFS.
  - It identifies itself to Overpass as `gps-plus-slam-globe`.
  - The tile host is always on, with no switch: the worker's URL must stay
    a literal for the look-dev build (`globe-lab.js`), so a flag on it is
    not an option. The library falls back to the Overpass race on its own.
- Example (the lab):
  `new Worker("/w/labs/globe/globe-city-worker.js", { type: "module" })`,
  handed to `createGlobeCity` as `createWorker`.
- Tests: `globe-city-worker.test.mjs` (its source: the core does the work,
  the tile host is the Osm library's constant and reaches the core);
  `build-lookdev.test.mjs` (the core is in the deployed worker view);
  through `globe-city.smoke.spec.mjs` and `globe-arrival.smoke.spec.mjs` in
  a browser. The core's own tests are
  `GpsPlusSlamJs_Globe/src/globe-city-worker-core.test.ts`.
