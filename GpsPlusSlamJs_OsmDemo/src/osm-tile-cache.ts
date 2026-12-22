/**
 * The OSM tile cache's store and source for OsmDemo's worker, built in ONE
 * place. The source is the Osm library's `createCityTileSource` with the
 * demo's user agent: the globe's city loads through the same construction,
 * the same OPFS directory and cache key, so the two apps cannot drift apart
 * in how they fetch a tile. (The globe's arrival prefetch wrote this cache
 * too before its loading moved into the library.)
 *
 * @see osm-tile-cache.ts.md
 */

import {
  MemoryBlobStore,
  OSM_TILES_BASE_URL,
  createCityTileSource,
  type CachingSource,
  type OsmBlobStore,
} from "osm-h3";
import {
  openPersistentOsmStore,
  type OpenOsmStoreOptions,
} from "gps-plus-slam-app-framework/osm-bridge";

/** How the demo identifies itself to the Overpass operators. */
export const OSM_DEMO_USER_AGENT =
  "gps-plus-slam-osm-demo (github.com/cs-util-com)";

/**
 * The worker's store: OPFS where available, memory otherwise.
 *
 * OPFS is the point - a cached res-7 tile is tens of MB and refetching it on
 * every reload would be an abuse of donated infrastructure. But the demo must
 * still run in a browser without it rather than refusing to start.
 */
export async function openOsmStore(
  options: OpenOsmStoreOptions = {},
): Promise<OsmBlobStore> {
  return (await openPersistentOsmStore(options)) ?? new MemoryBlobStore();
}

/**
 * The demo's Overpass source behind its cache: what every OsmDemo tile fetch,
 * foreground or ring prefetch, goes through. `fetchImpl` is the network seam
 * (tests; defaults to the global fetch). The library's `createCityTileSource`
 * with the demo's user agent: the globe's city builds the same source.
 */
export function createOsmTileSource(
  store: OsmBlobStore,
  options: {
    readonly fetchImpl?: typeof fetch;
    /**
     * Ask the project's static tile host (`OSM_TILES_BASE_URL`) before the
     * race; the host's refusals fall back to the race at once. Off unless
     * true (the worker turns it on unless the URL says `tiles=off`).
     */
    readonly staticTiles?: boolean;
    /**
     * Told when a fetch someone is waiting on goes past the cache, i.e. a
     * download starts. Never for a cache hit (local work only) and never for
     * a speculative ring warm, which nobody waits on. The worker forwards it
     * to the page, whose loading overlay names a download only then.
     */
    readonly onForegroundDownload?: (tile: string) => void;
    /**
     * Asked before each cache write (the library's `writeTurn`). The worker
     * passes its hold, so no write runs while an `update` does.
     */
    readonly writeTurn?: () => Promise<void>;
  } = {},
): CachingSource {
  const { onForegroundDownload, writeTurn } = options;
  return createCityTileSource(store, {
    userAgent: OSM_DEMO_USER_AGENT,
    ...(onForegroundDownload === undefined
      ? {}
      : {
          onCacheMiss: (
            tile: string,
            info: { readonly speculative: boolean },
          ) => {
            if (!info.speculative) onForegroundDownload(tile);
          },
        }),
    ...(options.fetchImpl === undefined
      ? {}
      : { fetchImpl: options.fetchImpl }),
    ...(writeTurn === undefined ? {} : { writeTurn }),
    ...(options.staticTiles === true
      ? { staticTiles: { baseUrl: OSM_TILES_BASE_URL } }
      : {}),
  });
}
