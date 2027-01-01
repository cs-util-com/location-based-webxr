import { describe, expect, it } from "vitest";

import {
  createCityWorkerCore,
  type CityWorkerDeps,
} from "./globe-city-worker-core.js";

const TERRARIUM = "https://example.test/terrarium/{z}/{x}/{y}.png";
const RELIEF = "https://relief.test/{z}/{x}/{y}.png";

/** A promise with its resolve and reject handed out. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** A load's final report, as the library's `finished` resolves it. */
interface Report {
  outcome: string;
  missingTiles: unknown[];
  missingHeights?: number;
}

/** One building chunk with its own buffers (a mesh, colours). */
function chunk() {
  return {
    mesh: {
      positions: new Float32Array(9),
      normals: new Float32Array(9),
      indices: new Uint32Array(3),
    },
    colors: new Float32Array(9),
  };
}

/** A city's water with buffers of its own. */
const waterMesh = () => ({
  surface: {
    positions: new Float32Array(9),
    waves: new Float32Array(3),
    shoreM: new Float32Array(3),
    surf: new Float32Array(3),
    flow: new Float32Array(6),
    wake: new Float32Array(3),
    indices: new Uint32Array(3),
    blocks: new Float32Array(4),
  },
  jets: [],
  box: { minX: -2400, minY: -2400, maxX: 2400, maxY: 2400 },
});

/**
 * The Osm library's city API as recording fakes: each `loadCityData` is
 * kept with its options, so a test delivers data, settles the first pass
 * and finishes the load by hand.
 */
function fakes() {
  const posted: { message: Record<string, unknown>; transfer: unknown[] }[] =
    [];
  const loads: {
    plan: unknown;
    options: Record<string, unknown>;
    aborted: boolean;
    firstPass: ReturnType<typeof deferred<Record<string, unknown>>>;
    finished: ReturnType<typeof deferred<Report>>;
  }[] = [];
  const plans: { target: unknown; heights: unknown }[] = [];
  const built: unknown[] = [];
  /** Each water built, with what it was built from. */
  const waters: Record<string, unknown>[] = [];
  const pillars = [{ x: 1, y: 2 }];
  const sourceOptions: unknown[] = [];
  /** Each city tile asked of the source, answered by hand. */
  const tiles: {
    tile: string;
    signal: AbortSignal | undefined;
    answer: ReturnType<typeof deferred<unknown>>;
  }[] = [];
  /** For each clean-up of old stored cells: the loads holding writes then. */
  const trims: number[] = [];
  /** How many loads keep the cache writes back right now. */
  let holds = 0;
  class WriteHold {
    readonly turn = () => Promise.resolve();
    hold() {
      let held = true;
      holds++;
      return () => {
        if (held) holds--;
        held = false;
      };
    }
  }
  let stores = 0;
  const store = deferred<unknown>();
  const shared = chunk();
  /** The heights' fetches: each URL with its signal, answered by `answer`. */
  const asked: { url: string; signal: AbortSignal | null | undefined }[] = [];
  const net = {
    answer: (url: string): Promise<Response> | Response => {
      void url;
      return new Response(null, { status: 200 });
    },
  };
  const heightFetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    asked.push({ url, signal: init?.signal });
    return Promise.resolve(net.answer(url));
  };
  const deps: CityWorkerDeps = {
    post: (message, transfer) => {
      posted.push({ message: message as Record<string, unknown>, transfer });
    },
    openStore: () => {
      stores++;
      return store.promise;
    },
    userAgent: "test-agent",
    now: () => 0,
    osm: {
      WriteHold,
      TERRAIN_EXTENT_M: 3000,
      TERRARIUM_URL_TEMPLATE: TERRARIUM,
      cityDataPlan: (target, options) => {
        plans.push({ target, heights: options.heights });
        const z = options.heights.zoom;
        return {
          target,
          overpassTiles: ["inner", "outer"],
          heightUrls: [`h/${z}/0`, `h/${z}/1`, `h/${z}/2`],
        };
      },
      createCityTileSource: (_store, options) => {
        sourceOptions.push(options);
        return {
          fetchTile: (tile, options) => {
            const answer = deferred<unknown>();
            tiles.push({ tile, signal: options?.signal, answer });
            return answer.promise;
          },
          trimStoredCells: () => {
            trims.push(holds);
            return Promise.resolve();
          },
        };
      },
      createCachingTileFetch: () => heightFetch,
      browserPngDecoder: () => ({ decode: true }),
      buildCity: (_features, _ground, options) => {
        built.push(options);
        return {
          buildings: [shared, chunk()],
          trees: [],
          roads: [shared],
          volumes: [1, 2, 3],
          barriers: [],
          roadCount: 1,
          waterPillars: pillars,
        };
      },
      buildCityWater: (job) => {
        waters.push(job);
        return waterMesh();
      },
      loadCityData: (plan, options) => {
        const load = {
          plan,
          options: options as unknown as Record<string, unknown>,
          aborted: false,
          firstPass: deferred<Record<string, unknown>>(),
          finished: deferred<Report>(),
        };
        loads.push(load);
        return {
          firstPass: load.firstPass.promise,
          finished: load.finished.promise,
          abort: () => {
            load.aborted = true;
          },
        };
      },
    },
  };
  return {
    deps,
    posted,
    loads,
    plans,
    built,
    waters,
    pillars,
    sourceOptions,
    tiles,
    trims,
    store,
    asked,
    net,
    heightFetch,
    stores: () => stores,
    holds: () => holds,
    kinds: () =>
      posted.map(
        (p) => `${String(p.message["kind"])} ${String(p.message["id"])}`,
      ),
  };
}

/** Lets the queued promise reactions run. */
const settle = () => new Promise((r) => setTimeout(r, 0));

const MUNICH = { lat: 48.137, lng: 11.575 };

describe("createCityWorkerCore", () => {
  // Why: the city's whole conversation with the page. One load reads the
  // relief's own heights, delivers each built stage with its buffers
  // handed over (once each, a shared buffer too), then says when every job
  // was tried once and when it finished; each reply carries the load's id
  // so the page drops a superseded one.
  it("loads on the relief's heights and replies progress, city, settled and finished", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    core.handle({
      kind: "load",
      id: 1,
      target: MUNICH,
      zoom: 12,
      heightsUrl: RELIEF,
    });
    f.store.resolve({ store: true });
    await settle();
    expect(f.plans[0]?.heights).toEqual({ urlTemplates: [RELIEF], zoom: 12 });
    const load = f.loads[0];
    if (!load) throw new Error("no load");
    expect(load.options["firstRings"]).toBe(1);
    (load.options["onProgress"] as (...a: unknown[]) => void)(
      { jobs: 1 },
      0.5,
      0.25,
    );
    (load.options["onData"] as (d: unknown) => void)({
      stage: "first",
      features: [{}, {}],
      ground: {},
      window: { south: 48.1, west: 11.5, north: 48.2, east: 11.6 },
      tiles: { loaded: 4, missing: ["t"] },
      groundM: 515.5,
    });
    // The build window is the delivery's, and the worker builds nothing the
    // globe would not draw.
    expect(f.built).toEqual([
      {
        withinM: 3000,
        roads: true,
        window: { south: 48.1, west: 11.5, north: 48.2, east: 11.6 },
        // The globe draws no street furniture, so it builds none: the
        // library default is all four kinds.
        furniture: [],
        // Invented roofs more than double a warm delivery (the tiles
        // cached, so the build is the delivery; measured in the library's
        // globe-invented-roofs bench), so the globe builds flat tops.
        inventedRoofs: false,
      },
    ]);
    // The Tour Editor builds through this core and has no land-use tint and
    // no colour scheme. toEqual ignores an undefined key, so the absence
    // is pinned by name: the editor neither pays for a raster nor
    // changes colour.
    expect(f.built[0]).not.toHaveProperty("groundTint");
    expect(f.built[0]).not.toHaveProperty("colours");
    load.firstPass.resolve({ outcome: "settled" });
    await settle();
    load.finished.resolve({
      outcome: "settled",
      missingTiles: [],
      missingHeights: 0,
    });
    await settle();
    expect(f.kinds()).toEqual([
      "progress 1",
      "city 1",
      "settled 1",
      "finished 1",
    ]);
    const city = f.posted[1];
    expect(city?.message["ok"]).toBe(true);
    expect(city?.message["groundM"]).toBe(515.5);
    expect(city?.message["counts"]).toMatchObject({
      features: 2,
      tiles: 4,
      missingTiles: 1,
      volumes: 3,
      roads: 1,
    });
    // Two chunks of three buffers plus a colour array, the shared one once.
    expect(city?.transfer).toHaveLength(8);
    expect(new Set(city?.transfer).size).toBe(8);
  });

  // Why: a new place supersedes the old load (stopped, its late replies
  // dropped), and the store is opened once for the worker's life.
  it("stops the load before for a new one and drops its late replies", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    core.handle({ kind: "load", id: 1, target: MUNICH, zoom: 12 });
    f.store.resolve({});
    await settle();
    core.handle({ kind: "load", id: 2, target: MUNICH, zoom: 12 });
    await settle();
    expect(f.loads[0]?.aborted).toBe(true);
    expect(f.stores()).toBe(1);
    // Without a heightsUrl the worker reads AWS Terrarium.
    expect(f.plans[1]?.heights).toEqual({
      urlTemplates: [TERRARIUM],
      zoom: 12,
    });
    f.loads[0]?.finished.resolve({ outcome: "aborted", missingTiles: [] });
    f.loads[0]?.firstPass.resolve({ outcome: "aborted" });
    await settle();
    expect(f.kinds()).toEqual([]);
  });

  // Why: an abort stops only the load it names.
  it("aborts the named load only", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    core.handle({ kind: "load", id: 1, target: MUNICH, zoom: 12 });
    f.store.resolve({});
    await settle();
    core.handle({ kind: "abort", id: 9 });
    expect(f.loads[0]?.aborted).toBe(false);
    core.handle({ kind: "abort", id: 1 });
    expect(f.loads[0]?.aborted).toBe(true);
  });

  // Why: a load superseded while the store opened never starts.
  it("starts nothing for a load superseded while the store opened", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    core.handle({ kind: "load", id: 1, target: MUNICH, zoom: 12 });
    core.handle({ kind: "load", id: 2, target: MUNICH, zoom: 12 });
    f.store.resolve({});
    await settle();
    expect(f.loads).toHaveLength(1);
    expect(f.plans).toHaveLength(1);
  });

  // Why: no city stands on invented heights: a load that ended without a
  // delivery says why before it finishes.
  it("says why when a load ended without a city", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    core.handle({ kind: "load", id: 3, target: MUNICH, zoom: 12 });
    f.store.resolve({});
    await settle();
    f.loads[0]?.finished.resolve({
      outcome: "settled",
      missingTiles: [],
      missingHeights: 4,
    });
    await settle();
    expect(f.kinds()).toEqual(["city 3", "finished 3"]);
    expect(f.posted[0]?.message).toMatchObject({
      ok: false,
      message: "4 heights missing for the city's window (nothing is built)",
    });
  });

  // Why: bad input from the page is answered, never thrown inside the
  // worker (where nobody would see it): a target that is not finite, a
  // zoom the heights cannot read, and a load that throws.
  it("answers a bad target, a bad zoom and a failing load", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    core.handle({
      kind: "load",
      id: 1,
      target: { lat: NaN, lng: 0 },
      zoom: 12,
    });
    core.handle({ kind: "load", id: 2, target: MUNICH, zoom: 40 });
    expect(f.kinds()).toEqual(["city 1", "finished 1", "city 2", "finished 2"]);
    expect(f.posted[1]?.message["outcome"]).toBe("invalid-target");
    f.deps.osm.loadCityData = () => {
      throw new Error("no network");
    };
    core.handle({ kind: "load", id: 3, target: MUNICH, zoom: 12 });
    f.store.resolve({});
    await settle();
    expect(f.posted.slice(4).map((p) => p.message)).toEqual([
      { id: 3, kind: "city", ok: false, message: "no network" },
      { id: 3, kind: "finished", outcome: "settled" },
    ]);
  });

  // Why: the relief draws its deepest zoom wherever the source has it
  // (Mapterhorn: 14 in much of Europe, 12 everywhere), so a city read at the
  // global zoom stood metres off the ground drawn under it. Where every
  // height tile of the city's window answers at the deep zoom, the city
  // reads them there, through the same caching fetch the load then reuses
  // (the probe's tiles are its cache hits), and says which zoom it read.
  it("reads the heights at the deep zoom where every deep tile answers", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    core.handle({
      kind: "load",
      id: 1,
      target: MUNICH,
      zoom: 12,
      deepZoom: 14,
      heightsUrl: RELIEF,
    });
    f.store.resolve({});
    await settle();
    expect(f.asked.map((a) => a.url)).toEqual(["h/14/0", "h/14/1", "h/14/2"]);
    const load = f.loads[0];
    if (!load) throw new Error("no load");
    expect(load.plan).toMatchObject({
      heightUrls: ["h/14/0", "h/14/1", "h/14/2"],
    });
    expect(f.plans.map((p) => p.heights)).toEqual([
      { urlTemplates: [RELIEF], zoom: 14 },
    ]);
    expect(load.options["heightFetch"]).toBe(f.heightFetch);
    (load.options["onData"] as (d: unknown) => void)({
      stage: "first",
      features: [],
      ground: {},
      tiles: { loaded: 1, missing: [] },
      groundM: 520,
    });
    expect(f.posted[0]?.message["counts"]).toMatchObject({ heightsZoom: 14 });
  });

  // Why: one deep tile missing (a 404 where the source has no deep model,
  // or a failed request) and the relief draws that part from the global
  // zoom: the city then reads the global zoom everywhere rather than stand
  // on a patchwork, and a first tile that fails asks no others.
  it("keeps the global zoom where a deep tile is missing or fails", async () => {
    for (const [miss, askedCount] of [
      ["h/14/0", 1],
      ["h/14/2", 3],
    ] as const) {
      for (const failure of ["404", "throws"] as const) {
        const f = fakes();
        f.net.answer = (url) => {
          if (url !== miss) return new Response(null, { status: 200 });
          if (failure === "throws") throw new TypeError("offline");
          return new Response(null, { status: 404 });
        };
        const core = createCityWorkerCore(f.deps);
        core.handle({
          kind: "load",
          id: 1,
          target: MUNICH,
          zoom: 12,
          deepZoom: 14,
          heightsUrl: RELIEF,
        });
        f.store.resolve({});
        await settle();
        expect(f.asked).toHaveLength(askedCount);
        expect(f.loads[0]?.plan).toMatchObject({
          heightUrls: ["h/12/0", "h/12/1", "h/12/2"],
        });
        (f.loads[0]?.options["onData"] as (d: unknown) => void)({
          stage: "first",
          features: [],
          ground: {},
          tiles: { loaded: 1, missing: [] },
          groundM: 520,
        });
        expect(f.posted[0]?.message["counts"]).toMatchObject({
          heightsZoom: 12,
        });
      }
    }
  });

  // Why: hiding the buildings stops their load at once (the page's abort):
  // a load stopped while its deep tiles are asked for calls them off and
  // never starts; a deep zoom at or below the global one asks nothing, and
  // a deep zoom the heights cannot read is answered as a bad one.
  it("calls the deep probe off on abort, and checks the deep zoom", async () => {
    const f = fakes();
    let answer!: (r: Response) => void;
    f.net.answer = () =>
      new Promise<Response>((r) => {
        answer = r;
      });
    const core = createCityWorkerCore(f.deps);
    core.handle({
      kind: "load",
      id: 1,
      target: MUNICH,
      zoom: 12,
      deepZoom: 14,
    });
    f.store.resolve({});
    await settle();
    expect(f.asked).toHaveLength(1);
    core.handle({ kind: "abort", id: 1 });
    expect(f.asked[0]?.signal?.aborted).toBe(true);
    answer(new Response(null, { status: 200 }));
    await settle();
    expect(f.loads).toHaveLength(0);
    expect(f.posted).toEqual([]);

    const g = fakes();
    const other = createCityWorkerCore(g.deps);
    other.handle({
      kind: "load",
      id: 2,
      target: MUNICH,
      zoom: 12,
      deepZoom: 12,
    });
    g.store.resolve({});
    await settle();
    expect(g.asked).toEqual([]);
    expect(g.plans.map((p) => p.heights)).toEqual([
      { urlTemplates: [TERRARIUM], zoom: 12 },
    ]);
    other.handle({
      kind: "load",
      id: 3,
      target: MUNICH,
      zoom: 12,
      deepZoom: 16,
    });
    expect(
      g.posted.map((p) => p.message["outcome"] ?? p.message["kind"]),
    ).toEqual(["city", "invalid-target"]);
  });

  /** A load at the deep zoom whose height tiles are not answered yet. */
  async function probing() {
    const f = fakes();
    const heights = deferred<Response>();
    f.net.answer = () => heights.promise;
    const core = createCityWorkerCore(f.deps);
    core.handle({
      kind: "load",
      id: 1,
      target: MUNICH,
      zoom: 12,
      deepZoom: 14,
    });
    expect(f.tiles).toEqual([]);
    f.store.resolve({});
    await settle();
    const heightsArrive = async () => {
      heights.resolve(new Response(null, { status: 200 }));
      await settle();
    };
    /** The load's own ask of a tile, as the library makes it. */
    const loadAsks = (tile: string) => {
      const source = f.loads[0]?.options["source"] as {
        fetchTile(tile: string, options: object): Promise<unknown>;
      };
      return source.fetchTile(tile, { signal: new AbortController().signal });
    };
    return { f, core, heightsArrive, loadAsks };
  }

  // Why: the deep height tiles are megabytes, and the city's first file
  // (megabytes too) depends on none of them. Asked for after the last of
  // them, it arrives when the camera has already landed on empty ground, so
  // it is asked for beside the first, and the load reads that same answer: a
  // second request would download it twice.
  it("asks for the city's first tile beside the deep heights, once", async () => {
    const { f, heightsArrive, loadAsks } = await probing();
    expect(f.loads).toHaveLength(0);
    expect(f.tiles.map((t) => t.tile)).toEqual(["inner"]);
    await heightsArrive();
    const asked = loadAsks("inner");
    expect(f.tiles).toHaveLength(1);
    f.tiles[0]?.answer.resolve({ tile: "inner" });
    await expect(asked).resolves.toEqual({ tile: "inner" });
    // Every later ask is the source's own: the other tiles and a retry.
    void loadAsks("outer");
    void loadAsks("inner");
    expect(f.tiles.map((t) => t.tile)).toEqual(["inner", "outer", "inner"]);
  });

  // Why: a tile neither the host nor the map servers could give counts as
  // the load's first try, which the library repeats after a pause. Asking
  // again at once would send the public map servers a request more.
  it("hands the load a first tile that failed as its first try", async () => {
    const { f, heightsArrive, loadAsks } = await probing();
    f.tiles[0]?.answer.reject(new Error("the race failed"));
    await heightsArrive();
    await expect(loadAsks("inner")).rejects.toThrow("the race failed");
    expect(f.tiles).toHaveLength(1);
  });

  // Why: a city hidden or replaced by another tour's must leave no download
  // of megabytes running, before the load has started and after it.
  it("calls the first tile's request off with its load", async () => {
    for (const started of [false, true]) {
      const { f, core, heightsArrive } = await probing();
      if (started) await heightsArrive();
      expect(f.loads).toHaveLength(started ? 1 : 0);
      expect(f.tiles[0]?.signal?.aborted).toBe(false);
      core.handle({ kind: "abort", id: 1 });
      expect(f.tiles[0]?.signal?.aborted).toBe(true);
    }
  });

  // Why: a load stopped before the store opened never wanted a tile.
  it("asks for no tile when stopped before the store opened", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    core.handle({
      kind: "load",
      id: 1,
      target: MUNICH,
      zoom: 12,
      deepZoom: 14,
    });
    core.handle({ kind: "abort", id: 1 });
    f.store.resolve({});
    await settle();
    expect(f.tiles).toEqual([]);
    expect(f.asked).toEqual([]);
  });

  // Why: a tile is tens of MB of text once it is stored, and the worker has
  // one thread: a write before the first built city would delay the picture.
  // Held for longer than the load needs, nothing would ever be stored.
  it("holds the cache writes until the first city is built", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    core.handle({ kind: "load", id: 1, target: MUNICH, zoom: 12 });
    expect(f.holds()).toBe(1);
    f.store.resolve({});
    await settle();
    expect(f.holds()).toBe(1);
    const data = {
      stage: "first",
      features: [],
      ground: {},
      tiles: { loaded: 1, missing: [] },
      groundM: 520,
    };
    const onData = f.loads[0]?.options["onData"] as (d: unknown) => void;
    onData(data);
    expect(f.holds()).toBe(0);
    onData(data);
    expect(f.holds()).toBe(0);
  });

  // Why: a load that ends without a city would otherwise keep the writes of
  // every later one back for the worker's life.
  it("lets the cache writes go when a load is stopped, refused, fails or ends", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    f.store.resolve({});
    core.handle({ kind: "load", id: 1, target: MUNICH, zoom: 12 });
    core.handle({ kind: "load", id: 2, target: MUNICH, zoom: 12 });
    expect(f.holds()).toBe(1);
    core.handle({ kind: "abort", id: 2 });
    expect(f.holds()).toBe(0);
    core.handle({ kind: "load", id: 3, target: MUNICH, zoom: 40 });
    expect(f.holds()).toBe(0);
    core.handle({ kind: "load", id: 4, target: MUNICH, zoom: 12 });
    await settle();
    f.loads[0]?.finished.resolve({ outcome: "settled", missingTiles: [] });
    await settle();
    expect(f.holds()).toBe(0);
    f.deps.osm.loadCityData = () => {
      throw new Error("no network");
    };
    core.handle({ kind: "load", id: 5, target: MUNICH, zoom: 12 });
    expect(f.holds()).toBe(1);
    await settle();
    expect(f.holds()).toBe(0);
  });

  // Why: nothing else would ever delete an old map cell from the browser's
  // store. The source keeps what it was asked for, and does it once, so the
  // core only has to call it late enough: never before the first picture, and
  // not for a load that brought none.
  it("lets the source delete old stored cells once a city is built", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    f.store.resolve({});
    core.handle({ kind: "load", id: 1, target: MUNICH, zoom: 12 });
    await settle();
    f.loads[0]?.finished.resolve({ outcome: "settled", missingTiles: [] });
    await settle();
    expect(f.trims).toEqual([]);
    core.handle({ kind: "load", id: 2, target: MUNICH, zoom: 12 });
    await settle();
    expect(f.trims).toEqual([]);
    (f.loads[1]?.options["onData"] as (d: unknown) => void)({
      stage: "first",
      features: [],
      ground: {},
      tiles: { loaded: 1, missing: [] },
      groundM: 520,
    });
    expect(f.trims).toEqual([0]);
  });

  // Why: the source holds the tiles whose write has not ended. A new one per
  // load would download a tile again that the load before has just fetched.
  it("asks every load's tiles through one source", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    f.store.resolve({});
    core.handle({ kind: "load", id: 1, target: MUNICH, zoom: 12 });
    await settle();
    core.handle({ kind: "load", id: 2, target: MUNICH, zoom: 12 });
    await settle();
    expect(f.sourceOptions).toHaveLength(1);
    expect(f.loads[1]?.options["source"]).toBe(f.loads[0]?.options["source"]);
  });

  // Why: anything that is not a load or an abort is ignored.
  it("ignores other messages", () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    core.handle(null);
    core.handle("load");
    core.handle({ kind: "paint" });
    expect(f.posted).toEqual([]);
  });
});

// Why: the static tile host is an opt-in per app. The worker hands the base
// URL to the library's tile source only when its app passed one, and keeps
// the plain race otherwise, so an app that says nothing changes nothing.
describe("the static tile host opt-in", () => {
  const load = {
    kind: "load",
    id: 1,
    target: MUNICH,
    zoom: 12,
    heightsUrl: RELIEF,
  };

  it("passes the app's static tile host to the tile source", async () => {
    const f = fakes();
    const core = createCityWorkerCore({
      ...f.deps,
      staticTilesBaseUrl: "https://tiles.example.dev",
    });
    core.handle(load);
    f.store.resolve({ store: true });
    await settle();
    expect(f.sourceOptions).toEqual([
      {
        userAgent: "test-agent",
        writeTurn: expect.any(Function) as unknown,
        staticTiles: { baseUrl: "https://tiles.example.dev" },
      },
    ]);
  });

  it("asks for the plain race when the app passed none", async () => {
    const f = fakes();
    const core = createCityWorkerCore(f.deps);
    core.handle(load);
    f.store.resolve({ store: true });
    await settle();
    expect(f.sourceOptions).toEqual([
      {
        userAgent: "test-agent",
        writeTurn: expect.any(Function) as unknown,
      },
    ]);
  });
});

describe("createCityWorkerCore: the water", () => {
  const DATA = {
    stage: "first",
    features: [{}],
    ground: { ground: true },
    grid: { grid: true },
    window: { south: 48.1, west: 11.5, north: 48.2, east: 11.6 },
    tiles: { loaded: 1, missing: [] },
    groundM: 515,
  };
  const delivered = async (
    water: boolean | undefined,
    change: (f: ReturnType<typeof fakes>) => void = () => undefined,
  ) => {
    const f = fakes();
    change(f);
    const core = createCityWorkerCore(f.deps);
    core.handle({ kind: "load", id: 1, target: MUNICH, zoom: 12, water });
    f.store.resolve({});
    await settle();
    (f.loads[0]!.options["onData"] as (d: unknown) => void)(DATA);
    return f;
  };

  // Why: the first picture must not wait for the water, and water laid on
  // other heights than the city's climbs out of its river bed.
  it("comes after the city, on its levelled heights, its buffers handed over", async () => {
    const f = await delivered(true);
    expect(f.kinds()).toEqual(["city 1", "water 1"]);
    expect(f.waters).toEqual([
      {
        features: DATA.features,
        ground: DATA.ground,
        grid: DATA.grid,
        window: DATA.window,
        pillars: f.pillars,
      },
    ]);
    const { message, transfer } = f.posted[1]!;
    const { surface } = message["water"] as ReturnType<typeof waterMesh>;
    expect(message["ok"]).toBe(true);
    expect(new Set(transfer)).toEqual(
      new Set(Object.values(surface).map((a) => a.buffer)),
    );
  });

  // Why: the globe lab draws no water, and would pay for it at every city.
  it("is not built for a page that does not ask", async () => {
    const f = await delivered(undefined);
    expect(f.kinds()).toEqual(["city 1"]);
    expect(f.waters).toEqual([]);
  });

  // Why: thrown out of the delivery, one bad lake would end the whole load.
  it("leaves the city standing when it fails", async () => {
    const f = await delivered(true, ({ deps }) => {
      deps.osm.buildCityWater = () => {
        throw new RangeError("outside the heights");
      };
    });
    expect(f.posted[1]!.message).toEqual({
      id: 1,
      kind: "water",
      ok: false,
      message: "outside the heights",
    });
    f.loads[0]!.finished.resolve({ outcome: "settled", missingTiles: [] });
    await settle();
    expect(f.kinds()).toEqual(["city 1", "water 1", "finished 1"]);
  });
});
