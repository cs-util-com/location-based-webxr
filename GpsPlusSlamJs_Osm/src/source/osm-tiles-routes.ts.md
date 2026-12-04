# `source/osm-tiles-routes.ts`

## Purpose

The one home of the `osm-tiles` host's address and of the paths it serves,
imported by the client (`static-tile-source.ts`) and by the Worker
(`GpsPlusSlamJs_OsmTiles`, through `osm-h3/source/osm-tiles-routes`). Two
hand spellings drift, and a path the host does not serve sends every tile
to the Overpass race with no visible error.

## Public API

- `OSM_TILES_BASE_URL` - the project's own host
  (`https://osm-tiles.csutil.workers.dev`), a bare origin. Nothing uses it
  unless a consumer passes it as `staticTiles.baseUrl`. Every city loader
  of the workspace does: OsmDemo's worker (unless `tiles=off`), the Tour
  Editor's globe city worker (through the Globe core's
  `staticTilesBaseUrl`) and the design system's globe lab worker. Also
  exported from the `source` barrel.
- `TILE_PREFIX` - `osm/v<schema>/`, the path prefix of the stored tiles
  and the Worker's R2 key prefix.
- `FILL_PREFIX` - `fill/v<schema>/`, the path prefix of fill requests.
- `REPORT_PREFIX` - `report/v<schema>/`, the path prefix of bad-tile
  reports.
- `TILE_FILE_SUFFIX` - `.json.gz`, what follows the cell in a tile's path.

`<schema>` is `OVERPASS_SCHEMA_VERSION` (`overpass-query.ts`), so a change
of the query moves every path and key at once: a client of one schema never
reads, fills or reports a tile stored under another.

## Invariants & assumptions

- Plain constants, no validation: nothing here reads input.
- The prefixes carry no leading slash and end in one; the client puts
  `{origin}/` in front, the Worker `/` (paths) or nothing (R2 keys).
- These values are the wire format between a deployed Worker and every
  client already running. Changing them moves both sides in the code, not
  on the live host or in an open tab: mind the deploy order in
  `GpsPlusSlamJs_OsmTiles/README.md`.
- One hand copy of the host's name remains, in
  `GpsPlusSlamJs_DesignSystem/measure-city-load.mjs` (a plain Node script
  in a package that does not depend on this one);
  `tests/repo-config/osm-tiles-host-copy.test.js` holds it to
  `OSM_TILES_BASE_URL` here.

## Example

```ts
import {
  OSM_TILES_BASE_URL,
  TILE_PREFIX,
  TILE_FILE_SUFFIX,
} from "osm-h3/source/osm-tiles-routes";

const url = `${OSM_TILES_BASE_URL}/${TILE_PREFIX}${cell}${TILE_FILE_SUFFIX}`;
```

## Tests

- `osm-tiles-routes.test.ts`: pins the host and each path to the schema
  version.
- `static-tile-source.routes.test.ts`: moves every path here to a new
  value and checks each request of `StaticTileSource` follows.
- `GpsPlusSlamJs_OsmTiles/src/client-contract.test.ts`: the real client
  against the Worker's real routes, one test per path it uses.
