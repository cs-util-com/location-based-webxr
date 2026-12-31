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
  CANDIDATES_PER_BATCH,
  EVENT_TILE_RES,
  FETCH_RES,
  FIELD_RES,
  QUARTER_HOUR_MS,
  SCORE_DISK_MAX_RADIUS,
  eventCandidates,
  nextEventTime,
  parseRuleTable,
  type LatLng,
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

  // Why this test matters: a tile is a download over a phone's connection. The
  // hexagon of a usable hall can reach over the rim of the map, and the first
  // warm place in front of its door decides without what lies there.
  it("names no tile for a place that has its answer", () => {
    const houses = searchHousesOf(
      new AffordanceIndex({ table: TABLE }),
      TABLE,
      "walkable",
    );

    expect(houses.groundAt(MIDDLE)).toBeUndefined();
    houses.hexagonOf(MIDDLE);
    houses.answered();
    expect(houses.takeMissingTiles()).toEqual([]);
    // It is named again for the next place that waits for it.
    expect(houses.groundAt(MIDDLE)).toBeUndefined();
    expect(houses.takeMissingTiles()).toEqual([HOME]);
  });
});

/** `GEO_EVENT_SEED`, mirrored from `demo-pipeline.ts`. */
const GEO_EVENT_SEED = 20260804;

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

  // Why this test matters: a house on the line between two map tiles can look
  // different in the second one. A search that does not fetch it has no quest
  // there, or one that moves when the user walks on.
  it("fetches the map tile that a house on its place reaches into", async () => {
    const asked: string[] = [];
    const free = await search(
      sourceOf(() => [PARK], asked),
      AT,
    );
    const withoutHouse = new Set(asked);
    const [place] = free.picks;
    if (place === undefined) throw new Error("no event");
    // Large enough to reach over the line, small enough to be measured fast.
    const { lat, lng } = place.position;
    const house = square(2, [lat, lng], 0.004, { building: "yes" });

    asked.length = 0;
    await search(
      sourceOf(() => [PARK, house], asked),
      AT,
    );

    const more = asked.filter((tile) => !withoutHouse.has(tile));
    expect(more.length).toBeGreaterThan(0);
    expect(new Set(asked).size).toBe(asked.length);
  });

  // Why this test matters: a phone loses its connection. A search that asks for
  // the same tile again and again never ends, and one that goes on without it
  // shows a quest that moves when the tile comes.
  it("ends without a quest when the tile of a house does not load", async () => {
    const asked: string[] = [];
    const free = await search(
      sourceOf(() => [PARK], asked),
      AT,
    );
    const withoutHouse = new Set(asked);
    const [place] = free.picks;
    if (place === undefined) throw new Error("no event");
    const { lat, lng } = place.position;
    const house = square(2, [lat, lng], 0.004, { building: "yes" });

    asked.length = 0;
    const whole = sourceOf(() => [PARK, house], asked);
    const refused: string[] = [];
    // A search that would never end is stopped, so that it fails the test
    // instead of hanging it.
    const limit = new AbortController();
    const pipeline = new DemoPipeline({
      table: TABLE,
      source: {
        ...whole,
        fetchTile: (tile, options) => {
          if (withoutHouse.has(tile)) return whole.fetchTile(tile, options);
          refused.push(tile);
          if (refused.length > 20) limit.abort();
          return Promise.reject(new Error("no connection"));
        },
      },
    });
    await pipeline.update(AT, "walkable");
    const { event } = await pipeline.geoEvent(
      AT,
      "walkable",
      TIME,
      limit.signal,
    );

    expect(refused.length).toBeGreaterThan(0);
    expect(new Set(refused).size).toBe(refused.length);
    expect(new Set(asked).size).toBe(asked.length);
    const centre = latLngToCell(AT.lat, AT.lng, EVENT_TILE_RES);
    expect(
      event.picks.filter(
        ({ cell }) => cellToParent(cell, EVENT_TILE_RES) === centre,
      ),
    ).toEqual([]);
  });

  // Why this test matters: two players in one tile have to see one quest. All
  // that both have scored is what the first ten climbs of the tile can reach. A
  // search that goes on after them walks over whatever this phone has seen.
  it("is the same for two players at two ends of a tile", async () => {
    const tile = latLngToCell(AT.lat, AT.lng, EVENT_TILE_RES);
    const corners = cellToBoundary(tile);
    const [lat0, lng0] = cellToLatLng(tile);
    // Half way from the middle to two corners that face each other.
    const [east, west] = [corners[0], corners[3]].map((corner) => ({
      lat: (lat0 + (corner?.[0] ?? lat0)) / 2,
      lng: (lng0 + (corner?.[1] ?? lng0)) / 2,
    }));
    if (east === undefined || west === undefined) throw new Error("no corner");
    const lats = corners.map(([lat]) => lat);
    const lngs = corners.map(([, lng]) => lng);
    const box = {
      south: Math.min(...lats),
      north: Math.max(...lats),
      west: Math.min(...lngs),
      east: Math.max(...lngs),
    };

    const seen: { times: number; differ: number[]; found: number } = {
      times: 0,
      differ: [],
      found: 0,
    };
    // In both of these quarter hours a second batch gives them two quests.
    for (const quarter of [1, 4]) {
      const now = TIME + quarter * QUARTER_HOUR_MS;
      const first = eventCandidates({
        bbox: box,
        globalSeed: GEO_EVENT_SEED,
        eventTime: nextEventTime(now),
        count: CANDIDATES_PER_BATCH,
      });
      // A park is flat ground: each climb ends where it starts, in a house.
      const houses = first.map(({ lat, lng }, i) =>
        square(i + 2, [lat, lng], 0.0002, { building: "yes" }),
      );
      const isOfTile = ({ evaluated }: { evaluated: readonly LatLng[] }) =>
        evaluated.every(
          ({ lat, lng }) =>
            lat >= box.south &&
            lat <= box.north &&
            lng >= box.west &&
            lng <= box.east,
        );
      const questOf = async (at: LatLng) => {
        const pipeline = new DemoPipeline({
          source: sourceOf(() => [PARK, ...houses]),
          table: TABLE,
        });
        await pipeline.update(at, "walkable", undefined, SCORE_DISK_MAX_RADIUS);
        const { event } = await pipeline.geoEvent(at, "walkable", now);
        return event.picks.filter(isOfTile).map(({ cell }) => cell);
      };
      const [one, other] = [await questOf(east), await questOf(west)];
      seen.times += 1;
      seen.found += one.length + other.length;
      if (one.join() !== other.join()) seen.differ.push(quarter);
    }

    expect(seen).toEqual({ times: 2, differ: [], found: 0 });
  });
});
