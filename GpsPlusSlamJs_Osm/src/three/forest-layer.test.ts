import { latLngToCell } from "h3-js";
import { describe, expect, it, vi } from "vitest";
import { enuFrameAt } from "../mesh/enu.js";
import {
  createForestProvider,
  type ForestProvider,
} from "../mesh/forest-provider.js";
import { decodeForestTree } from "../mesh/forest-tile-pack.js";
import {
  forestTileCentre,
  forestTileFetchCells,
  forestTileKey,
  forestTilesAround,
  type ForestTile,
} from "../mesh/forest-tiles.js";
import type { LatLng, OsmFeature } from "../model/osm-feature.js";

import {
  createForestLayer,
  type ForestDrawer,
  type ForestLayerCounts,
  type ForestLayerState,
} from "./forest-layer.js";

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
  features: readonly OsmFeature[];
  featuresVersion: number;
}

function providerFor(world: World): ForestProvider {
  return createForestProvider({
    tileOptions: { cemeteryTrees: true },
    world: {
      busy: () => false,
      featuresVersion: () => world.featuresVersion,
      features: () => world.features,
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

function setup(world: Partial<World> = {}, nearM = 300) {
  const w: World = {
    stamp: 1,
    lift: 0,
    window: WIDE,
    missing: new Set(),
    features: [WOOD],
    featuresVersion: 1,
    ...world,
  };
  let provider = providerFor(w);
  const asked: string[] = [];
  const signals = new Map<string, AbortSignal>();
  const client = {
    forestTile: vi.fn((key: string, priority: number, signal: AbortSignal) => {
      asked.push(key);
      signals.set(key, signal);
      return provider.request(key, priority, signal);
    }),
  };
  const drawer = stubDrawer();
  const pane = { dataset: {} as Record<string, string | undefined> };
  const requestRender = vi.fn();
  const now = vi.fn(() => 0);
  const onFailure = vi.fn();
  const onSettled = vi.fn();
  const onState =
    vi.fn<(state: ForestLayerState, counts: ForestLayerCounts) => void>();
  const layer = createForestLayer({
    client,
    drawer,
    pane,
    requestRender,
    farM: FAR_M,
    nearM,
    now,
    onFailure,
    onSettled,
    onState,
  });
  return {
    world: w,
    now,
    layer,
    drawer,
    pane,
    asked,
    signals,
    client,
    requestRender,
    onFailure,
    onSettled,
    onState,
    clearCache: () => (provider = providerFor(w)),
    ring: forestTilesAround(BASE, FAR_M),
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

describe("forest layer: an area that turns out to have trees", () => {
  /** A cemetery over the base tile that reaches into the next map cell. */
  const own = forestTileFetchCells(KEY);
  const reach = 2500;
  const yard: OsmFeature = {
    type: "way",
    id: 5,
    tags: { landuse: "cemetery" },
    geometry: [
      at(-150, -150),
      at(reach, -150),
      at(reach, 150),
      at(-150, 150),
      at(-150, -150),
    ],
  };
  const next = latLngToCell(at(reach, 0).lat, at(reach, 0).lng, 7);
  const count = (t: ReturnType<typeof setup>) =>
    t.drawer.held.get(KEY)!.words.length;

  // WHY: a cemetery without mapped trees gets a few invented ones. When the
  // next map cell brings its mapped trees, a tile that is already drawn has
  // to lose the invented ones, or they stand between the mapped trees until
  // the page is loaded again. Only the tiles that can change are asked: all
  // of them would be a few hundred questions at every arrival.
  it("takes the invented trees off a drawn tile, and asks no other", async () => {
    const t = setup({ features: [yard], missing: new Set([next]) });
    expect(own).not.toContain(next);
    t.layer.setTarget(BASE);
    await settle(t.layer);
    expect(count(t)).toBeGreaterThan(0);
    const all = t.asked.length;

    // Data that does not reach the cemetery: its tiles are asked, no other.
    t.asked.length = 0;
    t.layer.dataChanged();
    await settle(t.layer);
    expect(t.asked).toContain(KEY);
    expect(t.asked.length).toBeLessThan(all);
    expect(count(t)).toBeGreaterThan(0);

    const trees = Array.from({ length: 200 }, (_, i): OsmFeature => ({
      type: "node",
      id: 100 + i,
      tags: { natural: "tree" },
      position: at(2000 + i, 0),
    }));
    t.world.features = [yard, ...trees];
    t.world.featuresVersion = 2;
    t.world.missing.clear();
    t.layer.dataChanged();
    // The old trees stay until the answer is there: no empty moment.
    expect(count(t)).toBeGreaterThan(0);
    await settle(t.layer);
    expect(count(t)).toBe(0);

    // Every cell of the cemetery is there now: nothing is asked any more.
    t.asked.length = 0;
    t.layer.dataChanged();
    await settle(t.layer);
    expect(t.asked).toEqual([]);
  });

  /** From now on the client answers at once but delivers on `deliver`. */
  function delay(t: ReturnType<typeof setup>) {
    const ask = t.client.forestTile.getMockImplementation()!;
    let deliver = (): void => undefined;
    const gate = new Promise<void>((done) => (deliver = done));
    const made: Promise<unknown>[] = [];
    t.client.forestTile.mockImplementation((...args) => {
      const reply = ask(...args);
      made.push(reply.catch(() => undefined));
      return gate.then(() => reply);
    });
    return {
      /** Every answer asked for so far is made, none of them delivered. */
      made: () => Promise.all(made),
      deliver() {
        t.client.forestTile.mockImplementation(ask);
        deliver();
      },
    };
  }

  // WHY: a reply can be on its way while the map changes once more. It was
  // taken for the newest answer, and the invented trees stayed for good.
  it("asks again when a reply was made before the newest data", async () => {
    const t = setup({ features: [yard], missing: new Set([next]) });
    t.layer.setTarget(BASE);
    await settle(t.layer);
    const late = delay(t);
    t.layer.dataChanged();
    await late.made();
    t.world.features = [
      yard,
      ...Array.from({ length: 200 }, (_, i): OsmFeature => ({
        type: "node",
        id: 100 + i,
        tags: { natural: "tree" },
        position: at(2000 + i, 0),
      })),
    ];
    t.world.featuresVersion = 2;
    t.world.missing.clear();
    t.layer.dataChanged();
    late.deliver();
    await settle(t.layer);
    expect(count(t)).toBe(0);
  });

  // WHY: the same with a tile that could not be drawn yet: the map cell it
  // waits for is there, and nothing would ask for it again.
  it("asks again for a tile refused before the newest data", async () => {
    for (const refused of [{ missing: new Set(own) }, { window: undefined }]) {
      const t = setup(refused);
      const late = delay(t);
      t.layer.setTarget(BASE);
      await late.made();
      t.world.missing = new Set();
      t.world.window = WIDE;
      t.layer.dataChanged();
      late.deliver();
      await settle(t.layer);
      expect(t.drawer.held.has(KEY)).toBe(true);
    }
  });

  // WHY: new data is a reason to try a failed tile again, also when the news of
  // the failure comes after it. Once more, not for ever.
  it("tries a tile again that failed before the newest data", async () => {
    const t = setup();
    t.client.forestTile.mockImplementation(() =>
      Promise.reject(new Error("out of memory")),
    );
    const late = delay(t);
    t.layer.setTarget(BASE);
    await late.made();
    t.layer.dataChanged();
    late.deliver();
    await settle(t.layer);
    expect(t.client.forestTile).toHaveBeenCalledTimes(2 * t.ring.length);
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

  // WHY: `ready` can come with nothing drawn yet (every tile waits for a
  // cell that has not loaded). The boot orbit tells that apart from a
  // drawn view by the tiles held and the pending count each state change
  // carries; without them it would time the tiles arriving instead of the
  // drawing.
  it("reports the tiles held and the pending count with each state", async () => {
    const lone = forestTileFetchCells(KEY);
    const t = setup({ missing: new Set(lone) });
    t.layer.setTarget(BASE);
    await settle(t.layer);
    const [state, counts] = t.onState.mock.calls.at(-1)!;
    expect(state).toBe("ready");
    expect(counts.tiles).toBe(t.drawer.held.size);
    expect(counts.pending).toBe(Number(t.pane.dataset["forestPending"]));
    expect(counts.pending).toBeGreaterThan(0);
    expect(t.layer.tiles).toBe(t.drawer.held.size);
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
  // WHY: at a cell edge the layer can be ready with a permanent gap in
  // the near ring. The tiles already drawn still have a first draw time.
  it.each([400, 600])(
    "times the first draw with a pending neighbour within %i m",
    async (nearM) => {
      const target = at(0, 0);
      const east = at(400, 0);
      const edge = forestTileKey(east.lat, east.lng);
      const west = at(-400, 0);
      const loaded = new Set(
        forestTileFetchCells(forestTileKey(west.lat, west.lng)),
      );
      const missing = new Set(
        forestTileFetchCells(edge).filter((cell) => !loaded.has(cell)),
      );
      const t = setup({ missing }, nearM);
      const { layer } = t;
      t.now.mockReturnValue(40);
      layer.setTarget(target);
      await settle(layer);
      const near = forestTilesAround(target, nearM);
      expect(layer.state).toBe("ready");
      expect(layer.stats().pending).toBeGreaterThan(0);
      expect(near).toContain(edge);
      expect(t.drawer.held.has(edge)).toBe(false);
      expect(near.some((key) => t.drawer.held.has(key))).toBe(true);
      expect(layer.stats().firstNearMs).toBe(40);
    },
  );

  // WHY: a tile over open fields holds no tree and comes back fast.
  // Counting it would log a time at which nothing could be seen yet.
  it("leaves the time open while the near tiles hold no tree", async () => {
    const t = setup({ features: [] });
    t.now.mockReturnValue(40);
    t.layer.setTarget(at(0, 0));
    await settle(t.layer);
    expect(t.layer.state).toBe("ready");
    expect(t.drawer.held.size).toBeGreaterThan(0);
    expect(t.layer.stats().firstNearMs).toBeUndefined();
  });

  // WHY: a clock that advances with each draw distinguishes the first
  // near tile from completion of a fully available ring.
  it("keeps the first near draw time as more tiles arrive", async () => {
    const t = setup({}, 400);
    const { layer } = t;
    t.now.mockImplementation(() => t.drawer.held.size);
    layer.setTarget(at(0, 0));
    await settle(layer);
    expect(t.drawer.held.size).toBeGreaterThan(1);
    expect(layer.stats().firstNearMs).toBe(1);
  });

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

describe("forest layer: following the camera", () => {
  // WHY: tiles behind a camera that moved on must be freed, or the drawn
  // forest grows with every walk; but only past the slack, so a camera that
  // swings back and forth does not drop and refetch the same tiles. The
  // drop must be drawn at once, as an app may draw only on request.
  it("drops held tiles only past the slack beyond the far radius, and draws the drop", async () => {
    const t = setup();
    t.layer.setTarget(BASE);
    await settle(t.layer);
    const before = new Set(t.drawer.held.keys());
    t.requestRender.mockClear();
    const moved = at(600, 0);
    t.layer.setTarget(moved);
    expect(t.drawer.removeTile).toHaveBeenCalled();
    expect(t.requestRender).toHaveBeenCalled();
    const keep = new Set(forestTilesAround(moved, FAR_M + 300));
    for (const key of t.drawer.held.keys()) expect(keep.has(key)).toBe(true);
    const wantedNow = new Set(forestTilesAround(moved, FAR_M));
    const slackKept = [...before].filter(
      (key) => keep.has(key) && !wantedNow.has(key),
    );
    expect(slackKept.length).toBeGreaterThan(0);
    for (const key of slackKept) expect(t.drawer.held.has(key)).toBe(true);
  });

  // WHY: a tile asked for a view the camera has left is wasted worker time
  // in front of the tiles the new view needs; it is cancelled.
  it("cancels the requests the new target no longer wants", () => {
    const t = setup();
    t.layer.setTarget(BASE);
    const first = [...t.signals.entries()];
    expect(first.length).toBeGreaterThan(0);
    const far = at(5000, 0);
    t.layer.setTarget(far);
    const wantedNow = new Set(forestTilesAround(far, FAR_M));
    for (const [key, signal] of first) {
      expect(signal.aborted).toBe(!wantedNow.has(key));
    }
  });

  // WHY: a camera that moves a few metres (a drag's jitter, the damping)
  // must not recompute and re-ask the ring on every frame; under 100 m the
  // asked ring stands, even where a new ring would differ.
  it("keeps its ring for moves under 100 m", async () => {
    const t = setup();
    t.layer.setTarget(BASE);
    await settle(t.layer);
    const asked = t.client.forestTile.mock.calls.length;
    const ring = new Set(forestTilesAround(BASE, FAR_M));
    const around = enuFrameAt(BASE);
    const near = [...Array(36).keys()]
      .map((k) =>
        around.toLatLng({
          x: 95 * Math.cos(k / 5.73),
          y: 95 * Math.sin(k / 5.73),
        }),
      )
      .find((p) => forestTilesAround(p, FAR_M).some((key) => !ring.has(key)));
    expect(near).toBeDefined();
    t.layer.setTarget(near!);
    await settle(t.layer);
    expect(t.client.forestTile.mock.calls.length).toBe(asked);
    t.layer.setTarget(around.toLatLng({ x: 400, y: 0 }));
    await settle(t.layer);
    expect(t.client.forestTile.mock.calls.length).toBeGreaterThan(asked);
  });

  // WHY: a held tile the worker now refuses (its window moved off it)
  // stands on ground no longer drawn; it is removed, and drawn removed.
  it("removes a held tile the worker answers outside-window, and draws it", async () => {
    const t = setup();
    t.layer.setTarget(BASE);
    await settle(t.layer);
    expect(t.drawer.held.size).toBeGreaterThan(0);
    t.requestRender.mockClear();
    t.world.window = { south: 0, west: 0, north: 1, east: 1 };
    t.layer.terrainChanged();
    await settle(t.layer);
    expect(t.drawer.held.size).toBe(0);
    expect(t.requestRender).toHaveBeenCalled();
    expect(t.pane.dataset["forests"]).toBe("ready");
  });
});

describe("forest layer: pause and retry", () => {
  // WHY: entering AR must stop the forest jobs at once, also those already
  // asked; an answer arriving in AR would draw into a hidden layer.
  it("cancels the requests in flight when paused", async () => {
    const t = setup();
    t.layer.setTarget(BASE);
    const inFlight = [...t.signals.values()];
    expect(inFlight.length).toBeGreaterThan(0);
    t.layer.setPaused(true);
    for (const signal of inFlight) expect(signal.aborted).toBe(true);
    await settle(t.layer);
    expect(t.drawer.held.size).toBe(0);
  });

  // WHY: a tile that failed once (a bad height) is skipped so the layer
  // settles; switching the forests off and on is the user's retry, and it
  // must ask that tile again rather than leave a hole for the session.
  it("asks a failed tile again when switched off and on", async () => {
    const t = setup();
    t.client.forestTile.mockImplementationOnce(() =>
      Promise.reject(new Error("bad height")),
    );
    t.layer.setTarget(BASE);
    await settle(t.layer);
    const failedKey = t.client.forestTile.mock.calls[0]![0];
    expect(t.drawer.held.has(failedKey)).toBe(false);
    t.layer.setEnabled(false);
    t.layer.setEnabled(true);
    await settle(t.layer);
    expect(t.drawer.held.has(failedKey)).toBe(true);
  });
});

describe("forest layer: settled for the switch", () => {
  // WHY: the switch's busy label must end when the trees around the view
  // are drawn, not after the whole far ring (about 150 tiles on a phone,
  // many seconds). The near tiles are asked first, so the layer reports
  // settled while far tiles are still on their way.
  it("reports settled once the near tiles are drawn, before the far ones", async () => {
    const t = setup();
    t.onSettled.mockClear();
    let heldAtSettle = -1;
    t.onSettled.mockImplementation((on: boolean) => {
      if (on && heldAtSettle < 0) heldAtSettle = t.drawer.held.size;
    });
    t.layer.setTarget(BASE);
    expect(t.onSettled).not.toHaveBeenCalledWith(true);
    await settle(t.layer);
    const nearKeys = forestTilesAround(BASE, 300);
    expect(heldAtSettle).toBeGreaterThanOrEqual(nearKeys.length);
    expect(heldAtSettle).toBeLessThan(t.drawer.held.size);
  });

  // WHY: switched on in AR, nothing is asked until AR ends; the switch
  // must not stay busy all that time. Off settles at once too.
  it("settles at once when off, and when switched on while paused", () => {
    const t = setup();
    t.layer.setTarget(BASE);
    t.layer.setPaused(true);
    t.onSettled.mockClear();
    t.layer.setEnabled(false);
    expect(t.onSettled).toHaveBeenLastCalledWith(false);
    t.layer.setEnabled(true);
    expect(t.onSettled).toHaveBeenLastCalledWith(true);
  });
});
