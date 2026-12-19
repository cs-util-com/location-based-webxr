import { afterEach, describe, expect, it, vi } from "vitest";
import { latLngToCell } from "h3-js";
import {
  StaticTileSource,
  type OsmDataSource,
  type OsmTileResult,
} from "osm-h3/source";
import { OVERPASS_SCHEMA_VERSION } from "osm-h3/source/overpass-query";
import { handleRequest, type RouteDeps } from "./routes";
import { tileObjectKey } from "./tile-cell";
import { FakeBucket, FakeLimiter, FakeQueue } from "./testing/fake-bindings";

// Why these tests matter: the Osm library's `StaticTileSource` is this
// Worker's only client, and the two live in different packages. When the
// client asks for a path the Worker does not serve, nothing fails: every
// tile quietly goes to the Overpass race. So the real client talks to the
// real routes here, once per path it uses (read, report), and each
// test checks the Worker acted on the request, not only that the client
// coped with the answer.

const CELL = latLngToCell(50.9384, 6.9598, 7);
const NOW = Date.parse("2026-11-11T10:00:00Z");
const APP_ORIGIN = "https://gps.csutil.com";

const PAYLOAD = JSON.stringify({
  version: 0.6,
  osm3s: { timestamp_osm_base: "2026-11-11T09:00:00Z" },
  elements: [
    {
      type: "node",
      id: 1,
      lat: 50.9384,
      lon: 6.9598,
      tags: { amenity: "bench" },
    },
  ],
});

class FallbackSpy implements OsmDataSource {
  readonly attribution = "fallback";
  readonly sourceId = "overpass";
  readonly tiles: string[] = [];
  fetchTile(tile: string): Promise<OsmTileResult> {
    this.tiles.push(tile);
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

/** The client wired to the Worker's routes, as a browser on the app would be. */
function setup() {
  const bucket = new FakeBucket();
  const background: Promise<unknown>[] = [];
  const queue = new FakeQueue();
  const deps: RouteDeps = {
    env: {
      TILES: bucket,
      FILL_QUEUE: queue,
      FILL_LIMITER: new FakeLimiter(),
      DAILY_UPSTREAM_CAP: "10",
    },
    now: () => NOW,
    waitUntil: (work) => void background.push(work),
  };
  const paths: string[] = [];
  const fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? "GET";
    paths.push(`${method} ${new URL(url).pathname}`);
    // A browser sends these two; the Worker's guards read them.
    const request = new Request(url, {
      method,
      headers: { Origin: APP_ORIGIN, "CF-Connecting-IP": "203.0.113.7" },
    });
    return handleRequest(request, deps);
  }) as typeof fetch;
  const fallback = new FallbackSpy();
  const source = new StaticTileSource({
    baseUrl: "https://osm-tiles.example.workers.dev",
    fallback,
    fetchImpl,
    now: () => NOW,
  });
  return { bucket, queue, fallback, source, paths, background };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("StaticTileSource against the Worker's routes", () => {
  it("reads a stored tile from the tile route", async () => {
    const { bucket, fallback, source } = setup();
    await bucket.put(tileObjectKey(CELL), PAYLOAD, {
      httpMetadata: { contentType: "application/json" },
      customMetadata: { osmBase: "2026-11-11T09:00:00Z" },
    });

    const result = await source.fetchTile(CELL);

    expect(fallback.tiles).toEqual([]);
    expect(result.sourceId).toBe("static:osm-tiles.example.workers.dev");
    expect(result.features).toHaveLength(1);
  });

  it("has a missing tile filled by its one read, neighbours included", async () => {
    // A neighbour cell is fetched `speculative`; the store must learn of it
    // all the same, or a second visit finds only the middle stored.
    for (const options of [{}, { speculative: true }]) {
      const { queue, fallback, source, paths, background } = setup();

      await source.fetchTile(CELL, options);
      await Promise.all(background);

      expect(queue.sent).toEqual([
        expect.objectContaining({ cell: CELL, kind: "fill" }),
      ]);
      expect(paths).toEqual([`GET /${tileObjectKey(CELL)}`]);
      expect(fallback.tiles).toEqual([CELL]);
    }
  });

  it("queues a verify of a bad stored tile through the report route", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { bucket, queue, fallback, source, paths } = setup();
    await bucket.put(tileObjectKey(CELL), "not json", {
      httpMetadata: { contentType: "application/json" },
    });

    await source.fetchTile(CELL);

    expect(fallback.tiles).toEqual([CELL]);
    // The report is sent without waiting: wait for the Worker to queue it.
    await vi.waitFor(() => {
      expect(queue.sent).toEqual([
        expect.objectContaining({ cell: CELL, kind: "verify" }),
      ]);
    });
    expect(paths).toContain(`POST /report/v${OVERPASS_SCHEMA_VERSION}/${CELL}`);
  });
});
