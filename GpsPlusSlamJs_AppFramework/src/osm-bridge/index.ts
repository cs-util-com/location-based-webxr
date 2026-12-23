/**
 * OSM bridge: browser storage for the map cells that `osm-h3` caches.
 *
 * The framework does not depend on `osm-h3`, not even as an optional peer: the
 * store interface is declared structurally (`opfs-osm-blob-store.ts` says why),
 * so only an app that reads OSM data installs that library.
 */

export type {
  OsmBlobStore,
  OsmBlobStoreEntry,
  OsmBlobStoreWarn,
  OpfsOsmBlobStoreOptions,
} from './opfs-osm-blob-store.js';
export {
  OSM_STORE_DIR,
  OpfsOsmBlobStore,
  fileNameFor,
  keyForFileName,
  openOsmStoreDirectory,
} from './opfs-osm-blob-store.js';
export type { OpenOsmStoreOptions } from './open-osm-store.js';
export { openPersistentOsmStore } from './open-osm-store.js';
