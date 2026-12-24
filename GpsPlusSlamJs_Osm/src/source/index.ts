/**
 * Source module — data acquisition. The only place that touches the network.
 */

export type {
  OsmDataSource,
  OsmTileResult,
  OsmTileTimings,
} from "./osm-data-source.js";
export { OSM_ATTRIBUTION } from "./osm-data-source.js";

export { InFlightRequests } from "./in-flight-requests.js";

export type { OsmBlobStore, StoredEntry } from "./osm-blob-store.js";
export { MemoryBlobStore } from "./memory-blob-store.js";

export type { BoundingBox } from "./overpass-query.js";
export {
  buildTileQuery,
  cellToBoundingBox,
  AntimeridianCellError,
  OVERPASS_SCHEMA_VERSION,
  OVERPASS_SELECT_KEYS,
} from "./overpass-query.js";

export type { BackoffOptions } from "./backoff.js";
export {
  RETRYABLE_STATUSES,
  backoffDelayMs,
  parseRetryAfterMs,
  nextDelayMs,
  sleep,
} from "./backoff.js";

export type { OverpassStatus } from "./overpass-status.js";
export {
  parseOverpassStatus,
  msUntilNextSlot,
  OverpassStatusParseError,
} from "./overpass-status.js";

export type { SlotBudgetOptions } from "./slot-budget.js";
export { OverpassSlotBudget } from "./slot-budget.js";

export type { OverpassSourceOptions } from "./overpass-source.js";
export {
  OverpassSource,
  PermanentOverpassError,
  RateLimitedError,
  DEFAULT_OVERPASS_ENDPOINTS,
  DEFAULT_REQUEST_TIMEOUT_MS,
} from "./overpass-source.js";

export type { CachingSourceOptions, EnsureOptions } from "./caching-source.js";
export { CachingSource } from "./caching-source.js";
export { WriteHold } from "./deferred-writes.js";
export type { TrimReport } from "./stored-cells.js";
export {
  STORED_CELL_MAX_AGE_MS,
  STORED_CELLS_MAX_BYTES,
} from "./stored-cells.js";

export type {
  EnsureAreaOptions,
  AreaLoadResult,
  LoadProgress,
} from "./area-loader.js";
export {
  ensureAreaLoaded,
  ensureWorkingSetLoaded,
  loadTiles,
  tilesWithin,
  chunkFor,
} from "./area-loader.js";

export type { OsmFixture, FixtureSourceOptions } from "./fixture-source.js";
export { FixtureSource } from "./fixture-source.js";

export type { StaticTileSourceOptions } from "./static-tile-source.js";
export { StaticTileSource } from "./static-tile-source.js";
export { OSM_TILES_BASE_URL } from "./osm-tiles-routes.js";
