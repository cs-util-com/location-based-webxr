/**
 * A worker's forest tiles: one zoom-16 tile per request, built from the
 * worker's own features and heights, queued below mesh and terrain jobs and
 * cached by bytes.
 *
 * WHY A PURE CORE. The worker entry only says where the features, cells,
 * heights and window come from and when it is busy; the
 * queue, the cache and the readiness rules live here so a test can drive
 * them on a hand-run event loop and see exactly which task ran when.
 *
 * - ONE TILE PER MACROTASK. A mesh or terrain message that arrives behind a
 *   run of forest jobs waits for at most the one tile already running.
 * - GATED ON BUSY. A mesh build awaits (a tile load, the terrain gate); a
 *   priority order alone would let forest tiles run in those gaps and
 *   stretch the build. While `world.busy()` no tile starts; the worker calls
 *   `resume()` when it clears.
 * - THE CACHE KEEPS ITS OWN BUFFER. A reply carries a copy, which the worker
 *   transfers; the cached words are never detached.
 * - A NEW HEIGHTFIELD RE-HEIGHTS, it does not rebuild: a cached tile whose
 *   height stamp is old gets its grounds re-sampled (no regeneration).
 *
 * @see forest-provider.ts.md
 */

import type { OsmFeature } from "../model/osm-feature.js";
import type { Bbox } from "../spatial/clip.js";
import {
  createForestFeatureIndex,
  type ForestFeatureIndex,
  type TreelessNearby,
} from "./forest-feature-index.js";
import {
  buildForestTile,
  forestTileCacheKey,
  forestTileFetchCells,
  forestTileOutsideWindow,
  reheightForestTile,
  DEFAULT_FOREST_TILE_OPTIONS,
  type ForestTile,
  type ForestTileOptions,
} from "./forest-tiles.js";

/**
 * The default cache bound: about 500 000 trees at 16 B each. Holds every tile
 * within 4800 m of a place that is all forest, at any latitude.
 */
export const FOREST_CACHE_BYTES = 8 * 1024 * 1024;

/** What the provider reads from the worker, at the moment it builds a tile. */
export interface ForestWorld {
  /** True while a mesh or terrain job runs; no tile starts then. */
  busy(): boolean;
  /** Changes whenever `features()` may have changed. */
  featuresVersion(): number;
  features(): Iterable<OsmFeature>;
  /** A fetch cell's load generation, `undefined` while it is not loaded. */
  generationOf(cell: string): number | undefined;
  /** The heights trees stand on; `stamp` changes with every new field. */
  heights(): {
    readonly stamp: number;
    readonly heightAt: (lat: number, lng: number) => number;
  };
  /** The worker's terrain window, `undefined` before the first build. */
  window(): Bbox | undefined;
}

export interface ForestProviderOptions {
  readonly world: ForestWorld;
  /** Runs `run` as a later macrotask. */
  readonly schedule: (run: () => void) => void;
  /** A monotonic clock in ms, for the generation time. */
  readonly now: () => number;
  readonly tileOptions?: ForestTileOptions;
  readonly cacheBytes?: number;
  /** Told of each tile actually generated (tests, counters). */
  readonly onBuilt?: (key: string) => void;
}

/** A reply. An `ok` tile is the caller's own copy, free to transfer. */
export type ForestTileReply =
  | {
      readonly status: "ok";
      readonly tile: ForestTile;
      /** Generated now, served from the cache, or re-heighted from it. */
      readonly source: "built" | "cached" | "reheighted";
      /** The time this reply's tile work took, ms (0 for a plain hit). */
      readonly generationMs: number;
      /** The cache's bytes after this reply. */
      readonly cacheBytes: number;
      /**
       * It plants trees in a park or cemetery that reaches into a fetch cell
       * not loaded yet, whose mapped trees can still take them away: ask
       * again after new data.
       */
      readonly provisional: boolean;
    }
  | { readonly status: "not-ready"; readonly missingCells: readonly string[] }
  | { readonly status: "outside-window" };

export interface ForestProvider {
  /**
   * Queues `key`; the smallest `priority` runs first, ties in request order.
   * An abort before the tile runs rejects with an `AbortError` and the tile
   * is never built.
   */
  request(
    key: string,
    priority: number,
    signal?: AbortSignal,
  ): Promise<ForestTileReply>;
  /** Starts the queue again after `world.busy()` cleared. */
  resume(): void;
  /** The bytes of the cached tiles' words. */
  cacheBytes(): number;
}

interface Job {
  readonly key: string;
  readonly priority: number;
  readonly order: number;
  readonly signal: AbortSignal | undefined;
  readonly resolve: (reply: ForestTileReply) => void;
  readonly reject: (error: unknown) => void;
}

interface Entry {
  readonly tile: ForestTile;
  readonly stamp: number;
}

export function createForestProvider(
  options: ForestProviderOptions,
): ForestProvider {
  const { world, schedule, now, onBuilt } = options;
  const tileOptions = options.tileOptions ?? DEFAULT_FOREST_TILE_OPTIONS;
  const bound = options.cacheBytes ?? FOREST_CACHE_BYTES;
  const queue: Job[] = [];
  const cache = new Map<string, Entry>();
  let held = 0;
  let order = 0;
  let scheduled = false;
  let index: { version: number; index: ForestFeatureIndex } | undefined;

  function kick(): void {
    if (scheduled || queue.length === 0 || world.busy()) return;
    scheduled = true;
    schedule(step);
  }

  function step(): void {
    scheduled = false;
    if (world.busy()) return;
    const job = take();
    if (job !== undefined) {
      try {
        job.resolve(run(job.key));
      } catch (error) {
        job.reject(error);
      }
    }
    kick();
  }

  function take(): Job | undefined {
    let best = -1;
    for (let i = 0; i < queue.length; i++) {
      const job = queue[i]!;
      const lead = queue[best];
      if (
        lead === undefined ||
        job.priority < lead.priority ||
        (job.priority === lead.priority && job.order < lead.order)
      ) {
        best = i;
      }
    }
    return best < 0 ? undefined : queue.splice(best, 1)[0];
  }

  function run(key: string): ForestTileReply {
    const window = world.window();
    const cells = forestTileFetchCells(key);
    const generations = new Map<string, number>();
    const missingCells: string[] = [];
    for (const cell of cells) {
      const generation = world.generationOf(cell);
      if (generation === undefined) missingCells.push(cell);
      else generations.set(cell, generation);
    }
    const heights = world.heights();
    // CHECKED BEFORE THE CACHE: a tile cached under an earlier window is
    // refused once the window moved off it, as a fresh build would be.
    if (window === undefined || forestTileOutsideWindow(key, window)) {
      return { status: "outside-window" };
    }
    const treeless = treelessNear(key);
    const provisional = treeless.some(({ cells: over }) =>
      over.some((cell) => world.generationOf(cell) === undefined),
    );
    const ok = (
      tile: ForestTile,
      source: "built" | "cached" | "reheighted",
      generationMs: number,
    ): ForestTileReply => ({
      status: "ok",
      tile: { ...tile, words: tile.words.slice() },
      source,
      generationMs,
      cacheBytes: held,
      provisional,
    });
    const cacheKey = forestTileCacheKey(
      key,
      tileOptions,
      generations,
      treeless.map((area) => area.key),
    );
    const hit = missingCells.length === 0 ? cache.get(cacheKey) : undefined;
    if (hit !== undefined) {
      cache.delete(cacheKey);
      if (hit.stamp === heights.stamp) {
        cache.set(cacheKey, hit);
        return ok(hit.tile, "cached", 0);
      }
      const start = now();
      const tile = reheightForestTile(hit.tile, heights.heightAt);
      store(cacheKey, { tile, stamp: heights.stamp }, hit);
      return ok(tile, "reheighted", now() - start);
    }
    const start = now();
    const result = buildForestTile(
      key,
      {
        features: featureIndex().near(key),
        ...treelessOf(tileOptions, featureIndex()),
        heightAt: heights.heightAt,
        loadedCells: { has: (cell) => generations.has(cell) },
        window,
      },
      tileOptions,
    );
    if (result.status !== "ok") return result;
    onBuilt?.(key);
    store(cacheKey, { tile: result.tile, stamp: heights.stamp }, undefined);
    return ok(result.tile, "built", now() - start);
  }

  /** The areas without trees in which this provider plants some in a tile. */
  function treelessNear(key: string): readonly TreelessNearby[] {
    const { parkTrees, cemeteryTrees } = tileOptions;
    if (parkTrees !== true && cemeteryTrees !== true) return [];
    return featureIndex()
      .treelessNear(key)
      .filter(({ kind }) => (kind === "park" ? parkTrees : cemeteryTrees));
  }

  function store(cacheKey: string, entry: Entry, old: Entry | undefined): void {
    if (old !== undefined) held -= old.tile.words.byteLength;
    cache.set(cacheKey, entry);
    held += entry.tile.words.byteLength;
    for (const [k, e] of cache) {
      if (held <= bound || k === cacheKey) break;
      cache.delete(k);
      held -= e.tile.words.byteLength;
    }
  }

  function featureIndex(): ForestFeatureIndex {
    const version = world.featuresVersion();
    if (index?.version !== version) {
      index = { version, index: createForestFeatureIndex(world.features()) };
    }
    return index.index;
  }

  return {
    request(key, priority, signal) {
      return new Promise<ForestTileReply>((resolve, reject) => {
        const aborted = (): Error =>
          new DOMException("Forest tile cancelled", "AbortError");
        if (signal?.aborted === true) {
          reject(aborted());
          return;
        }
        const job: Job = {
          key,
          priority,
          order: order++,
          signal,
          resolve,
          reject,
        };
        signal?.addEventListener(
          "abort",
          () => {
            const at = queue.indexOf(job);
            if (at < 0) return;
            queue.splice(at, 1);
            reject(aborted());
          },
          { once: true },
        );
        queue.push(job);
        kick();
      });
    },
    resume: kick,
    cacheBytes: () => held,
  };
}

/** The areas without trees, worked out only for tiles that plant some there. */
const treelessOf = (
  { parkTrees, cemeteryTrees }: ForestTileOptions,
  index: ForestFeatureIndex,
): { readonly treeless?: ReturnType<ForestFeatureIndex["treeless"]> } =>
  parkTrees === true || cemeteryTrees === true
    ? { treeless: index.treeless() }
    : {};
