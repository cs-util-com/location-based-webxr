/**
 * The neighbour ring.
 *
 * Why these tests matter: every plain link draws the ring. It must be exactly
 * the six cells around the loaded one, nearest first, and let go of the cells
 * a move leaves behind. A ring that kept every cell it ever held would grow without bound
 * on a walk, and the memory the log reports would measure the leak instead of
 * the ring. The forest test pins the reason the ring exists for the woods: a
 * forest tile over a ring cell must answer from the ring's data instead of
 * waiting for a fetch that never comes.
 */

import { describe, expect, it } from "vitest";
import { cellToLatLng, gridDisk, latLngToCell } from "h3-js";
import {
  createForestProvider,
  fetchWorkingSet,
  forestTileFetchCells,
  forestTileKey,
  SCORE_CHUNK_RES,
  toFetchTile,
  type ForestTileReply,
  type LatLng,
  type OsmFeature,
  type OsmTileResult,
} from "osm-h3";

import { createPrefetchQueue } from "./prefetch-queue.js";
import {
  createRingCells,
  drawnTiles,
  leaveBehind,
  prefetchList,
  ringAwareWorld,
  ringPrefetchFetch,
} from "./ring-cells.js";

const HERE: LatLng = { lat: 50.0003, lng: 8.0004 };

function tileOf(position: LatLng): string {
  return toFetchTile(latLngToCell(position.lat, position.lng, SCORE_CHUNK_RES));
}

function distanceSq(a: LatLng, b: LatLng): number {
  const dLng = ((((a.lng - b.lng) % 360) + 540) % 360) - 180;
  const dx = dLng * Math.cos((a.lat * Math.PI) / 180);
  const dy = a.lat - b.lat;
  return dx * dx + dy * dy;
}

function centreOf(tile: string): LatLng {
  const [lat, lng] = cellToLatLng(tile);
  return { lat, lng };
}

function result(tile: string, features: OsmFeature[] = []): OsmTileResult {
  return {
    tile,
    features,
    fetchedAt: 0,
    sourceId: "fixture:test",
    schemaVersion: 1,
    skipped: [],
  };
}

const nothingIndexed = (): boolean => false;

const FAR: LatLng = { lat: HERE.lat + 0.5, lng: HERE.lng };

/** Follows `position` with its own cell (and `alsoIndexed`) in the index. */
function follow(
  ring: ReturnType<typeof createRingCells>,
  position: LatLng,
  alsoIndexed: (tile: string) => boolean = nothingIndexed,
): string[] {
  return ring.follow(
    position,
    (tile) => tile === tileOf(position) || alsoIndexed(tile),
  );
}

describe("the ring's order", () => {
  it("wants the six neighbours of the loaded cell, nearest first", () => {
    const ring = createRingCells();
    const wanted = follow(ring, HERE);
    const centre = tileOf(HERE);
    const neighbours = gridDisk(centre, 1).filter((tile) => tile !== centre);
    expect([...wanted].sort()).toEqual([...neighbours].sort());
    const distances = wanted.map((tile) => distanceSq(HERE, centreOf(tile)));
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
  });

  it("leaves out the cells the index already holds", () => {
    const ring = createRingCells();
    const all = follow(ring, HERE);
    const indexed = new Set([all[0]]);
    const wanted = follow(ring, HERE, (tile) => indexed.has(tile));
    expect(wanted).toEqual(all.slice(1));
    expect(ring.status().wanted).toBe(5);
  });

  it("asks only for what it neither holds nor saw fail, and settles when all six are answered", () => {
    const ring = createRingCells();
    const wanted = follow(ring, HERE);
    expect(ring.status()).toMatchObject({ wanted: 6, held: 0, settled: false });
    for (const tile of wanted.slice(0, 5)) {
      expect(ring.accept(result(tile))).toBe(true);
    }
    expect(ring.fail(wanted[5]!)).toBe(true);
    expect(follow(ring, HERE)).toEqual([]);
    expect(ring.status()).toMatchObject({
      wanted: 6,
      held: 5,
      failed: 1,
      settled: true,
    });
  });
});

describe("what the ring asks the prefetch for", () => {
  it("puts the centre first while the index lacks it, as the plain prefetch does", () => {
    // Why this test matters: the ring's list replaces the
    // plain prefetch list. That list held the centre too whenever the index
    // lacked it (a failed foreground fetch), so the next tap read it from
    // the cache; the ring's list must not lose that.
    const ring = createRingCells();
    const asked = ring.follow(HERE, nothingIndexed);
    expect(asked[0]).toBe(tileOf(HERE));
    expect([...asked].sort()).toEqual(
      [...fetchWorkingSet(tileOf(HERE))].sort(),
    );
    // The centre is asked for but never drawn as a ring cell.
    expect(ring.status().wanted).toBe(6);
    expect(ring.wants(tileOf(HERE))).toBe(false);
  });

  it("orders the ring nearest first across the antimeridian", () => {
    // Why this test matters: a longitude difference taken without wrapping
    // puts a neighbour across the antimeridian 360 degrees away, so the
    // nearest cell would be fetched last.
    const east: LatLng = { lat: 10, lng: 179.999 };
    const wanted = follow(createRingCells(), east);
    expect(wanted).toHaveLength(6);
    expect(wanted.some((tile) => centreOf(tile).lng < 0)).toBe(true);
    const distances = wanted.map((tile) => distanceSq(east, centreOf(tile)));
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
  });
});

describe("a ring cell aborted by a move and wanted again before it settles", () => {
  // Why these tests matter: a cache read may ignore the abort, so a cell a
  // tap away aborted can still be in flight when a tap back wants it again.
  // The queue then neither aborts nor re-queues it (it is in flight), so
  // whatever that fetch settles with is the cell's one chance. Dropping it
  // left the ring `loading` for good and an orbit never started.
  function harness() {
    const ring = createRingCells();
    const settle = new Map<
      string,
      {
        resolve: (result: OsmTileResult) => void;
        reject: (error: unknown) => void;
      }
    >();
    const requested: string[] = [];
    const dropped: string[] = [];
    let changed = 0;
    const queue = createPrefetchQueue({
      fetchTile: ringPrefetchFetch(
        (tile) =>
          new Promise<OsmTileResult>((resolve, reject) => {
            requested.push(tile);
            settle.set(tile, { resolve, reject });
          }),
        ring,
        {
          changed: () => {
            changed += 1;
          },
          refused: () => undefined,
          dropped: (tile) => dropped.push(tile),
        },
      ),
    });
    queue.replace(follow(ring, HERE));
    const cell = queue.inFlight!;
    // A tap away aborts it; a tap back wants it again while it is in flight.
    queue.replace(follow(ring, FAR));
    queue.replace(follow(ring, HERE));
    expect(queue.inFlight).toBe(cell);
    return { ring, cell, settle, dropped, changed: () => changed };
  }
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("holds the cell when the aborted fetch still brings its data", async () => {
    const h = harness();
    h.settle.get(h.cell)!.resolve(result(h.cell));
    await flush();
    expect(h.ring.holds(h.cell)).toBe(true);
    expect(h.changed()).toBe(1);
  });

  it("reports the cell dropped, not changed or failed, when the aborted fetch rejects", async () => {
    // `ring-prefetch.test.ts` pins that it is then fetched again. Nothing
    // drawn changed, so the page must hear nothing.
    const h = harness();
    h.settle.get(h.cell)!.reject(new DOMException("aborted", "AbortError"));
    await flush();
    expect(h.dropped).toEqual([h.cell]);
    expect(h.changed()).toBe(0);
    expect(h.ring.status().failed).toBe(0);
  });
});

describe("a ring cell in flight when a move leaves it behind", () => {
  // Why these tests matter: the move aborts the cell's fetch before the
  // user's own fetch, which can take seconds, and the abort settles during
  // it. If the ring still followed the old centre then, the settled fetch
  // would count as news for a wanted cell and the page would run one more
  // full refresh after the move, drawing the same scene again.
  async function settledAfterMove(
    settle: (fetch: {
      resolve: (result: OsmTileResult) => void;
      reject: (error: unknown) => void;
      cell: string;
    }) => void,
  ) {
    const ring = createRingCells();
    let changed = 0;
    let first: Parameters<typeof settle>[0] | undefined;
    const queue = createPrefetchQueue({
      fetchTile: ringPrefetchFetch(
        (cell) =>
          new Promise<OsmTileResult>((resolve, reject) => {
            first ??= { resolve, reject, cell };
          }),
        ring,
        {
          changed: () => {
            changed += 1;
          },
          refused: () => undefined,
          dropped: () => {
            changed += 1;
          },
        },
      ),
    });
    queue.replace(follow(ring, HERE));
    leaveBehind(FAR, queue, ring, {
      hasTile: nothingIndexed,
      neighbourTilesFor: (position) => fetchWorkingSet(tileOf(position)),
    });
    settle(first!);
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { ring, changed, cell: first!.cell };
  }

  it("says nothing when the aborted fetch rejects", async () => {
    const { changed } = await settledAfterMove(({ reject }) => {
      reject(new DOMException("aborted", "AbortError"));
    });
    expect(changed).toBe(0);
  });

  it("neither takes the cell in nor says anything when its data still arrives", async () => {
    const { ring, changed, cell } = await settledAfterMove((fetch) => {
      fetch.resolve(result(fetch.cell));
    });
    expect(ring.holds(cell)).toBe(false);
    expect(changed).toBe(0);
  });
});

describe("the cells the background prefetch is given", () => {
  const index = {
    hasTile: (tile: string) => tile === tileOf(HERE),
    neighbourTilesFor: (position: LatLng) =>
      fetchWorkingSet(tileOf(position)).filter((t) => t !== tileOf(HERE)),
  };

  // Why this test matters: without a ring the neighbours are still fetched
  // into the cache, which draws nothing and shows nothing. With the data saver
  // on that would be the whole download it is there to prevent, unseen.
  it("are none when the neighbours are skipped, and the six otherwise", () => {
    expect(prefetchList(HERE, undefined, index, true)).toEqual([]);
    expect(prefetchList(HERE, undefined, index, false)).toHaveLength(6);
    expect(prefetchList(HERE, createRingCells(), index, false)).toHaveLength(6);
  });

  // Why this test matters: a user's own cell the servers just refused would
  // otherwise be asked for again at once, as the first background request, and
  // no wait of `own-cell-retry.ts` could hold.
  it("never hold the user's own cell, also while the index lacks it", () => {
    const lacking = {
      hasTile: nothingIndexed,
      neighbourTilesFor: (position: LatLng) =>
        fetchWorkingSet(tileOf(position)),
    };
    for (const ring of [undefined, createRingCells()]) {
      const cells = prefetchList(HERE, ring, lacking, false);
      expect(cells).toHaveLength(6);
      expect(cells).not.toContain(tileOf(HERE));
    }
  });
});

describe("the ring on a move", () => {
  it("follows the new centre and releases the cells that left the ring", () => {
    const ring = createRingCells();
    for (const tile of follow(ring, HERE)) {
      ring.accept(result(tile));
    }
    const before = new Set(ring.tiles());
    const versionBefore = ring.version;
    // Into the nearest neighbour: its own ring keeps two of the old cells
    // (the neighbours both centres share) and the old centre.
    const next = centreOf([...before][0]!);
    const wanted = follow(ring, next);
    const newRing = gridDisk(tileOf(next), 1).filter((t) => t !== tileOf(next));
    for (const tile of ring.tiles()) expect(newRing).toContain(tile);
    expect(ring.tiles().length).toBeLessThan(before.size);
    expect(ring.version).toBeGreaterThan(versionBefore);
    // What it still wants is the new ring minus what it kept.
    expect([...wanted, ...ring.tiles()].sort()).toEqual([...newRing].sort());
  });

  it("gives a held cell's data as it was fetched, until it lets go", () => {
    // WHY: the city is built cell by cell, each from its whole file; the
    // merged features say nothing about which file a feature came from.
    const ring = createRingCells();
    const [cell] = follow(ring, HERE);
    expect(ring.resultOf(cell!)).toBeUndefined();
    const file = result(cell!);
    ring.accept(file);
    expect(ring.resultOf(cell!)).toBe(file);
    follow(ring, FAR);
    expect(ring.resultOf(cell!)).toBeUndefined();
  });

  it("drops a tile that arrives after its cell left the ring", () => {
    const ring = createRingCells();
    const [first] = follow(ring, HERE);
    const far: LatLng = { lat: HERE.lat + 0.5, lng: HERE.lng };
    follow(ring, far);
    expect(ring.accept(result(first!))).toBe(false);
    expect(ring.holds(first!)).toBe(false);
    expect(ring.fail(first!)).toBe(false);
  });

  it("forgets the failures of a centre it left", () => {
    const ring = createRingCells();
    const wanted = follow(ring, HERE);
    ring.fail(wanted[0]!);
    const far: LatLng = { lat: HERE.lat + 0.5, lng: HERE.lng };
    follow(ring, far);
    expect(follow(ring, HERE)).toEqual(wanted);
  });
});

describe("the tiles the drawing covers", () => {
  // Why these tests matter: the painted ground, the street furniture and the
  // forest window are all cut to these tiles. Without the held cells in the
  // list the ring's buildings stand on bare ground and its woods are refused;
  // with a cell that is only wanted in it, the ground would be painted as
  // empty land before its data is there.
  it("are the loaded ones and the held ring cells, nearest first", () => {
    const ring = createRingCells();
    const wanted = follow(ring, HERE);
    ring.accept(result(wanted[2]!));
    ring.accept(result(wanted[0]!));
    expect(drawnTiles(["centre"], ring)).toEqual([
      "centre",
      wanted[0],
      wanted[2],
    ]);
  });

  it("are the loaded ones alone without a ring", () => {
    expect(drawnTiles(["a", "b"], undefined)).toEqual(["a", "b"]);
  });
});

describe("the ring's features", () => {
  const wood = (id: number): OsmFeature => ({
    type: "way",
    id,
    tags: { landuse: "forest" },
    geometry: [
      { lat: 50, lng: 8 },
      { lat: 50, lng: 8.01 },
      { lat: 50.01, lng: 8.01 },
      { lat: 50, lng: 8 },
    ],
  });

  it("adds the ring's features to the index's, the index winning a shared feature", () => {
    const ring = createRingCells();
    const [tile] = follow(ring, HERE);
    ring.accept(result(tile!, [wood(1), wood(2)]));
    const indexWood = {
      ...wood(1),
      tags: { landuse: "forest", from: "index" },
    };
    const world = ringAwareWorld(
      {
        loadedTileCount: () => 1,
        hasTile: (t) => t === tileOf(HERE),
        features: () => new Map([["way/1" as never, indexWood]]),
      },
      ring,
    );
    const drawn = [...world.features()];
    expect(drawn).toHaveLength(2);
    expect(drawn[0]).toBe(indexWood);
    expect(drawn[1]?.id).toBe(2);
    expect(ring.features().size).toBe(2);
  });

  it("moves its version when the ring takes a cell in and when it lets one go", () => {
    // Why this test matters: the mesh key and the forest provider's cache
    // both read this version. One that missed the ring's changes would keep
    // drawing and answering from the data before the ring cell arrived.
    const ring = createRingCells();
    const world = ringAwareWorld(
      {
        loadedTileCount: () => 1,
        hasTile: (t) => t === tileOf(HERE),
        features: () => new Map(),
      },
      ring,
    );
    const [tile] = follow(ring, HERE);
    const empty = world.featuresVersion();
    ring.accept(result(tile!));
    const held = world.featuresVersion();
    expect(held).toBeGreaterThan(empty);
    follow(ring, FAR);
    expect(world.featuresVersion()).toBeGreaterThan(held);
  });

  it("gives a ring cell a generation of its own, new each time it is taken in", () => {
    // Why this test matters: the forest provider keeps a cell's tiles by its
    // generation. A ring cell let go and taken in again carries new data,
    // so a reused generation would answer from the old.
    const ring = createRingCells();
    const world = ringAwareWorld(
      {
        loadedTileCount: () => 1,
        hasTile: (t) => t === tileOf(HERE),
        features: () => new Map(),
      },
      ring,
    );
    const [tile] = follow(ring, HERE);
    ring.accept(result(tile!));
    const first = world.generationOf(tile!)!;
    expect(first).toBeGreaterThanOrEqual(2);
    follow(ring, FAR);
    expect(world.generationOf(tile!)).toBeUndefined();
    follow(ring, HERE);
    ring.accept(result(tile!));
    expect(world.generationOf(tile!)).toBeGreaterThan(first);
  });

  it("without the ring is the index alone, versioned by its tile count", () => {
    const features = new Map([["way/1" as never, wood(1)]]);
    const world = ringAwareWorld(
      {
        loadedTileCount: () => 3,
        hasTile: (t) => t === "a",
        features: () => features,
      },
      undefined,
    );
    expect(world.featuresVersion()).toBe(3);
    expect([...world.features()]).toEqual([wood(1)]);
    expect(world.generationOf("a")).toBe(1);
    expect(world.generationOf("b")).toBeUndefined();
  });
});

describe("a forest tile over a ring cell", () => {
  /**
   * One provider over `world`, kept across asks as the worker keeps it, so a
   * stale cache inside it shows. Each ask runs the provider's macrotasks.
   */
  function providerOver(
    world: ReturnType<typeof ringAwareWorld>,
    box: { south: number; west: number; north: number; east: number },
  ): (key: string) => Promise<ForestTileReply> {
    const loop: (() => void)[] = [];
    let clock = 0;
    const provider = createForestProvider({
      world: {
        ...world,
        busy: () => false,
        heights: () => ({ stamp: 1, heightAt: () => 0 }),
        window: () => box,
      },
      schedule: (run) => loop.push(run),
      now: () => (clock += 5),
    });
    return async (key) => {
      const reply = provider.request(key, 0);
      for (let guard = 0; loop.length > 0; guard++) {
        if (guard > 1000) throw new Error("the loop does not settle");
        loop.shift()!();
      }
      return reply;
    };
  }

  const trees = (reply: ForestTileReply): number =>
    reply.status === "ok"
      ? reply.tile.broadleafCount + reply.tile.needleCount
      : -1;

  it("answers from the ring's data instead of waiting for a fetch", async () => {
    const ring = createRingCells();
    const wanted = follow(ring, HERE);
    const target = centreOf(wanted[0]!);
    const key = forestTileKey(target.lat, target.lng);
    const d = 0.02;
    const box = {
      south: target.lat - d,
      west: target.lng - d,
      north: target.lat + d,
      east: target.lng + d,
    };
    const ringWood: OsmFeature = {
      type: "way",
      id: 7,
      tags: { landuse: "forest" },
      geometry: [
        { lat: box.south, lng: box.west },
        { lat: box.south, lng: box.east },
        { lat: box.north, lng: box.east },
        { lat: box.north, lng: box.west },
        { lat: box.south, lng: box.west },
      ],
    };
    const index = {
      loadedTileCount: () => 1,
      hasTile: (t: string) => t === tileOf(HERE),
      features: () => new Map(),
    };
    // Every fetch cell the tile reads lies in the flower of seven.
    const flower = new Set(gridDisk(tileOf(HERE), 1));
    for (const cell of forestTileFetchCells(key)) {
      expect(flower.has(cell)).toBe(true);
    }

    // Before the ring holds the cells the tile waits for their data; once
    // it does, the same provider answers from them.
    const ask = providerOver(ringAwareWorld(index, ring), box);
    const before = await ask(key);
    expect(before.status).toBe("not-ready");

    // First the cells hold no wood: the answer has no trees.
    for (const tile of wanted) ring.accept(result(tile, []));
    const bare = await ask(key);
    expect(bare.status).toBe("ok");
    expect(trees(bare)).toBe(0);

    // A move away and back takes the cells in again, now with a wood. The
    // provider kept its features from the first answer; only the world's
    // version tells it they changed.
    follow(ring, FAR);
    follow(ring, HERE);
    for (const tile of wanted) ring.accept(result(tile, [ringWood]));
    const after = await ask(key);
    expect(after.status).toBe("ok");
    expect(trees(after)).toBeGreaterThan(0);
  });
});
