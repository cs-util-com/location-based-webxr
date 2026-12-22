/**
 * The globe's city, loaded and built off the main thread from the Osm
 * library's public API only (the city validates that the library serves a second app as
 * it serves OsmDemo).
 *
 * Loaded through the design system's worker view (`/w/`, serve-routes.mjs),
 * because the library's modules import packages by name and import maps do
 * not apply inside a worker.
 *
 * ONE LOAD AT A TIME: `{ kind: "load", id,
 * target, zoom, heightsUrl? }` starts the library's `loadCityData` for the
 * place, on the library's `cityDataPlan` with the relief's own heights (the
 * relief's source `heightsUrl` at the relief's zoom, R13; AWS Terrarium when
 * the message names none; the Globe's `globe-city-heights.ts`, G1 1d), so the warm-up and the build are ONE load and read
 * the same tiles and heights by construction (validation finding F6). A new
 * load, or `{ kind: "abort", id }`, stops the one before. Replies, each
 * carrying its `id`:
 *
 * - `{ kind: "progress", counts, progress, landing }` after each settled
 *   job (`landing` the library's `landingProgress`: the first delivery's
 *   jobs only, what the flight paces on, DEC-AW-1);
 * - `{ kind: "city", ok: true, stage, buildings, trees, roads, counts,
 *   groundM }` after the first ring, after every ring and after a retry
 *   that brought something new (`buildCity` on the delivered features and
 *   ground, within the terrain window, R12), the buildings' and roads'
 *   typed arrays transferred;
 * - `{ kind: "settled", outcome, counts, ... }` once every job was tried
 *   once (the library's `firstPass`: what a flight waits for, before any
 *   retry);
 * - `{ kind: "finished", outcome, counts, missingTiles, missingHeights,
 *   elapsedMs }` once, after the retries, and `{ kind: "city", ok: false, message }` before it
 *   when the load ended without a city (a height still missing after the
 *   retries: no city stands on invented heights, R3).
 *
 * The data parse (a cold res-7 tile is about 21 MB of JSON) runs here, never
 * on the page's main thread (the frame rule).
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
  cityDataPlan,
  createCachingTileFetch,
  createCityTileSource,
  loadCityData,
} from "osm-h3";
import { openPersistentOsmStore } from "gps-plus-slam-app-framework/osm-bridge";

import { cityHeights } from "/globe/globe-city-heights.js";

/** How the globe identifies itself to the Overpass operators. */
const USER_AGENT = "gps-plus-slam-globe (github.com/cs-util-com)";

let store;
let source;
let current = null;
/** The tiles are stored after the first built city, never before it. */
const cacheWrites = new WriteHold();

/** Ends the load before, and its hold on the cache writes. */
function stopCurrent() {
  current?.load?.abort();
  current?.releaseWrites();
  current = null;
}

/** The buffers a reply hands over rather than copies (built per request). */
function transferables(chunks) {
  const out = [];
  for (const chunk of chunks) {
    const m = chunk.mesh;
    out.push(m.positions.buffer, m.normals.buffer, m.indices.buffer);
    for (const a of [chunk.colors, chunk.height01, chunk.featureRand]) {
      if (a !== undefined) out.push(a.buffer);
    }
  }
  return [...new Set(out)];
}

/** The place checked, and the relief's heights: its own source at its zoom (R13). */
function validate(target, zoom, heightsUrl) {
  if (!(Number.isFinite(target?.lat) && Number.isFinite(target?.lng))) {
    throw new RangeError(`a city needs a finite target, got ${target}`);
  }
  return cityHeights(zoom, heightsUrl ?? TERRARIUM_URL_TEMPLATE);
}

async function start(id, target, heights, firstRings, releaseWrites) {
  store ??= (await openPersistentOsmStore()) ?? new MemoryBlobStore();
  if (current?.id !== id) return; // superseded while the store opened
  // One source for all loads: it holds the tiles whose write has not ended.
  // The project's tile host first, as the Tour Editor's city and OsmDemo do:
  // a tile it has not stored yet, or an error, goes to the Overpass race at
  // once.
  source ??= createCityTileSource(store, {
    userAgent: USER_AGENT,
    staticTiles: { baseUrl: OSM_TILES_BASE_URL },
    writeTurn: cacheWrites.turn,
  });
  const plan = cityDataPlan(target, { heights });
  let built = false;
  const load = loadCityData(plan, {
    source,
    heightFetch: createCachingTileFetch({ store }),
    decodePng: browserPngDecoder(),
    firstRings,
    onProgress: (counts, progress, landing) =>
      self.postMessage({ id, kind: "progress", counts, progress, landing }),
    onData: (data) => {
      const startedAt = performance.now();
      const city = buildCity(data.features, data.ground, {
        withinM: TERRAIN_EXTENT_M,
        roads: true,
        // The fetched data's box.
        window: data.window,
        // As the Globe package's worker core: no furniture is drawn, and
        // invented roofs more than double a warm delivery.
        furniture: [],
        inventedRoofs: false,
      });
      built = true;
      self.postMessage(
        {
          id,
          kind: "city",
          ok: true,
          stage: data.stage,
          buildings: city.buildings,
          trees: city.trees,
          roads: city.roads,
          counts: {
            features: data.features.length,
            tiles: data.tiles.loaded,
            missingTiles: data.tiles.missing.length,
            volumes: city.volumes.length,
            barriers: city.barriers.length,
            trees: city.trees.length,
            roads: city.roadCount,
            buildMs: Math.round(performance.now() - startedAt),
          },
          groundM: data.groundM,
        },
        transferables([...city.buildings, ...city.roads]),
      );
      releaseWrites();
      // Once for the source, after the writes; it keeps what was asked for.
      void source.trimStoredCells();
    },
  });
  current.load = load;
  void load.firstPass.then((pass) => {
    if (current?.id === id) self.postMessage({ id, kind: "settled", ...pass });
  });
  const report = await load.finished;
  if (current?.id !== id) return;
  releaseWrites();
  if (!built && report.outcome === "settled") {
    self.postMessage({
      id,
      kind: "city",
      ok: false,
      message:
        report.missingHeights > 0
          ? `${report.missingHeights} heights missing for the city's window (nothing is built)`
          : `no city data arrived (${report.missingTiles.length} tiles missing)`,
    });
  }
  self.postMessage({ id, kind: "finished", ...report });
}

self.addEventListener("message", (event) => {
  const { kind, id, target, zoom, heightsUrl, firstRings } = event.data ?? {};
  if (kind === "abort") {
    if (current?.id === id) stopCurrent();
    return;
  }
  if (kind !== "load") return;
  stopCurrent();
  const releaseWrites = cacheWrites.hold();
  current = { id, load: null, releaseWrites };
  let heights;
  try {
    heights = validate(target, zoom, heightsUrl);
  } catch (error) {
    releaseWrites();
    self.postMessage({ id, kind: "city", ok: false, message: String(error) });
    self.postMessage({ id, kind: "finished", outcome: "invalid-target" });
    return;
  }
  start(id, target, heights, firstRings ?? 1, releaseWrites).catch((error) => {
    releaseWrites();
    self.postMessage({
      id,
      kind: "city",
      ok: false,
      message: String(error?.message ?? error),
    });
    self.postMessage({ id, kind: "finished", outcome: "settled" });
  });
});
