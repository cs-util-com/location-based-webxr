import { describe, expect, it } from "vitest";
import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import { decodeForestTree, forestTreeCount } from "./forest-tile-pack.js";
import {
  buildForestTile,
  forestTileCentre,
  forestTileFetchCells,
  forestTileKey,
  forestTileReachBounds,
  forestTilesAround,
  type ForestTileOptions,
} from "./forest-tiles.js";

import {
  createForestProvider,
  FOREST_CACHE_BYTES,
  type ForestProvider,
  type ForestTileReply,
  type ForestWorld,
} from "./forest-provider.js";

/**
 * The provider's pure core, run on a hand-driven event loop: `schedule` puts
 * a macrotask on `loop`, and `drain` runs the loop until it is empty, the way
 * a worker would between messages. No timers, so each test sees exactly
 * which task ran when.
 */
const BASE: LatLng = { lat: 50.0003, lng: 8.0004 };
const KEY = forestTileKey(BASE.lat, BASE.lng);
const frame = enuFrameAt(forestTileCentre(KEY));
const at = (x: number, y: number): LatLng => frame.toLatLng({ x, y });

/** One wood, 3 km square, around the base tile. */
const WOOD: OsmFeature = {
  type: "way",
  id: 1,
  tags: { landuse: "forest" },
  geometry: [
    at(-1500, -1500),
    at(1500, -1500),
    at(1500, 1500),
    at(-1500, 1500),
    at(-1500, -1500),
  ],
};

/** A window that holds every tile near the base. */
const WIDE = { south: 49.9, west: 7.9, north: 50.1, east: 8.1 };

/** The key `n` tiles east of the base tile. */
function east(n: number): string {
  const [z, x, y] = KEY.split("/").map(Number);
  return `${z}/${x! + n}/${y}`;
}

interface Harness {
  readonly provider: ForestProvider;
  readonly world: {
    busy: boolean;
    stamp: number;
    lift: number;
    window: typeof WIDE | undefined;
    missing: Set<string>;
    generation: Map<string, number>;
    featuresVersion: number;
    features: OsmFeature[];
  };
  readonly loop: (() => void)[];
  /** The tiles built, in order. */
  readonly built: string[];
  drain(): void;
}

function harness(
  cacheBytes?: number,
  tileOptions: ForestTileOptions = {},
): Harness {
  const world: Harness["world"] = {
    busy: false,
    stamp: 1,
    lift: 0,
    window: WIDE,
    missing: new Set(),
    generation: new Map(),
    featuresVersion: 1,
    features: [WOOD],
  };
  const view: ForestWorld = {
    busy: () => world.busy,
    featuresVersion: () => world.featuresVersion,
    features: () => world.features,
    generationOf: (cell) =>
      world.missing.has(cell) ? undefined : (world.generation.get(cell) ?? 1),
    heights: () => ({
      stamp: world.stamp,
      heightAt: (lat) => world.lift + (lat - 50) * 1000,
    }),
    window: () => world.window,
  };
  const loop: (() => void)[] = [];
  const built: string[] = [];
  let clock = 0;
  const provider = createForestProvider({
    world: view,
    tileOptions,
    schedule: (run) => loop.push(run),
    now: () => (clock += 5),
    ...(cacheBytes === undefined ? {} : { cacheBytes }),
    onBuilt: (key) => built.push(key),
  });
  return {
    provider,
    world,
    loop,
    built,
    drain() {
      for (let guard = 0; loop.length > 0; guard++) {
        if (guard > 1000) throw new Error("the loop does not settle");
        loop.shift()!();
      }
    },
  };
}

/** Requests `key` and drains the loop; the reply, settled. */
async function ask(h: Harness, key = KEY): Promise<ForestTileReply> {
  const reply = h.provider.request(key, 0);
  h.drain();
  return reply;
}

function okTile(reply: ForestTileReply) {
  if (reply.status !== "ok") throw new Error(`not ok: ${reply.status}`);
  return reply;
}

describe("the default cache bound", () => {
  // WHY THIS TEST MATTERS. A page that asks for more tiles than the cache
  // holds evicts the first while the last are built, and builds them all over
  // again on the next heightfield. 4800 m is the widest radius the demo's link
  // asks for; the sizes and the number of a place's tiles change with its
  // latitude, so one place does not prove the bound.
  it.each([0, 25, 50, 65])(
    "holds every tile of an all-forest place at %i degrees out to 4800 m",
    (lat) => {
      const centre: LatLng = { lat: lat + 0.0003, lng: 8.0004 };
      const key = forestTileKey(centre.lat, centre.lng);
      const around = enuFrameAt(forestTileCentre(key));
      const corner = (x: number, y: number) => around.toLatLng({ x, y });
      const wood: OsmFeature = {
        ...WOOD,
        geometry: [
          corner(-1500, -1500),
          corner(1500, -1500),
          corner(1500, 1500),
          corner(-1500, 1500),
          corner(-1500, -1500),
        ],
      };
      const result = buildForestTile(key, {
        features: [wood],
        heightAt: () => 0,
        loadedCells: { has: () => true },
        window: {
          south: centre.lat - 1,
          north: centre.lat + 1,
          west: centre.lng - 1,
          east: centre.lng + 1,
        },
      });
      if (result.status !== "ok") throw new Error(result.status);
      const tileBytes = result.tile.words.byteLength;
      expect(tileBytes).toBeGreaterThan(4000);
      const tiles = forestTilesAround(centre, 4800).length;
      expect(tiles * tileBytes).toBeLessThanOrEqual(FOREST_CACHE_BYTES);
    },
  );
});

describe("forest provider: readiness and the cache", () => {
  // WHY: a tile built while a neighbouring fetch cell is still loading would
  // miss that cell's roads and houses, so its trees would stand on a road
  // and differ from the same tile built later. It must answer not-ready,
  // and once the cell loads give exactly the bytes a fully loaded world gives.
  it("answers not-ready while a covering cell loads, then the full bytes", async () => {
    const h = harness();
    const cell = forestTileFetchCells(KEY)[0]!;
    h.world.missing.add(cell);
    const first = await ask(h);
    expect(first).toEqual({ status: "not-ready", missingCells: [cell] });
    h.world.missing.clear();
    const late = okTile(await ask(h));
    const fresh = okTile(await ask(harness()));
    expect(late.source).toBe("built");
    expect(late.tile.words).toEqual(fresh.tile.words);
    expect(forestTreeCount(late.tile.words)).toBeGreaterThan(100);
  });

  // WHY: the cache key holds each covering cell's load generation, so a
  // cell that reloads (newer data) must make the cached tile stale and be
  // built again, not served from the cache with the old data's trees.
  it("builds again when a covering cell reloads", async () => {
    const h = harness();
    expect(okTile(await ask(h)).source).toBe("built");
    expect(okTile(await ask(h)).source).toBe("cached");
    h.world.generation.set(forestTileFetchCells(KEY)[0]!, 2);
    expect(okTile(await ask(h)).source).toBe("built");
    expect(h.built).toEqual([KEY, KEY]);
  });

  // WHY: the worker transfers each reply's buffer to the page, which
  // detaches it. If the reply shared the cache's buffer, the next request
  // for the tile would read a detached, empty array.
  it("keeps the cached buffer usable after a reply's copy is transferred", async () => {
    const h = harness();
    const first = okTile(await ask(h));
    const moved = structuredClone(first.tile.words, {
      transfer: [first.tile.words.buffer],
    });
    expect(first.tile.words.byteLength).toBe(0);
    const again = okTile(await ask(h));
    expect(again.source).toBe("cached");
    expect(again.tile.words).toEqual(moved);
  });

  // WHY: a new heightfield must not regenerate every tile (about 30 ms
  // each); the cached tile is re-heighted, its trees in the same places on
  // the new ground.
  it("re-heights a cached tile on a new heightfield, without building it", async () => {
    const h = harness();
    const first = okTile(await ask(h));
    h.world.stamp = 2;
    h.world.lift = 7;
    const again = okTile(await ask(h));
    expect(again.source).toBe("reheighted");
    expect(h.built).toEqual([KEY]);
    const a = decodeForestTree(first.tile.words, 3);
    const b = decodeForestTree(again.tile.words, 3);
    expect([b.x, b.y]).toEqual([a.x, a.y]);
    expect(b.groundM - a.groundM).toBeCloseTo(7, 3);
    expect(okTile(await ask(h)).source).toBe("cached");
  });

  // WHY: the cache is bounded by bytes, not by tile count: an orchard tile
  // is several times a wood tile. The oldest-used tiles go first.
  it("evicts the least recently used tiles past its byte bound", async () => {
    const one = okTile(await ask(harness())).tile.words.byteLength;
    const h = harness(one * 2.5);
    await ask(h, KEY);
    await ask(h, east(1));
    await ask(h, KEY);
    await ask(h, east(2));
    expect(h.provider.cacheBytes()).toBeLessThanOrEqual(one * 2.5);
    expect(okTile(await ask(h, KEY)).source).toBe("cached");
    expect(okTile(await ask(h, east(1))).source).toBe("built");
  });

  // WHY: a tile not wholly inside the worker's terrain window would stand
  // trees on ground that is not drawn. It is answered at once, never built,
  // and with no window at all nothing is.
  it("answers outside-window for a tile beyond the window", async () => {
    const h = harness();
    const box = forestTileReachBounds(KEY);
    h.world.window = { ...box, east: (box.west + box.east) / 2 };
    expect(await ask(h)).toEqual({ status: "outside-window" });
    h.world.window = undefined;
    expect(await ask(h)).toEqual({ status: "outside-window" });
    expect(h.built).toEqual([]);
  });

  // WHY: a tile cached under an earlier window must not be served once the
  // window has moved off it: its trees would stand on ground no longer
  // drawn, and a fresh provider would refuse the same tile. A cache hit is
  // checked against the current window like a build.
  it("refuses a cached tile once the window moved off it", async () => {
    const h = harness();
    expect(okTile(await ask(h)).source).toBe("built");
    const box = forestTileReachBounds(KEY);
    h.world.window = { ...box, east: (box.west + box.east) / 2 };
    expect(await ask(h)).toEqual({ status: "outside-window" });
    h.world.window = WIDE;
    expect(okTile(await ask(h)).source).toBe("cached");
    expect(h.built).toEqual([KEY]);
  });

  // WHY: the features are indexed once per data change, not per tile; a
  // tile asked after new data arrives must see the new features.
  it("re-indexes the features when the data changes", async () => {
    const h = harness();
    h.world.features = [];
    expect(forestTreeCount(okTile(await ask(h)).tile.words)).toBe(0);
    h.world.features = [WOOD];
    h.world.featuresVersion = 2;
    h.world.generation.set(forestTileFetchCells(KEY)[0]!, 2);
    expect(forestTreeCount(okTile(await ask(h)).tile.words)).toBeGreaterThan(
      100,
    );
  });
});

describe("forest provider: parks and cemeteries without trees", () => {
  const park = (id: number, x: number): OsmFeature => ({
    type: "way",
    id,
    tags: { leisure: "park" },
    geometry: [
      at(x - 100, -100),
      at(x + 100, -100),
      at(x + 100, 100),
      at(x - 100, 100),
      at(x - 100, -100),
    ],
  });
  const TREES = Array.from({ length: 30 }, (_, i): OsmFeature => ({
    type: "node",
    id: 50 + i,
    tags: { natural: "tree" },
    position: at(-90 + i * 6, 0),
  }));

  // WHY: the generations of a tile's own cells do not change when a cell
  // beside it brings the trees of a park that reaches into both, so without
  // the park in the key the tile kept its invented trees for good. A change
  // in a park elsewhere must not cost a build.
  it("builds a cached tile again only when its own park has trees now", async () => {
    const h = harness(undefined, { parkTrees: true });
    const [here, far] = [park(1, 0), park(2, 1500)];
    h.world.features = [here, far];
    const first = okTile(await ask(h));
    expect(forestTreeCount(first.tile.words)).toBeGreaterThan(0);

    h.world.features = [here];
    h.world.featuresVersion = 2;
    expect(okTile(await ask(h)).source).toBe("cached");

    h.world.features = [here, ...TREES];
    h.world.featuresVersion = 3;
    const late = okTile(await ask(h));
    expect(late.source).toBe("built");
    expect(forestTreeCount(late.tile.words)).toBe(0);
  });

  // WHY: the page asks a drawn tile again only when the reply says that it
  // can still change. Never said, the trees stay; always said, every arrival
  // asks for every tile.
  it("calls a tile provisional while a cell of its park is missing", async () => {
    const wide: OsmFeature = {
      ...(park(1, 0) as OsmFeature & { type: "way" }),
      geometry: [
        at(-100, -100),
        at(3000, -100),
        at(3000, 100),
        at(-100, 100),
        at(-100, -100),
      ],
    };
    const beyond = at(3000, 0);
    const cell = forestTileFetchCells(
      forestTileKey(beyond.lat, beyond.lng),
    )[0]!;
    const h = harness(undefined, { parkTrees: true });
    h.world.features = [wide];
    h.world.missing.add(cell);
    expect(okTile(await ask(h)).provisional).toBe(true);
    h.world.missing.clear();
    expect(okTile(await ask(h)).provisional).toBe(false);
    // Without trees in parks no park can change a tile.
    const plain = harness();
    plain.world.features = [wide];
    plain.world.missing.add(cell);
    expect(okTile(await ask(plain)).provisional).toBe(false);
  });
});

describe("forest provider: the queue below mesh and terrain jobs", () => {
  // WHY: forest tiles share the one worker with the mesh build. A mesh
  // request that arrives behind a run of forest jobs must wait for at most
  // the one tile already running, or a click would stall behind the forest.
  it("lets a mesh request in after at most one tile", async () => {
    const h = harness();
    const replies = [0, 1, 2, 3, 4].map((n) => h.provider.request(east(n), n));
    let tilesBeforeMesh = -1;
    h.loop.push(() => {
      tilesBeforeMesh = h.built.length;
    });
    h.drain();
    await Promise.all(replies);
    expect(tilesBeforeMesh).toBeLessThanOrEqual(1);
    expect(h.built).toHaveLength(5);
  });

  // WHY: a mesh build awaits a tile load and the terrain gate; a forest
  // tile run in those gaps would stretch the build the user waits for. While
  // the busy flag is set no tile starts, and the queue resumes when it clears.
  it("runs no tile in an awaiting build's gaps, and resumes after it", async () => {
    const h = harness();
    const replies = [0, 1, 2].map((n) => h.provider.request(east(n), n));
    const during: number[] = [];
    let release!: () => void;
    const tileLoad = new Promise<void>((done) => h.loop.push(done));
    const terrainGate = new Promise<void>((done) => (release = done));
    h.loop.unshift(() => {
      h.world.busy = true;
      void (async () => {
        await tileLoad;
        during.push(h.built.length);
        h.loop.push(() => release());
        await terrainGate;
        during.push(h.built.length);
        h.world.busy = false;
        h.provider.resume();
      })();
    });
    for (let guard = 0; h.loop.length > 0 && guard < 100; guard++) {
      h.loop.shift()!();
      await Promise.resolve();
      await Promise.resolve();
    }
    h.drain();
    await Promise.all(replies);
    expect(during).toEqual([0, 0]);
    expect(h.built).toHaveLength(3);
  });

  // WHY: the page asks the nearest tiles first (a smaller priority), so the
  // trees around the user arrive before the far ones whatever the order of
  // the requests.
  it("builds the smallest priority first", async () => {
    const h = harness();
    const replies = [
      h.provider.request(east(3), 3),
      h.provider.request(east(1), 1),
      h.provider.request(east(2), 2),
    ];
    h.drain();
    await Promise.all(replies);
    expect(h.built).toEqual([east(1), east(2), east(3)]);
  });

  // WHY: the camera moves on and the page cancels the tiles it no longer
  // wants; a cancelled tile must never be built, or the worker spends its
  // time on trees nobody will draw.
  it("never builds a cancelled request, and rejects it as aborted", async () => {
    const h = harness();
    const stop = new AbortController();
    const dropped = h.provider.request(east(1), 1, stop.signal);
    const kept = h.provider.request(east(2), 2);
    stop.abort();
    h.drain();
    await expect(dropped).rejects.toMatchObject({ name: "AbortError" });
    await kept;
    expect(h.built).toEqual([east(2)]);
  });

  // WHY: a fetch cell beyond what the user reached never loads, so its tile
  // must be answered (not-ready) rather than queued for good; otherwise the
  // page's "ready" would never be reached.
  it("answers a tile over a never-loading cell at once", async () => {
    const h = harness();
    for (const cell of forestTileFetchCells(KEY)) h.world.missing.add(cell);
    const reply = await ask(h);
    expect(reply.status).toBe("not-ready");
    expect(h.built).toEqual([]);
  });
});
