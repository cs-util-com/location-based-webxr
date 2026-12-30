/**
 * The globe city's worker, as a core an app's worker shell wires to the
 * Osm library: one load at a time, the library's `loadCityData` for a
 * place on the relief's own heights (at its deep zoom where the source
 * has every tile there), `buildCity` on each delivery, and
 * the replies `globe-city.ts` reads. The library is handed in (`osm`), so
 * this package needs no dependency on it, and the core runs under a unit
 * test without a worker. Two shells: the Tour Editor's
 * `globe-city-worker.ts` and the globe lab's `globe-city-worker.js`.
 *
 * @see globe-city-worker-core.ts.md
 */
import type { CityWater } from "./city/open-water-view.js";
import { cityHeights, type CityHeightsSpec } from "./globe-city-heights.js";

/** The mesh buffers of one built chunk (the library's `CityMeshChunk`). */
export interface CityWorkerChunk {
  readonly mesh: {
    readonly positions: { readonly buffer: ArrayBufferLike };
    readonly normals: { readonly buffer: ArrayBufferLike };
    readonly indices: { readonly buffer: ArrayBufferLike };
  };
  readonly colors?: { readonly buffer: ArrayBufferLike } | undefined;
  readonly height01?: { readonly buffer: ArrayBufferLike } | undefined;
  readonly featureRand?: { readonly buffer: ArrayBufferLike } | undefined;
}

/** What `loadCityData` hands `onData`: the parts this core reads. */
export interface CityWorkerDelivery {
  readonly stage: unknown;
  readonly features: readonly unknown[];
  readonly ground: unknown;
  /** The levelled heights `ground` samples, for the water. */
  readonly grid: unknown;
  /** The loaded tiles' box, `buildCity`'s window. */
  readonly window: unknown;
  readonly tiles: {
    readonly loaded: number;
    readonly missing: readonly unknown[];
  };
  readonly groundM: unknown;
}

/** A running load (the library's `loadCityData` result). */
export interface CityWorkerLoad {
  readonly firstPass: Promise<object>;
  readonly finished: Promise<{
    readonly outcome: string;
    readonly missingTiles: readonly unknown[];
    readonly missingHeights?: number;
  }>;
  abort(): void;
}

/** The tiles' source (the library's `CachingSource`): what this core calls. */
export interface CityWorkerTileSource {
  /** One tile, from the store or the network. */
  fetchTile(
    tile: string,
    options?: { readonly signal?: AbortSignal | undefined },
  ): Promise<unknown>;
  /** Deletes the oldest stored cells above the library's limit, once. */
  trimStoredCells(): Promise<unknown>;
}

/** A city's plan (the library's `CityDataPlan`): the parts this core reads. */
interface CityWorkerPlan {
  /** The map tiles in the order the load asks for them. */
  readonly overpassTiles: readonly string[];
  readonly heightUrls: readonly string[];
}

/**
 * The Osm library's city API, by the names it exports (method syntax: the
 * library's own parameter types are accepted).
 */
export interface CityWorkerOsm {
  /** Keeps the tiles' cache writes back while a city is awaited. */
  readonly WriteHold: new () => {
    hold(): () => void;
    readonly turn: () => Promise<void>;
  };
  readonly TERRAIN_EXTENT_M: number;
  readonly TERRARIUM_URL_TEMPLATE: string;
  cityDataPlan(
    target: { lat: number; lng: number },
    options: { heights: CityHeightsSpec },
  ): CityWorkerPlan;
  createCityTileSource(
    store: never,
    options: {
      userAgent: string;
      staticTiles?: { baseUrl: string };
      writeTurn?: () => Promise<void>;
    },
  ): CityWorkerTileSource;
  createCachingTileFetch(options: { store: never }): unknown;
  browserPngDecoder(): unknown;
  loadCityData(
    plan: never,
    options: {
      source: never;
      heightFetch: never;
      decodePng: never;
      firstRings: number;
      onProgress: (
        counts: unknown,
        progress: unknown,
        landing: unknown,
      ) => void;
      onData: (data: CityWorkerDelivery) => void;
    },
  ): CityWorkerLoad;
  buildCity(
    features: never,
    ground: never,
    options: {
      withinM: number;
      roads: boolean;
      window: never;
      furniture: readonly never[];
      inventedRoofs: boolean;
    },
  ): {
    readonly buildings: readonly CityWorkerChunk[];
    readonly trees: { readonly length: number };
    readonly roads: readonly CityWorkerChunk[];
    readonly volumes: readonly unknown[];
    readonly barriers: readonly unknown[];
    readonly roadCount: number;
    /** Where bridges stand in the water, for the wakes behind them. */
    readonly waterPillars: readonly unknown[];
  };
  /** The exact water, asked for by a page that draws it. */
  buildCityWater(job: {
    features: never;
    ground: never;
    grid: never;
    window: never;
    pillars: never;
  }): CityWater;
}

export interface CityWorkerDeps {
  /** The worker's `postMessage`, with the buffers to hand over. */
  post(message: unknown, transfer: ArrayBufferLike[]): void;
  /** The tile store (persistent, or in memory), opened once. */
  openStore(): Promise<unknown>;
  readonly osm: CityWorkerOsm;
  /** How the app identifies itself to the Overpass operators. */
  readonly userAgent: string;
  /**
   * A static tile host asked before the Overpass race (the Osm library's
   * `staticTiles` option, e.g. its `OSM_TILES_BASE_URL`). Absent: the race
   * alone, as before.
   */
  readonly staticTilesBaseUrl?: string;
  /** The clock of `buildMs` (default `performance.now`). */
  readonly now?: () => number;
}

export interface CityWorkerCore {
  /** One message from the page (`load` or `abort`; others are ignored). */
  handle(data: unknown): void;
}

/** The buffers a reply hands over rather than copies, each once. */
function transferables(chunks: readonly CityWorkerChunk[]): ArrayBufferLike[] {
  const out = new Set<ArrayBufferLike>();
  for (const chunk of chunks) {
    const m = chunk.mesh;
    out.add(m.positions.buffer).add(m.normals.buffer).add(m.indices.buffer);
    for (const a of [chunk.colors, chunk.height01, chunk.featureRand]) {
      if (a !== undefined) out.add(a.buffer);
    }
  }
  return [...out];
}

/** The water's buffers, handed over like the city's. */
function waterBuffers({ surface }: CityWater): ArrayBufferLike[] {
  return Object.values(surface).map((array) => array.buffer);
}

/** Why a load that ended built no city. */
function noCityMessage(report: Awaited<CityWorkerLoad["finished"]>): string {
  const heights = report.missingHeights ?? 0;
  return heights > 0
    ? `${heights} heights missing for the city's window (nothing is built)`
    : `no city data arrived (${report.missingTiles.length} tiles missing)`;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Whether every one of `urls` answers 200 through `fetchTile`: the first
 * alone (a source without the deep zoom here costs one request), then the
 * rest together. A failed request reads as a missing tile.
 */
async function answersEverywhere(
  urls: readonly string[],
  fetchTile: typeof fetch,
  signal: AbortSignal,
): Promise<boolean> {
  const answers = async (url: string) => {
    try {
      const response = await fetchTile(url, { signal });
      // The caching fetch keeps its own copy; this body is not read.
      void response.body?.cancel().catch(() => undefined);
      return response.status === 200;
    } catch {
      return false;
    }
  };
  const [first, ...rest] = urls;
  if (first === undefined || !(await answers(first))) return false;
  return (await Promise.all(rest.map(answers))).every(Boolean);
}

/**
 * `source` with `tile` asked for now: its first ask gets that request, also
 * one that failed (it is the load's first try, moved ahead: nothing is
 * asked for twice); every other ask is the source's own.
 */
function askedAhead(
  source: CityWorkerTileSource,
  tile: string,
  signal: AbortSignal,
): Pick<CityWorkerTileSource, "fetchTile"> {
  let ahead: Promise<unknown> | null = source.fetchTile(tile, { signal });
  // Read by the load later, or never when it is stopped before.
  ahead.catch(() => undefined);
  return {
    fetchTile(asked, options) {
      if (asked !== tile || ahead === null) {
        return source.fetchTile(asked, options);
      }
      const first = ahead;
      // Let go: a decoded tile is tens of MB.
      ahead = null;
      return first;
    },
  };
}

interface LoadMessage {
  readonly id: unknown;
  readonly target: { lat: number; lng: number };
  readonly zoom: number;
  /** The relief's deepest zoom, read where the source has it all. */
  readonly deepZoom?: number;
  readonly heightsUrl?: string;
  readonly firstRings?: number;
  /** Whether the page draws the exact water. */
  readonly water?: boolean;
}

export function createCityWorkerCore(deps: CityWorkerDeps): CityWorkerCore {
  const { osm, userAgent, staticTilesBaseUrl } = deps;
  const cacheWrites = new osm.WriteHold();
  const tileSourceOptions = {
    userAgent,
    writeTurn: cacheWrites.turn,
    ...(staticTilesBaseUrl === undefined
      ? {}
      : { staticTiles: { baseUrl: staticTilesBaseUrl } }),
  };
  const post: CityWorkerDeps["post"] = (message, transfer) => {
    deps.post(message, transfer);
  };
  const now = deps.now ?? (() => performance.now());
  let store: Promise<unknown> | null = null;
  /** One for all loads: it holds the tiles whose write has not ended. */
  let tileSource: CityWorkerTileSource | undefined;
  let current: {
    id: unknown;
    load: CityWorkerLoad | null;
    /** Calls off the deep heights' probe and the tile asked for beside it. */
    probe: AbortController;
    /** Lets the cache writes run: the city is built, or none will be. */
    releaseWrites: () => void;
  } | null = null;
  const stopCurrent = () => {
    current?.probe.abort();
    current?.load?.abort();
    current?.releaseWrites();
  };

  /** The one tile source, over the opened store. */
  const sourceOver = (opened: unknown): CityWorkerTileSource =>
    (tileSource ??= osm.createCityTileSource(
      opened as never,
      tileSourceOptions,
    ));

  /**
   * The store, the tiles' source, the heights' fetch and the plan for load
   * `id`: the plan on the `deep` heights where every tile of the window
   * answers there, else on `heights`. Null when the load was stopped
   * meanwhile.
   *
   * The deep heights are megabytes and the city's tiles do not depend on
   * them, so the first tile is asked for beside the probe, not after it.
   * One caching fetch serves the probe and the load: the probe's height
   * tiles are the load's cache hits.
   */
  const prepare = async (
    id: unknown,
    target: { lat: number; lng: number },
    heights: CityHeightsSpec,
    deep: CityHeightsSpec | null,
  ) => {
    store ??= deps.openStore();
    const opened = (await store) as never;
    // Superseded while the store opened.
    if (current === null || current.id !== id) return null;
    const source = sourceOver(opened);
    const heightFetch = osm.createCachingTileFetch({
      store: opened,
    }) as typeof fetch;
    const globalPlan = () => osm.cityDataPlan(target, { heights });
    if (deep === null) {
      const plan = globalPlan();
      return { source, tiles: source, heightFetch, plan, zoom: heights.zoom };
    }
    const deepPlan = osm.cityDataPlan(target, { heights: deep });
    const { signal } = current.probe;
    const [firstTile] = deepPlan.overpassTiles;
    const tiles =
      firstTile === undefined ? source : askedAhead(source, firstTile, signal);
    const all = await answersEverywhere(
      deepPlan.heightUrls,
      heightFetch,
      signal,
    );
    if (current?.id !== id) return null; // stopped while it was asked
    return all
      ? { source, tiles, heightFetch, plan: deepPlan, zoom: deep.zoom }
      : { source, tiles, heightFetch, plan: globalPlan(), zoom: heights.zoom };
  };

  /**
   * The water of a delivery, in a message of its own after the city, which
   * does not wait for it. Water that fails leaves the city as it is.
   */
  const postWater = (
    id: unknown,
    data: CityWorkerDelivery,
    pillars: readonly unknown[],
  ) => {
    const startedAt = now();
    try {
      const water = osm.buildCityWater({
        features: data.features as never,
        ground: data.ground as never,
        grid: data.grid as never,
        window: data.window as never,
        pillars: pillars as never,
      });
      const buildMs = Math.round(now() - startedAt);
      post(
        { id, kind: "water", ok: true, water, buildMs },
        waterBuffers(water),
      );
    } catch (error) {
      post({ id, kind: "water", ok: false, message: messageOf(error) }, []);
    }
  };

  const start = async (
    { id, target, firstRings = 1, water = false }: LoadMessage,
    heights: CityHeightsSpec,
    deep: CityHeightsSpec | null,
    releaseWrites: () => void,
  ) => {
    const planned = await prepare(id, target, heights, deep);
    if (planned === null) return;
    const { source, tiles, heightFetch } = planned;
    let built = false;
    const load = osm.loadCityData(planned.plan as never, {
      source: tiles as never,
      heightFetch: heightFetch as never,
      decodePng: osm.browserPngDecoder() as never,
      firstRings,
      onProgress: (counts, progress, landing) => {
        if (current?.id !== id) return;
        post({ id, kind: "progress", counts, progress, landing }, []);
      },
      onData: (data) => {
        if (current?.id !== id) return;
        const startedAt = now();
        const city = osm.buildCity(
          data.features as never,
          data.ground as never,
          {
            withinM: osm.TERRAIN_EXTENT_M,
            roads: true,
            // The fetched data's box.
            window: data.window as never,
            // No street furniture: the globe draws none yet, and the
            // library default builds all four kinds.
            furniture: [],
            // Flat tops where the map has no roof shape: invented roofs
            // more than double a warm delivery (cached tiles, so the build
            // is the delivery), measured by the library bench
            // `globe-invented-roofs.bench.ts`.
            inventedRoofs: false,
          },
        );
        built = true;
        post(
          {
            id,
            kind: "city",
            ok: true,
            stage: data.stage,
            buildings: city.buildings,
            trees: city.trees,
            roads: city.roads,
            counts: {
              features: data.features.length,
              tiles: data.tiles.loaded,
              missingTiles: data.tiles.missing.length,
              volumes: city.volumes.length,
              barriers: city.barriers.length,
              trees: city.trees.length,
              roads: city.roadCount,
              buildMs: Math.round(now() - startedAt),
              heightsZoom: planned.zoom,
            },
            groundM: data.groundM,
          },
          transferables([...city.buildings, ...city.roads]),
        );
        if (water) postWater(id, data, city.waterPillars);
        releaseWrites();
        void source.trimStoredCells();
      },
    });
    const mine = current;
    if (mine === null || mine.id !== id) {
      load.abort();
      return;
    }
    mine.load = load;
    void load.firstPass.then((pass) => {
      if (current?.id === id) post({ id, kind: "settled", ...pass }, []);
    });
    const report = await load.finished;
    if (current?.id !== id) return;
    releaseWrites();
    if (!built && report.outcome === "settled") {
      post(
        {
          id,
          kind: "city",
          ok: false,
          message: noCityMessage(report),
        },
        [],
      );
    }
    post({ id, kind: "finished", ...report }, []);
  };

  const load = (message: LoadMessage) => {
    const { id, target, zoom, deepZoom, heightsUrl } = message;
    stopCurrent();
    const releaseWrites = cacheWrites.hold();
    current = { id, load: null, probe: new AbortController(), releaseWrites };
    let heights: CityHeightsSpec;
    let deep: CityHeightsSpec | null = null;
    try {
      if (!(Number.isFinite(target?.lat) && Number.isFinite(target?.lng))) {
        throw new RangeError(
          `a city needs a finite target, got ${JSON.stringify(target)}`,
        );
      }
      const url = heightsUrl ?? osm.TERRARIUM_URL_TEMPLATE;
      heights = cityHeights(zoom, url);
      if (deepZoom !== undefined && deepZoom > zoom) {
        deep = cityHeights(deepZoom, url);
      }
    } catch (error) {
      releaseWrites();
      current = null;
      post({ id, kind: "city", ok: false, message: messageOf(error) }, []);
      post({ id, kind: "finished", outcome: "invalid-target" }, []);
      return;
    }
    start(message, heights, deep, releaseWrites).catch((error: unknown) => {
      if (current?.id !== id) return;
      releaseWrites();
      post({ id, kind: "city", ok: false, message: messageOf(error) }, []);
      post({ id, kind: "finished", outcome: "settled" }, []);
    });
  };

  return {
    handle(data) {
      if (typeof data !== "object" || data === null) return;
      const message = data as { kind?: unknown; id?: unknown };
      if (message.kind === "abort") {
        if (current !== null && current.id === message.id) {
          stopCurrent();
          current = null;
        }
        return;
      }
      if (message.kind === "load") load(data as LoadMessage);
    },
  };
}
