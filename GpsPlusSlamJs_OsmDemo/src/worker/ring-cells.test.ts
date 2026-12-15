/**
 * The neighbour ring behind the `ring=1` boot key.
 *
 * Why these tests matter: the ring is an experiment measured on a phone, and
 * its numbers mean something only if it draws exactly the six cells around
 * the loaded one, nearest first, and lets go of the cells a move leaves
 * behind. A ring that kept every cell it ever held would grow without bound
 * on a walk, and the memory the log reports would measure the leak instead of
 * the ring. The forest test pins the reason the ring exists for the woods: a
 * forest tile over a ring cell must answer from the ring's data instead of
 * waiting for a fetch that never comes.
 */

import { describe, expect, it } from "vitest";
import { cellToLatLng, gridDisk, latLngToCell } from "h3-js";
import {
  createForestProvider,
  forestTileFetchCells,
  forestTileKey,
  SCORE_CHUNK_RES,
  toFetchTile,
  type ForestTileReply,
  type LatLng,
  type OsmFeature,
  type OsmTileResult,
} from "osm-h3";

import { createRingCells, ringAwareWorld } from "./ring-cells.js";

const HERE: LatLng = { lat: 50.0003, lng: 8.0004 };

function tileOf(position: LatLng): string {
  return toFetchTile(latLngToCell(position.lat, position.lng, SCORE_CHUNK_RES));
}

function distanceSq(a: LatLng, b: LatLng): number {
  const dx = (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180);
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

describe("the ring's order", () => {
  it("wants the six neighbours of the loaded cell, nearest first", () => {
    const ring = createRingCells();
    const wanted = ring.follow(HERE, nothingIndexed);
    const centre = tileOf(HERE);
    const neighbours = gridDisk(centre, 1).filter((tile) => tile !== centre);
    expect([...wanted].sort()).toEqual([...neighbours].sort());
    const distances = wanted.map((tile) => distanceSq(HERE, centreOf(tile)));
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
  });

  it("leaves out the cells the index already holds", () => {
    const ring = createRingCells();
    const all = ring.follow(HERE, nothingIndexed);
    const indexed = new Set([all[0]]);
    const wanted = ring.follow(HERE, (tile) => indexed.has(tile));
    expect(wanted).toEqual(all.slice(1));
    expect(ring.status().wanted).toBe(5);
  });

  it("asks only for what it neither holds nor saw fail, and settles when all six are answered", () => {
    const ring = createRingCells();
    const wanted = ring.follow(HERE, nothingIndexed);
    expect(ring.status()).toMatchObject({ wanted: 6, held: 0, settled: false });
    for (const tile of wanted.slice(0, 5)) {
      expect(ring.accept(result(tile))).toBe(true);
    }
    expect(ring.fail(wanted[5]!)).toBe(true);
    expect(ring.follow(HERE, nothingIndexed)).toEqual([]);
    expect(ring.status()).toMatchObject({
      wanted: 6,
      held: 5,
      failed: 1,
      settled: true,
    });
  });
});

describe("the ring on a move", () => {
  it("follows the new centre and releases the cells that left the ring", () => {
    const ring = createRingCells();
    for (const tile of ring.follow(HERE, nothingIndexed)) {
      ring.accept(result(tile));
    }
    const before = new Set(ring.tiles());
    const versionBefore = ring.version;
    // Into the nearest neighbour: its own ring keeps two of the old cells
    // (the neighbours both centres share) and the old centre.
    const next = centreOf([...before][0]!);
    const wanted = ring.follow(next, (tile) => tile === tileOf(next));
    const newRing = gridDisk(tileOf(next), 1).filter((t) => t !== tileOf(next));
    for (const tile of ring.tiles()) expect(newRing).toContain(tile);
    expect(ring.tiles().length).toBeLessThan(before.size);
    expect(ring.version).toBeGreaterThan(versionBefore);
    // What it still wants is the new ring minus what it kept.
    expect([...wanted, ...ring.tiles()].sort()).toEqual([...newRing].sort());
  });

  it("drops a tile that arrives after its cell left the ring", () => {
    const ring = createRingCells();
    const [first] = ring.follow(HERE, nothingIndexed);
    const far: LatLng = { lat: HERE.lat + 0.5, lng: HERE.lng };
    ring.follow(far, nothingIndexed);
    expect(ring.accept(result(first!))).toBe(false);
    expect(ring.holds(first!)).toBe(false);
    expect(ring.fail(first!)).toBe(false);
  });

  it("forgets the failures of a centre it left", () => {
    const ring = createRingCells();
    const wanted = ring.follow(HERE, nothingIndexed);
    ring.fail(wanted[0]!);
    const far: LatLng = { lat: HERE.lat + 0.5, lng: HERE.lng };
    ring.follow(far, nothingIndexed);
    expect(ring.follow(HERE, nothingIndexed)).toEqual(wanted);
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
    const [tile] = ring.follow(HERE, nothingIndexed);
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
    expect(ring.status().featureCount).toBe(2);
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
  /** Waits for a reply, running the provider's macrotasks as they come. */
  async function ask(
    world: ReturnType<typeof ringAwareWorld>,
    key: string,
    box: { south: number; west: number; north: number; east: number },
  ): Promise<ForestTileReply> {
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
    const reply = provider.request(key, 0);
    for (let guard = 0; loop.length > 0; guard++) {
      if (guard > 1000) throw new Error("the loop does not settle");
      loop.shift()!();
    }
    return reply;
  }

  it("answers from the ring's data instead of waiting for a fetch", async () => {
    const ring = createRingCells();
    const wanted = ring.follow(HERE, nothingIndexed);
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

    // Without the ring the tile waits for the cell's data.
    const before = await ask(ringAwareWorld(index, undefined), key, box);
    expect(before.status).toBe("not-ready");

    for (const tile of wanted) ring.accept(result(tile, [ringWood]));
    const after = await ask(ringAwareWorld(index, ring), key, box);
    expect(after.status).toBe("ok");
  });
});
