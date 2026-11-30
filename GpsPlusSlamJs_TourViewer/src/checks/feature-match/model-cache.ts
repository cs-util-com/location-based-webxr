/**
 * A model file kept in the browser's Cache API between page loads: the
 * first load fetches it and stores it, later loads read it back. Every
 * copy is checked (the caller's sha256 check) before use; a cached copy
 * that fails the check is deleted and fetched again. Any Cache API
 * failure (no Cache API, a full disk, a private window) falls back to the
 * network with a note, never to an error.
 *
 * @see model-cache.ts.md
 */
import {
  errorText,
  fetchBytes,
  type DownloadRecord,
  type ResourceLike,
} from "./bench-net";

/** The parts of a `Cache` this module uses. */
export interface CacheLike {
  match(url: string): Promise<Response | undefined>;
  put(url: string, response: Response): Promise<void>;
  delete(url: string): Promise<boolean>;
}

/** The parts of `CacheStorage` (`globalThis.caches`) this module uses. */
export interface CacheStorageLike {
  open(name: string): Promise<CacheLike>;
}

/** The cache the page keeps its model files in; a new name drops old copies. */
export const MODEL_CACHE_NAME = "feature-match-models-v1";

export interface ModelCacheDeps {
  readonly fetch: (url: string, init?: RequestInit) => Promise<Response>;
  readonly now: () => number;
  readonly lookup?: (url: string) => ResourceLike | undefined;
  /** The Cache API, or null where the browser has none. */
  readonly caches: CacheStorageLike | null;
  readonly cacheName?: string;
}

/** A model file's bytes and where they came from. */
export interface CachedModel {
  readonly bytes: Uint8Array;
  readonly from: "cache" | "network";
  /** The time to read the bytes (cache or network), the check left out. */
  readonly ms: number;
  readonly record: DownloadRecord;
  /** What went wrong with the cache, one line each; empty when nothing did. */
  readonly notes: readonly string[];
}

/**
 * The model at `url`: from the cache when a copy there passes `check`,
 * else from the network (then stored for the next load). `check` returns
 * null for good bytes, else why they are not.
 *
 * @throws Error from `fetchBytes` when the download fails, or the check's
 *   text when the downloaded bytes fail it (nothing is stored then).
 */
export async function cachedModelBytes(
  url: string,
  label: string,
  deps: ModelCacheDeps,
  check: (bytes: Uint8Array) => Promise<string | null>,
): Promise<CachedModel> {
  const notes: string[] = [];
  let cache: CacheLike | null = null;
  if (deps.caches !== null) {
    try {
      cache = await deps.caches.open(deps.cacheName ?? MODEL_CACHE_NAME);
    } catch (e) {
      notes.push(`model cache not available: ${errorText(e)}`);
    }
  }
  if (cache !== null) {
    try {
      const t0 = deps.now();
      const hit = await cache.match(url);
      if (hit !== undefined) {
        const bytes = new Uint8Array(await hit.arrayBuffer());
        const ms = deps.now() - t0;
        const problem = await check(bytes);
        if (problem === null) {
          return {
            bytes,
            from: "cache",
            ms,
            record: {
              label,
              bytes: bytes.byteLength,
              ms,
              cached: true,
              files: 1,
            },
            notes,
          };
        }
        notes.push(`cached copy refused, fetched again: ${problem}`);
        await cache.delete(url);
      }
    } catch (e) {
      notes.push(`model cache read failed: ${errorText(e)}`);
    }
  }
  const fetched = await fetchBytes(url, label, deps);
  const problem = await check(fetched.bytes);
  if (problem !== null) {
    throw new Error(problem);
  }
  if (cache !== null) {
    try {
      await cache.put(
        url,
        new Response(fetched.bytes as Uint8Array<ArrayBuffer>),
      );
    } catch (e) {
      notes.push(`model not stored in the cache: ${errorText(e)}`);
    }
  }
  return {
    bytes: fetched.bytes,
    from: "network",
    ms: fetched.record.ms,
    record: fetched.record,
    notes,
  };
}
