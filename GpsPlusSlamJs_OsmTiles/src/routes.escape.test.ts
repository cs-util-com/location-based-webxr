import { describe, expect, it, vi } from "vitest";
import { latLngToCell } from "h3-js";
import { handleRequest, type RouteDeps } from "./routes";
import { tileObjectKey } from "./tile-cell";
import { FakeBucket, FakeLimiter, FakeQueue } from "./testing/fake-bindings";
import type * as Routes from "osm-h3/source/osm-tiles-routes";

// Why this test matters: the Worker's path patterns are built from route
// constants that live in another package, so whoever changes them does not
// read the pattern code. Every interpolated value must count as literal
// text: a `.` in a moved prefix must not let a different path reach the
// stored files or the fill queue. `vi.mock` is hoisted above the imports.
vi.mock("osm-h3/source/osm-tiles-routes", async (importOriginal) => ({
  ...(await importOriginal<typeof Routes>()),
  TILE_PREFIX: "osm/v3.1/",
  FILL_PREFIX: "fill/v3.1/",
  REPORT_PREFIX: "report/v3.1/",
}));

const BASE = "https://osm-tiles.example.workers.dev";
const CELL = latLngToCell(50.9384, 6.9598, 7);
const PROD = "https://gps.csutil.com";

function setup() {
  const bucket = new FakeBucket();
  const queue = new FakeQueue();
  const deps: RouteDeps = {
    env: {
      TILES: bucket,
      FILL_QUEUE: queue,
      FILL_LIMITER: new FakeLimiter(),
      DAILY_UPSTREAM_CAP: "10",
    },
    now: () => Date.parse("2026-11-11T10:00:00Z"),
  };
  return { bucket, queue, deps };
}

describe("route patterns take the shared constants literally", () => {
  it("serves a stored tile only under its exact prefix", async () => {
    const { bucket, deps } = setup();
    await bucket.put(tileObjectKey(CELL), '{"elements":[]}', {
      httpMetadata: { contentType: "application/json" },
    });

    const exact = await handleRequest(
      new Request(`${BASE}/osm/v3.1/${CELL}.json.gz`),
      deps,
    );
    const lookalike = await handleRequest(
      new Request(`${BASE}/osm/v3x1/${CELL}.json.gz`),
      deps,
    );

    expect(exact.status).toBe(200);
    expect(lookalike.status).toBe(404);
  });

  // Why this test matters: the `.json.gz` suffix comes from the same shared
  // constants and holds two dots. Read as a pattern, each dot matches any
  // character, so a path ending `xjsonxgz` would serve the stored file under
  // a name that is not its own. The tile is stored, so only the escaping
  // decides the answer.
  it("serves a stored tile only under its exact file suffix", async () => {
    const { bucket, queue, deps } = setup();
    await bucket.put(tileObjectKey(CELL), '{"elements":[]}', {
      httpMetadata: { contentType: "application/json" },
    });

    for (const method of ["GET", "HEAD"]) {
      const lookalike = await handleRequest(
        new Request(`${BASE}/osm/v3.1/${CELL}xjsonxgz`, { method }),
        deps,
      );
      expect(lookalike.status, method).toBe(404);
    }
    // The tile route never queues, escaped or not: this pins the answer's
    // other half, while the 404s above are what the escaping decides.
    expect(queue.sent).toEqual([]);
  });

  it("queues no fill or verify for a lookalike prefix", async () => {
    const { queue, deps } = setup();
    for (const path of [`/fill/v3x1/${CELL}`, `/report/v3x1/${CELL}?etag=x`]) {
      const response = await handleRequest(
        new Request(`${BASE}${path}`, {
          method: "POST",
          headers: { Origin: PROD },
        }),
        deps,
      );
      expect(response.status).toBe(404);
    }
    expect(queue.sent).toEqual([]);
  });
});
