/**
 * Caching-decorator tests.
 *
 * Why these tests matter:
 * The plan singles out one caching decision as the one that determines whether
 * the cache ever works at all: **key by the fixed H3 grid cell, never by the
 * query bbox.** A walking user generates a slightly different bbox every
 * second, so a bbox-keyed cache hits zero percent of the time while looking
 * entirely healthy — unbounded network cost with no error to notice. The first
 * describe block below is that guarantee.
 *
 * The rest cover the failure modes that turn a cache from a saving into a
 * liability: a corrupt entry that poisons a tile forever, a schema change that
 * silently serves non-equivalent data, and concurrent misses that stampede the
 * network.
 *
 * @see caching-source.ts.md
 */

import { describe, it, expect, onTestFinished, vi } from "vitest";
import { latLngToCell } from "h3-js";
import { CachingSource, REFRESH_RETRY_MS } from "./caching-source.js";
import type { CachingSourceOptions } from "./caching-source.js";
import { WRITE_HOLD_MAX_MS, WriteHold } from "./deferred-writes.js";
import { RateLimitedError } from "./overpass-source.js";
import { MemoryBlobStore } from "./memory-blob-store.js";
import type { OsmBlobStore } from "./osm-blob-store.js";
import { OVERPASS_SCHEMA_VERSION } from "./overpass-query.js";
import type {
  FetchTileOptions,
  OsmDataSource,
  OsmTileResult,
} from "./osm-data-source.js";
import { FETCH_RES } from "../spatial/resolutions.js";

const TILE = latLngToCell(50.9413, 6.9583, FETCH_RES);
const TILE_B = latLngToCell(52.52, 13.405, FETCH_RES);

/** Lets every pending microtask AND the store's async reads drain. */
const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

/** Counting fake: the only thing that knows whether "the network" was used. */
class CountingSource implements OsmDataSource {
  readonly attribution = "© OpenStreetMap contributors";
  readonly sourceId = "counting";
  calls = 0;
  private readonly fetchedAt: number;
  constructor(fetchedAt = 1000) {
    this.fetchedAt = fetchedAt;
  }

  fetchTile(tile: string): Promise<OsmTileResult> {
    this.calls++;
    return Promise.resolve({
      tile,
      features: [
        {
          type: "node",
          id: this.calls,
          position: { lat: 1, lng: 2 },
          tags: {},
        },
      ],
      fetchedAt: this.fetchedAt,
      sourceId: this.sourceId,
      schemaVersion: OVERPASS_SCHEMA_VERSION,
      skipped: [],
    });
  }
}

describe("the cache key — the decision the whole cache rests on", () => {
  it("is the H3 cell id plus a schema version, never a bbox", () => {
    const cache = new CachingSource(
      new CountingSource(),
      new MemoryBlobStore(),
    );
    // Derived, not restated: hardcoding the version made 8 tests fail the day
    // OVERPASS_SCHEMA_VERSION was legitimately bumped, which is noise rather
    // than signal. What matters is the SHAPE — cell id, and a version in it.
    expect(cache.cacheKey(TILE)).toBe(
      `osm/v${OVERPASS_SCHEMA_VERSION}/${TILE}`,
    );
    expect(cache.cacheKey(TILE)).toContain(TILE);
  });

  it("is stable across repeated calls — this is what makes a walking user hit cache", async () => {
    // The regression this guards: keying by the query bbox. Every GPS update
    // shifts the bbox slightly, so every request would miss while the cache
    // grew forever and looked like it was working.
    const inner = new CountingSource();
    const cache = new CachingSource(inner, new MemoryBlobStore());

    for (let i = 0; i < 25; i++) {
      await cache.fetchTile(TILE);
    }
    expect(inner.calls).toBe(1);
    expect(cache.stats.hits).toBe(24);
  });

  it("changes with the schema version, so a changed query never reuses old tiles", async () => {
    const store = new MemoryBlobStore();
    const innerV1 = new CountingSource();
    const v1 = new CachingSource(innerV1, store, {
      schemaVersion: OVERPASS_SCHEMA_VERSION,
    });
    await v1.fetchTile(TILE);
    await v1.writesSettled();

    const innerV2 = new CountingSource();
    const v2 = new CachingSource(innerV2, store, {
      schemaVersion: OVERPASS_SCHEMA_VERSION + 1,
    });
    await v2.fetchTile(TILE);
    await v2.writesSettled();

    expect(innerV1.calls).toBe(1);
    expect(innerV2.calls).toBe(1); // did NOT reuse the v1 entry
    expect(store.size).toBe(2);
  });

  it("ignores a cached entry whose stored schemaVersion disagrees with the key", async () => {
    // Belt and braces: the version is in the key AND checked in the payload,
    // because a store shared between package versions could return a v1 blob
    // under a v2 key after a manual migration.
    const store = new MemoryBlobStore();
    await store.put(
      `osm/v${OVERPASS_SCHEMA_VERSION}/` + TILE,
      JSON.stringify({
        tile: TILE,
        features: [],
        fetchedAt: 1,
        sourceId: "x",
        schemaVersion: 99,
      }),
    );
    const inner = new CountingSource();
    await new CachingSource(inner, store).fetchTile(TILE);
    expect(inner.calls).toBe(1);
  });
});

describe("cache-first behaviour", () => {
  it("hits the network exactly once for two identical requests", async () => {
    const inner = new CountingSource();
    const cache = new CachingSource(inner, new MemoryBlobStore());

    await cache.fetchTile(TILE);
    await cache.fetchTile(TILE);

    expect(inner.calls).toBe(1);
    expect(cache.stats.misses).toBe(1);
    expect(cache.stats.hits).toBe(1);
  });

  it("fetches each distinct tile once", async () => {
    const inner = new CountingSource();
    const cache = new CachingSource(inner, new MemoryBlobStore());

    await cache.fetchTile(TILE);
    await cache.fetchTile(TILE_B);
    await cache.fetchTile(TILE);

    expect(inner.calls).toBe(2);
  });

  it("preserves the ORIGINAL fetchedAt through the cache, not the read time", async () => {
    // Provenance must describe when the DATA was retrieved, not when it was
    // last read. A consumer showing "OSM data from March 2026" would otherwise
    // always claim the data is current.
    const inner = new CountingSource(1234);
    const cache = new CachingSource(inner, new MemoryBlobStore(), {
      now: () => 9_999_999,
    });

    await cache.fetchTile(TILE);
    const cached = await cache.fetchTile(TILE);
    expect(cached.fetchedAt).toBe(1234);
  });

  it("deduplicates concurrent misses for the same tile into one downstream call", async () => {
    const inner = new CountingSource();
    const cache = new CachingSource(inner, new MemoryBlobStore());

    const [a, b, c] = await Promise.all([
      cache.fetchTile(TILE),
      cache.fetchTile(TILE),
      cache.fetchTile(TILE),
    ]);

    expect(inner.calls).toBe(1);
    expect(cache.stats.deduplicated).toBe(2);

    // ONE DOWNSTREAM CALL AND ONE FEATURE SET is the guarantee, asserted above
    // and on the next lines. This used to read `expect(a).toBe(b)`, i.e. object
    // identity — a proxy for dedup rather than the thing itself, and it stopped
    // holding when joiners started carrying their own `joinedMs`, because a
    // caller that waited 200 ms on somebody else's 60 s fetch did not spend
    // 60 s. Nothing downstream depends on the callers sharing an object; the
    // ~21 MB feature array is still shared, which is what actually matters.
    expect(b.features).toBe(a.features);
    expect(c.features).toBe(a.features);

    // AND A JOINER IS MEASURED EVEN THOUGH `CountingSource` MEASURES NOTHING,
    // which looks inconsistent and is not: the join is timed by THIS class, so
    // it is a real measurement of a real wait regardless of whether the inner
    // source instruments itself. The originator legitimately reports nothing.
    expect(a.timings).toBeUndefined();
    expect(b.timings?.servedBy).toBe("joined");
    expect(c.timings?.servedBy).toBe("joined");
  });

  it("charges a joiner for the cache probe it actually paid for", async () => {
    // A joiner runs a full `readCachedTimed` before it discovers
    // there is a request to join — a `store.get` plus a `JSON.parse` of a
    // multi-megabyte blob — and the join clock only starts AFTER that. So the
    // probe belonged to no stage at all, which is the exact gap `probeMs` was
    // introduced to close on the miss and stale paths.
    //
    // The collision this models is real and is the reason it matters: the
    // prefetch queue racing a user click is precisely when a warm probe is
    // paid twice.
    //
    // A STEPPING CLOCK SO THE PROBE IS NON-ZERO, which is what makes the
    // assertion meaningful — not, as a first version of this comment claimed,
    // to stop the test passing when broken. With a constant clock `probeMs`
    // would be 0 and the test would be RED in both worlds: `expect(0)
    // .toBeGreaterThan(0)` fails with the fix, and `undefined` fails without
    // it. The stepping clock is required to keep it green when correct.
    let tick = 0;
    const inner = new CountingSource();
    const cache = new CachingSource(inner, new MemoryBlobStore(), {
      monotonicNow: () => (tick += 5),
    });

    const [, joiner] = await Promise.all([
      cache.fetchTile(TILE),
      cache.fetchTile(TILE),
    ]);

    expect(joiner.timings?.servedBy).toBe("joined");
    expect(joiner.timings?.probeMs).toBeGreaterThan(0);
  });
});

// Why these tests matter: writing a dense cell takes hundreds of milliseconds
// and the first picture waited for it. The picture now comes first, which
// leaves a while in which the tile is in hand but not in the store: a second
// request in it must not download again, and nothing may be lost for good but
// the cache entry of a page closed too early.
describe("the tile comes first, the cache write later", () => {
  /** A cache whose writes wait for `give()`. */
  function heldWrites(store: MemoryBlobStore, inner = new CountingSource()) {
    let give: () => void = () => {};
    const given = new Promise<void>((resolve) => (give = resolve));
    const cache = new CachingSource(inner, store, { writeTurn: () => given });
    return { cache, inner, give };
  }

  it("returns a fetched tile before anything was written", async () => {
    const store = new MemoryBlobStore();
    const { cache, give } = heldWrites(store);

    const tile = await cache.fetchTile(TILE);
    await settle();
    expect(tile.features).toHaveLength(1);
    expect(store.stats.puts).toBe(0);

    give();
    await cache.writesSettled();
    expect(await cache.listCachedTiles()).toEqual([TILE]);
  });

  it("does not make the tile wait for a slow store", async () => {
    // The store's own part of the cost, with the default turn.
    class NeverEnds extends MemoryBlobStore {
      override put(): Promise<void> {
        this.stats.puts++;
        return new Promise(() => {});
      }
    }
    const store = new NeverEnds();
    const cache = new CachingSource(new CountingSource(), store);
    await expect(cache.fetchTile(TILE)).resolves.toMatchObject({ tile: TILE });
    await settle();
    expect(store.stats.puts).toBe(1);
  });

  it("serves a second request from memory until the write has ended", async () => {
    const { cache, inner, give } = heldWrites(new MemoryBlobStore());
    const first = await cache.fetchTile(TILE);
    const second = await cache.fetchTile(TILE);
    expect(inner.calls).toBe(1);
    expect(second.features).toBe(first.features);
    expect(second.timings?.servedBy).toBe("cache");
    expect(cache.stats).toMatchObject({ hits: 1, misses: 1 });

    give();
    await cache.writesSettled();
    await cache.fetchTile(TILE); // from the store now
    expect(inner.calls).toBe(1);
  });

  it("does not download again when the tile arrived during a request's store read", async () => {
    // The second request looked into the store before the first one's fetch
    // ended, and looks at the answer after it.
    let release: () => void = () => {};
    let gets = 0;
    class SlowSecondRead extends MemoryBlobStore {
      override async get(key: string) {
        const answer = await super.get(key);
        if (++gets === 2) await new Promise<void>((r) => (release = r));
        return answer;
      }
    }
    const { cache, inner } = heldWrites(new SlowSecondRead());
    const first = cache.fetchTile(TILE);
    const second = cache.fetchTile(TILE);
    await first;
    await settle();
    release();
    await second;
    expect(inner.calls).toBe(1);
  });

  it("only warns when the write fails, once however many fail", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const store = new MemoryBlobStore();
      vi.spyOn(store, "put").mockRejectedValue(new Error("disk full"));
      const cache = new CachingSource(new CountingSource(), store);
      await cache.fetchTile(TILE);
      await cache.fetchTile(TILE_B);
      await cache.writesSettled();
      expect(cache.stats).toMatchObject({ storeFailures: 2, stores: 0 });
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("evicts a tile whose write has not ended", async () => {
    const { cache, inner, give } = heldWrites(new MemoryBlobStore());
    await cache.fetchTile(TILE);
    await cache.evictTile(TILE);
    give();
    await cache.writesSettled();
    expect(await cache.listCachedTiles()).toEqual([]);
    await cache.fetchTile(TILE);
    expect(inner.calls).toBe(2);
  });
});

describe("how old a stored tile may be is the consumer's choice", () => {
  it("serves indefinitely when no maxAgeMs is given", async () => {
    const inner = new CountingSource(0);
    const cache = new CachingSource(inner, new MemoryBlobStore(), {
      now: () => 10 ** 12, // decades later
    });

    await cache.ensureTile(TILE);
    await cache.ensureTile(TILE);
    expect(inner.calls).toBe(1);
  });

  it("refetches when the caller asks for a maxAgeMs the entry exceeds", async () => {
    // The counter-case to "stale is fine": an AR overlay showing a building
    // demolished two years ago is a bug, so the consumer must be able to force
    // a refresh — per call, without the library ever expiring on its own.
    const inner = new CountingSource(0);
    const cache = new CachingSource(inner, new MemoryBlobStore(), {
      now: () => 60_000,
    });

    await cache.ensureTile(TILE);
    await cache.ensureTile(TILE, { maxAgeMs: 1000 });

    expect(inner.calls).toBe(2);
    expect(cache.stats.staleRefetches).toBe(1);
  });

  it("keeps serving a fresh-enough entry under maxAgeMs", async () => {
    const inner = new CountingSource(0);
    const cache = new CachingSource(inner, new MemoryBlobStore(), {
      now: () => 500,
    });

    await cache.ensureTile(TILE);
    await cache.ensureTile(TILE, { maxAgeMs: 10_000 });
    expect(inner.calls).toBe(1);
  });
});

describe("a rate limit must not throw away data already on the device", () => {
  /** A source that serves once and is refused a slot from then on. */
  class RefusingSource extends CountingSource {
    override fetchTile(tile: string): Promise<OsmTileResult> {
      if (this.calls > 0) {
        this.calls++;
        return Promise.reject(new RateLimitedError("no slot", 30_000));
      }
      return super.fetchTile(tile);
    }
  }

  it("serves the stale entry when the slot budget refuses the refetch", async () => {
    // Why this test matters: `RateLimitedError` documents itself as the one
    // failure where "nothing is wrong, serve whatever you already have", and
    // names this class as the place that does it. Without this, a stale-but-
    // present tile plus a refused slot resolves to a REJECTION, `loadTiles`
    // files the tile under `deferred`, and the caller renders nothing — while
    // a perfectly usable copy sits in the store. Stale-but-present is exactly
    // the case where the cache holds the better answer.
    const inner = new RefusingSource(0);
    const cache = new CachingSource(inner, new MemoryBlobStore(), {
      now: () => 60_000,
    });

    await cache.ensureTile(TILE);
    const served = await cache.ensureTile(TILE, { maxAgeMs: 1000 });

    expect(served.tile).toBe(TILE);
    expect(served.fetchedAt).toBe(0); // the old copy, not a new one
    expect(cache.stats.staleOnRateLimit).toBe(1);
  });

  it("still rejects when there is nothing cached to fall back to", async () => {
    // The mirror case, and the reason this is not a blanket swallow: with no
    // cached copy there IS no better answer, and reporting "not fetched yet"
    // is the whole point of `deferred`. Silently resolving to nothing would
    // erase the distinction between "no data here" and "not fetched yet".
    const inner = new RefusingSource(0);
    inner.calls = 1; // refuse from the very first call
    const cache = new CachingSource(inner, new MemoryBlobStore());

    await expect(cache.ensureTile(TILE)).rejects.toThrow(RateLimitedError);
  });
});

// Why these tests matter: with an age limit every stored tile gets old one
// day, and a phone in the field may have no network that day. A refresh that
// fails must cost nothing but the refresh: the old tile is still a map.
describe("a refetch that a caller asked for and that fails serves the old tile", () => {
  const LIMIT = { maxAgeMs: 1000 };

  /** A stored tile from time 0, and a source that fails from now on. */
  async function oldTileAnd(error: unknown) {
    const store = new MemoryBlobStore();
    const seed = new CachingSource(new CountingSource(0), store);
    await seed.fetchTile(TILE);
    await seed.writesSettled();
    const inner = new CountingSource(0);
    const fetchTile = vi.spyOn(inner, "fetchTile").mockRejectedValue(error);
    const cache = new CachingSource(inner, store, {
      now: () => 60_000,
    });
    return { cache, fetchTile };
  }

  it.each([
    ["no network", new TypeError("Failed to fetch")],
    ["a server error", new Error("HTTP 500")],
    ["something that is no Error", "broken"],
  ])("on %s", async (_label, error) => {
    const { cache, fetchTile } = await oldTileAnd(error);
    const served = await cache.ensureTile(TILE, LIMIT);
    expect(fetchTile).toHaveBeenCalledTimes(1);
    expect(served.fetchedAt).toBe(0);
    expect(served.features).toHaveLength(1);
    expect(served.timings?.servedBy).toBe("stale-on-error");
    expect(cache.stats.staleOnError).toBe(1);
    expect(cache.stats.staleOnRateLimit).toBe(0);
  });

  it("on a failure that two callers share", async () => {
    const { cache, fetchTile } = await oldTileAnd(new Error("HTTP 500"));
    const both = await Promise.all([
      cache.ensureTile(TILE, LIMIT),
      cache.ensureTile(TILE, LIMIT),
    ]);
    expect(fetchTile).toHaveBeenCalledTimes(1);
    expect(both.map((tile) => tile.fetchedAt)).toEqual([0, 0]);
  });

  it("keeps the old tile in the store for the next visit", async () => {
    const { cache } = await oldTileAnd(new TypeError("Failed to fetch"));
    await cache.ensureTile(TILE, LIMIT);
    await cache.writesSettled();
    expect(await cache.listCachedTiles()).toEqual([TILE]);
  });

  it("still rejects when no tile is stored", async () => {
    // "Not fetched" must stay different from "nothing is there".
    const { cache } = await oldTileAnd(new Error("HTTP 500"));
    await expect(cache.ensureTile(TILE_B, LIMIT)).rejects.toThrow("HTTP 500");
  });

  it("does not turn the caller's own abort into an answer", async () => {
    const { cache, fetchTile } = await oldTileAnd(undefined);
    fetchTile.mockImplementation(
      (_tile: string, options?: FetchTileOptions) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => {
            reject(new DOMException("stopped", "AbortError"));
          });
        }),
    );
    const caller = new AbortController();
    const asked = cache.ensureTile(TILE, {
      ...LIMIT,
      signal: caller.signal,
    });
    await settle();
    caller.abort();
    await expect(asked).rejects.toThrow();
    await settle();
    expect(cache.stats.staleOnError).toBe(0);
    // The refresh was called off, not tried: the next caller tries it.
    fetchTile.mockRejectedValue(new Error("HTTP 500"));
    await cache.ensureTile(TILE, LIMIT);
    expect(fetchTile).toHaveBeenCalledTimes(2);
  });
});

// Why these tests matter: a visitor outdoors has a weak network. A stored
// tile that is too old must still be shown at once, as it was before there was
// an age limit, and its successor must cost neither a wait, nor an error, nor
// a download per read.
describe("one age limit for the whole source: old tiles are refreshed later", () => {
  const LIMIT = 1000;
  const NOW = 60_000;

  /** A store that holds {@link TILE} and {@link TILE_B}, both from time 0. */
  async function oldTiles(): Promise<MemoryBlobStore> {
    const store = new MemoryBlobStore();
    const seed = new CachingSource(new CountingSource(0), store);
    await seed.fetchTile(TILE);
    await seed.fetchTile(TILE_B);
    await seed.writesSettled();
    return store;
  }

  /** An inner source whose requests the test answers. */
  function heldSource() {
    const inner = new CountingSource(NOW);
    const answer = inner.fetchTile.bind(inner);
    const requests: {
      tile: string;
      options: FetchTileOptions | undefined;
      succeed: () => void;
      fail: (error: unknown) => void;
    }[] = [];
    vi.spyOn(inner, "fetchTile").mockImplementation(
      (tile: string, options?: FetchTileOptions) =>
        new Promise((resolve, reject) => {
          options?.signal?.addEventListener("abort", () => {
            reject(new DOMException("stopped", "AbortError"));
          });
          requests.push({
            tile,
            options,
            succeed: () => resolve(answer(tile)),
            fail: reject,
          });
        }),
    );
    return { inner, requests };
  }

  it("returns an old tile without waiting for a network that never answers", async () => {
    const store = await oldTiles();
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { inner, requests } = heldSource();
    const cache = new CachingSource(inner, store, {
      now: () => NOW,
      maxAgeMs: LIMIT,
    });
    // No timer fires by itself here, so a wait of any length would hang.
    const served = await cache.fetchTile(TILE);
    expect(served.fetchedAt).toBe(0);
    expect(served.timings?.servedBy).toBe("cache");
    expect(cache.stats.hits).toBe(1);
    await vi.advanceTimersByTimeAsync(10);
    expect(requests).toHaveLength(1);
    // A reader that comes while the refresh runs does not join it either.
    const again = await cache.fetchTile(TILE);
    expect(again.fetchedAt).toBe(0);
    expect(cache.stats.deduplicated).toBe(0);
    await vi.advanceTimersByTimeAsync(10);
    expect(requests).toHaveLength(1);
  });

  it("leaves a tile alone that is not older than the limit", async () => {
    const inner = new CountingSource(NOW);
    const cache = new CachingSource(inner, await oldTiles(), {
      now: () => LIMIT,
      maxAgeMs: LIMIT,
    });
    await cache.fetchTile(TILE);
    await settle();
    await settle();
    expect(inner.calls).toBe(0);
  });

  it("starts the refresh after the hold, not while a build runs", async () => {
    const writes = new WriteHold();
    const release = writes.hold();
    const { inner, requests } = heldSource();
    const cache = new CachingSource(inner, await oldTiles(), {
      now: () => NOW,
      maxAgeMs: LIMIT,
      writeTurn: writes.turn,
    });
    await cache.fetchTile(TILE);
    await settle();
    await settle();
    expect(requests).toHaveLength(0);
    release();
    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
  });

  it("serves and stores the new data from the next read on", async () => {
    const store = await oldTiles();
    const { inner, requests } = heldSource();
    const cache = new CachingSource(inner, store, {
      now: () => NOW,
      maxAgeMs: LIMIT,
    });
    await cache.fetchTile(TILE);
    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    requests[0]?.succeed();
    await settle();
    expect((await cache.fetchTile(TILE)).fetchedAt).toBe(NOW);
    await cache.writesSettled();
    const stored = await new CachingSource(inner, store).fetchTile(TILE);
    expect(stored.fetchedAt).toBe(NOW);
    expect(stored.timings?.servedBy).toBe("cache");
    expect(requests).toHaveLength(1);
  });

  it.each([
    ["fails", () => Promise.reject(new TypeError("Failed to fetch"))],
    [
      "throws at once",
      () => {
        throw new Error("broken source");
      },
    ],
    ["brings old data too", undefined],
  ])("asks once an hour when the refresh %s", async (_label, answer) => {
    // Vitest fails the run on an unhandled rejection, so this test also
    // guards that a failed refresh stays silent.
    const store = await oldTiles();
    let elapsed = 0;
    const inner = new CountingSource(0);
    const fetchTile = vi.spyOn(inner, "fetchTile");
    if (answer !== undefined) fetchTile.mockImplementation(answer);
    const cache = new CachingSource(inner, store, {
      now: () => NOW,
      monotonicNow: () => elapsed,
      maxAgeMs: LIMIT,
    });
    const readOften = async () => {
      for (let i = 0; i < 5; i++) {
        expect((await cache.fetchTile(TILE)).fetchedAt).toBe(0);
        await settle();
        await settle();
      }
      await cache.writesSettled();
    };
    await readOften();
    expect(fetchTile).toHaveBeenCalledTimes(1);
    expect(cache.stats.refreshes).toBe(1);
    expect(cache.stats.refreshFailures).toBe(answer === undefined ? 0 : 1);
    elapsed += REFRESH_RETRY_MS;
    await readOften();
    expect(fetchTile).toHaveBeenCalledTimes(2);
    expect(await store.get(cache.cacheKey(TILE))).toContain('"fetchedAt":0');
  });

  it.each([
    ["back", -30 * 24 * REFRESH_RETRY_MS],
    ["forward", 30 * 24 * REFRESH_RETRY_MS],
  ])("keeps the pause of an hour when the clock jumps %s", async (_way, by) => {
    // A phone corrects its clock when it finds a network. Backwards, the
    // tile would not be asked for again for as long as the jump; forwards,
    // it would be asked for at once.
    let now = 40 * 24 * REFRESH_RETRY_MS;
    let elapsed = 0;
    const inner = new CountingSource(0);
    const cache = new CachingSource(inner, await oldTiles(), {
      now: () => now,
      monotonicNow: () => elapsed,
      maxAgeMs: LIMIT,
    });
    const read = async () => {
      await cache.fetchTile(TILE);
      await settle();
      await settle();
      await cache.writesSettled();
    };
    await read();
    expect(inner.calls).toBe(1);
    now += by;
    elapsed += REFRESH_RETRY_MS - 1;
    await read();
    expect(inner.calls).toBe(1);
    elapsed += 1;
    await read();
    expect(inner.calls).toBe(2);
  });

  /**
   * Reads a stored tile that is too old and lets its refresh end. `stored` and
   * `answer` are the OSM data times of the two copies.
   */
  async function refreshOnce(stored?: string, answer?: string) {
    const store = new MemoryBlobStore();
    let elapsed = 0;
    const inner = new CountingSource(NOW);
    const respond = inner.fetchTile.bind(inner);
    vi.spyOn(inner, "fetchTile").mockImplementation(async (tile) => ({
      ...(await respond(tile)),
      ...(answer === undefined ? {} : { osmBaseTimestamp: answer }),
    }));
    const cache = new CachingSource(inner, store, {
      now: () => Date.parse("2026-12-01T00:00:00Z"),
      monotonicNow: () => elapsed,
      maxAgeMs: LIMIT,
    });
    await store.put(
      cache.cacheKey(TILE),
      JSON.stringify({
        tile: TILE,
        features: [],
        fetchedAt: 0,
        sourceId: "stored",
        schemaVersion: OVERPASS_SCHEMA_VERSION,
        skipped: [],
        ...(stored === undefined ? {} : { osmBaseTimestamp: stored }),
      }),
    );
    const read = async () => {
      const served = await cache.fetchTile(TILE);
      await settle();
      await settle();
      await cache.writesSettled();
      return served;
    };
    expect((await read()).sourceId).toBe("stored");
    expect(inner.calls).toBe(1);
    return { cache, inner, read, wait: (ms: number) => (elapsed += ms) };
  }

  it("keeps the stored tile when the refresh brings older map data", async () => {
    // Why this test matters: servers lag behind each other, and the refresh may
    // meet a slower one than the first download did. A building that was on the
    // map would be gone again.
    const { cache, inner, read, wait } = await refreshOnce(
      "2026-10-02T00:00:00Z",
      "2026-10-01T23:59:59Z",
    );
    expect((await read()).sourceId).toBe("stored");
    expect(cache.stats.stores).toBe(0);
    expect(cache.stats.refreshFailures).toBe(0);
    // No second request before the hour is over, and the tile is not given up.
    expect(inner.calls).toBe(1);
    wait(REFRESH_RETRY_MS);
    await read();
    expect(inner.calls).toBe(2);
  });

  it.each([
    ["newer data", "2026-10-01T00:00:00Z", "2026-10-01T00:00:01Z"],
    // The server confirms the data, so its age counts from now again.
    ["the same data", "2026-10-01T00:00:00Z", "2026-10-01T00:00:00Z"],
    // Without both times nothing can be compared.
    ["an answer without a time", "2026-10-01T00:00:00Z", undefined],
    ["a stored tile without a time", undefined, "2026-10-01T00:00:00Z"],
    ["an answer with an unreadable time", "2026-10-01T00:00:00Z", "soon"],
    ["a stored tile with an unreadable time", "soon", "2026-10-01T00:00:00Z"],
    // Believed, it would keep every later answer out for good.
    ["a stored time that is still ahead", "2099-01-01", "2026-10-01T00:00:00Z"],
  ])("replaces the stored tile for %s", async (_what, stored, answer) => {
    const { read } = await refreshOnce(stored, answer);
    expect((await read()).sourceId).toBe("counting");
  });

  it("refreshes a tile dated further ahead than the limit, not one a little ahead", async () => {
    // Stored while the clock was wrong: such a tile would count as new until
    // the clock gets there, perhaps for years. A small lead is only two
    // clocks that disagree, and must not cost a download.
    const inner = new CountingSource(0);
    const ahead = async (ms: number) => {
      const cache = new CachingSource(inner, await oldTiles(), {
        now: () => -ms,
        maxAgeMs: LIMIT,
      });
      await cache.fetchTile(TILE);
      await settle();
      await settle();
      return cache.stats.refreshes;
    };
    expect(await ahead(LIMIT)).toBe(0);
    expect(await ahead(LIMIT + 1)).toBe(1);
  });

  it("drops a planned refresh when a caller's own download stores the tile", async () => {
    // Why this test matters: the refresh compares its answer with the copy it
    // was planned for. After a newer download it would compare with the wrong
    // one, and could put older map data over it.
    const writes = new WriteHold();
    const release = writes.hold();
    const inner = new CountingSource(NOW);
    const cache = new CachingSource(inner, await oldTiles(), {
      now: () => NOW,
      maxAgeMs: LIMIT,
      writeTurn: writes.turn,
    });
    await cache.fetchTile(TILE);
    await cache.ensureTile(TILE, { maxAgeMs: LIMIT });
    expect(inner.calls).toBe(1);
    // Planned later, so once it has run the first one's turn is over too.
    await cache.fetchTile(TILE_B);
    release();
    await vi.waitFor(() => {
      expect(cache.stats.refreshes).toBeGreaterThan(0);
    });
    await settle();
    await settle();
    expect(cache.stats.refreshes).toBe(1);
    expect(inner.calls).toBe(2);
  });

  it("is not a miss, and tells the inner source that nobody waits", async () => {
    const onCacheMiss = vi.fn();
    const { inner, requests } = heldSource();
    const cache = new CachingSource(inner, await oldTiles(), {
      now: () => NOW,
      maxAgeMs: LIMIT,
      onCacheMiss,
    });
    await cache.fetchTile(TILE);
    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    expect(requests[0]?.options?.speculative).toBe(true);
    expect(onCacheMiss).not.toHaveBeenCalled();
    expect(cache.stats.misses).toBe(0);
  });

  it("goes on when the caller that found the old tile aborts", async () => {
    const { inner, requests } = heldSource();
    const cache = new CachingSource(inner, await oldTiles(), {
      now: () => NOW,
      maxAgeMs: LIMIT,
    });
    const caller = new AbortController();
    await cache.fetchTile(TILE, { signal: caller.signal });
    caller.abort();
    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    expect(requests[0]?.options?.signal?.aborted).toBe(false);
  });

  it("refreshes one tile at a time", async () => {
    // The Overpass client runs two requests at once. Several refreshes would
    // take both, and a visible tile would queue behind them.
    const { inner, requests } = heldSource();
    const cache = new CachingSource(inner, await oldTiles(), {
      now: () => NOW,
      maxAgeMs: LIMIT,
    });
    await cache.fetchTile(TILE);
    await cache.fetchTile(TILE_B);
    await settle();
    await settle();
    expect(requests.map((request) => request.tile)).toEqual([TILE]);
    requests[0]?.fail(new Error("HTTP 500"));
    await vi.waitFor(() => {
      expect(requests.map((request) => request.tile)).toEqual([TILE, TILE_B]);
    });
  });

  it("gives its place to a download that somebody waits for", async () => {
    // One refresh still holds one of the two places, for minutes when every
    // operator is slow. So it stops, and its one try for this hour is spent.
    const { inner, requests } = heldSource();
    const cache = new CachingSource(inner, await oldTiles(), {
      now: () => NOW,
      maxAgeMs: LIMIT,
    });
    await cache.fetchTile(TILE);
    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    const refresh = requests[0]?.options?.signal;
    const missing = (lat: number) => latLngToCell(lat, 13.405, FETCH_RES);

    // A background warm has nobody waiting, so it does not stop it.
    void cache.fetchTile(missing(10), { speculative: true });
    await settle();
    expect(refresh?.aborted).toBe(false);

    // Nor does a caller that has left before its download starts.
    await expect(
      cache.fetchTile(missing(30), { signal: AbortSignal.abort() }),
    ).rejects.toThrow();
    expect(refresh?.aborted).toBe(false);

    const visible = cache.fetchTile(missing(20));
    await settle();
    expect(refresh?.aborted).toBe(true);
    requests.at(-1)?.succeed();
    expect((await visible).fetchedAt).toBe(NOW);

    expect((await cache.fetchTile(TILE)).fetchedAt).toBe(0);
    await settle();
    await settle();
    expect(requests.filter((request) => request.tile === TILE)).toHaveLength(1);
    expect(cache.stats.refreshFailures).toBe(0);
  });

  it("does not start while somebody waits for a download, however long the build", async () => {
    // A hold gives a write its turn after half a minute even when the build
    // goes on. A refresh started then could take a place in the Overpass
    // client before a visible tile that is still at the tile host.
    const store = await oldTiles();
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const writes = new WriteHold();
    const release = writes.hold();
    const { inner, requests } = heldSource();
    const cache = new CachingSource(inner, store, {
      now: () => NOW,
      maxAgeMs: LIMIT,
      writeTurn: writes.turn,
    });
    const missing = latLngToCell(10, 13.405, FETCH_RES);
    await cache.fetchTile(TILE);
    const visible = cache.fetchTile(missing);
    await vi.advanceTimersByTimeAsync(10 * WRITE_HOLD_MAX_MS);
    expect(requests.map((request) => request.tile)).toEqual([missing]);

    // The build goes on after its last download, and the refresh waits again.
    requests[0]?.succeed();
    await visible;
    await vi.advanceTimersByTimeAsync(10);
    expect(requests).toHaveLength(1);
    release();
    await vi.advanceTimersByTimeAsync(10);
    expect(requests.map((request) => request.tile)).toEqual([missing, TILE]);
  });

  it("stops for a caller that joins a background download", async () => {
    // That download may be queued behind the refresh, and now somebody waits.
    const { inner, requests } = heldSource();
    const cache = new CachingSource(inner, await oldTiles(), {
      now: () => NOW,
      maxAgeMs: LIMIT,
    });
    await cache.fetchTile(TILE);
    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    const missing = latLngToCell(10, 13.405, FETCH_RES);
    void cache.fetchTile(missing, { speculative: true });
    await settle();
    void cache.fetchTile(missing);
    await settle();
    expect(cache.stats.deduplicated).toBe(1);
    expect(requests[0]?.options?.signal?.aborted).toBe(true);
  });

  it("does not bring back a tile that was evicted", async () => {
    const store = await oldTiles();
    const { inner, requests } = heldSource();
    const cache = new CachingSource(inner, store, {
      now: () => NOW,
      maxAgeMs: LIMIT,
    });
    // One refresh runs, the other one waits.
    await cache.fetchTile(TILE);
    await cache.fetchTile(TILE_B);
    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    await cache.evictTile(TILE_B);
    await cache.evictTile(TILE);
    expect(requests[0]?.options?.signal?.aborted).toBe(true);
    await settle();
    await settle();
    expect(requests).toHaveLength(1);
    expect(await store.keys()).toEqual([]);
  });

  it("lets a caller with its own limit join the refresh, and serves it the old tile when that fails", async () => {
    const { inner, requests } = heldSource();
    const cache = new CachingSource(inner, await oldTiles(), {
      now: () => NOW,
      maxAgeMs: LIMIT,
    });
    await cache.fetchTile(TILE);
    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    const strict = cache.ensureTile(TILE, { maxAgeMs: LIMIT });
    await settle();
    expect(requests).toHaveLength(1);
    expect(requests[0]?.options?.signal?.aborted).toBe(false);
    requests[0]?.fail(new Error("HTTP 500"));
    const served = await strict;
    expect(served.fetchedAt).toBe(0);
    expect(served.timings?.servedBy).toBe("stale-on-error");
  });

  it("gives way to the limit of a single call", async () => {
    const inner = new CountingSource(0);
    const cache = new CachingSource(inner, new MemoryBlobStore(), {
      now: () => NOW,
      maxAgeMs: 10 ** 9,
    });
    await cache.ensureTile(TILE);
    await cache.ensureTile(TILE, { maxAgeMs: LIMIT });
    await cache.ensureTile(TILE, { maxAgeMs: LIMIT });
    expect(inner.calls).toBe(3);
  });
});

// Why these tests matter: servers lag behind each other. Whoever asks for a
// tile again, a call with its own limit or the refresh in the background, may
// meet a server with older map data than the store holds. A building that was
// on the map would be gone again, for this caller and for every later read.
// The background refresh alone is tested in the block above.
describe("a call with its own age limit never goes back to older map data", () => {
  const LIMIT = { maxAgeMs: 1000 };
  const NOW = Date.parse("2026-12-01T00:00:00Z");
  const OLDER = "2026-10-01T00:00:00Z";
  const NEWER = "2026-10-01T00:00:01Z";

  /** A tile as `sourceId` would answer it; `osmBase` is its map data time. */
  const tileOf = (
    sourceId: string,
    fetchedAt: number,
    osmBase: string | undefined,
  ): OsmTileResult => ({
    tile: TILE,
    features: [],
    fetchedAt,
    sourceId,
    schemaVersion: OVERPASS_SCHEMA_VERSION,
    skipped: [],
    ...(osmBase === undefined ? {} : { osmBaseTimestamp: osmBase }),
  });

  /**
   * A source over a store that holds `stored`, and a server that gives
   * `answer`, when the test says so if `held`.
   */
  async function setup(
    stored: OsmTileResult | undefined,
    answer: string | undefined,
    options: CachingSourceOptions = {},
  ) {
    const store = new MemoryBlobStore();
    const inner = new CountingSource(NOW);
    const gate: { wait: Promise<void> } = { wait: Promise.resolve() };
    const fetchTile = vi
      .spyOn(inner, "fetchTile")
      .mockImplementation(async () => {
        await gate.wait;
        return {
          ...tileOf("server", NOW, answer),
          timings: {
            servedBy: "network",
            slotWaitMs: 0,
            transportMs: 7,
            decodeMs: 0,
            parseMs: 0,
            attempts: 1,
          },
        };
      });
    const cache = new CachingSource(inner, store, {
      now: () => NOW,
      ...options,
    });
    if (stored !== undefined)
      await store.put(cache.cacheKey(TILE), JSON.stringify(stored));
    /** Which copy the store holds once everything has been written. */
    const kept = async () => {
      await cache.writesSettled();
      const raw = await store.get(cache.cacheKey(TILE));
      return raw === undefined
        ? undefined
        : (JSON.parse(raw) as OsmTileResult).sourceId;
    };
    return { cache, fetchTile, gate, kept };
  }

  it.each([
    ["nothing stored", undefined, OLDER, 1, "server"],
    [
      "a stored copy that is young enough",
      tileOf("stored", NOW, OLDER),
      NEWER,
      0,
      "stored",
    ],
    ["newer data", tileOf("stored", 0, OLDER), NEWER, 1, "server"],
    // The server confirms the data, so its age counts from now again.
    ["the same data", tileOf("stored", 0, OLDER), OLDER, 1, "server"],
    ["older data", tileOf("stored", 0, NEWER), OLDER, 1, "stored"],
    // Without both times nothing can be compared.
    [
      "an answer without a time",
      tileOf("stored", 0, NEWER),
      undefined,
      1,
      "server",
    ],
    [
      "a stored copy without a time",
      tileOf("stored", 0, undefined),
      OLDER,
      1,
      "server",
    ],
    // Believed, it would keep every later answer out for good.
    [
      "a stored time that is still ahead",
      tileOf("stored", 0, "2099-01-01T00:00:00Z"),
      OLDER,
      1,
      "server",
    ],
  ])(
    "serves and keeps the right copy for %s",
    async (_what, stored, answer, requests, wanted) => {
      const { cache, fetchTile, kept } = await setup(stored, answer);
      const served = await cache.ensureTile(TILE, LIMIT);
      expect(fetchTile).toHaveBeenCalledTimes(requests);
      expect(served.sourceId).toBe(wanted);
      // The caller, the next read and the store agree.
      expect((await cache.fetchTile(TILE)).sourceId).toBe(wanted);
      expect(await kept()).toBe(wanted);
    },
  );

  it("still says what the caller's wait was spent on", async () => {
    // The caller waited for a download, whichever copy it gets. Reported as a
    // cache hit, that wait would belong to nothing.
    const { cache } = await setup(tileOf("stored", 0, NEWER), OLDER);
    const { timings } = await cache.ensureTile(TILE, LIMIT);
    expect(timings?.servedBy).toBe("network");
    expect(timings?.transportMs).toBe(7);
    expect(timings?.probeMs).toBeGreaterThanOrEqual(0);
  });

  it("serves the newer copy to every caller of a shared download, a refresh too", async () => {
    const { cache, fetchTile, gate, kept } = await setup(
      tileOf("stored", 0, NEWER),
      OLDER,
      LIMIT,
    );
    let answer = (): void => undefined;
    gate.wait = new Promise((resolve) => (answer = resolve));
    await cache.fetchTile(TILE);
    await vi.waitFor(() => {
      expect(cache.stats.refreshes).toBe(1);
    });
    const callers = [
      cache.ensureTile(TILE, LIMIT),
      cache.ensureTile(TILE, LIMIT),
    ];
    await settle();
    answer();
    const served = await Promise.all(callers);
    expect(served.map(({ sourceId }) => sourceId)).toEqual([
      "stored",
      "stored",
    ]);
    expect(served.map(({ timings }) => timings?.servedBy)).toEqual([
      "joined",
      "joined",
    ]);
    expect(fetchTile).toHaveBeenCalledTimes(1);
    expect(await kept()).toBe("stored");
  });

  it("spends the hour's try of a refresh that still waits", async () => {
    // The server has just said what it has. Asked again right away, it would
    // say the same, at the price of a second download.
    const writes = new WriteHold();
    const release = writes.hold();
    const { cache, fetchTile } = await setup(
      tileOf("stored", 0, NEWER),
      OLDER,
      { ...LIMIT, writeTurn: writes.turn },
    );
    await cache.fetchTile(TILE);
    await cache.ensureTile(TILE, LIMIT);
    release();
    for (let i = 0; i < 5; i++) await settle();
    expect(cache.stats.refreshes).toBe(0);
    expect(fetchTile).toHaveBeenCalledTimes(1);
  });
});

// Why these tests matter: the store also holds what other parts of the app
// put there. What may be deleted is decided in `stored-cells.ts` and tested
// there; here, that the source adds its own knowledge to it.
describe("trimStoredCells", () => {
  /** A memory store that also tells sizes: each entry `bytes` big. */
  class SizedStore extends MemoryBlobStore {
    listed = 0;
    async listEntries(prefix: string) {
      this.listed++;
      const keys = await this.keys();
      return keys
        .filter((key) => key.startsWith(prefix))
        .map((key, index) => ({ key, bytes: 10, modifiedAt: index }));
    }
  }
  const keyOf = (tile: string) => `osm/v${OVERPASS_SCHEMA_VERSION}/${tile}`;

  it("deletes the oldest cells above the limit", async () => {
    const store = new SizedStore();
    await store.put(keyOf(TILE), "oldest");
    await store.put(keyOf(TILE_B), "newer");
    const cache = new CachingSource(new CountingSource(), store, {
      maxStoredBytes: 10,
    });
    expect(await cache.trimStoredCells()).toEqual({
      removed: [keyOf(TILE)],
      freedBytes: 10,
    });
    expect(await store.keys()).toEqual([keyOf(TILE_B)]);
  });

  it("spares every tile it was asked for: the app may show it", async () => {
    // Served from the store, so nothing is written again: only the request
    // itself tells that the tile is on screen.
    const store = new SizedStore();
    const seed = new CachingSource(new CountingSource(), store);
    await seed.fetchTile(TILE);
    await seed.fetchTile(TILE_B);
    await seed.writesSettled();
    const cache = new CachingSource(new CountingSource(), store, {
      maxStoredBytes: 10,
    });
    await cache.fetchTile(TILE);
    expect(cache.stats.hits).toBe(1);
    expect((await cache.trimStoredCells()).removed).toEqual([keyOf(TILE_B)]);
  });

  it("does nothing without a limit", async () => {
    const store = new SizedStore();
    await store.put(keyOf(TILE), "x");
    const cache = new CachingSource(new CountingSource(), store);
    expect(await cache.trimStoredCells()).toEqual({
      removed: [],
      freedBytes: 0,
    });
    expect(store.listed).toBe(0);
  });

  it("runs once per source, so an app may ask after every build", async () => {
    const store = new SizedStore();
    const cache = new CachingSource(new CountingSource(), store, {
      maxStoredBytes: 10,
    });
    await cache.trimStoredCells();
    await cache.trimStoredCells();
    expect(store.listed).toBe(1);
  });

  it("starts after the waiting writes and counts them", async () => {
    // A trim before them would miss the very tiles this visit added.
    const store = new SizedStore();
    await store.put(keyOf(TILE), "oldest");
    const writes = new WriteHold();
    const release = writes.hold();
    const cache = new CachingSource(new CountingSource(), store, {
      maxStoredBytes: 10,
      writeTurn: writes.turn,
    });
    await cache.fetchTile(TILE_B);
    const trimmed = cache.trimStoredCells();
    await settle();
    expect(store.listed).toBe(0);
    release();
    expect((await trimmed).removed).toEqual([keyOf(TILE)]);
    expect(await store.keys()).toEqual([keyOf(TILE_B)]);
  });

  it("spares a tile that is being fetched", async () => {
    const store = new SizedStore();
    await store.put(keyOf(TILE), "corrupt, so it is fetched");
    const inner = new CountingSource();
    vi.spyOn(inner, "fetchTile").mockReturnValue(new Promise(() => undefined));
    const cache = new CachingSource(inner, store, { maxStoredBytes: 0 });
    void cache.fetchTile(TILE);
    await settle();
    expect((await cache.trimStoredCells()).removed).toEqual([]);
  });

  it("spares an old tile while its refresh runs", async () => {
    const store = new SizedStore();
    const seed = new CachingSource(new CountingSource(0), store);
    await seed.fetchTile(TILE);
    await seed.fetchTile(TILE_B);
    await seed.writesSettled();
    const inner = new CountingSource();
    const fetchTile = vi
      .spyOn(inner, "fetchTile")
      .mockReturnValue(new Promise(() => undefined));
    const cache = new CachingSource(inner, store, {
      now: () => 60_000,
      maxAgeMs: 1000,
      maxStoredBytes: 0,
    });
    await cache.fetchTile(TILE);
    await vi.waitFor(() => {
      expect(fetchTile).toHaveBeenCalledTimes(1);
    });
    expect((await cache.trimStoredCells()).removed).toEqual([keyOf(TILE_B)]);
    expect(await store.keys()).toEqual([keyOf(TILE)]);
  });
});

// Why these tests matter: a clean-up knows only the tiles of its own tab. What
// it takes from another one must cost that tab a download, never the picture.
describe("two tabs over one store", () => {
  /** Tells sizes and write order; `onList` runs once a listing is made. */
  class SharedStore extends MemoryBlobStore {
    onList = (): Promise<void> => Promise.resolve();
    async listEntries() {
      const keys = await this.keys();
      await this.onList();
      return keys.map((key, i) => ({ key, bytes: 10, modifiedAt: i }));
    }
  }

  it("a tile that the other tab shows is deleted, and costs that tab one download when read again", async () => {
    const store = new SharedStore();
    const network = new CountingSource();
    const showing = new CachingSource(network, store);
    const shown = await showing.fetchTile(TILE);
    await showing.writesSettled();
    const cleaning = new CachingSource(network, store, { maxStoredBytes: 0 });
    expect((await cleaning.trimStoredCells()).removed).toEqual([
      showing.cacheKey(TILE),
    ]);
    // What the tab has read is its own.
    expect(shown.features).toHaveLength(1);
    expect(network.calls).toBe(1);

    const again = await showing.fetchTile(TILE);
    expect(again.features).toHaveLength(1);
    await showing.writesSettled();
    await showing.fetchTile(TILE);
    expect(network.calls).toBe(2);
    expect(await store.keys()).toEqual([showing.cacheKey(TILE)]);
  });

  it("a tile that the other tab stores again during the clean-up can be deleted, and costs one download too", async () => {
    // The list is older than that write, so the tile still looks like the
    // oldest one.
    const store = new SharedStore();
    const network = new CountingSource();
    const storing = new CachingSource(network, store);
    await storing.fetchTile(TILE);
    await storing.writesSettled();
    store.onList = async () => {
      await storing.ensureTile(TILE, { maxAgeMs: 0 });
      await storing.writesSettled();
    };
    const cleaning = new CachingSource(network, store, { maxStoredBytes: 0 });
    await cleaning.trimStoredCells();
    expect(await store.keys()).toEqual([]);
    expect(network.calls).toBe(2);
    expect((await storing.fetchTile(TILE)).features).toHaveLength(1);
    expect(network.calls).toBe(3);
  });

  // Why these tests matter: a tab knows only the copy it read, and a download
  // takes a while. What another tab stored meanwhile is newer than both, and
  // written over it would be gone for every tab, until the next refresh.
  describe("a tab that ends its download after the other one stored", () => {
    const MONTHS = ["2026-08", "2026-09", "2026-10"].map(
      (month) => `${month}-01T00:00:00Z`,
    );
    const LIMIT = { maxAgeMs: 1000 };

    /** A tab whose server answers with map data of the time `osmBase`. */
    function tab(store: OsmBlobStore, osmBase: string | undefined) {
      const network = new CountingSource(0);
      const respond = network.fetchTile.bind(network);
      let answer = (): void => undefined;
      const answered = new Promise<void>((resolve) => (answer = resolve));
      vi.spyOn(network, "fetchTile").mockImplementation(async (tile) => {
        const result = await respond(tile);
        await answered;
        return {
          ...result,
          ...(osmBase === undefined ? {} : { osmBaseTimestamp: osmBase }),
        };
      });
      const cache = new CachingSource(network, store, {
        now: () => Date.parse("2026-12-01T00:00:00Z"),
      });
      return { cache, answer, network };
    }

    /** The other tab stores its copy, downloaded and written in one go. */
    async function store(shared: OsmBlobStore, osmBase: string | undefined) {
      const other = tab(shared, osmBase);
      other.answer();
      await other.cache.ensureTile(TILE, LIMIT);
      await other.cache.writesSettled();
    }

    const storedTime = async (shared: OsmBlobStore, key: string) =>
      (JSON.parse((await shared.get(key)) ?? "{}") as Partial<OsmTileResult>)
        .osmBaseTimestamp;

    it.each([
      ["had read an old copy", MONTHS[0]],
      ["had found nothing", undefined],
    ])("keeps the newer copy when it %s", async (_what, first) => {
      const shared = new MemoryBlobStore();
      if (first !== undefined) await store(shared, first);
      const { cache, answer, network } = tab(shared, MONTHS[1]);
      const asked = cache.ensureTile(TILE, LIMIT);
      await vi.waitFor(() => {
        expect(network.calls).toBe(1);
      });
      await store(shared, MONTHS[2]);
      answer();
      // Newer than what this tab held, and nobody waits for a second look.
      expect((await asked).osmBaseTimestamp).toBe(MONTHS[1]);
      await cache.writesSettled();
      expect(await storedTime(shared, cache.cacheKey(TILE))).toBe(MONTHS[2]);
      expect(cache.stats.stores).toBe(0);
      expect(cache.stats.storeFailures).toBe(0);
      // Its own next read has the newer copy too.
      expect((await cache.fetchTile(TILE)).osmBaseTimestamp).toBe(MONTHS[2]);
      expect(network.calls).toBe(1);
    });

    it.each([
      ["older data", MONTHS[0]],
      ["data without a time", undefined],
    ])("replaces what the other tab stored for %s", async (_what, theirs) => {
      const shared = new MemoryBlobStore();
      const { cache, answer, network } = tab(shared, MONTHS[1]);
      const asked = cache.ensureTile(TILE, LIMIT);
      await vi.waitFor(() => {
        expect(network.calls).toBe(1);
      });
      await store(shared, theirs);
      answer();
      await asked;
      await cache.writesSettled();
      expect(await storedTime(shared, cache.cacheKey(TILE))).toBe(MONTHS[1]);
      expect(cache.stats.stores).toBe(1);
    });
  });

  it("without a network the deleted tile is missing until there is one again", async () => {
    // The one case that is more than a download: a read that the store would
    // have answered fails. The error stays visible, and the next read retries.
    const store = new SharedStore();
    const network = new CountingSource();
    const showing = new CachingSource(network, store);
    await showing.fetchTile(TILE);
    await showing.writesSettled();
    await new CachingSource(network, store, {
      maxStoredBytes: 0,
    }).trimStoredCells();
    vi.spyOn(network, "fetchTile").mockRejectedValueOnce(
      new TypeError("Failed to fetch"),
    );
    await expect(showing.fetchTile(TILE)).rejects.toThrow("Failed to fetch");
    expect((await showing.fetchTile(TILE)).features).toHaveLength(1);
  });
});

// Why these tests matter: right before a write the store is read once more, to
// see whether it holds newer map data. Decoding a dense cell for that one time
// blocks the thread for longer than several frames, on every refresh. The short
// way must not change which copy stays.
describe("the look at the stored copy before a write", () => {
  const NOW = Date.parse("2026-12-01T00:00:00Z");
  const OLDER = "2026-08-01T00:00:00Z";
  const ANSWER = "2026-09-01T00:00:00Z";
  const NEWER = "2026-10-01T00:00:00Z";
  const KEY = `osm/v${OVERPASS_SCHEMA_VERSION}/${TILE}`;

  /** A stored tile, letter by letter as every earlier version wrote it. */
  const storedText = (osmBase: string | undefined, tags = "{}") =>
    `{"tile":"${TILE}","features":[{"type":"node","id":7,` +
    `"position":{"lat":1,"lng":2},"tags":${tags}}],"fetchedAt":0,` +
    `"sourceId":"stored","schemaVersion":${OVERPASS_SCHEMA_VERSION},` +
    `"skipped":[]` +
    (osmBase === undefined ? "}" : `,"osmBaseTimestamp":"${osmBase}"}`);

  /** A source whose server answers with map data of the time {@link ANSWER}. */
  function setup(options: CachingSourceOptions = {}) {
    const store = new MemoryBlobStore();
    const inner = new CountingSource(NOW);
    const respond = inner.fetchTile.bind(inner);
    let duringDownload = (): Promise<void> => Promise.resolve();
    vi.spyOn(inner, "fetchTile").mockImplementation(async (tile) => {
      await duringDownload();
      // The time first: where a source puts it must not matter.
      return { osmBaseTimestamp: ANSWER, ...(await respond(tile)) };
    });
    const cache = new CachingSource(inner, store, {
      now: () => NOW,
      ...options,
    });
    return {
      store,
      cache,
      /** Another tab stores `text` while this one downloads. */
      storeMeanwhile: (text: string) => {
        duringDownload = () => store.put(KEY, text);
      },
    };
  }

  /** Counts how often a whole stored tile is decoded. */
  function countDecodes(): () => number {
    const parse = vi.spyOn(JSON, "parse");
    onTestFinished(() => {
      parse.mockRestore();
    });
    return () => parse.mock.calls.length;
  }

  it("does not decode the stored tile a second time for a caller's refetch", async () => {
    const { store, cache } = setup();
    await store.put(KEY, storedText(OLDER));
    const decodes = countDecodes();
    await cache.ensureTile(TILE, { maxAgeMs: 1000 });
    await cache.writesSettled();
    expect(cache.stats.stores).toBe(1);
    // The one that every read makes.
    expect(decodes()).toBe(1);
  });

  it("does not decode it for a background refresh, nor what that one wrote", async () => {
    const { store, cache } = setup({ maxAgeMs: 1000 });
    await store.put(KEY, storedText(OLDER));
    const decodes = countDecodes();
    await cache.fetchTile(TILE);
    await vi.waitFor(() => {
      expect(cache.stats.stores).toBe(1);
    });
    expect(decodes()).toBe(1);
    // Now the stored text is this version's own.
    await cache.ensureTile(TILE, { maxAgeMs: -1 });
    await cache.writesSettled();
    expect(cache.stats.stores).toBe(2);
    expect(decodes()).toBe(2);
  });

  // Without a readable time in the answer no stored copy can count as newer, so
  // many MB would be read, and perhaps decoded, for a result that is known.
  it.each([
    ["no time", {}],
    ["an unreadable time", { osmBaseTimestamp: "soon" }],
  ])("does not read the store for an answer with %s", async (_what, time) => {
    const store = new MemoryBlobStore();
    await store.put(KEY, storedText(NEWER));
    const inner = new CountingSource(NOW);
    const respond = inner.fetchTile.bind(inner);
    vi.spyOn(inner, "fetchTile").mockImplementation(async (tile) => ({
      ...(await respond(tile)),
      ...time,
    }));
    const cache = new CachingSource(inner, store, { now: () => NOW });
    const reads = vi.spyOn(store, "get");
    await cache.ensureTile(TILE, { maxAgeMs: 1000 });
    await cache.writesSettled();
    expect(cache.stats.stores).toBe(1);
    // The one that looks for the tile.
    expect(reads).toHaveBeenCalledTimes(1);
  });

  // A map object may carry any tag, this word too, and then the text holds the
  // same letters twice. Only the tile's own time counts.
  const TAGGED = (time: string) => `{"name":"x","osmBaseTimestamp":"${time}"}`;
  it.each([
    ["an older tile", storedText(OLDER, TAGGED(NEWER)), "counting"],
    ["a tile without a time", storedText(undefined, TAGGED(NEWER)), "counting"],
    ["a newer tile", storedText(NEWER, TAGGED(OLDER)), "stored"],
    // Cut off right behind the tag, the text ends as a whole tile does. A
    // broken copy that was believed would keep every later answer out.
    [
      "a cut-off tile",
      storedText(NEWER, TAGGED(NEWER)).split("}],")[0] ?? "",
      "counting",
    ],
    // The end of the text alone does not make it a tile.
    [
      "something that is no tile",
      `{"hello":1,"osmBaseTimestamp":"${NEWER}"}`,
      "counting",
    ],
    // Nothing promises that the time is written last.
    [
      "a newer tile with its time in front",
      storedText(undefined).replace("{", `{"osmBaseTimestamp":"${NEWER}",`),
      "stored",
    ],
  ])("keeps the right copy over %s", async (_what, text, wanted) => {
    const { store, cache, storeMeanwhile } = setup();
    storeMeanwhile(text);
    await cache.ensureTile(TILE);
    await cache.writesSettled();
    const kept = JSON.parse((await store.get(KEY)) ?? "") as OsmTileResult;
    expect(kept.sourceId).toBe(wanted);
    expect(cache.stats.storeFailures).toBe(0);
  });
});

describe("a broken cache entry must never poison a tile", () => {
  it.each([
    ["truncated JSON", '{"tile":"abc",'],
    ["valid JSON of the wrong shape", '{"hello":"world"}'],
    ["a JSON array", "[]"],
    ["null", "null"],
    ["empty string", ""],
  ])("treats %s as a miss and refetches", async (_label, stored) => {
    const store = new MemoryBlobStore();
    await store.put(`osm/v${OVERPASS_SCHEMA_VERSION}/${TILE}`, stored);
    const inner = new CountingSource();

    const result = await new CachingSource(inner, store).fetchTile(TILE);

    expect(inner.calls).toBe(1);
    expect(result.tile).toBe(TILE);
  });

  it("treats a throwing store as a miss rather than propagating", async () => {
    // Quota-exceeded and permission-revoked both throw on read. One refetch is
    // cheap; a thrown error here would break the whole working set.
    const store = new MemoryBlobStore();
    vi.spyOn(store, "get").mockRejectedValue(new Error("QuotaExceededError"));
    const inner = new CountingSource();

    await expect(
      new CachingSource(inner, store).fetchTile(TILE),
    ).resolves.toMatchObject({ tile: TILE });
    expect(inner.calls).toBe(1);
  });
});

describe("eviction is the host application’s job", () => {
  it("lists cached tiles as bare cell ids", async () => {
    const cache = new CachingSource(
      new CountingSource(),
      new MemoryBlobStore(),
    );
    await cache.fetchTile(TILE);
    await cache.fetchTile(TILE_B);
    await cache.writesSettled();

    expect((await cache.listCachedTiles()).sort()).toEqual(
      [TILE, TILE_B].sort(),
    );
  });

  it("does not list entries belonging to another schema version", async () => {
    // Relative to the current version, not a literal: this test previously
    // seeded "osm/v2/other" as "some other version" and silently became a
    // no-op the day OVERPASS_SCHEMA_VERSION was bumped to 2 — at which point it
    // was asserting that the CURRENT version's entries are hidden, which is the
    // opposite of the intent.
    const store = new MemoryBlobStore();
    await store.put(`osm/v${OVERPASS_SCHEMA_VERSION + 1}/other`, "{}");
    await store.put(`osm/v${OVERPASS_SCHEMA_VERSION - 1}/older`, "{}");
    const cache = new CachingSource(new CountingSource(), store);
    await cache.fetchTile(TILE);
    await cache.writesSettled();

    expect(await cache.listCachedTiles()).toEqual([TILE]);
  });

  it("evicts only the named tile, and the next request refetches it", async () => {
    const inner = new CountingSource();
    const cache = new CachingSource(inner, new MemoryBlobStore());
    await cache.fetchTile(TILE);
    await cache.fetchTile(TILE_B);
    await cache.writesSettled();

    await cache.evictTile(TILE);

    expect(await cache.listCachedTiles()).toEqual([TILE_B]);
    await cache.fetchTile(TILE);
    expect(inner.calls).toBe(3);
  });

  it("never evicts on its own, however many tiles accumulate", async () => {
    const store = new MemoryBlobStore();
    const cache = new CachingSource(new CountingSource(), store);
    for (let i = 0; i < 50; i++) {
      await cache.fetchTile(latLngToCell(50 + i * 0.05, 6.9, FETCH_RES));
    }
    await cache.writesSettled();
    expect(store.size).toBe(50);
  });
});

describe("decorator transparency", () => {
  it("passes the inner source’s attribution through unchanged", () => {
    const inner = new CountingSource();
    const cache = new CachingSource(inner, new MemoryBlobStore());
    expect(cache.attribution).toBe(inner.attribution);
  });

  it("marks its own sourceId as wrapping the inner one", () => {
    const cache = new CachingSource(
      new CountingSource(),
      new MemoryBlobStore(),
    );
    expect(cache.sourceId).toBe("cached(counting)");
  });

  it("forwards cancellation to the inner source", async () => {
    // The inner source gets an internal signal, not the caller's — otherwise
    // one de-duplicated caller's abort would cancel every other caller's tile
    // (see `in-flight-requests.ts`). What must still hold is that an abort
    // reaches the inner source at all.
    let seen: AbortSignal | undefined;
    const inner = new CountingSource();
    vi.spyOn(inner, "fetchTile").mockImplementation(
      (_tile: string, options?: FetchTileOptions) => {
        seen = options?.signal;
        return new Promise<OsmTileResult>(() => {
          /* never settles */
        });
      },
    );
    const cache = new CachingSource(inner, new MemoryBlobStore());
    const controller = new AbortController();

    const pending = cache.fetchTile(TILE, { signal: controller.signal });
    pending.catch(() => undefined);
    // A macrotask, not a microtask: `ensureTile` awaits the store read before
    // it ever reaches the inner source.
    await settle();

    expect(seen).toBeDefined();
    expect(seen?.aborted).toBe(false);
    controller.abort();
    expect(seen?.aborted).toBe(true);
    await expect(pending).rejects.toThrow();
  });

  it("does not let one caller's abort cancel another's tile", async () => {
    // The scenario from the review: a prefetch and the movement trigger ask for
    // the same tile, the user cancels the prefetch, and the movement trigger's
    // whole working-set load fails with an AbortError for a signal it never
    // owned — with no `deferred`/`failed` entry to explain it, because
    // `loadTiles` rethrows aborts.
    const inner = new CountingSource();
    let resolveFetch!: (result: OsmTileResult) => void;
    vi.spyOn(inner, "fetchTile").mockImplementation(
      (tile: string) =>
        new Promise<OsmTileResult>((resolve) => {
          resolveFetch = () => {
            resolve({
              tile,
              features: [],
              fetchedAt: 1000,
              sourceId: inner.sourceId,
              schemaVersion: OVERPASS_SCHEMA_VERSION,
              skipped: [],
            });
          };
        }),
    );
    const cache = new CachingSource(inner, new MemoryBlobStore());
    const prefetch = new AbortController();
    const movement = new AbortController();

    const prefetched = cache.fetchTile(TILE, { signal: prefetch.signal });
    prefetched.catch(() => undefined);
    const moved = cache.fetchTile(TILE, { signal: movement.signal });
    // Both must have JOINED before the abort, otherwise the test would pass
    // trivially by never having shared a request in the first place.
    await settle();
    expect(inner.fetchTile).toHaveBeenCalledTimes(1);

    prefetch.abort();
    await expect(prefetched).rejects.toThrow();

    resolveFetch({} as OsmTileResult);
    await expect(moved).resolves.toMatchObject({ tile: TILE });
  });
});

// Why these tests matter: a page that shows "downloading" must learn when a
// caller actually went past the cache, and only then. A cache hit is local
// work (read and parse a blob) and must never be reported as a download; a
// background warm must be told apart from a fetch someone is waiting on.
describe("onCacheMiss - who went past the cache, and why", () => {
  it("is not called for a cache hit", async () => {
    const onCacheMiss = vi.fn();
    const cache = new CachingSource(
      new CountingSource(),
      new MemoryBlobStore(),
      { onCacheMiss },
    );
    await cache.fetchTile(TILE);
    onCacheMiss.mockClear();
    await cache.fetchTile(TILE);
    expect(onCacheMiss).not.toHaveBeenCalled();
  });

  it("is called once per miss, before the inner source answers", async () => {
    const order: string[] = [];
    const inner = new CountingSource();
    const fetchTile = inner.fetchTile.bind(inner);
    inner.fetchTile = (tile: string) => {
      order.push("inner");
      return fetchTile(tile);
    };
    const cache = new CachingSource(inner, new MemoryBlobStore(), {
      onCacheMiss: (tile, info) => {
        order.push(`miss:${tile}:${String(info.speculative)}`);
      },
    });
    await cache.fetchTile(TILE);
    expect(order).toEqual([`miss:${TILE}:false`, "inner"]);
  });

  it("carries the caller's speculative flag", async () => {
    const onCacheMiss = vi.fn();
    const cache = new CachingSource(
      new CountingSource(),
      new MemoryBlobStore(),
      { onCacheMiss },
    );
    await cache.fetchTile(TILE, { speculative: true });
    expect(onCacheMiss).toHaveBeenCalledWith(TILE, { speculative: true });
  });

  it("reports a foreground caller that JOINS a speculative fetch as its own miss", async () => {
    // The user's click can land on a tile the background warm is already
    // downloading: that click is waiting on a download, so it is reported with
    // its own (foreground) flag rather than hidden behind the warm's.
    const calls: [string, boolean][] = [];
    const cache = new CachingSource(
      new CountingSource(),
      new MemoryBlobStore(),
      {
        onCacheMiss: (tile, info) => {
          calls.push([tile, info.speculative]);
        },
      },
    );
    await Promise.all([
      cache.fetchTile(TILE, { speculative: true }),
      cache.fetchTile(TILE),
    ]);
    expect(calls).toEqual([
      [TILE, true],
      [TILE, false],
    ]);
    expect(cache.stats.deduplicated).toBe(1);
  });

  it("reports a stale refetch as a miss", async () => {
    let now = 1000;
    const onCacheMiss = vi.fn();
    const cache = new CachingSource(
      new CountingSource(1000),
      new MemoryBlobStore(),
      { now: () => now, onCacheMiss },
    );
    await cache.ensureTile(TILE);
    onCacheMiss.mockClear();
    now = 10_000;
    await cache.ensureTile(TILE, { maxAgeMs: 100 });
    expect(onCacheMiss).toHaveBeenCalledTimes(1);
  });

  it("is not called for a caller aborted during the cache probe", async () => {
    // A caller that was aborted while the store was still being read never
    // waits on a download, so reporting it would put a notice about nobody's
    // wait into whatever refresh comes next.
    let releaseGet: () => void = () => {};
    class HeldStore extends MemoryBlobStore {
      override async get(key: string) {
        await new Promise<void>((resolve) => {
          releaseGet = resolve;
        });
        return super.get(key);
      }
    }
    const onCacheMiss = vi.fn();
    const cache = new CachingSource(new CountingSource(), new HeldStore(), {
      onCacheMiss,
    });
    const controller = new AbortController();
    const pending = cache
      .fetchTile(TILE, { signal: controller.signal })
      .catch(() => undefined);
    await settle();
    controller.abort();
    releaseGet();
    await pending;
    expect(onCacheMiss).not.toHaveBeenCalled();
  });

  it("a throwing listener does not cost the caller its tile", async () => {
    const cache = new CachingSource(
      new CountingSource(),
      new MemoryBlobStore(),
      {
        onCacheMiss: () => {
          throw new Error("listener broke");
        },
      },
    );
    await expect(cache.fetchTile(TILE)).resolves.toMatchObject({ tile: TILE });
  });
});
