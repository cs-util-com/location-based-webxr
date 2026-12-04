/**
 * The one home of the `osm-tiles` host's address and of its paths, shared by
 * the client (`static-tile-source.ts`) and the Worker
 * (`GpsPlusSlamJs_OsmTiles`). Two spellings drift, and a path the host does
 * not serve sends every tile to the Overpass race with no visible error.
 *
 * @see osm-tiles-routes.ts.md
 */

import { OVERPASS_SCHEMA_VERSION } from "./overpass-query.js";

/**
 * The project's own tile host (the `osm-tiles` Worker). Nothing uses it
 * unless a consumer passes it as `staticTiles.baseUrl`; it lives here so an
 * app and its test fixtures name the same host.
 */
export const OSM_TILES_BASE_URL = "https://osm-tiles.csutil.workers.dev";

/**
 * The path prefix of the stored tiles (and the Worker's R2 key prefix),
 * versioned by the query schema so a new query never reads an old file.
 */
export const TILE_PREFIX = `osm/v${OVERPASS_SCHEMA_VERSION}/`;

/** The path prefix of fill requests, versioned the same way. */
export const FILL_PREFIX = `fill/v${OVERPASS_SCHEMA_VERSION}/`;

/** The path prefix of bad-tile reports, versioned the same way. */
export const REPORT_PREFIX = `report/v${OVERPASS_SCHEMA_VERSION}/`;

/** What follows the cell in a stored tile's path: one gzip file per cell. */
export const TILE_FILE_SUFFIX = ".json.gz";
