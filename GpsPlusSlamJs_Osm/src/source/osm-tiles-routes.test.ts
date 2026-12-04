import { describe, expect, it } from "vitest";
import {
  FILL_PREFIX,
  OSM_TILES_BASE_URL,
  REPORT_PREFIX,
  TILE_FILE_SUFFIX,
  TILE_PREFIX,
} from "./osm-tiles-routes.js";
import { OVERPASS_SCHEMA_VERSION } from "./overpass-query.js";

// Why these tests matter: the client (`StaticTileSource`) and the `osm-tiles`
// Worker both build their paths from this module, so these values are the
// wire format between a deployed host and every client already running. A
// change here moves both sides at once in the code, but not on the live
// host or in an open tab, so it must be deliberate: these pins make it fail
// here first. The paths carry the query schema version, so a new query never
// reads or fills a tile stored under the old one.

describe("the osm-tiles host and paths", () => {
  it("names the host as a bare https origin", () => {
    expect(OSM_TILES_BASE_URL).toBe("https://osm-tiles.csutil.workers.dev");
    expect(new URL(OSM_TILES_BASE_URL).origin).toBe(OSM_TILES_BASE_URL);
  });

  it("versions every path by the query schema", () => {
    expect(TILE_PREFIX).toBe(`osm/v${OVERPASS_SCHEMA_VERSION}/`);
    expect(FILL_PREFIX).toBe(`fill/v${OVERPASS_SCHEMA_VERSION}/`);
    expect(REPORT_PREFIX).toBe(`report/v${OVERPASS_SCHEMA_VERSION}/`);
  });

  it("stores each tile as one gzip file", () => {
    expect(TILE_FILE_SUFFIX).toBe(".json.gz");
  });
});
