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

/**
 * A source whose host answers each request through `answer` and records
 * it as "METHOD url". The sleep resolves at once, so a fill wait (should one
 * start) never runs on the real 4 s poll interval.
 */
function recordingSource(answer: (url: string, method: string) => Response) {
  const calls: string[] = [];
  const fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? "GET";
    calls.push(`${method} ${url}`);
    return Promise.resolve(answer(url, method));
  }) as typeof fetch;
  const source = new StaticTileSource({
    baseUrl: BASE,
    fallback: new FallbackStub(),
    fetchImpl,
    now: () => 1_000_000,
    sleepImpl: () => Promise.resolve(),
  });
  return { source, calls };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("StaticTileSource paths", () => {
  it("reads a tile and reports a bad one under the shared routes", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { source, calls } = recordingSource((url, method) =>
      method === "GET"
        ? // Not a complete answer: read once more, then reported.
          new Response("not json", { status: 200, headers: { etag: '"e1"' } })
        : new Response("", { status: 202 }),
    );

    await source.fetchTile(BAD);

    expect(calls).toEqual([
      `GET ${BASE}/tiles-moved/v9/${BAD}.moved.gz`,
      `GET ${BASE}/tiles-moved/v9/${BAD}.moved.gz`,
      `POST ${BASE}/report-moved/v9/${BAD}?etag=${encodeURIComponent('"e1"')}`,
    ]);
  });

  it("asks for a missing tile under the shared fill route", async () => {
    // The host refuses the fill (403), so the client goes to the race
    // without a fill wait; the path of the ask is what this test checks.
    const { source, calls } = recordingSource(
      (_url, method) =>
        new Response("", { status: method === "GET" ? 404 : 403 }),
    );

    await source.fetchTile(MISSING);

    expect(calls).toEqual([
      `GET ${BASE}/tiles-moved/v9/${MISSING}.moved.gz`,
      `POST ${BASE}/fill-moved/v9/${MISSING}`,
    ]);
  });
});
