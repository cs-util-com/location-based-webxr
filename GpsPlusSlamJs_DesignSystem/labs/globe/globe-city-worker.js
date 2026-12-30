/**
 * The globe lab's city worker: the Globe package's worker core
 * (`globe-city-worker-core.ts`, the one the Tour Editor's worker uses) wired
 * to the Osm library and to the browser's tile store. All logic, the
 * messages included, lives in the core.
 *
 * Loaded through the design system's worker view (`/w/`, serve-routes.mjs),
 * because the library's modules import packages by name and import maps do
 * not apply inside a worker. The data parse (a cold res-7 tile is about
 * 21 MB of JSON) and the build run here, never on the page's main thread.
 *
 * @see globe-city-worker.js.md
 */
import {
  MemoryBlobStore,
  OSM_TILES_BASE_URL,
  TERRAIN_EXTENT_M,
  TERRARIUM_URL_TEMPLATE,
  WriteHold,
  browserPngDecoder,
  buildCity,
  buildCityWater,
  cityDataPlan,
  createCachingTileFetch,
  createCityTileSource,
  loadCityData,
} from "osm-h3";
import { openPersistentOsmStore } from "gps-plus-slam-app-framework/osm-bridge";

import { createCityWorkerCore } from "/globe/globe-city-worker-core.js";

const core = createCityWorkerCore({
  post: (message, transfer) => self.postMessage(message, transfer),
  openStore: async () =>
    (await openPersistentOsmStore()) ?? new MemoryBlobStore(),
  osm: {
    TERRAIN_EXTENT_M,
    TERRARIUM_URL_TEMPLATE,
    WriteHold,
    cityDataPlan,
    createCityTileSource,
    createCachingTileFetch,
    browserPngDecoder,
    loadCityData,
    buildCity,
    buildCityWater,
  },
  // How the globe identifies itself to the Overpass operators.
  userAgent: "gps-plus-slam-globe (github.com/cs-util-com)",
  // The project's tile host first, as the Tour Editor's city and OsmDemo.
  staticTilesBaseUrl: OSM_TILES_BASE_URL,
});

self.addEventListener("message", (event) => core.handle(event.data));
