import { afterEach, describe, expect, it, vi } from "vitest";
import { latLngToCell } from "h3-js";
import type { OsmDataSource, OsmTileResult } from "./osm-data-source.js";
import { OVERPASS_SCHEMA_VERSION } from "./overpass-query.js";
import { StaticTileSource } from "./static-tile-source.js";
import type * as Routes from "./osm-tiles-routes.js";

// Why this test matters: the client and the `osm-tiles` Worker must ask for
// and serve the same paths, or every tile silently goes to the Overpass race
// with no visible error. Both build them from `osm-tiles-routes.ts`; this
// test moves every path there to a value no code spells by hand and checks
// that each request of the client follows, so a path written into the
// client again fails here. `vi.mock` is hoisted above the imports.
vi.mock("./osm-tiles-routes.js", async (importOriginal) => ({
  ...(await importOriginal<typeof Routes>()),
  TILE_PREFIX: "tiles-moved/v9/",
  FILL_PREFIX: "fill-moved/v9/",
  REPORT_PREFIX: "report-moved/v9/",
  TILE_FILE_SUFFIX: ".moved.gz",
}));

const BASE = "https://tiles.example.dev";
const BAD = latLngToCell(50.9384, 6.9598, 7);
const MISSING = latLngToCell(50.95, 7.0, 7);

class FallbackStub implements OsmDataSource {
  readonly attribution = "fallback";
  readonly sourceId = "overpass";
  fetchTile(tile: string): Promise<OsmTileResult> {
    return Promise.resolve({
      tile,
      features: [],
      fetchedAt: 1,
      sourceId: "overpass:test",
      schemaVersion: OVERPASS_SCHEMA_VERSION,
      skipped: [],
    });
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("StaticTileSource paths", () => {
  it("builds the tile, fill and report URLs from the shared routes", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const calls: string[] = [];
    const fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith(`${BAD}.moved.gz`)) {
        // Not a complete answer: read once more, then reported.
        return Promise.resolve(
          new Response("not json", { status: 200, headers: { etag: '"e1"' } }),
        );
      }
      if (url.endsWith(`${MISSING}.moved.gz`)) {
        return Promise.resolve(new Response("", { status: 404 }));
      }
      return Promise.resolve(new Response("", { status: 403 }));
    }) as typeof fetch;
    const source = new StaticTileSource({
      baseUrl: BASE,
      fallback: new FallbackStub(),
      fetchImpl,
      now: () => 1_000_000,
    });

    await source.fetchTile(BAD);
    await source.fetchTile(MISSING);

    expect(calls).toEqual([
      `GET ${BASE}/tiles-moved/v9/${BAD}.moved.gz`,
      `GET ${BASE}/tiles-moved/v9/${BAD}.moved.gz`,
      `POST ${BASE}/report-moved/v9/${BAD}?etag=${encodeURIComponent('"e1"')}`,
      `GET ${BASE}/tiles-moved/v9/${MISSING}.moved.gz`,
      `POST ${BASE}/fill-moved/v9/${MISSING}`,
    ]);
  });
});
