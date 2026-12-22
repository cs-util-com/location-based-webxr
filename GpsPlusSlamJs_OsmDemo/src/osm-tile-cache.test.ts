/**
 * Why these tests matter: OsmDemo's worker and the globe's arrival prefetch
 * must write the SAME cache, or the prefetch warms a store OsmDemo never
 * reads and the "warm" second visit is silently cold. This module is the one
 * place both build the store and the tile source from, so these tests pin
 * what "the same" means: the same OPFS directory, the same cache key, the
 * same identifying user agent. And the fallback has to be explicit: without
 * OPFS the worker still needs a store (a memory one), while the prefetch
 * needs to KNOW there is no persistent one, because warming memory that dies
 * with the page is pure waste.
 */

import { describe, expect, it, vi } from "vitest";
import {
  MemoryBlobStore,
  OSM_TILES_BASE_URL,
  OVERPASS_SCHEMA_VERSION,
  WriteHold,
} from "osm-h3";
import { OpfsOsmBlobStore } from "gps-plus-slam-app-framework/osm-bridge";

import {
  OSM_DEMO_USER_AGENT,
  createOsmTileSource,
  openOsmStore,
} from "./osm-tile-cache.js";

/** A StorageManager whose OPFS root hands out empty directories. */
function fakeStorage(): StorageManager {
  const directory = {
    getDirectoryHandle: vi.fn(() => Promise.resolve(directory)),
  };
  return {
    getDirectory: () => Promise.resolve(directory),
  } as unknown as StorageManager;
}

describe("openOsmStore (the worker's store)", () => {
  it("falls back to memory rather than refusing to start", async () => {
    const store = await openOsmStore({ storage: undefined });
    expect(store).toBeInstanceOf(MemoryBlobStore);
  });

  it("is the persistent store when OPFS is there", async () => {
    expect(await openOsmStore({ storage: fakeStorage() })).toBeInstanceOf(
      OpfsOsmBlobStore,
    );
  });
});

describe("createOsmTileSource", () => {
  it("keys tiles as OsmDemo reads them and identifies the demo", async () => {
    const store = new MemoryBlobStore();
    const fetchImpl = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ version: 0.6, elements: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    const source = createOsmTileSource(store, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(source.cacheKey("871fa199affffff")).toBe(
      `osm/v${OVERPASS_SCHEMA_VERSION}/871fa199affffff`,
    );
    await source.fetchTile("871fa199affffff");
    await source.writesSettled();
    expect(await store.keys()).toEqual([
      `osm/v${OVERPASS_SCHEMA_VERSION}/871fa199affffff`,
    ]);
    const init = fetchImpl.mock.calls[0]?.at(1) as RequestInit | undefined;
    expect(new Headers(init?.headers).get("User-Agent")).toBe(
      OSM_DEMO_USER_AGENT,
    );
  });
});

// Why this test matters: the worker holds the writes while an `update` runs,
// so the first picture does not wait for the store. That works only if its
// hold reaches the cache.
describe("createOsmTileSource and the cache writes", () => {
  it("stores a downloaded tile when the worker's hold is released", async () => {
    const store = new MemoryBlobStore();
    const writes = new WriteHold();
    const release = writes.hold();
    const source = createOsmTileSource(store, {
      fetchImpl: () =>
        Promise.resolve(
          new Response(JSON.stringify({ version: 0.6, elements: [] }), {
            status: 200,
          }),
        ),
      writeTurn: writes.turn,
    });
    await source.fetchTile("871fa199affffff");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await store.keys()).toEqual([]);
    release();
    await source.writesSettled();
    expect(await store.keys()).toEqual([source.cacheKey("871fa199affffff")]);
  });
});

// Why this test matters: OsmDemo turns the static tile host on, so a tile it
// holds must be read from there and never cost an Overpass request; off, the
// demo must go straight to the race as before.
describe("createOsmTileSource with the static tile host", () => {
  const tile = "871fa199affffff";
  const answer = () =>
    Promise.resolve(
      new Response(JSON.stringify({ version: 0.6, elements: [] }), {
        status: 200,
      }),
    );

  it("asks the project's tile host first when on", async () => {
    const fetchImpl = vi.fn(answer);
    const source = createOsmTileSource(new MemoryBlobStore(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      staticTiles: true,
    });
    const result = await source.fetchTile(tile);
    expect(String(fetchImpl.mock.calls[0]?.at(0))).toBe(
      `${OSM_TILES_BASE_URL}/osm/v${OVERPASS_SCHEMA_VERSION}/${tile}.json.gz`,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.sourceId).toBe(`static:${new URL(OSM_TILES_BASE_URL).host}`);
  });

  it("never reaches the tile host when off", async () => {
    const fetchImpl = vi.fn(answer);
    const source = createOsmTileSource(new MemoryBlobStore(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      staticTiles: false,
    });
    await source.fetchTile(tile);
    expect(String(fetchImpl.mock.calls[0]?.at(0))).not.toContain(
      new URL(OSM_TILES_BASE_URL).host,
    );
  });
});

// Why this test matters: the loading overlay names a download only while one
// is happening. The worker learns that here: a tile served from the cache is
// local work and must not be reported, a miss someone waits on must be, and a
// background ring warm (speculative) must not be, because nobody waits on it.
describe("createOsmTileSource reports a foreground download", () => {
  const tile = "871fa199affffff";
  const answer = () =>
    Promise.resolve(
      new Response(JSON.stringify({ version: 0.6, elements: [] }), {
        status: 200,
      }),
    );

  it("reports a foreground miss and stays silent on the cache hit after it", async () => {
    const onForegroundDownload = vi.fn();
    const source = createOsmTileSource(new MemoryBlobStore(), {
      fetchImpl: vi.fn(answer) as unknown as typeof fetch,
      onForegroundDownload,
    });
    await source.fetchTile(tile);
    expect(onForegroundDownload).toHaveBeenCalledTimes(1);
    expect(onForegroundDownload).toHaveBeenCalledWith(tile);
    await source.fetchTile(tile);
    expect(onForegroundDownload).toHaveBeenCalledTimes(1);
  });

  it("never reports a speculative fetch", async () => {
    const onForegroundDownload = vi.fn();
    const source = createOsmTileSource(new MemoryBlobStore(), {
      fetchImpl: vi.fn(answer) as unknown as typeof fetch,
      onForegroundDownload,
    });
    await source.fetchTile(tile, { speculative: true });
    expect(onForegroundDownload).not.toHaveBeenCalled();
  });
});
