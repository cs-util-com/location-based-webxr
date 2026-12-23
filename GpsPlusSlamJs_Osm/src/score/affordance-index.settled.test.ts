import {
  cellToBoundary,
  cellToChildren,
  cellToLatLng,
  gridDisk,
  latLngToCell,
} from "h3-js";
import { describe, expect, it, vi } from "vitest";

import { hundredthsOf } from "../allocate/spot.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { parseRuleTable } from "../rules/rule-table.js";
import type { OsmTileResult } from "../source/osm-data-source.js";
import { OVERPASS_SCHEMA_VERSION } from "../source/overpass-query.js";
import {
  AFFORDANCE_RES,
  FETCH_RES,
  SCORE_CHUNK_RES,
} from "../spatial/resolutions.js";
import { AffordanceIndex } from "./affordance-index.js";

const TABLE = parseRuleTable(
  ["id,Key,Value,trade", "landuse_grass,landuse,grass,9"].join("\n"),
  { source: "test", fetchedAt: 0 },
);
const HERE = latLngToCell(50.1, 8.6, FETCH_RES);

const newIndex = () => new AffordanceIndex({ table: TABLE });
const cellsOf = (chunk: string) => cellToChildren(chunk, AFFORDANCE_RES);

/** Grass over everything within `size` times about a kilometre. */
function meadowAround(chunk: string, size = 1): OsmFeature {
  const [lat, lng] = cellToLatLng(chunk);
  const corners = [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ].map(([dy = 0, dx = 0]) => ({
    lat: lat + dy * 0.01 * size,
    lng: lng + dx * 0.015 * size,
  }));
  return { type: "way", id: 1, geometry: corners, tags: { landuse: "grass" } };
}

const tileOf = (tile: string, features: OsmFeature[]): OsmTileResult => ({
  tile,
  features,
  fetchedAt: 1_000,
  sourceId: "test",
  schemaVersion: OVERPASS_SCHEMA_VERSION,
  skipped: [],
});

const boxOf = (cell: string) => {
  const corners = cellToBoundary(cell);
  const lats = corners.map(([lat]) => lat);
  const lngs = corners.map(([, lng]) => lng);
  return {
    south: Math.min(...lats),
    north: Math.max(...lats),
    west: Math.min(...lngs),
    east: Math.max(...lngs),
  };
};

/**
 * A chunk of the tile whose surroundings touch one more tile, though the box
 * of the chunk itself does not: it lies just south of that tile's box.
 */
function chunkBelowARim(): { chunk: string; next: string } {
  for (const next of gridDisk(HERE, 1).filter((tile) => tile !== HERE)) {
    const { south, west, east } = boxOf(next);
    for (let i = 1; i < 40; i++) {
      const lng = west + ((east - west) * i) / 40;
      const chunk = latLngToCell(south - 0.0005, lng, SCORE_CHUNK_RES);
      const gap = south - boxOf(chunk).north;
      const inHere = latLngToCell(...cellToLatLng(chunk), FETCH_RES) === HERE;
      if (inHere && gap > 0 && gap < 0.0004) return { chunk, next };
    }
  }
  throw new Error("no such chunk around the tile");
}

/** The ratings of all cells of some chunks, asked for together. */
const tradeOf = (index: AffordanceIndex, ...chunks: string[]) => {
  const cells = chunks.flatMap(cellsOf);
  const { missingTiles, ratingOf } = index.settledRatings(cells);
  expect(missingTiles).toEqual([]);
  return cells.map((cell) => ratingOf(cell, "trade"));
};

describe("settledRatings", () => {
  // Why this test matters: a place that was given to someone cannot be taken
  // back when the neighbour tile brings the lake it stands in.
  it("gives no rating while a tile that touches the surroundings is missing", () => {
    const { chunk, next } = chunkBelowARim();
    const cells = cellsOf(chunk);
    const index = newIndex();
    index.acceptTile(tileOf(HERE, [meadowAround(chunk)]));

    const early = index.settledRatings(cells);
    expect(early.missingTiles).toContain(next);
    expect(early.ratingOf(cells[0] ?? "", "trade")).toBeUndefined();

    for (const tile of early.missingTiles) index.acceptTile(tileOf(tile, []));
    const late = index.settledRatings(cells);
    expect(late.missingTiles).toEqual([]);
    expect(late.ratingOf(cells[0] ?? "", "trade")).toBe(9);
  });

  // Why this test matters: a map server names an area only where its line or a
  // corner lies in the box that is asked for. Someone who walked in from the
  // shore has the lake, someone who starts in the middle has not, and both
  // have to be given the same places.
  it("does not see an area that only a far tile brought", () => {
    const { chunk } = chunkBelowARim();
    const far = gridDisk(HERE, 4).at(-1) ?? "";
    const lake = tileOf(far, [meadowAround(chunk, 8)]);
    const near = gridDisk(HERE, 1).map((tile) => tileOf(tile, []));
    const indexWith = (tiles: readonly OsmTileResult[]) => {
      const index = newIndex();
      for (const tile of tiles) index.acceptTile(tile);
      return index;
    };
    const without = tradeOf(indexWith(near), chunk);
    expect(new Set(without)).toEqual(new Set([1]));
    expect(tradeOf(indexWith([lake, ...near]), chunk)).toEqual(without);
    expect(tradeOf(indexWith([...near, lake]), chunk)).toEqual(without);

    // The screen shows the lake. That chunk is held and must not be used.
    const seen = indexWith([lake, ...near]);
    seen.ensureScored(cellsOf(chunk));
    expect(seen.chunk(chunk)?.featureCount).toBe(1);
    expect(tradeOf(seen, chunk)).toEqual(without);
  });

  // Why this test matters: chunks are rated together to save time. Which ones
  // an app puts together must not decide what is on the ground.
  it("rates a chunk from its own tiles, whatever it is asked with", () => {
    const { chunk, next } = chunkBelowARim();
    const inside = latLngToCell(...cellToLatLng(HERE), SCORE_CHUNK_RES);
    const index = newIndex();
    for (const tile of gridDisk(HERE, 1)) {
      const brings = tile === next ? [meadowAround(chunk, 5)] : [];
      index.acceptTile(tileOf(tile, brings));
    }
    const apart = [...tradeOf(index, chunk), ...tradeOf(index, inside)];
    expect(new Set(apart)).toEqual(new Set([9, 1]));
    expect(tradeOf(index, chunk, inside)).toEqual(apart);
  });

  // Why this test matters: an area was edited after the first of two tiles was
  // loaded. Which tile came first is a matter of the way someone walked.
  it("chooses between two states of one area without a look at the time", () => {
    const { chunk, next } = chunkBelowARim();
    const grass = meadowAround(chunk);
    const smaller = { ...meadowAround(chunk, 0.01), tags: grass.tags };
    const answers = [
      [1, 2],
      [2, 1],
    ].flatMap(([here = 0, there = 0]) => {
      const tiles = gridDisk(HERE, 1).map((tile) => ({
        ...tileOf(
          tile,
          tile === HERE ? [grass] : tile === next ? [smaller] : [],
        ),
        fetchedAt: tile === HERE ? here : there,
      }));
      return [tiles, [...tiles].reverse()].map((order) => {
        const index = newIndex();
        for (const tile of order) index.acceptTile(tile);
        return tradeOf(index, chunk);
      });
    });
    const [first, ...others] = answers;
    expect(others).toHaveLength(3);
    for (const other of others) expect(other).toEqual(first);
  });

  // Why this test matters: a chunk that is on the screen already stays held
  // when a tile comes that only touches its margin. Its ratings are old then,
  // and two people would decide on different ones.
  it("does not trust a held chunk that the last tile did not drop", () => {
    const { chunk, next } = chunkBelowARim();
    const cells = cellsOf(chunk);
    const index = newIndex();
    for (const tile of gridDisk(HERE, 1)) {
      if (tile !== next) index.acceptTile(tileOf(tile, []));
    }
    index.ensureScored(cells);
    index.acceptTile(tileOf(next, [meadowAround(chunk)]));
    // Otherwise there is no old chunk, and this test shows nothing.
    expect(index.chunk(chunk)?.featureCount).toBe(0);

    const { ratingOf } = index.settledRatings(cells);
    expect(new Set(cells.map((cell) => ratingOf(cell, "trade")))).toEqual(
      new Set([9]),
    );
  });

  // Why this test matters: a region has over a thousand chunks. If they were
  // kept, they would push out what the map on the screen needs.
  it("keeps nothing and tells nobody", () => {
    const { chunk } = chunkBelowARim();
    const index = newIndex();
    for (const tile of gridDisk(HERE, 1)) {
      index.acceptTile(tileOf(tile, [meadowAround(chunk)]));
    }
    const listener = vi.fn();
    index.onChanged(listener);
    index.settledRatings(cellsOf(chunk));
    expect(index.scoredChunks()).toEqual([]);
    expect(index.stats.chunksScored).toBe(0);
    expect(listener).not.toHaveBeenCalled();
  });

  // Why this test matters: a misspelt column would read as 1 everywhere, so a
  // kind could stand on any ground, and nobody would be told.
  it("refuses a category it does not score, and a cell nobody asked for", () => {
    const { chunk } = chunkBelowARim();
    const [cell = "", ...others] = cellsOf(chunk);
    const index = newIndex();
    for (const tile of gridDisk(HERE, 1)) index.acceptTile(tileOf(tile, []));
    const { ratingOf } = index.settledRatings([cell]);
    expect(() => ratingOf(cell, "trad")).toThrow(RangeError);
    // Its whole chunk was scored, so the cells next to it are known as well.
    expect(ratingOf(others[0] ?? "", "trade")).toBe(1);
    expect(
      ratingOf(cellsOf(gridDisk(chunk, 9).at(-1) ?? "")[0] ?? "", "trade"),
    ).toBe(undefined);
  });
});

describe("settledRatings, to the last bit", () => {
  // 1.5 * 1.5 * 0.44222222 is 0.994999995, and in another order one bit less.
  // The first counts as 100 hundredths and the second as 99.
  const FINE = parseRuleTable(
    [
      "id,Key,Value,trade",
      "a_x,a,x,1.5",
      "b_x,b,x,1.5",
      "c_x,c,x,0.44222222",
    ].join("\n"),
    { source: "test", fetchedAt: 0 },
  );
  const { chunk } = chunkBelowARim();
  const around = gridDisk(HERE, 1);
  const area = (id: number, keys: readonly string[]): OsmFeature => ({
    ...meadowAround(chunk),
    id,
    tags: {
      ...Object.fromEntries(keys.map((key) => [key, "x"])),
      area: "yes",
    },
  });
  const ORDERS = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ];
  const ratingFrom = (states: readonly (readonly OsmFeature[])[]) => {
    const index = new AffordanceIndex({ table: FINE });
    for (const features of states) {
      for (const tile of around) index.acceptTile(tileOf(tile, [...features]));
    }
    const ratings = new Set(tradeOf(index, chunk));
    // Otherwise the areas did not cover the chunk.
    expect(ratings).not.toContain(1);
    return ratings;
  };

  it("knows factors whose order moves a rating over a limit", () => {
    expect(hundredthsOf(1.5 * 1.5 * 0.44222222)).toBe(100);
    expect(hundredthsOf(0.44222222 * 1.5 * 1.5)).toBe(99);
  });

  // Why this test matters: with a lowest rating of 1 the two orders are ground
  // and no ground. A server may list the features of a tile in any order, and
  // two phones that asked at different times would see different places.
  it("does not hang on the order of the features in a tile", () => {
    const three = [area(1, ["a"]), area(2, ["b"]), area(3, ["c"])];
    const ratings = ORDERS.map((order) =>
      ratingFrom([order.flatMap((i) => three[i] ?? [])]),
    );
    for (const rating of ratings) expect(rating).toEqual(ratings[0]);
  });

  // Why this test matters: tags in another order are the same tags, so the
  // index may keep the copy it already has. Which copy that is depends on what
  // was loaded before.
  it("does not hang on the order of the tags, nor on an earlier copy", () => {
    const keys = ["a", "b", "c"];
    const copies = ORDERS.map((order) =>
      area(
        1,
        order.flatMap((i) => keys[i] ?? []),
      ),
    );
    const ratings = copies.flatMap((copy) => [
      ratingFrom([[copy]]),
      ...copies.map((other) => ratingFrom([[other], [copy]])),
    ]);
    for (const rating of ratings) expect(rating).toEqual(ratings[0]);
  });
});
