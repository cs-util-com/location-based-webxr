import {
  cellToBoundary,
  cellToChildren,
  cellToLatLng,
  gridDisk,
  latLngToCell,
} from "h3-js";
import { describe, expect, it, vi } from "vitest";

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

/** Grass over everything within about a kilometre. */
function meadowAround(chunk: string): OsmFeature {
  const [lat, lng] = cellToLatLng(chunk);
  const corners = [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ].map(([dy = 0, dx = 0]) => ({
    lat: lat + dy * 0.01,
    lng: lng + dx * 0.015,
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
