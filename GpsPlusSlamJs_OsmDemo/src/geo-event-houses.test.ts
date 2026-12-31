/**
 * Why these tests matter: the search asks for houses in its own words, a cell
 * and a kind of ground, and what is missing has to come out as tiles to fetch.
 * An answer given too early is an event that moves later.
 *
 * @see geo-event-houses.ts.md
 */

import {
  cellToBoundary,
  cellToCenterChild,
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
  SCORE_CHUNK_RES,
  SCORE_DISK_MAX_RADIUS,
  bestPickForTile,
  eventCandidates,
  nextEventTime,
  parseRuleTable,
  toFetchTile,
  type GeoEvent,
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

const TIME = 1_700_000_000_000;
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

  // Why this test matters: a climb reads ground nobody has scored. It has to be
  // scored on the way, or named as missing, and never be taken for cold ground.
  it("scores a cell whose heat is asked for, or names its tile", () => {
    const index = new AffordanceIndex({ table: TABLE });
    const ground = searchHousesOf(index, TABLE, "walkable");

    expect(ground.heatAt(MIDDLE)).toBeUndefined();
    expect(ground.takeMissingTiles()).toEqual([HOME]);

    index.acceptTile(
      tileOf(HOME, [
        square(1, [middleLat, middleLng], 0.001, { leisure: "park" }),
      ]),
    );
    expect(ground.heatAt(MIDDLE)).toBe(3);
    const bare = latLngToCell(middleLat + 0.003, middleLng, AFFORDANCE_RES);
    expect(ground.heatAt(bare)).toBe(1);
    expect(ground.takeMissingTiles()).toEqual([]);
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

  // Why this test matters: a picture is drawn over the rim of the map, also when
  // the next tile did not load. Its ground is kept as empty then. A search that
  // believes it never asks for the tile, and has no quest there for ever.
  it("takes ground without its map tile for unknown, though it was drawn", () => {
    const index = new AffordanceIndex({ table: TABLE });
    index.acceptTile(tileOf(HOME, []));
    const isBeyond = (cell: string) => toFetchTile(cell) !== HOME;
    // A hexagon at the rim of the tile, and the ground beside it.
    const edge = cellToChildren(HOME, FIELD_RES).find((hexagon) =>
      gridDisk(hexagon, 1).some(isBeyond),
    );
    if (edge === undefined) throw new Error("no hexagon at the rim");
    const inside = cellToCenterChild(edge, AFFORDANCE_RES);
    const [lat, lng] = cellToLatLng(inside);
    index.update({ lat, lng }, SCORE_DISK_MAX_RADIUS);
    const beyond = gridDisk(inside, 20).find(isBeyond) ?? "";
    expect(index.cellState(beyond).state).toBe("empty");
    const ground = searchHousesOf(index, TABLE, "walkable");

    expect(ground.heatAt(beyond)).toBeUndefined();
    expect(ground.takeMissingTiles()).toEqual([toFetchTile(beyond)]);
    ground.hexagonOf(inside);
    expect(ground.takeMissingTiles()).toContain(toFetchTile(beyond));

    // Its map comes: what was kept as empty is forgotten.
    index.acceptTile(
      tileOf(toFetchTile(beyond), [
        square(1, cellToLatLng(beyond), 0.002, { leisure: "park" }),
      ]),
    );
    expect(ground.heatAt(beyond)).toBe(3);
  });

  // Why this test matters: a hall counts only where nothing outside fits in its
  // hexagon. Ground at the rim that fits because of a park in the next map tile
  // must not be taken for cold only because that tile did not load for once.
  it("takes no hall while the ground outside waits for a map tile", () => {
    const placeOf = (cell: string) => {
      const [lat, lng] = cellToLatLng(cell);
      return { lat, lng };
    };
    /** The ground beside a hexagon at the rim that lies in the next tile. */
    const beyondOf = (cell: string) =>
      cellToChildren(cellToParent(cell, FIELD_RES), AFFORDANCE_RES)
        .flatMap((each) => gridDisk(each, 1))
        .filter((each) => toFetchTile(each) !== HOME);
    /** A hall that is known without the next map tile, though near its rim. */
    const hallAtTheRim = () => {
      for (const hexagon of cellToChildren(HOME, FIELD_RES)) {
        const [beyond] = beyondOf(cellToCenterChild(hexagon, AFFORDANCE_RES));
        if (beyond === undefined) continue;
        for (const chunk of cellToChildren(hexagon, SCORE_CHUNK_RES)) {
          const cell = cellToCenterChild(chunk, AFFORDANCE_RES);
          const at = cellToLatLng(cell);
          const map = [
            square(1, at, 0.0003, { building: "yes" }),
            square(2, at, 0.0001, { leisure: "park" }),
          ];
          const index = new AffordanceIndex({ table: TABLE });
          index.acceptTile(tileOf(HOME, map));
          const { groundAt } = searchHousesOf(index, TABLE, "walkable");
          if (groundAt(cell) === "usableHouse")
            return { index, hall: cell, beyond };
        }
      }
      throw new Error("no such hall");
    };
    const { index, hall, beyond } = hallAtTheRim();
    // The picture is drawn without the next tile.
    index.update(placeOf(hall), SCORE_DISK_MAX_RADIUS);
    expect(index.cellState(beyond).state).toBe("empty");
    const houses = searchHousesOf(index, TABLE, "walkable");
    const { lat, lng } = placeOf(hall);
    const pick = () =>
      bestPickForTile({
        bbox: { south: lat, north: lat, west: lng, east: lng },
        globalSeed: 1,
        eventTime: TIME,
        toCell: () => hall,
        toLatLng: placeOf,
        heatAt: houses.heatAt,
        neighbours: (cell) => gridDisk(cell, 1),
        steps: 0,
        batches: 1,
        houses,
      });

    expect(pick()).toBeUndefined();
    const missing = houses.takeMissingTiles();
    expect(missing).toContain(toFetchTile(beyond));

    for (const tile of missing) index.acceptTile(tileOf(tile, []));
    // Nothing outside after all: the hall counts.
    expect(pick()?.cell).toBe(hall);
  });
});

/** `GEO_EVENT_SEED`, mirrored from `demo-pipeline.ts`. */
const GEO_EVENT_SEED = 20260804;

describe("a geo-event and the houses of the town", () => {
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

  /** The box in which the places of a tile lie. */
  const boxOf = (tile: string) => {
    const corners = cellToBoundary(tile);
    const lats = corners.map(([lat]) => lat);
    const lngs = corners.map(([, lng]) => lng);
    return {
      south: Math.min(...lats),
      north: Math.max(...lats),
      west: Math.min(...lngs),
      east: Math.max(...lngs),
    };
  };
  /** The ten places of a tile that are tried as the first, second, ... ten. */
  const batchOf = (tile: string, batch: number, now: number) =>
    eventCandidates({
      bbox: boxOf(tile),
      globalSeed: GEO_EVENT_SEED + batch * CANDIDATES_PER_BATCH,
      eventTime: nextEventTime(now),
      count: CANDIDATES_PER_BATCH,
    });
  /** The quest of one tile, found by the place its climb started from. */
  const questOf = (event: GeoEvent, tile: string, now: number) => {
    const places = new Set(
      Array.from({ length: 10 }, (_, batch) => batchOf(tile, batch, now))
        .flat()
        .map(({ lat, lng }) => `${lat},${lng}`),
    );
    return event.picks
      .filter(({ candidate: { lat, lng } }) => places.has(`${lat},${lng}`))
      .map(({ cell }) => cell);
  };
  /** A park is flat ground: a climb ends where it starts, here in a house. */
  const housesOn = (places: readonly LatLng[]) =>
    places.map(({ lat, lng }, i) =>
      square(i + 2, [lat, lng], 0.0002, { building: "yes" }),
    );
  /** Parks on the second ten places that no climb of the first ten reaches. */
  const parksPastTheFirst = (tile: string, now: number) => {
    const first = batchOf(tile, 0, now);
    return batchOf(tile, 1, now)
      .filter(({ lat, lng }) =>
        first.every(
          (at) =>
            Math.abs(at.lat - lat) > 0.0012 || Math.abs(at.lng - lng) > 0.002,
        ),
      )
      .map(({ lat, lng }, i) =>
        square(i + 2, [lat, lng], 0.0003, { leisure: "park" }),
      );
  };

  // Why this test matters: two players in one tile have to see one quest, and
  // to have one where the first ten places give none. The second ten may only be
  // judged when their ground is scored, or the answer hangs on what this phone
  // has seen: where its player stands, and where they have been.
  it.each([
    [
      "houses stand on the first ten places",
      (tile: string, now: number) => [PARK, ...housesOn(batchOf(tile, 0, now))],
    ],
    ["no climb from the first ten places finds good ground", parksPastTheFirst],
  ])(
    "is the same for two players in a tile where %s",
    async (_name, mapOf) => {
      const tile = latLngToCell(AT.lat, AT.lng, EVENT_TILE_RES);
      const corners = cellToBoundary(tile);
      const [lat0, lng0] = cellToLatLng(tile);
      // Half way from the middle to two corners that face each other.
      const [east, west] = [corners[0], corners[3]].map((corner) => ({
        lat: (lat0 + (corner?.[0] ?? lat0)) / 2,
        lng: (lng0 + (corner?.[1] ?? lng0)) / 2,
      }));
      if (east === undefined || west === undefined)
        throw new Error("no corner");

      const seen = { quests: [] as number[], differ: [] as number[] };
      for (const quarter of [1, 4]) {
        const now = TIME + quarter * QUARTER_HOUR_MS;
        const features = mapOf(tile, now);
        const questAt = async (at: LatLng, walked: readonly LatLng[]) => {
          const pipeline = new DemoPipeline({
            source: sourceOf(() => features),
            table: TABLE,
          });
          for (const each of walked) {
            await pipeline.update(
              each,
              "walkable",
              undefined,
              SCORE_DISK_MAX_RADIUS,
            );
          }
          const { event } = await pipeline.geoEvent(at, "walkable", now);
          return questOf(event, tile, now);
        };
        const all = [
          await questAt(east, [east]),
          await questAt(west, [west]),
          // One who has seen nothing yet, and one who has walked through.
          await questAt(west, []),
          await questAt(east, [
            west,
            { lat: lat0, lng: lng0 },
            ...batchOf(tile, 1, now).slice(0, 3),
            east,
          ]),
        ];
        seen.quests.push(...all.map((quest) => quest.length));
        if (new Set(all.map(String)).size > 1) seen.differ.push(quarter);
      }

      expect(seen).toEqual({ quests: Array(8).fill(1), differ: [] });
    },
    60_000,
  );

  /**
   * A tile with good ground only on its second ten places. One map tile is
   * enough for the first ten and for the best of the second, not for all.
   */
  const tileAtTheRim = () => {
    const home = latLngToCell(AT.lat, AT.lng, FETCH_RES);
    const cellOf = ({ lat, lng }: LatLng) =>
      latLngToCell(lat, lng, AFFORDANCE_RES);
    const isInHome = (at: LatLng) =>
      gridDisk(cellOf(at), 6).every((cell) => toFetchTile(cell) === home);
    for (let quarter = 0; quarter < 96; quarter += 1) {
      const now = TIME + quarter * QUARTER_HOUR_MS;
      for (const tile of cellToChildren(home, EVENT_TILE_RES)) {
        const second = batchOf(tile, 1, now);
        if (!batchOf(tile, 0, now).every(isInHome)) continue;
        if (second.every(isInHome)) continue;
        const map = parksPastTheFirst(tile, now);
        const index = new AffordanceIndex({ table: TABLE });
        index.acceptTile(tileOf(home, map));
        const ground = searchHousesOf(index, TABLE, "walkable");
        // Equally warm places: the first of them is the best.
        const best = second.find((at) => ground.heatAt(cellOf(at)) === 3);
        if (best && ground.groundAt(cellOf(best)) === "outside") {
          return { home, tile, now, map };
        }
      }
    }
    throw new Error("no such tile");
  };

  // Why this test matters: a phone loses its connection between the first ten
  // places and the second. Whoever judges the rest of the ten, or goes on to
  // the third, has another quest than the player beside them.
  it("ends without a quest when the ground of the second ten does not load", async () => {
    const { home, tile, now, map } = tileAtTheRim();
    const [lat, lng] = cellToLatLng(tile);
    const search = async (isServed: (tile: string) => boolean) => {
      const asked: string[] = [];
      const whole = sourceOf(() => map, asked);
      const pipeline = new DemoPipeline({
        table: TABLE,
        source: {
          ...whole,
          fetchTile: (each, options) => {
            if (isServed(each)) return whole.fetchTile(each, options);
            asked.push(each);
            return Promise.reject(new Error("no connection"));
          },
        },
      });
      const { event } = await pipeline.geoEvent({ lat, lng }, "walkable", now);
      return { asked, quest: questOf(event, tile, now) };
    };

    const online = await search(() => true);
    expect(online.quest).toHaveLength(1);
    expect(online.asked.length).toBeGreaterThan(1);

    const offline = await search((each) => each === home);
    expect(offline.quest).toEqual([]);
    // The first tile that does not come ends it.
    expect(offline.asked).toEqual(online.asked.slice(0, 2));
  });

  // Why this test matters: a server that answers with another tile leaves the
  // ground missing. Asking again and again would never end.
  it("asks once for a tile that comes under another name", async () => {
    const asked: string[] = [];
    const other = gridDisk(HOME, 3).at(-1) ?? "";
    const pipeline = new DemoPipeline({
      table: TABLE,
      source: {
        ...sourceOf(() => []),
        fetchTile: (each) => {
          asked.push(each);
          return asked.length > 5
            ? Promise.reject(new Error("asked again"))
            : Promise.resolve(tileOf(other, []));
        },
      },
    });
    const { event } = await pipeline.geoEvent(AT, "walkable", TIME);
    expect(event.picks).toEqual([]);
    expect(asked).toHaveLength(1);
  });

  const cellAt = ({ lat, lng }: LatLng) =>
    latLngToCell(lat, lng, AFFORDANCE_RES);
  /** The tiles and quarter hours of one map tile. */
  function* tilesInTime(home: string) {
    for (let quarter = 0; quarter < 96; quarter += 1) {
      const now = TIME + quarter * QUARTER_HOUR_MS;
      for (const tile of cellToChildren(home, EVENT_TILE_RES))
        yield { tile, now };
    }
  }
  /**
   * The quest of a player whose picture was drawn while a map tile did not load
   * for once, and of one whose map always loaded.
   */
  const withAndWithoutFailure = async (
    { at, tile, now }: { at: LatLng; tile: string; now: number },
    home: string,
    mapOf: (tile: string) => readonly OsmFeature[],
  ) => {
    const run = async (fails: boolean) => {
      const asked: string[] = [];
      const whole = sourceOf(mapOf, asked);
      let isOnline = !fails;
      const pipeline = new DemoPipeline({
        table: TABLE,
        source: {
          ...whole,
          fetchTile: (each, options) =>
            isOnline || each === home
              ? whole.fetchTile(each, options)
              : Promise.reject(new Error("no connection")),
        },
      });
      await pipeline.update(at, "walkable", undefined, SCORE_DISK_MAX_RADIUS);
      isOnline = true;
      asked.length = 0;
      const { event } = await pipeline.geoEvent(at, "walkable", now);
      return { asked, quest: questOf(event, tile, now) };
    };
    return { online: await run(false), failed: await run(true) };
  };

  // Why this test matters: a phone loses its connection while the picture is
  // drawn, and has it back when the player asks for a quest. The player beside
  // them has a quest there, so they need the same one.
  it("fetches a map tile that did not load for the picture, and finds the same quest", async () => {
    const home = latLngToCell(AT.lat, AT.lng, FETCH_RES);
    const spotAtTheRim = () => {
      for (const { tile, now } of tilesInTime(home)) {
        const reach = batchOf(tile, 0, now).flatMap((at) =>
          gridDisk(cellAt(at), 6),
        );
        const beyond = reach.find((cell) => toFetchTile(cell) !== home);
        if (beyond === undefined) continue;
        // The player stands beside the first ground that is not here.
        for (const cell of gridDisk(beyond, 20)) {
          const [lat, lng] = cellToLatLng(cell);
          if (
            toFetchTile(cell) === home &&
            latLngToCell(lat, lng, EVENT_TILE_RES) === tile
          )
            return { at: { lat, lng }, tile, now };
        }
      }
      throw new Error("no such place");
    };

    const { online, failed } = await withAndWithoutFailure(
      spotAtTheRim(),
      home,
      () => [square(1, cellToLatLng(home), 0.09, { leisure: "park" })],
    );

    expect(online.quest).toHaveLength(1);
    expect(failed.asked.length).toBeGreaterThan(0);
    expect(failed.quest).toEqual(online.quest);
  });

  /** A tile without any quest: no batch of it finds good ground. */
  const barrenSearch = async (
    rest: (search: AbortController, pipeline: DemoPipeline) => void,
  ) => {
    const search = new AbortController();
    let clock = 0;
    const pipeline: DemoPipeline = new DemoPipeline({
      source: sourceOf(() => []),
      table: TABLE,
      // Each look at the clock is a second later: every step fills a piece.
      monotonicNow: () => (clock += 1000),
      rest: () => {
        rest(search, pipeline);
        return Promise.resolve();
      },
    });
    for (const tile of gridDisk(latLngToCell(AT.lat, AT.lng, FETCH_RES), 1)) {
      const [lat, lng] = cellToLatLng(tile);
      await pipeline.update({ lat, lng }, "walkable", undefined, 0);
    }
    const scored = () => pipeline.stats().chunksScored;
    const before = scored();
    const event = pipeline.geoEvent(AT, "walkable", TIME, search.signal);
    return { event, scoredBySearch: () => scored() - before };
  };

  // Why this test matters: the worker has one thread. A search of up to 70
  // batches in one go lets a tap wait for seconds, also the one that ends it.
  it("lets other messages go between two batches, and stops there when it is ended", async () => {
    let rests = 0;
    const whole = await barrenSearch(() => {
      rests += 1;
    });
    expect((await whole.event).event.picks).toEqual([]);
    expect(rests).toBeGreaterThan(20);

    const ended = await barrenSearch((search) => {
      search.abort();
    });
    await expect(ended.event).rejects.toThrow(/abort/i);
    // One batch was scored, of up to ten in each of seven tiles.
    expect(ended.scoredBySearch()).toBeGreaterThan(0);
    expect(ended.scoredBySearch()).toBeLessThan(whole.scoredBySearch() / 10);
  });

  // Why this test matters: while the search rests, a map tile can come and the
  // picture can move on, which drops scores. The quest has to be the one of a
  // search on that map, not half of it from the map before.
  it("finds the same quest when a map tile comes while it rests", async () => {
    const tile = latLngToCell(AT.lat, AT.lng, EVENT_TILE_RES);
    const now = TIME + QUARTER_HOUR_MS;
    const map = parksPastTheFirst(tile, now);
    const far = gridDisk(latLngToCell(AT.lat, AT.lng, FETCH_RES), 1).at(-1);
    const [farLat, farLng] = cellToLatLng(far ?? "");
    const run = async (inRest: number) => {
      let clock = 0;
      let rests = 0;
      let arriving: Promise<unknown> | undefined;
      const pipeline: DemoPipeline = new DemoPipeline({
        // Only the far tile names the park that lies around all of them.
        source: sourceOf((each) => (each === far ? [PARK, ...map] : map)),
        table: TABLE,
        monotonicNow: () => (clock += 1000),
        maxChunks: 1,
        rest: async () => {
          rests += 1;
          if (rests === inRest) arriving = bring();
          await arriving;
        },
      });
      const bring = () =>
        pipeline.update({ lat: farLat, lng: farLng }, "walkable");
      await pipeline.update(AT, "walkable");
      if (inRest === 0) arriving = bring();
      await arriving;
      return (await pipeline.geoEvent(AT, "walkable", now)).event;
    };

    const event = await run(0);
    // After the first ten places of the player's own tile: in its search, and in
    // the last one, over all tiles.
    expect(await run(1)).toEqual(event);
    expect(await run(3)).toEqual(event);
    expect(questOf(event, tile, now)).toHaveLength(1);
  });

  /** The same features, each with an id of its own. */
  const numbered = (features: readonly OsmFeature[]): OsmFeature[] =>
    features.map((feature, i) => ({ ...feature, id: i + 1 }));
  /**
   * Asks for a quest in the middle of a tile, with one map tile here. In the
   * given rest of the search the picture of another one is drawn.
   */
  const questWhile = async (scene: {
    readonly home: string;
    readonly tile: string;
    readonly now: number;
    readonly mapOf: (mapTile: string) => readonly OsmFeature[];
    readonly comes?: { readonly mapTile: string; readonly inRest: number };
    readonly isServed?: (mapTile: string) => boolean;
    /** The picture of a tile that is refused is drawn before the refusal. */
    readonly drawOnFailure?: boolean;
  }) => {
    const { home, tile, now, mapOf, comes, isServed } = scene;
    const middleOf = (cell: string) => {
      const [lat, lng] = cellToLatLng(cell);
      return { lat, lng };
    };
    const asked: string[] = [];
    const whole = sourceOf(mapOf, asked);
    let clock = 0;
    let rests = 0;
    const draw = (mapTile: string) =>
      pipeline.update(middleOf(mapTile), "walkable", undefined, 0);
    const pipeline: DemoPipeline = new DemoPipeline({
      table: TABLE,
      source: {
        ...whole,
        fetchTile: async (each, options) => {
          if (isServed?.(each) ?? true) return whole.fetchTile(each, options);
          asked.push(each);
          if (scene.drawOnFailure === true) await draw(each);
          throw new Error("no connection");
        },
      },
      // A new picture drops the scores of the old one.
      maxChunks: 1,
      // Each look at the clock is a second later: every step fills a piece.
      monotonicNow: () => (clock += 1000),
      rest: async () => {
        rests += 1;
        // Nothing here takes so many: a search without an end fails instead.
        if (rests > 1000) throw new Error("the search does not end");
        if (comes?.inRest === rests) await draw(comes.mapTile);
      },
    });
    await draw(home);
    // In no rest at all, but before the search.
    if (comes?.inRest === 0) await draw(comes.mapTile);
    asked.length = 0;
    const { event, missingTile } = await pipeline.geoEvent(
      middleOf(tile),
      "walkable",
      now,
    );
    const quest = questOf(event, tile, now);
    return { asked, event, missingTile, quest, rests };
  };
  const mapTilesOf = (places: readonly LatLng[]) =>
    new Set(places.flatMap((at) => gridDisk(cellAt(at), 6)).map(toFetchTile));

  // Why this test matters: a download takes up to a minute and a half, and the
  // tiles around are not worth one. When a map tile comes for the picture, the
  // search starts again and must not take a neighbour's missing tile for one of
  // the player's own.
  it("downloads nothing for a neighbour when a map tile comes in the last search", async () => {
    const home = latLngToCell(AT.lat, AT.lng, FETCH_RES);
    const scene = {
      home,
      tile: cellToCenterChild(home, EVENT_TILE_RES),
      now: TIME,
      mapOf: () => [],
    };
    const calm = await questWhile(scene);
    expect(calm.asked).toEqual([]);
    // The neighbours do wait for map tiles.
    expect(calm.event.tilesSearched).toBeLessThan(7);

    for (const mapTile of gridDisk(home, 1).slice(1)) {
      const late = await questWhile({
        ...scene,
        comes: { mapTile, inRest: calm.rests },
      });
      expect(late.asked).toEqual([mapTile]);
    }
  });

  /** The first ten places need one more map tile, and the second ten a third. */
  const tileAtTheCorner = () => {
    const home = latLngToCell(AT.lat, AT.lng, FETCH_RES);
    for (const { tile, now } of tilesInTime(home)) {
      const first = mapTilesOf(batchOf(tile, 0, now));
      const second = mapTilesOf(batchOf(tile, 1, now));
      const [next] = [...first].filter((each) => each !== home);
      if (next === undefined || !first.has(home) || first.size !== 2) continue;
      if ([...second].every((each) => first.has(each))) continue;
      const map = parksPastTheFirst(tile, now);
      if (map.length > 0) return { home, tile, now, next, mapOf: () => map };
    }
    throw new Error("no such tile");
  };

  // Why this test matters: a player walks while the search rests, and the
  // picture loads the very map tile the search has just asked for. The search
  // has to go on from there, or the player beside them has a quest and they
  // have none.
  it("goes on when the map tile it waits for comes in its own rest", async () => {
    const { next, ...scene } = tileAtTheCorner();
    const calm = await questWhile(scene);
    expect(calm.asked[0]).toBe(next);
    expect(calm.asked.length).toBeGreaterThan(1);
    expect(calm.quest).toHaveLength(1);

    const late = await questWhile({
      ...scene,
      comes: { mapTile: next, inRest: 1 },
    });
    expect(late.asked).toEqual(calm.asked);
    expect(late.quest).toEqual(calm.quest);
  });

  // Why this test matters: the picture can load the same map tile while the
  // search still downloads it. When the search's own download fails then, the
  // tile is here all the same, and the search has to go on with it.
  it("goes on when its own download fails and the picture has the tile", async () => {
    const { next, home, tile, now, mapOf } = tileAtTheCorner();
    const calm = await questWhile({ home, tile, now, mapOf });
    let tries = 0;
    const late = await questWhile({
      home,
      tile,
      now,
      mapOf,
      isServed: (each) => each !== next || ++tries > 1,
      drawOnFailure: true,
    });
    expect(tries).toBe(2);
    expect(late.asked).toEqual([next, ...calm.asked]);
    expect(late.quest).toEqual(calm.quest);
    // The tile is here after all, so nothing is reported as missing.
    expect(late.missingTile).toBeUndefined();
  });

  const isAllIn = (home: string, places: readonly LatLng[]) =>
    [...mapTilesOf(places)].every((each) => each === home);
  const parkAt = ({ lat, lng }: LatLng) =>
    square(0, [lat, lng], 0.0003, { leisure: "park" });
  /** Large enough to reach over a rim that is near. */
  const HOUSE_REACH = 0.0012;
  const houseAt = ({ lat, lng }: LatLng) =>
    square(0, [lat, lng], HOUSE_REACH, { building: "yes" });
  /** The other map tile under a house at a place, when there is just one. */
  const beyondHouseAt = (home: string, { lat, lng }: LatLng) => {
    const sides = [-HOUSE_REACH, HOUSE_REACH];
    const corners = sides.flatMap((north) =>
      sides.map((east) => ({ lat: lat + north, lng: lng + east })),
    );
    const under = new Set(corners.map((at) => toFetchTile(cellAt(at))));
    under.delete(home);
    return under.size === 1 ? [...under][0] : undefined;
  };
  /**
   * Good ground on the second ten places, and a house that reaches into a map
   * tile that is not here. Only a third one, far away, names a park in it, on
   * one of the first ten places.
   */
  function* parksFromFarAway() {
    const home = latLngToCell(AT.lat, AT.lng, FETCH_RES);
    for (const { tile, now } of tilesInTime(home)) {
      const first = batchOf(tile, 0, now);
      if (!isAllIn(home, [...first, ...batchOf(tile, 1, now)])) continue;
      const map = parksPastTheFirst(tile, now);
      if (map.length === 0) continue;
      for (const place of first) {
        const own = beyondHouseAt(home, place);
        if (own === undefined) continue;
        const scene = (elsewhere: readonly OsmFeature[], other = own) => {
          const far = gridDisk(home, 1).find(
            (each) => each !== home && each !== own && each !== other,
          );
          const before = numbered([...map, houseAt(place), ...elsewhere]);
          const after = numbered([...before, parkAt(place)]);
          const mapOf = (each: string) => (each === far ? after : before);
          return { home, tile, now, far: far ?? "", mapOf };
        };
        yield { home, tile, now, own, scene };
      }
    }
  }
  const parkFromFarAway = () => {
    for (const { scene } of parksFromFarAway()) return scene([]);
    throw new Error("no such house");
  };
  /** The same, and a quest beside it waits for a map tile named before. */
  const twoHousesThatWait = () => {
    for (const { home, tile, now, own, scene } of parksFromFarAway()) {
      const mine = [...batchOf(tile, 0, now), ...batchOf(tile, 1, now)];
      for (const beside of gridDisk(tile, 1)) {
        const places = batchOf(beside, 0, now);
        if (beside === tile || !isAllIn(home, places)) continue;
        for (const place of places) {
          const other = beyondHouseAt(home, place);
          // The tiles that houses wait for are named in the order of their ids.
          if (other === undefined || !(other < own)) continue;
          const isApart = mine.every(
            ({ lat, lng }) =>
              Math.abs(lat - place.lat) > 0.003 ||
              Math.abs(lng - place.lng) > 0.004,
          );
          if (!isApart) continue;
          return {
            other,
            ...scene([parkAt(place), houseAt(place)], other),
          };
        }
      }
    }
    throw new Error("no such houses");
  };

  // Why this test matters: a map tile that comes between two batches changes
  // what the batches before it would have found. What the new map needs is only
  // known when the search of the player's own tile runs again.
  it("asks for what the new map needs when a map tile comes between two batches", async () => {
    const { far, ...scene } = parkFromFarAway();
    const known = await questWhile({
      ...scene,
      comes: { mapTile: far, inRest: 0 },
    });
    expect(known.asked.length).toBeGreaterThan(0);
    expect(known.quest).toHaveLength(1);

    const late = await questWhile({
      ...scene,
      comes: { mapTile: far, inRest: 1 },
    });
    expect(late.asked).toEqual([far, ...known.asked]);
    expect(late.quest).toEqual(known.quest);
  });

  // Why this test matters: a map tile that comes during the last search can
  // make the player's own tile need more map. A neighbour's missing tile that
  // does not load must not stand before it: the quest would be lost.
  it("asks for the player's own map tile, not for a neighbour's that does not load", async () => {
    const { far, other, ...scene } = twoHousesThatWait();
    const known = await questWhile({
      ...scene,
      comes: { mapTile: far, inRest: 0 },
    });
    expect(known.asked.length).toBeGreaterThan(0);
    expect(known.asked).not.toContain(other);
    expect(known.quest).toHaveLength(1);
    const calm = await questWhile(scene);
    expect(calm.asked).toEqual([]);

    const late = await questWhile({
      ...scene,
      comes: { mapTile: far, inRest: calm.rests },
      isServed: (each) => each !== other,
    });
    expect(late.asked).toEqual([far, ...known.asked]);
    expect(late.quest).toEqual(known.quest);
  });

  // Why this test matters: a download takes up to a minute and a half. When a map
  // tile that comes meanwhile shows good ground on the first ten places, the one
  // that the second ten waited for is not needed any more.
  it("downloads nothing that only the map before needed", async () => {
    const { home, tile, now, map } = tileAtTheRim();
    const mine = mapTilesOf([
      ...batchOf(tile, 0, now),
      ...batchOf(tile, 1, now),
    ]);
    const far = gridDisk(home, 1).find((each) => !mine.has(each)) ?? "";
    const before = numbered(map);
    const after = numbered([
      ...before,
      ...batchOf(tile, 0, now).map((place) => parkAt(place)),
    ]);
    const scene = {
      home,
      tile,
      now,
      mapOf: (each: string) => (each === far ? after : before),
    };
    // On the map before, the second ten places do need another tile.
    expect((await questWhile(scene)).asked.length).toBeGreaterThan(0);

    const late = await questWhile({
      ...scene,
      comes: { mapTile: far, inRest: 1 },
    });
    expect(late.asked).toEqual([far]);
    expect(late.quest).toHaveLength(1);
  });

  // Why this test matters: a player who keeps walking brings one map tile after
  // the other, and each starts the search again. It has to end when no more
  // come, also when a tile it needs never loads.
  it("ends when a map tile comes in every rest until none is left", async () => {
    const { home, tile, now, next, mapOf } = tileAtTheCorner();
    const around = gridDisk(home, 2).filter((each) => each !== home);
    const asked: string[] = [];
    const whole = sourceOf(mapOf, asked);
    const coming = around.filter((each) => each !== next);
    let clock = 0;
    let rests = 0;
    const pipeline: DemoPipeline = new DemoPipeline({
      table: TABLE,
      source: {
        ...whole,
        fetchTile: (each, options) => {
          if (each !== next) return whole.fetchTile(each, options);
          asked.push(each);
          return Promise.reject(new Error("no connection"));
        },
      },
      monotonicNow: () => (clock += 1000),
      rest: async () => {
        rests += 1;
        if (rests > 1000) throw new Error("the search does not end");
        const mapTile = coming.shift();
        if (mapTile === undefined) return;
        const [lat, lng] = cellToLatLng(mapTile);
        await pipeline.update({ lat, lng }, "walkable", undefined, 0);
      },
    });
    const [homeLat, homeLng] = cellToLatLng(home);
    await pipeline.update(
      { lat: homeLat, lng: homeLng },
      "walkable",
      undefined,
      0,
    );
    const [lat, lng] = cellToLatLng(tile);
    const { event } = await pipeline.geoEvent({ lat, lng }, "walkable", now);

    expect(coming).toEqual([]);
    expect(questOf(event, tile, now)).toEqual([]);
    // Once for each tile that came, and once more, at most.
    const tries = asked.filter((each) => each === next).length;
    expect(tries).toBeGreaterThan(0);
    expect(tries).toBeLessThanOrEqual(around.length);
  });

  // Why this test matters: the tiles around are searched only on ground that is
  // here already. What is shown there has to be the quest that a player in that
  // tile sees, so a tile whose second ten places need more map shows none yet.
  it("shows in a tile beside it the quest its own players see, or none", async () => {
    const home = latLngToCell(AT.lat, AT.lng, FETCH_RES);
    const middle = cellToCenterChild(home, EVENT_TILE_RES);
    const middleOf = (tile: string) => {
      const [lat, lng] = cellToLatLng(tile);
      return { lat, lng };
    };
    const { lat, lng } = middleOf(home);
    const seen = { same: 0, none: 0, other: 0 };
    for (const quarter of [0, 1]) {
      const now = TIME + quarter * QUARTER_HOUR_MS;
      const map = [
        square(1, [lat, lng], 0.09, { leisure: "park" }),
        ...housesOn(
          gridDisk(middle, 1).flatMap((tile) => [...batchOf(tile, 0, now)]),
        ),
      ];
      const source = sourceOf(() => map);
      const eventAt = async (tile: string, loaded: readonly string[]) => {
        const pipeline = new DemoPipeline({ table: TABLE, source });
        for (const each of loaded) {
          await pipeline.update(middleOf(each), "walkable", undefined, 0);
        }
        return (await pipeline.geoEvent(middleOf(tile), "walkable", now)).event;
      };

      // The map on one side of the middle is here, on the other it is not.
      const event = await eventAt(middle, gridDisk(home, 1).slice(0, 4));
      for (const tile of gridDisk(middle, 1)) {
        if (tile === middle) continue;
        const shown = questOf(event, tile, now);
        const own = questOf(await eventAt(tile, []), tile, now);
        if (shown.length === 0) seen.none += 1;
        else if (shown.join() === own.join()) seen.same += 1;
        else seen.other += 1;
      }
    }

    expect(seen.other).toBe(0);
    expect(seen.same).toBeGreaterThan(0);
    expect(seen.none).toBeGreaterThan(0);
  }, 30_000);
});
