import { describe, expect, it, vi } from "vitest";
import {
  decodeForestTree,
  enuFrameAt,
  forestTileCentre,
  forestTileFetchCells,
  forestTileKey,
  forestTilesAround,
  type ForestTile,
  type LatLng,
  type OsmFeature,
} from "osm-h3";

import { createForestLayer, type ForestDrawer } from "./forest-layer.js";
import {
  createForestProvider,
  type ForestProvider,
} from "./worker/forest-provider.js";

/**
 * The page's forest layer against the worker's real provider core (the
 * fake client calls it directly, so the tiles are the real bytes) and a stub
 * renderer that records what it holds. A small far radius keeps each test at
 * a dozen tiles.
 */
const BASE: LatLng = { lat: 50.0003, lng: 8.0004 };
const KEY = forestTileKey(BASE.lat, BASE.lng);
const frame = enuFrameAt(forestTileCentre(KEY));
const at = (x: number, y: number): LatLng => frame.toLatLng({ x, y });
const FAR_M = 700;
const WOOD: OsmFeature = {
  type: "way",
  id: 1,
  tags: { landuse: "forest" },
  geometry: [
    at(-3000, -3000),
    at(3000, -3000),
    at(3000, 3000),
    at(-3000, 3000),
    at(-3000, -3000),
  ],
};
const WIDE = { south: 49.9, west: 7.9, north: 50.1, east: 8.1 };

interface World {
  stamp: number;
  lift: number;
  window: typeof WIDE | undefined;
  missing: Set<string>;
}

function providerFor(world: World): ForestProvider {
  return createForestProvider({
    world: {
      busy: () => false,
      featuresVersion: () => 1,
      features: () => [WOOD],
      generationOf: (cell) => (world.missing.has(cell) ? undefined : 1),
      heights: () => ({
        stamp: world.stamp,
        heightAt: () => world.lift,
      }),
      window: () => world.window,
    },
    schedule: (run) => setTimeout(run, 0),
    now: () => 0,
  });
}

/** A renderer stub: the tiles it holds, and whether it is shown. */
function stubDrawer() {
  const held = new Map<string, ForestTile>();
  const drawer = {
    held,
    visible: true,
    frames: 0,
    addTile: vi.fn((tile: ForestTile) => void held.set(tile.key, tile)),
    removeTile: vi.fn((key: string) => held.delete(key)),
    setVisible: vi.fn((on: boolean) => void (drawer.visible = on)),
    setFrame: vi.fn(() => void (drawer.frames += 1)),
  };
  return drawer satisfies ForestDrawer;
}

function setup(world: Partial<World> = {}) {
  const w: World = {
    stamp: 1,
    lift: 0,
    window: WIDE,
    missing: new Set(),
    ...world,
  };
  let provider = providerFor(w);
  const asked: string[] = [];
  const client = {
    forestTile: vi.fn((key: string, priority: number, signal: AbortSignal) => {
      asked.push(key);
      return provider.request(key, priority, signal);
    }),
  };
  const drawer = stubDrawer();
  const pane = { dataset: {} as Record<string, string | undefined> };
  const requestRender = vi.fn();
  const onFailure = vi.fn();
  const layer = createForestLayer({
    client,
    drawer,
    pane,
    requestRender,
    farM: FAR_M,
    nearM: 300,
    now: () => 0,
    onFailure,
  });
  return {
    world: w,
    layer,
    drawer,
    pane,
    asked,
    client,
    requestRender,
    onFailure,
    clearCache: () => (provider = providerFor(w)),
  };
}

/** Lets the provider's macrotasks and the replies run until quiet. */
async function settle(layer: { state: string }): Promise<void> {
  for (let i = 0; i < 500; i++) {
    await new Promise((done) => setTimeout(done, 0));
    if (layer.state !== "loading") return;
  }
  throw new Error("the forest layer never settled");
}

function hashOf(tile: ForestTile): string {
  let h = 2166136261;
  for (const word of tile.words) h = Math.imul(h ^ word, 16777619) >>> 0;
  return `${tile.key}:${tile.words.length}:${h}`;
}

const hashes = (held: Map<string, ForestTile>) =>
  [...held.values()].map(hashOf).sort();

describe("forest layer: the switch", () => {
  // WHY: "off" must cost nothing: no draw objects, no worker jobs, also as
  // the camera moves, or switching the forests off would not show the
  // phone's frame time without them.
  it("draws nothing and asks nothing while off, across camera moves", async () => {
    const t = setup();
    t.layer.setEnabled(false);
    t.layer.setTarget(BASE);
    t.layer.setTarget(at(400, 0));
    t.layer.setTarget(at(-900, 300));
    await settle(t.layer);
    expect(t.client.forestTile).not.toHaveBeenCalled();
    expect(t.drawer.held.size).toBe(0);
    expect(t.drawer.visible).toBe(false);
    expect(t.pane.dataset["forests"]).toBe("off");
  });

  // WHY: switching off and on again must bring back exactly the same
  // forest: the same tiles, byte for byte, whether the worker serves them
  // from its cache or builds them again. A tile that differed would show as
  // trees jumping on every toggle.
  it("brings back the same tiles, from the cache and rebuilt", async () => {
    const t = setup();
    t.layer.setTarget(BASE);
    await settle(t.layer);
    const keys = [...t.drawer.held.keys()].sort();
    const first = hashes(t.drawer.held);
    expect(keys).toEqual(forestTilesAround(BASE, FAR_M).sort());

    t.layer.setEnabled(false);
    expect(t.drawer.held.size).toBe(0);
    expect(t.pane.dataset["forests"]).toBe("off");
    t.layer.setEnabled(true);
    await settle(t.layer);
    expect(hashes(t.drawer.held)).toEqual(first);

    t.layer.setEnabled(false);
    t.clearCache();
    t.layer.setEnabled(true);
    await settle(t.layer);
    expect(hashes(t.drawer.held)).toEqual(first);
    expect(t.drawer.visible).toBe(true);
  });

  // WHY: the e2e fixture and the switch wait on `data-forests`; it must go
  // loading while tiles are asked and ready once every wanted tile is
  // drawn, and be off while off.
  it("publishes loading, then ready, and the tile count", async () => {
    const t = setup();
    t.layer.setTarget(BASE);
    expect(t.pane.dataset["forests"]).toBe("loading");
    await settle(t.layer);
    expect(t.pane.dataset["forests"]).toBe("ready");
    expect(t.pane.dataset["forestTiles"]).toBe(String(t.drawer.held.size));
    expect(t.pane.dataset["forestPending"]).toBe("0");
    expect(t.requestRender).toHaveBeenCalled();
  });
});

describe("forest layer: AR and terrain", () => {
  // WHY: in AR the forests are hidden and their worker jobs stop, so the
  // camera feed's frame budget is not spent on trees nobody sees.
  it("pauses: hidden, no requests while paused, resumed after", async () => {
    const t = setup();
    t.layer.setPaused(true);
    t.layer.setTarget(BASE);
    t.layer.setTarget(at(500, 500));
    await settle(t.layer);
    expect(t.client.forestTile).not.toHaveBeenCalled();
    expect(t.drawer.visible).toBe(false);
    t.layer.setPaused(false);
    expect(t.drawer.visible).toBe(true);
    await settle(t.layer);
    expect(t.drawer.held.size).toBeGreaterThan(0);
  });

  // WHY: a re-centred heightfield must move the trees onto the new ground
  // without blanking the forest: every tile stays drawn until its
  // re-heighted replacement arrives, and none is removed in between.
  it("re-heights on a terrain change, keeping each old tile until replaced", async () => {
    const t = setup();
    t.layer.setTarget(BASE);
    await settle(t.layer);
    const count = t.drawer.held.size;
    t.drawer.removeTile.mockClear();
    t.world.stamp = 2;
    t.world.lift = 12;
    t.layer.terrainChanged();
    expect(t.pane.dataset["forests"]).toBe("loading");
    expect(t.drawer.held.size).toBe(count);
    await settle(t.layer);
    expect(t.drawer.removeTile).not.toHaveBeenCalled();
    expect(t.drawer.held.size).toBe(count);
    const grounds = [...t.drawer.held.values()]
      .filter((tile) => tile.words.length > 0)
      .map((tile) => decodeForestTree(tile.words, 0).groundM);
    expect(grounds.length).toBeGreaterThan(0);
    for (const ground of grounds) expect(ground).toBeCloseTo(12, 3);
  });

  // WHY: a re-anchor moves the scene's frame; the renderer must be told,
  // or every tree is drawn where the old frame put it.
  it("hands a new frame to the renderer", () => {
    const t = setup();
    t.layer.setFrame(enuFrameAt(at(5000, 0)));
    expect(t.drawer.frames).toBe(1);
    expect(t.requestRender).toHaveBeenCalled();
  });
});

describe("forest layer: ready is always reachable", () => {
  // WHY: a fetch cell beyond what the user reached never loads, so a tile
  // over it can never be drawn. If it counted as wanted, `data-forests`
  // would never reach ready and every e2e wait would time out. It is
  // pending instead, and drawn once its cell loads and new data arrives.
  it("counts a tile over a never-loading cell as pending, and draws it later", async () => {
    const lone = forestTileFetchCells(KEY);
    const t = setup({ missing: new Set(lone) });
    t.layer.setTarget(BASE);
    await settle(t.layer);
    expect(t.pane.dataset["forests"]).toBe("ready");
    expect(Number(t.pane.dataset["forestPending"])).toBeGreaterThan(0);
    expect(t.drawer.held.has(KEY)).toBe(false);
    t.world.missing.clear();
    t.layer.dataChanged();
    await settle(t.layer);
    expect(t.drawer.held.has(KEY)).toBe(true);
    expect(t.pane.dataset["forestPending"]).toBe("0");
  });

  // WHY: a tile outside the worker's build window would stand on ground
  // that is not drawn; it is never wanted, so it neither blocks ready nor
  // counts as pending.
  it("never wants a tile outside the worker's window", async () => {
    const { south, west, north } = WIDE;
    const t = setup({ window: { south, west, north, east: BASE.lng } });
    t.layer.setTarget(BASE);
    await settle(t.layer);
    expect(t.pane.dataset["forests"]).toBe("ready");
    expect(t.pane.dataset["forestPending"]).toBe("0");
    expect(t.drawer.held.has(KEY)).toBe(false);
    expect(t.drawer.held.size).toBeGreaterThan(0);
  });

  // WHY: a tile whose generation fails must surface (the switch reverts on
  // it) and must not hold the layer in loading for good.
  it("reports a failed tile and still settles", async () => {
    const t = setup();
    t.client.forestTile.mockImplementationOnce(() =>
      Promise.reject(new Error("bad height")),
    );
    t.layer.setTarget(BASE);
    await settle(t.layer);
    expect(t.onFailure).toHaveBeenCalledOnce();
    expect(t.pane.dataset["forests"]).toBe("ready");
  });

  // WHY: after a terrain change every held tile is stale until its
  // re-heighted copy arrives. A re-ask that fails leaves the old tile drawn
  // and must not count as stale for good, or `data-forests` stays loading
  // and every wait on it (the switch, the e2e fixture) hangs.
  it("settles when a tile's re-heighting after a terrain change fails", async () => {
    const t = setup();
    t.layer.setTarget(BASE);
    await settle(t.layer);
    const count = t.drawer.held.size;
    t.client.forestTile.mockImplementationOnce(() =>
      Promise.reject(new Error("bad height")),
    );
    t.world.stamp = 2;
    t.layer.terrainChanged();
    await settle(t.layer);
    expect(t.onFailure).toHaveBeenCalledOnce();
    expect(t.pane.dataset["forests"]).toBe("ready");
    expect(t.drawer.held.size).toBe(count);
  });
});

describe("forest layer: the perf numbers", () => {
  // WHY: the perf log's "first near tiles" is the time until the trees
  // around the first view are drawn. At boot the worker has no window yet
  // and answers every tile outside-window; stamping then would log the
  // round trip of a refusal instead of the time to the first trees.
  it("stamps the first near tiles only once they are drawn", async () => {
    let clock = 0;
    const t = setup({ window: undefined });
    const layer = createForestLayer({
      client: t.client,
      drawer: t.drawer,
      pane: t.pane,
      requestRender: t.requestRender,
      farM: FAR_M,
      nearM: 300,
      now: () => clock,
    });
    clock = 5;
    layer.setTarget(BASE);
    await settle(layer);
    expect(t.drawer.held.size).toBe(0);
    expect(layer.stats().firstNearMs).toBeUndefined();
    clock = 40;
    t.world.window = WIDE;
    layer.dataChanged();
    await settle(layer);
    expect(t.drawer.held.size).toBeGreaterThan(0);
    expect(layer.stats().firstNearMs).toBe(40);
  });
});
