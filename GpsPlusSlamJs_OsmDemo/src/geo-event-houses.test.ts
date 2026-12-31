/**
 * Why these tests matter: the search asks for houses in its own words, a cell
 * and a kind of ground, and what is missing has to come out as tiles to fetch.
 * An answer given too early is an event that moves later.
 *
 * @see geo-event-houses.ts.md
 */

import {
  cellToBoundary,
  cellToChildren,
  cellToLatLng,
  cellToParent,
  gridDisk,
  latLngToCell,
} from "h3-js";
import {
  AFFORDANCE_RES,
  AffordanceIndex,
  FETCH_RES,
  FIELD_RES,
  SCORE_CHUNK_RES,
  parseRuleTable,
  type OsmDataSource,
  type OsmFeature,
  type OsmTileResult,
} from "osm-h3";
import { describe, expect, it } from "vitest";

import { DemoPipeline } from "./demo-pipeline.js";
import { searchHousesOf } from "./geo-event-houses.js";

const TABLE = parseRuleTable(
  ["id,Key,Value,walkable", "leisure_park,leisure,park,3"].join("\n"),
  { source: "test", fetchedAt: 0 },
);

const HOME = latLngToCell(50.1, 8.6, FETCH_RES);
const [middleLat, middleLng] = cellToLatLng(HOME);
const MIDDLE = latLngToCell(middleLat, middleLng, AFFORDANCE_RES);

/** A square around a point, so many degrees to each side. */
const square = (
  id: number,
  [lat, lng]: readonly [number, number],
  reach: number,
  tags: Record<string, string>,
): OsmFeature => ({
  type: "way",
  id,
  geometry: [
    { lat: lat - reach, lng: lng - reach },
    { lat: lat - reach, lng: lng + reach },
    { lat: lat + reach, lng: lng + reach },
    { lat: lat + reach, lng: lng - reach },
    { lat: lat - reach, lng: lng - reach },
  ],
  tags,
});

const tileOf = (
  tile: string,
  features: readonly OsmFeature[],
): OsmTileResult => ({
  tile,
  features: [...features],
  fetchedAt: 0,
  sourceId: "fixture:houses",
  schemaVersion: 1,
  skipped: [],
});

describe("searchHousesOf", () => {
  // Why this test matters: "nothing outside in the hexagon" is only true when
  // the whole hexagon was looked at, and with the heat of every cell in it.
  it("scores the whole search hexagon and the ground beside it", () => {
    const index = new AffordanceIndex({ table: TABLE });
    index.acceptTile(
      tileOf(HOME, [
        square(1, [middleLat, middleLng], 0.02, { leisure: "park" }),
      ]),
    );
    const houses = searchHousesOf(index, TABLE, "walkable");

    const cells = [...houses.hexagonOf(MIDDLE)];

    expect(new Set(cells)).toEqual(
      new Set(cellToChildren(cellToParent(MIDDLE, FIELD_RES), AFFORDANCE_RES)),
    );
    const read = new Set(cells.flatMap((cell) => gridDisk(cell, 1)));
    expect(
      [...read].filter((cell) => index.cellState(cell).state === "unknown"),
    ).toEqual([]);
    expect(houses.takeMissingTiles()).toEqual([]);
  });

  // Why this test matters: whoever is not told which tile is missing waits
  // for ever.
  it("names the tile a house and a hexagon wait for, once", () => {
    const houses = searchHousesOf(
      new AffordanceIndex({ table: TABLE }),
      TABLE,
      "walkable",
    );

    expect(houses.groundAt(MIDDLE)).toBeUndefined();
    expect(houses.takeMissingTiles()).toEqual([HOME]);
    expect(houses.takeMissingTiles()).toEqual([]);

    expect(houses.hexagonOf(MIDDLE)).toHaveLength(343);
    expect(houses.takeMissingTiles()).toEqual([HOME]);
  });
});

describe("a geo-event and the houses of the town", () => {
  const TIME = 1_700_000_000_000;
  const AT = { lat: 50.9413, lng: 6.9583 };
  const PARK = square(1, [AT.lat, AT.lng], 0.05, { leisure: "park" });

  const sourceOf = (
    features: (tile: string) => readonly OsmFeature[],
    asked: string[] = [],
  ): OsmDataSource => ({
    attribution: "© OpenStreetMap contributors",
    sourceId: "fixture:houses",
    fetchTile: (tile) => {
      asked.push(tile);
      return Promise.resolve(tileOf(tile, features(tile)));
    },
  });

  const search = async (
    source: OsmDataSource,
    at: { lat: number; lng: number },
  ) => {
    const pipeline = new DemoPipeline({ source, table: TABLE });
    await pipeline.update(at, "walkable");
    return (await pipeline.geoEvent(at, "walkable", TIME)).event;
  };

  // Why this test matters: this is what a player sees. A quest in a kitchen
  // cannot be reached.
  it("moves out of a house that is built on its place", async () => {
    const free = await search(
      sourceOf(() => [PARK]),
      AT,
    );
    const before = free.picks.map(({ cell }) => cell);
    expect(before.length).toBeGreaterThan(0);
    const HALF = 0.0002;
    const houses = free.picks.map(({ position }, i) =>
      square(i + 2, [position.lat, position.lng], HALF, { building: "yes" }),
    );

    const built = await search(
      sourceOf(() => [PARK, ...houses]),
      AT,
    );

    expect(built.picks.length).toBeGreaterThan(0);
    const inHouses = built.picks.filter(({ position }) =>
      free.picks.some(
        ({ position: { lat, lng } }) =>
          Math.abs(position.lat - lat) < HALF &&
          Math.abs(position.lng - lng) < HALF,
      ),
    );
    expect(inHouses).toEqual([]);
  });

  // Why this test matters: at the rim of a map tile the house can be drawn in
  // the next tile alone. A search that does not fetch it shows a quest in the
  // house, and moves it when the user walks on.
  it("fetches the next map tile before it answers at its rim", async () => {
    const found: string[] = [];
    // The rim of a tile, walked in small steps: at one of them the best place
    // lies so close to the line that the next tile has a say.
    const corners = cellToBoundary(HOME);
    for (let step = 0; step < 24 && found.length === 0; step++) {
      const side = Math.floor(step / 4);
      const [a, b] = [corners[side], corners[(side + 1) % corners.length]];
      if (a === undefined || b === undefined) continue;
      const part = ((step % 4) + 0.5) / 4;
      const at = {
        lat: a[0] + part * (b[0] - a[0]),
        lng: a[1] + part * (b[1] - a[1]),
      };
      const park = square(1, [at.lat, at.lng], 0.05, { leisure: "park" });
      const asked: string[] = [];
      const pipeline = new DemoPipeline({
        source: sourceOf(() => [park], asked),
        table: TABLE,
      });
      const { event } = await pipeline.geoEvent(at, "walkable", TIME);
      const held = new Set(asked);
      for (const { cell } of event.picks) {
        const chunk = cellToParent(cell, SCORE_CHUNK_RES);
        for (const [lat, lng] of cellToBoundary(chunk)) {
          const tile = latLngToCell(lat, lng, FETCH_RES);
          expect(held).toContain(tile);
          if (tile !== cellToParent(cell, FETCH_RES)) found.push(tile);
        }
      }
    }
    // Otherwise this test has looked at nothing.
    expect(found.length).toBeGreaterThan(0);
  }, 60_000);
});
