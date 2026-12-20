/**
 * Failed relief tiles asked for again. The library marks a tile whose load
 * failed (a lost connection, a server error) and never asks for it again;
 * a coarser tile stands in, whose ground can lie kilometres under the real
 * one. This asks again after a wait that doubles with every failed round,
 * and says whether the view is free of failures, which the relief has to
 * be before it takes the pixels from the globe.
 *
 * @see globe-relief-retry.ts.md
 */

export const RELIEF_RETRY = Object.freeze({
  /** The wait before the first new request (ms); each round doubles it. */
  firstMs: 2_000,
  /** The longest wait (ms): a source that stays down costs little. */
  maxMs: 60_000,
});

/** The library's state of a tile whose load failed. */
const FAILED = -1;

/** A load that failed; no tile when the tile set's root itself failed. */
interface LoadError {
  readonly tile?: unknown;
}

/** What the retry reads and drives of a tile set (3d-tiles-renderer's). */
export interface RetryTiles {
  /** Counts the updates; a tile taken out is asked for by the next one. */
  readonly frameCount: number;
  /** Removing a tile unloads it, so the next update may ask for it. */
  readonly lruCache: { remove(tile: unknown): boolean };
  /** "needs-update": a tile set that rests while nothing moves wakes up. */
  dispatchEvent(event: { type: "needs-update" }): void;
  addEventListener(type: string, listener: (event: LoadError) => void): void;
  removeEventListener(type: string, listener: (event: LoadError) => void): void;
}

const stillFailed = (tile: unknown): boolean =>
  (tile as { internal?: { loadingState?: number } }).internal?.loadingState ===
  FAILED;

export interface ReliefRetry {
  /**
   * Once a frame, before the tiles' update. `settled`: nothing of the tile
   * set is loading or queued.
   */
  step(nowMs: number, settled: boolean): void;
  /** Whether no tile's failure stands, as far as the updates have asked. */
  clean(): boolean;
  dispose(): void;
}

export function createReliefRetry(tiles: RetryTiles): ReliefRetry {
  const failed = new Set<unknown>();
  let dueAt: number | null = null;
  let waitMs: number = RELIEF_RETRY.firstMs;
  /** The frame count when the last round was taken out: its tiles are not asked for yet. */
  let askedFrame: number | null = null;
  const onError = ({ tile }: LoadError) => {
    if (tile) failed.add(tile);
  };
  tiles.addEventListener("load-error", onError);
  const clean = () =>
    failed.size === 0 && (askedFrame === null || tiles.frameCount > askedFrame);
  return {
    clean,
    step(nowMs, settled) {
      if (failed.size === 0) {
        if (settled && clean()) waitMs = RELIEF_RETRY.firstMs;
        return;
      }
      dueAt ??= nowMs + waitMs;
      if (nowMs < dueAt) return;
      // One the cache has dropped since is unloaded already, or loading.
      for (const tile of failed) {
        if (stillFailed(tile)) tiles.lruCache.remove(tile);
      }
      failed.clear();
      tiles.dispatchEvent({ type: "needs-update" });
      dueAt = null;
      askedFrame = tiles.frameCount;
      waitMs = Math.min(RELIEF_RETRY.maxMs, waitMs * 2);
    },
    dispose() {
      tiles.removeEventListener("load-error", onError);
    },
  };
}

/** What this module uses of the plugin's grid cache (private in 0.5.3). */
interface GridCacheLike {
  fetchItem(key: number[], signal: AbortSignal): Promise<unknown>;
  has(...key: number[]): boolean;
  releaseViaFullKey(key: string, force: boolean): unknown;
}

/**
 * Makes `plugin` (the library's terrain plugin) forget a height grid whose
 * load failed. Its cache keeps the rejected promise for every later tile
 * over that source tile, so without this a tile asked for again fails at
 * once, with no request. TypeError if the plugin's cache lacks what this
 * relies on.
 */
export function forgetFailedGrids(plugin: unknown): void {
  const cache = (plugin as { _gridCache?: Partial<GridCacheLike> } | null)
    ?._gridCache;
  if (
    typeof cache?.fetchItem !== "function" ||
    typeof cache.has !== "function" ||
    typeof cache.releaseViaFullKey !== "function"
  ) {
    throw new TypeError(
      "the terrain plugin no longer has a _gridCache with fetchItem, has and releaseViaFullKey",
    );
  }
  const grids = cache as GridCacheLike;
  const ownFetch = grids.fetchItem.bind(grids);
  grids.fetchItem = async (key, signal) => {
    try {
      return await ownFetch(key, signal);
    } catch (error) {
      // An aborted load is out of the cache already, and its place may hold
      // a newer one.
      if (!signal.aborted && grids.has(...key)) {
        grids.releaseViaFullKey(key.join("_"), true);
      }
      throw error;
    }
  };
}
