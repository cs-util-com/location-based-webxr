/**
 * Cache-first decorator around any `OsmDataSource`.
 *
 * A decorator rather than a feature of `OverpassSource` so that caching applies
 * uniformly to a fixture source, a self-hosted instance, or a future PMTiles
 * source, and so that "did this come from the network?" is answerable by
 * composition rather than by a flag.
 *
 * @see caching-source.ts.md
 */

import type {
  FetchTileOptions,
  OsmDataSource,
  OsmTileResult,
} from "./osm-data-source.js";
import { elapsedMs, joinedTimings, osmBaseMs } from "./osm-data-source.js";
import type { OsmBlobStore } from "./osm-blob-store.js";
import { OVERPASS_SCHEMA_VERSION } from "./overpass-query.js";
import { RateLimitedError } from "./overpass-source.js";
import { InFlightRequests } from "./in-flight-requests.js";
import { DeferredWrites } from "./deferred-writes.js";
import { dataTimeAtEnd, tileText } from "./stored-tile-text.js";
import { trimStoredCells, type TrimReport } from "./stored-cells.js";
import { monotonicNow } from "../utils/monotonic-now.js";

/**
 * How long a source with a `maxAgeMs` waits between two refreshes of one old
 * tile. The answer can be old data too (a tile host refreshes a tile only
 * after someone asked for it), and without a network every try fails; neither
 * may cost a download per read. An hour: a tile host is done by then, and a
 * page seldom stays open longer.
 */
export const REFRESH_RETRY_MS = 60 * 60 * 1000;

export interface CachingSourceOptions {
  /**
   * Overrides the schema version used in the cache key. Defaults to the
   * Overpass query's, which is the only schema that exists today.
   */
  readonly schemaVersion?: number;
  readonly now?: () => number;
  /**
   * Monotonic clock for `timings` durations and the pause between two
   * refreshes of a tile. See `OverpassSource`'s option of
   * the same name for why this is separate from {@link now}.
   */
  readonly monotonicNow?: () => number;
  /**
   * Told when a caller's tile is NOT served from the cache (missing,
   * unreadable, or older than the call's own limit) and the caller now waits on the inner source - that is, on a
   * download. Called once per such caller, before the inner source is asked,
   * with that caller's own `speculative` flag: a foreground caller that joins
   * a background warm already in flight is reported as foreground, because it
   * is waiting on that download too. Never called for a cache hit, nor for the
   * refresh of an old tile, which nobody waits for.
   *
   * For an app that must tell its user whether a wait is a download or local
   * work. A listener that throws is ignored: it must not cost the caller its
   * tile.
   */
  readonly onCacheMiss?: (
    tile: string,
    info: { readonly speculative: boolean },
  ) => void;
  /**
   * Asked before each cache write and each refresh of an old tile, which run
   * when it resolves. Both are work that nobody waits for, and only the app
   * knows when the work that needed the tile is done: pass a `WriteHold`'s
   * `turn` and hold it while a build runs. Defaults to the next task.
   */
  readonly writeTurn?: () => Promise<void>;
  /**
   * Refresh a stored tile whose data is older than this. The read still gets
   * the old tile at once; the source downloads the new one afterwards, for the
   * next read. Applies to every read that brings no
   * {@link EnsureOptions.maxAgeMs} of its own, at most once per
   * {@link REFRESH_RETRY_MS} and tile. Default: no limit.
   */
  readonly maxAgeMs?: number;
  /** The room `trimStoredCells` leaves the stored tiles. Default: no limit. */
  readonly maxStoredBytes?: number;
}

export interface EnsureOptions {
  readonly signal?: AbortSignal;
  /**
   * Force a refetch when the cached tile is older than this, and wait for it.
   *
   * For one call, and exact: every call with it asks the source as long as
   * the tile is older. A refetch that fails serves the old tile. An app sets a
   * limit for all tiles, without the wait, with
   * {@link CachingSourceOptions.maxAgeMs}.
   */
  readonly maxAgeMs?: number;
  /**
   * Passed straight through to the inner source - see
   * {@link FetchTileOptions.speculative}. Caching itself does not care: a
   * speculative tile is stored and served exactly like any other, which is the
   * whole point of warming one.
   */
  readonly speculative?: boolean;
}

/** The map data time of the stored copy that a download would replace. */
type HeldCopy = Pick<OsmTileResult, "osmBaseTimestamp">;

/**
 * Wraps a source so tiles are served from an `OsmBlobStore` when present.
 *
 * Deduplication of concurrent identical requests happens here too, so that a
 * cache miss racing with itself makes exactly one downstream call — the inner
 * source's own dedup only helps if the inner source has one.
 */
export class CachingSource implements OsmDataSource {
  readonly attribution: string;
  readonly sourceId: string;

  private readonly schemaVersion: number;
  private readonly now: () => number;
  private readonly monotonicNow: () => number;
  private readonly onCacheMiss: CachingSourceOptions["onCacheMiss"];
  private readonly inFlight = new InFlightRequests<OsmTileResult>();
  /** Fetched tiles whose write has not ended; a reader gets them from here. */
  private readonly writes: DeferredWrites<OsmTileResult>;
  private readonly maxAgeMs: number | undefined;
  private readonly maxStoredBytes: number | undefined;
  /**
   * Old tiles waiting for their refresh, one at a time after the write turn.
   * Not the tiles: a decoded one is large, and the wait can be long.
   */
  private readonly refreshes: DeferredWrites<HeldCopy>;
  private refreshing:
    { readonly tile: string; readonly stop: AbortController } | undefined;
  /** The downloads that somebody waits for. */
  private readonly awaited = new Set<Promise<OsmTileResult>>();
  /**
   * When each tile's refresh was planned, or its last request ended. On the
   * monotonic clock: the wall clock can jump, and a jump back would hold the
   * refreshes for as long as the jump.
   */
  private readonly askedAt = new Map<string, number>();
  /** Every tile somebody asked this source for: what the app may be showing. */
  private readonly requested = new Set<string>();
  private trimming: Promise<TrimReport> | undefined;

  readonly stats = {
    hits: 0,
    misses: 0,
    /** Refetches of a tile older than the caller's own limit. */
    staleRefetches: 0,
    deduplicated: 0,
    /** Deliveries of the old tile because a rate limit refused the refetch. */
    staleOnRateLimit: 0,
    /** Deliveries of the old tile because the refetch failed otherwise. */
    staleOnError: 0,
    /** Refreshes of old tiles that were started, with nobody waiting. */
    refreshes: 0,
    /** Those that failed. One that gave way to a download is not counted. */
    refreshFailures: 0,
    /** Tiles written to the store. */
    stores: 0,
    /**
     * What those writes, failed and skipped ones too, took in all, ms: turning
     * each tile into a string, reading the stored one again, and storing it.
     * No caller waits for it, so it is counted here and not in a delivery's
     * `timings`.
     */
    storeMs: 0,
    /**
     * Tiles fetched successfully whose cache WRITE failed.
     *
     * The tile was still returned: see `writeTile`. Non-zero here means
     * the cache is not retaining, so every later click refetches, and the cause
     * is local storage rather than the network. Without the counter that reads
     * as an unexplained slowdown.
     */
    storeFailures: 0,
  };

  private readonly inner: OsmDataSource;
  private readonly store: OsmBlobStore;

  constructor(
    inner: OsmDataSource,
    store: OsmBlobStore,
    options: CachingSourceOptions = {},
  ) {
    this.inner = inner;
    this.store = store;
    this.attribution = inner.attribution;
    this.sourceId = `cached(${inner.sourceId})`;
    this.schemaVersion = options.schemaVersion ?? OVERPASS_SCHEMA_VERSION;
    this.now = options.now ?? Date.now;
    this.monotonicNow = options.monotonicNow ?? monotonicNow;
    this.onCacheMiss = options.onCacheMiss;
    this.maxAgeMs = options.maxAgeMs;
    this.maxStoredBytes = options.maxStoredBytes;
    const turn =
      options.writeTurn === undefined ? {} : { turn: options.writeTurn };
    this.writes = new DeferredWrites({
      write: (tile, result) => this.writeTile(tile, result),
      ...turn,
    });
    this.refreshes = new DeferredWrites({
      write: (tile, held) => this.refresh(tile, held),
      ...turn,
    });
  }

  /**
   * The cache key.
   *
   * **Keyed by the fixed H3 grid cell, never by the query's bounding box.**
   * This is the single most consequential caching decision in the package: a
   * walking user generates a slightly different bbox on every query, so a
   * bbox-keyed cache would never hit — the network cost would be unbounded and
   * the cache would look like it was working.
   *
   * The schema version is in the key so that narrowing or widening the query
   * never silently reuses non-equivalent entries.
   */
  cacheKey(tile: string): string {
    return `osm/v${this.schemaVersion}/${tile}`;
  }

  fetchTile(tile: string, options?: FetchTileOptions): Promise<OsmTileResult> {
    const signal = options?.signal;
    return this.ensureTile(tile, {
      ...(signal !== undefined ? { signal } : {}),
      ...(options?.speculative === true ? { speculative: true } : {}),
    });
  }

  /**
   * Tells `onCacheMiss` that a caller went past the cache. Not for a caller
   * aborted during the probe: it never waits on the download, and its notice
   * would land in whatever runs next.
   */
  private reportMiss(tile: string, options: EnsureOptions): void {
    if (options.signal?.aborted === true) return;
    try {
      this.onCacheMiss?.(tile, { speculative: options.speculative === true });
    } catch {
      // A broken listener must not cost the caller its tile.
    }
  }

  async ensureTile(
    tile: string,
    options: EnsureOptions = {},
  ): Promise<OsmTileResult> {
    // TIMED AROUND THE READ, not around the whole call, because `readCached`
    // runs on EVERY path: hit, miss and refetch. On a hit its cost IS the
    // delivery; on a miss and a refetch it is a probe that did not serve the
    // answer, and it is carried down to `fetchAndStore` as `probeMs` rather
    // than dropped. On a large blob a stale probe is the second largest term on
    // that path, and an unattributed one would sit in the residual looking like
    // an unenumerated stage.
    this.requested.add(tile);
    const read = await this.readHeldTimed(tile);
    const cached = read.result;
    if (cached !== undefined && !this.isOlderThan(cached, options.maxAgeMs)) {
      this.stats.hits++;
      if (options.maxAgeMs === undefined) this.planRefresh(tile, cached);
      return {
        ...cached,
        timings: {
          servedBy: "cache",
          slotWaitMs: 0,
          transportMs: read.transportMs,
          decodeMs: read.decodeMs,
          // TRULY ZERO, not unmeasured. The blob already holds features, so
          // `parseOverpassJson` never runs on this path, which is a real and
          // useful fact about the warm click, and `servedBy` is what stops it
          // being read as "nobody looked".
          parseMs: 0,
          attempts: 0,
        },
      };
    }
    if (cached !== undefined) {
      this.stats.staleRefetches++;
    } else {
      this.stats.misses++;
    }
    this.reportMiss(tile, options);
    const download = this.download(tile, options, cached, read.probeMs);
    if (options.speculative === true) return download;
    this.awaited.add(download);
    try {
      return await download;
    } finally {
      this.awaited.delete(download);
    }
  }

  /**
   * The refresh of an old tile holds a place that a download needs. Not for a
   * background warm, nor for a caller that has left: neither waits. And not
   * for a caller of the same tile, which waits for this very request.
   */
  private stopRefreshFor(tile: string, options: EnsureOptions): void {
    if (options.speculative === true || options.signal?.aborted === true)
      return;
    if (this.refreshing?.tile !== tile) this.refreshing?.stop.abort();
  }

  /** The way past the cache; `cached` is the old tile the caller read. */
  private async download(
    tile: string,
    options: EnsureOptions,
    cached: OsmTileResult | undefined,
    probeMs: number,
  ): Promise<OsmTileResult> {
    // THIS is the layer that actually dedups in the demo's wiring, and the
    // joiner copy has to be here rather than only in the inner source. This
    // class runs its own `InFlightRequests` and joins FIRST, so the inner
    // Overpass client sees exactly one caller and its own joiner branch never
    // runs. Without the copy below, two colliding refresh passes were both told
    // the click cost a full network fetch.
    const joined = this.inFlight.has(tile);
    if (joined) this.stats.deduplicated++;
    this.stopRefreshFor(tile, options);
    const startedAt = this.monotonicNow();

    let result: OsmTileResult;
    try {
      result = await this.inFlight.join(
        tile,
        (dedupSignal) =>
          this.fetchAndStore(
            tile,
            probeMs,
            dedupSignal,
            options.speculative === true,
            cached,
          ),
        options.signal,
      );
    } catch (error) {
      // Two failures stay failures. With nothing cached, "not fetched yet" is
      // a real answer that a caller must be able to tell from "no data here".
      // And an abort is the caller's own doing, not an answer.
      if (cached === undefined || options.signal?.aborted === true) throw error;
      return this.serveOld(cached, error, probeMs);
    }
    // The copy every later read gets. The timings stay those of the download:
    // it is what this caller waited for.
    if (cached !== undefined && this.hasOlderData(result, cached)) {
      const { timings } = result;
      result = timings === undefined ? cached : { ...cached, timings };
    }
    if (!joined) return result;
    return {
      ...result,
      timings: {
        ...joinedTimings(elapsedMs(startedAt, this.monotonicNow())),
        // THE JOINER PAID FOR ITS OWN PROBE AND MUST BE CHARGED FOR IT.
        // It has already run a full `readCachedTimed` in `ensureTile`:
        // a `store.get` plus a `JSON.parse` of a multi-megabyte blob — and
        // `startedAt` is only taken AFTER that, so without this the probe
        // belongs to no stage at all. That is the exact gap `probeMs` was
        // added to close on the miss and stale paths.
        //
        // It surfaces downstream as residual rather than vanishing, so it was
        // an attribution gap rather than a lost measurement — but a joining
        // caller is precisely the collision case (`prefetch-queue` against a
        // user click) where the warm-probe cost is real and worth seeing.
        probeMs,
      },
    };
  }

  /**
   * The de-duplicated body: fetch, and queue the write. An answer with older
   * map data than `held` is returned but not kept: which copy a caller gets
   * depends on what that caller holds, so `download` decides it.
   */
  private async fetchAndStore(
    tile: string,
    probeMs: number,
    signal: AbortSignal,
    speculative: boolean,
    held: HeldCopy | undefined,
  ): Promise<OsmTileResult> {
    let result: OsmTileResult;
    try {
      result = await this.inner.fetchTile(tile, {
        signal,
        // FORWARDED RATHER THAN DROPPED. This decorator is the only thing
        // between the prefetch queue and the Overpass client in the demo's
        // wiring, so swallowing the flag here would silently un-exempt every
        // background ring warm and nothing would fail.
        ...(speculative ? { speculative: true } : {}),
      });
    } finally {
      if (!signal.aborted) this.askedAt.set(tile, this.monotonicNow());
    }
    // STRIPPED BEFORE PERSISTING: `timings` describes one DELIVERY, a
    // cached blob describes a TILE, and a tile has no fetch duration.
    // Left on, the network's `transportMs` would be written into OPFS and
    // handed back on every later hit.
    const { timings, ...persistable } = result;
    if (!this.hasOlderData(result, held)) this.writes.add(tile, persistable);
    // A refresh still waiting has its answer now: it would compare with a copy
    // that is replaced, or ask for the same older data again. For a refresh
    // that is itself running this changes nothing. Not awaited, as in
    // `evictTile`.
    void this.refreshes.drop(tile);
    // Only when the inner source measured at all: a source without
    // timings must not acquire a partial object here.
    if (timings === undefined) return result;
    return { ...result, timings: { ...timings, probeMs } };
  }

  /**
   * The old tile for a caller whose refetch failed.
   *
   * THE OLD TILE BEATS NO TILE, whatever went wrong. Rethrowing would make
   * `loadTiles` report the tile as missing and the caller render nothing,
   * while a usable copy sits in the store. That the refetch failed is still
   * visible, in `servedBy` and `stats`.
   */
  private serveOld(
    cached: OsmTileResult,
    error: unknown,
    probeMs: number,
  ): OsmTileResult {
    const refused = error instanceof RateLimitedError;
    if (refused) this.stats.staleOnRateLimit++;
    else this.stats.staleOnError++;
    return {
      ...cached,
      timings: {
        // ITS OWN `servedBy`: neither a network fetch nor a cache hit, and
        // filing it under either would misattribute a refusal as a cost.
        servedBy: refused ? "stale-on-rate-limit" : "stale-on-error",
        slotWaitMs: 0,
        transportMs: 0,
        decodeMs: 0,
        parseMs: 0,
        attempts: 0,
        // The real cost of this delivery: a full read and decode of the blob.
        // The zeros beside it are true, because no request brought the tile.
        probeMs,
      },
    };
  }

  /** Plans the refresh of a tile that was just served although it is old. */
  private planRefresh(tile: string, held: OsmTileResult): void {
    if (!this.isOlderThan(held, this.maxAgeMs)) return;
    const askedAt = this.askedAt.get(tile);
    const now = this.monotonicNow();
    if (askedAt !== undefined && now - askedAt < REFRESH_RETRY_MS) return;
    // Now, not when it ends: a read before that must not start a second one.
    this.askedAt.set(tile, now);
    const { osmBaseTimestamp } = held;
    this.refreshes.add(
      tile,
      osmBaseTimestamp === undefined ? {} : { osmBaseTimestamp },
    );
  }

  /**
   * Whether `answer` holds older map data than `held`: servers lag behind each
   * other. Not when one of the two times is missing, nor when `held` claims a
   * time still ahead, which would keep every later answer out.
   */
  private hasOlderData(
    answer: OsmTileResult,
    held: HeldCopy | undefined,
  ): boolean {
    const answerMs = osmBaseMs(answer.osmBaseTimestamp);
    const heldMs = osmBaseMs(held?.osmBaseTimestamp);
    if (answerMs === undefined || heldMs === undefined) return false;
    return answerMs < heldMs && heldMs <= this.now();
  }

  /**
   * Downloads a newer copy of an old tile for the next read. Never rejects:
   * nobody waits for it, and the old tile stays when it fails.
   *
   * It does not start while somebody waits for a download, and stops when
   * somebody begins to. `speculative` keeps it to one request at a time, but
   * that one still holds one of the Overpass client's places, for minutes when
   * every operator is slow.
   */
  private async refresh(tile: string, held: HeldCopy): Promise<void> {
    if (this.awaited.size > 0) {
      await Promise.allSettled(this.awaited);
      // Back to the queue for a new turn: the build that waited for those
      // downloads goes on. Unless the tile was evicted meanwhile.
      // A copy, as the queue tells a new entry by its identity.
      if (this.refreshes.get(tile) !== undefined)
        this.refreshes.add(tile, { ...held });
      return;
    }
    const stop = new AbortController();
    this.refreshing = { tile, stop };
    this.stats.refreshes++;
    try {
      await this.inFlight.join(
        tile,
        (dedupSignal) => this.fetchAndStore(tile, 0, dedupSignal, true, held),
        stop.signal,
      );
    } catch {
      if (!stop.signal.aborted) this.stats.refreshFailures++;
    } finally {
      this.refreshing = undefined;
    }
  }

  /**
   * Writes one fetched tile, after its caller has it.
   *
   * A FAILED WRITE COSTS ONLY THE CACHE ENTRY. A full disk is the realistic
   * cause, and the tile is already on screen. Counted and warned about once,
   * because the only other symptom is that every later visit downloads the
   * tile again, which reads as a slow network.
   *
   * The store is read once more, because another tab may have stored newer map
   * data since this one looked. The text is made first, to keep the time
   * between that read and the write short: nothing locks the entry. That read
   * does not decode the stored tile, unless it is about to be kept or does not
   * end in its time.
   */
  private async writeTile(tile: string, result: OsmTileResult): Promise<void> {
    const start = this.monotonicNow();
    try {
      const text = tileText(result);
      if (!(await this.storeHasNewerData(tile, result))) {
        await this.store.put(this.cacheKey(tile), text);
        this.stats.stores++;
      }
    } catch (error) {
      if (this.stats.storeFailures === 0) {
        /* eslint-disable-next-line no-console */
        console.warn(
          `[CachingSource] tile ${tile} was not stored, so it is downloaded again next time`,
          error,
        );
      }
      this.stats.storeFailures++;
    }
    this.stats.storeMs += elapsedMs(start, this.monotonicNow());
  }

  /**
   * Whether the store holds newer map data than `answer`.
   *
   * A stored tile can be many MB, and decoding it blocks the thread. So the
   * time at the end of its text decides alone when it says "not newer": the
   * text is overwritten then, whether or not it is a tile. "Newer" would keep
   * the text, which only a tile that can be read deserves, so that is decoded,
   * and so is a text that does not end in its time.
   *
   * Without a readable time in `answer` nothing can be newer, and the store is
   * not read.
   */
  private async storeHasNewerData(
    tile: string,
    answer: OsmTileResult,
  ): Promise<boolean> {
    if (osmBaseMs(answer.osmBaseTimestamp) === undefined) return false;
    let raw: string | undefined;
    try {
      raw = await this.store.get(this.cacheKey(tile));
    } catch {
      return false;
    }
    if (raw === undefined) return false;
    const osmBaseTimestamp = dataTimeAtEnd(raw);
    if (
      osmBaseTimestamp !== undefined &&
      !this.hasOlderData(answer, { osmBaseTimestamp })
    )
      return false;
    return this.hasOlderData(answer, this.decode(raw));
  }

  /**
   * Resolves when every fetched tile's write has ended. Never rejects. Does not
   * wait for the refresh of an old tile, which can take minutes.
   */
  writesSettled(): Promise<void> {
    return this.writes.settled();
  }

  /** Every tile in the store, as `FETCH_RES` (res-7) cell ids. */
  async listCachedTiles(): Promise<string[]> {
    const prefix = `osm/v${this.schemaVersion}/`;
    const keys = await this.store.keys();
    return keys
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length));
  }

  /**
   * Removes one tile from the cache.
   *
   * For the app: the source itself deletes only in {@link trimStoredCells},
   * and only when the app calls it.
   */
  async evictTile(tile: string): Promise<void> {
    // Not awaited: that would wait for the running refresh of another tile.
    void this.refreshes.drop(tile);
    if (this.refreshing?.tile === tile) this.refreshing.stop.abort();
    await this.writes.drop(tile);
    await this.store.delete(this.cacheKey(tile));
  }

  /**
   * Deletes the oldest stored map cells above `maxStoredBytes`, after the
   * waiting writes. Every tile this source was asked for stays, because the
   * app may be showing it. Runs once per source (later calls get the first
   * one's report), so an app can call it after every build. Never rejects.
   */
  trimStoredCells(): Promise<TrimReport> {
    this.trimming ??= this.trim();
    return this.trimming;
  }

  private async trim(): Promise<TrimReport> {
    const maxBytes = this.maxStoredBytes;
    if (maxBytes === undefined) return { removed: [], freedBytes: 0 };
    await this.writesSettled();
    return trimStoredCells(this.store, {
      maxBytes,
      inUse: () => this.requested,
    });
  }

  /**
   * Whether a tile's data is older than a limit; without one it never is.
   *
   * A tile dated further AHEAD than the limit is old too. It was stored while
   * the clock was wrong, so its age is unknown, and it would otherwise count
   * as new until the clock gets there.
   */
  private isOlderThan(
    result: OsmTileResult,
    maxAgeMs: number | undefined,
  ): boolean {
    if (maxAgeMs === undefined) return false;
    return Math.abs(this.now() - result.fetchedAt) > maxAgeMs;
  }

  /**
   * The copy this source holds: a fetched tile whose write has not ended, at
   * no cost, else the store's.
   *
   * Asked again after the store read, because that takes a while: a tile
   * fetched meanwhile is newer than what the store said, and missing it here
   * would download it a second time.
   */
  private async readHeldTimed(
    tile: string,
  ): ReturnType<CachingSource["readCachedTimed"]> {
    const unwritten = this.writes.get(tile);
    if (unwritten !== undefined) {
      return { result: unwritten, transportMs: 0, decodeMs: 0, probeMs: 0 };
    }
    const read = await this.readCachedTimed(tile);
    const arrived = this.writes.get(tile);
    return arrived === undefined ? read : { ...read, result: arrived };
  }

  /**
   * Reads, validates, and reports what the attempt cost either way.
   *
   * `probeMs` is the WHOLE attempt — read plus decode — and is what a miss or a
   * refetch carries forward, because on those paths this work bought nothing
   * and still has to belong to a stage. **Every return path funnels through the
   * `outcome()` closure below**, so the corrupt-entry path reports it too: a
   * `JSON.parse` that spent real time on a large damaged blob before throwing is
   * precisely where the wasted cost is largest, and the first version was the
   * one branch that dropped it. (This used to say "measured in a `finally`";
   * the behaviour was right and there is no `finally` here, so a reader looking
   * for one would not find it.)
   *
   * A corrupt or truncated entry (interrupted write, quota eviction
   * mid-write, a storage backend that lied) is treated as a MISS rather than
   * allowed to throw. The cost of being wrong is one refetch; the cost of
   * throwing is a permanently poisoned tile that no amount of retrying fixes.
   */
  private async readCachedTimed(tile: string): Promise<{
    readonly result: OsmTileResult | undefined;
    readonly transportMs: number;
    readonly decodeMs: number;
    readonly probeMs: number;
  }> {
    const probeStart = this.monotonicNow();
    let transportMs = 0;
    let decodeMs = 0;
    const outcome = (
      result: OsmTileResult | undefined,
    ): {
      result: OsmTileResult | undefined;
      transportMs: number;
      decodeMs: number;
      probeMs: number;
    } => ({
      result,
      transportMs,
      decodeMs,
      probeMs: elapsedMs(probeStart, this.monotonicNow()),
    });

    let raw: string | undefined;
    const readStart = this.monotonicNow();
    try {
      raw = await this.store.get(this.cacheKey(tile));
    } catch {
      return outcome(undefined);
    }
    // THE OPFS READ IS THIS PATH'S TRANSPORT. Same role as the HTTP round trip
    // on a miss: bytes in hand. Naming it the same thing is what lets a warm
    // click and a cold one be compared line by line.
    transportMs = elapsedMs(readStart, this.monotonicNow());
    if (raw === undefined) {
      return outcome(undefined);
    }
    const decodeStart = this.monotonicNow();
    const decoded = this.decode(raw);
    decodeMs = elapsedMs(decodeStart, this.monotonicNow());
    return outcome(decoded);
  }

  /** The tile a stored text holds; undefined when it is not a readable one. */
  private decode(raw: string): OsmTileResult | undefined {
    try {
      const parsed: unknown = JSON.parse(raw);
      return isTileResult(parsed) && parsed.schemaVersion === this.schemaVersion
        ? parsed
        : undefined;
    } catch {
      return undefined;
    }
  }
}

function isTileResult(value: unknown): value is OsmTileResult {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<OsmTileResult>;
  return (
    typeof candidate.tile === "string" &&
    Array.isArray(candidate.features) &&
    typeof candidate.fetchedAt === "number" &&
    typeof candidate.sourceId === "string" &&
    typeof candidate.schemaVersion === "number"
  );
}
