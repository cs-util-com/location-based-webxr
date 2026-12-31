import { cellToParent, gridDisk } from "h3-js";
import { describe, expect, it } from "vitest";

import type { OsmFeature, OsmTags } from "../model/osm-feature.js";
import { parseRuleTable } from "../rules/rule-table.js";
import {
  AffordanceIndex,
  ownBoxOf,
  roughBounds,
  tilesTouching,
} from "../score/affordance-index.js";
import { SCORE_CHUNK_RES } from "../spatial/resolutions.js";
import {
  AT_THE_RIM,
  IN_A_TILE,
  LittleTown,
  TOWN_TABLE,
} from "../test-utils/little-town.js";
import { createHouseMap } from "./house-map.js";

const lawn = { landuse: "grass" };
const house = { building: "yes" };
const mapOf = (town: LittleTown, index = town.indexOf()) =>
  createHouseMap({ index, table: TOWN_TABLE });

describe("groundAt", () => {
  // Why this test matters: this is the whole rule. Nothing stands in a house,
  // and a yard that is open to the sky is no house.
  it("tells a house from the street and from its yard", () => {
    const town = new LittleTown(IN_A_TILE);
    const ring = (half: number) =>
      new LittleTown(IN_A_TILE).draw({}, [-half, -half, half, half])
        .features[0];
    const outer = ring(40);
    const inner = ring(20);
    if (outer?.type !== "way" || inner?.type !== "way") throw new Error();
    town.features.push({
      type: "relation",
      id: 9,
      tags: { ...house, type: "multipolygon" },
      members: [
        { type: "way", ref: 1, role: "outer", geometry: outer.geometry },
        { type: "way", ref: 2, role: "inner", geometry: inner.geometry },
      ],
    });
    const houses = mapOf(town);
    expect(houses.groundAt(town.cellAt(30, 0))).toBe("house");
    expect(houses.groundAt(town.cellAt(0, 0))).toBe("outside");
    expect(houses.groundAt(town.cellAt(60, 0))).toBe("outside");
  });

  // Why this test matters: the market hall. Its stalls are one area, nearly all
  // of it under the roof, and the walls it touches at the rim change nothing.
  it("lets an area be used that lies in one house", () => {
    const town = new LittleTown(IN_A_TILE)
      .draw(house, [-40, -40, 40, 40])
      .draw(lawn, [-30, -30, 30, 30]);
    const houses = mapOf(town);
    expect(houses.groundAt(town.cellAt(0, 0), "trade")).toBe("usableHouse");
    // No area of its own there, and without a purpose there is none at all.
    expect(houses.groundAt(town.cellAt(36, 0), "trade")).toBe("house");
    expect(houses.groundAt(town.cellAt(0, 0))).toBe("house");
  });

  // Why this test matters: 70 percent is the limit that was measured on real
  // halls. At another one the market halls are lost or flats come in.
  it.each([
    [66, "usableHouse"],
    [72, "usableHouse"],
    [80, "house"],
    [90, "house"],
  ])("with a lawn to %d m from the wall at 0 it is %s", (out, answer) => {
    // 200 m deep in the house, `out` m in front of it, 40 m wide.
    const town = new LittleTown(IN_A_TILE)
      .draw(house, [-210, -60, 0, 60])
      .draw(lawn, [-180, -20, out, 20]);
    expect(mapOf(town).groundAt(town.cellAt(-90, 0), "trade")).toBe(answer);
  });

  // Why this test matters: two houses side by side are two homes. Their gardens
  // are no hall, though all of the lawn lies in houses.
  it("counts the ground in one house, not in all of them", () => {
    const town = new LittleTown(IN_A_TILE)
      .draw(house, [-60, -30, 0, 30])
      .draw(house, [0, -30, 60, 30])
      .draw(lawn, [-50, -20, 50, 20]);
    expect(mapOf(town).groundAt(town.cellAt(-25, 0), "trade")).toBe("house");
  });

  // Why this test matters: large halls are drawn in parts, and each part alone
  // holds too little of the area.
  it("counts an outline with all its parts as one house", () => {
    const town = new LittleTown(IN_A_TILE)
      .draw(house, [-60, -30, 60, 30])
      .draw({ "building:part": "yes" }, [-60, -30, 0, 30])
      .draw({ "building:part": "yes" }, [0, -30, 60, 30])
      .draw(lawn, [-50, -20, 50, 20]);
    expect(mapOf(town).groundAt(town.cellAt(-25, 0), "trade")).toBe(
      "usableHouse",
    );
  });

  // Why this test matters: an arcade is drawn as a roof with its walls as
  // parts. One walks through it, and it was closed by those parts.
  it("takes no part of a mere roof for a house", () => {
    const arcade = (building: string) => {
      const town = new LittleTown(IN_A_TILE)
        .draw({ building }, [-40, -40, 40, 40])
        .draw({ "building:part": "yes" }, [-40, -40, -5, 40]);
      return mapOf(town).groundAt(town.cellAt(-20, 0));
    };
    expect(arcade("roof")).toBe("outside");
    expect(arcade("yes")).toBe("house");
  });

  // Why this test matters: an open market under one large roof can be drawn
  // as an outline whose only part is that roof. Nobody stands in a wall there.
  it("takes a part that is a mere roof for no house", () => {
    const market = (part: OsmTags) => {
      const town = new LittleTown(IN_A_TILE)
        .draw(house, [-40, -40, 40, 40])
        .draw(part, [-40, -40, 40, 40]);
      return mapOf(town).groundAt(town.cellAt(-20, 0));
    };
    const part = { "building:part": "yes" };
    expect(market({ "building:part": "roof" })).toBe("outside");
    expect(market({ ...part, wall: "no" })).toBe("outside");
    expect(market(part)).toBe("house");
  });

  // Why this test matters: a kiosk has walls, whatever stands over it.
  it("still sees a house of its own that stands under a roof", () => {
    const town = new LittleTown(IN_A_TILE)
      .draw({ building: "roof" }, [-40, -40, 40, 40])
      .draw(house, [-20, -20, 20, 20]);
    expect(mapOf(town).groundAt(town.cellAt(0, 0))).toBe("house");
  });

  // Why this test matters: one warm cell is a bench or a statue in a hall, and
  // no area anywhere else in the package either.
  it("takes a single cell for no area", () => {
    const town = new LittleTown(IN_A_TILE).draw(house, [-40, -40, 40, 40]);
    const at = town.cellAt(0, 0);
    town.features.push({
      type: "node",
      id: 1,
      position: town.frame.toLatLng({ x: 0, y: 0 }),
      tags: lawn,
    });
    expect(town.indexOf().settledRatings([at]).ratingOf(at, "trade")).toBe(9);
    expect(mapOf(town).groundAt(at, "trade")).toBe("house");
  });

  // Why this test matters: a house map lives as long as its index. On a long
  // walk, answers that are never forgotten fill the memory of a phone.
  it("forgets the oldest answers about areas, and finds them again", () => {
    const purposes = Array.from({ length: 40 }, (_, i) => `trade${i}`);
    const nines = purposes.map(() => 9).join();
    const table = parseRuleTable(
      `id,Key,Value,${purposes.join()}\nlanduse_grass,landuse,grass,${nines}`,
      { source: "test", fetchedAt: 0 },
    );
    const town = new LittleTown(IN_A_TILE)
      .draw(house, [-150, -150, 150, 150])
      .draw(lawn, [-145, -145, 145, 145]);
    const index = new AffordanceIndex({ table });
    for (const tile of town.tiles()) index.acceptTile(tile);
    // The limit of an area is read whenever one is measured.
    const measured: string[] = [];
    const thresholds = new Proxy(table.thresholds, {
      get(target, name) {
        measured.push(String(name));
        return Reflect.get(target, name) as unknown;
      },
    });
    const houses = createHouseMap({ index, table: { ...table, thresholds } });
    const at = town.cellAt(0, 0);
    const [first = ""] = purposes;
    const timesFirst = () => {
      expect(houses.groundAt(at, first)).toBe("usableHouse");
      return measured.filter((name) => name === first).length;
    };
    const once = timesFirst();
    expect(once).toBeGreaterThan(0);
    expect(timesFirst()).toBe(once);
    // About 1,900 cells for each of the others, more than are kept.
    for (const purpose of purposes) houses.groundAt(at, purpose);
    expect(timesFirst()).toBeGreaterThan(once);
  });

  // Why this test matters: a cell of another size has no rating, and "outside"
  // would be a guess that lets things into houses.
  it("refuses a cell that is not rated", () => {
    const town = new LittleTown(IN_A_TILE);
    const houses = mapOf(town);
    const chunk = cellToParent(town.cellAt(0, 0), 11);
    expect(() => houses.groundAt(chunk)).toThrow(RangeError);
  });
});

describe("isInHouse", () => {
  // Why this test matters: a small cell is 8 m wide. Its middle can lie in the
  // street while the drawn point in it lies behind the wall.
  it("looks at the point itself and not at its cell", () => {
    const town = new LittleTown(IN_A_TILE).draw(house, [0, -20, 40, 20]);
    const houses = mapOf(town);
    const at = (x: number) =>
      houses.isInHouse(town.frame.toLatLng({ x, y: 0 }));
    expect([-0.1, 0.1, 39.9, 40.1].map(at)).toEqual([false, true, true, false]);
  });
});

describe("while map tiles are missing", () => {
  // Why this test matters: "outside" said too early puts something in a house
  // that the next tile brings, and it cannot be taken back.
  it("gives no answer, and names the tiles to bring", () => {
    const town = new LittleTown(AT_THE_RIM).draw(house, [-30, -30, 30, 30]);
    const all = town.tiles();
    const index = town.indexOf([]);
    const houses = mapOf(town, index);
    const at = town.cellAt(0, 0);
    expect(houses.groundAt(at)).toBeUndefined();
    const position = town.middle;
    expect(houses.isInHouse(position)).toBeUndefined();
    const needed = houses.takeMissingTiles();
    expect(needed.length).toBeGreaterThan(1);
    expect(needed.length).toBeLessThan(5);
    expect(houses.takeMissingTiles()).toEqual([]);
    for (const tile of all) {
      if (needed.includes(tile.tile)) index.acceptTile(tile);
    }
    expect(houses.groundAt(at)).toBe("house");
    expect(houses.isInHouse(position)).toBe(true);
    expect(houses.takeMissingTiles()).toEqual([]);
  });

  /** A house well inside its tile, and a lawn that runs on to the next one. */
  const townWithLawn = (
    lawnFrom: number,
    houseFrom = 300,
    { halfM = 15, atM = 330 } = {},
  ) => {
    const town = new LittleTown(AT_THE_RIM);
    const tiles = town.tiles();
    // Which way the tile around the middle of the disk lies.
    const own = tiles[0]?.tile;
    const inward = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].find(
      ([x = 0, y = 0]) =>
        cellToParent(town.cellAt(x * 200, y * 200), 7) === own &&
        cellToParent(town.cellAt(x * -200, y * -200), 7) !== own,
    );
    const [x = 0, y = 0] = inward ?? [];
    const box = (from: number, to: number, half: number) => {
      const xs = x === 0 ? [-half, half] : [x * from, x * to];
      const ys = y === 0 ? [-half, half] : [y * from, y * to];
      return [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys),
      ] as const;
    };
    town
      .draw(house, box(houseFrom, 360, 30))
      .draw(lawn, box(lawnFrom, 350, halfM));
    const at = town.cellAt(x * atM, y * atM);
    const early = town.tiles().filter(({ tile }) => tile === own);
    return { town, at, early };
  };

  // Why this test matters: an area can cover a whole town. Without an early no,
  // every house on it would wait for the town.
  it("says no at once when the area is larger than the house allows", () => {
    const { town, at, early } = townWithLawn(-300);
    const houses = mapOf(town, town.indexOf(early));
    expect(houses.groundAt(at, "trade")).toBe("house");
    expect(houses.takeMissingTiles()).toEqual([]);
    expect(mapOf(town).groundAt(at, "trade")).toBe("house");
  });

  // Why this test matters: a tile is a download. The walk over an area can
  // touch missing map before it is certain, and that map is not needed then.
  it("names no tile for an answer that is certain without it", () => {
    const { town, at, early } = townWithLawn(-300, 120, {
      halfM: 300,
      atM: 130,
    });
    const houses = mapOf(town, town.indexOf(early));
    expect(houses.groundAt(at, "trade")).toBe("house");
    expect(houses.takeMissingTiles()).toEqual([]);
  });

  // Why this test matters: a small area can still turn out either way there.
  it("waits for a small area that touches missing map", () => {
    const town = new LittleTown(AT_THE_RIM)
      .draw(house, [-90, -90, 90, 90])
      .draw(lawn, [-60, -60, 60, 60]);
    const answers = town.tiles().map((_, i, tiles) => {
      const index = town.indexOf(tiles.filter((_tile, k) => k !== i));
      return mapOf(town, index).groundAt(town.cellAt(0, 0), "trade");
    });
    expect(new Set(answers)).toEqual(new Set([undefined, "usableHouse"]));
  });

  // Why this test matters: what is known of an area can lie in the house while
  // most of the rest lies outside. A yes said now would be wrong later.
  it("says no early yes", () => {
    const { town, at, early } = townWithLawn(-200, 80);
    expect(
      mapOf(town, town.indexOf(early)).groundAt(at, "trade"),
    ).toBeUndefined();
    expect(mapOf(town).groundAt(at, "trade")).toBe("house");
  });

  // Why this test matters: two tiles are fetched on different days, and a house
  // was torn down in between. Which one came last depends on the way someone
  // walked, so the tile with the higher id has the last word, as for ratings.
  it("takes a house in two states from the same tile for everyone", () => {
    const town = new LittleTown(AT_THE_RIM).draw(house, [-30, -30, 30, 30], 7);
    const open = new LittleTown(AT_THE_RIM).draw(
      { "building:part": "yes", min_height: "5" },
      [-30, -30, 30, 30],
      7,
    ).features;
    const at = town.cellAt(0, 0);
    const needed = mapOf(town, town.indexOf([]));
    needed.groundAt(at);
    const highest = [...needed.takeMissingTiles()].sort().at(-1);
    const answers = [false, true].map((isTurned) => {
      const tiles = town
        .tiles()
        .map((tile) =>
          tile.tile === highest ? { ...tile, features: open } : tile,
        );
      return mapOf(
        town,
        town.indexOf(isTurned ? tiles.reverse() : tiles),
      ).groundAt(at);
    });
    expect(answers).toEqual(["outside", "outside"]);
  });

  // Why this test matters: a house that was torn down is no building any more in
  // the tile that has the last word. The older copy must not block the ground,
  // also where the ground asked for touches only the tile with the older one.
  it("frees the ground of what is no building in the higher tile", () => {
    const walls = [-150, -150, 150, 150] as const;
    const town = new LittleTown(AT_THE_RIM).draw(house, walls, 7);
    const gone = new LittleTown(AT_THE_RIM).draw(lawn, walls, 7).features;
    const cells = gridDisk(town.cellAt(0, 0), 14);
    const needed = mapOf(town, town.indexOf([]));
    // The tiles around each cell alone, and those around the whole house.
    const around = cells.map((cell) => {
      needed.groundAt(cell);
      return needed.takeMissingTiles();
    });
    const highest = [...new Set(around.flat())].sort().at(-1) ?? "";
    expect(around.some((tiles) => !tiles.includes(highest))).toBe(true);
    const tiles = town
      .tiles()
      .map((tile) =>
        tile.tile === highest ? { ...tile, features: gone } : tile,
      );
    const groundIn = (index = town.indexOf()) => {
      const houses = mapOf(town, index);
      return new Set(cells.map((cell) => houses.groundAt(cell)));
    };
    expect(groundIn()).toEqual(new Set(["house"]));
    expect(groundIn(town.indexOf(tiles))).toEqual(new Set(["outside"]));
  });

  // Why this test matters: the box of a tile's download is larger than its
  // hexagon, so the next tile can bring a house that was mapped after the older
  // tile was downloaded. Its ground counted as outside. On one of the two sides
  // the tile that brings it has the lower id, on the other the higher one.
  describe.each([1, -1])("at a rim, on side %d", (side) => {
    // On the line from the rim to the middle of a tile, 12 m from the rim.
    const inward = new LittleTown(AT_THE_RIM).frame.toEnu(IN_A_TILE);
    const length = Math.hypot(inward.x, inward.y);
    const x = (side * 12 * inward.x) / length;
    const y = (side * 12 * inward.y) / length;
    const walls = [x - 5, y - 5, x + 5, y + 5] as const;
    const town = new LittleTown(AT_THE_RIM).draw(house, walls, 7);
    const at = town.cellAt(x, y);
    const [feature] = town.features;
    const box = feature === undefined ? null : roughBounds(feature);
    if (box === null) throw new Error("no house");
    const own = tilesTouching(box);

    /** The town, with this in the only tile the house stands in. */
    const withOwn = (features: OsmFeature[], built = town) =>
      mapOf(
        town,
        town.indexOf(
          built
            .tiles()
            .map((tile) =>
              own.includes(tile.tile) ? { ...tile, features } : tile,
            ),
        ),
      );

    it("sees a house that only the next tile knows", () => {
      expect(own).toHaveLength(1);
      const chunk = cellToParent(at, SCORE_CHUNK_RES);
      expect(tilesTouching(ownBoxOf(chunk)).length).toBeGreaterThan(1);
      expect(withOwn([]).groundAt(at)).toBe("house");
    });

    // What its own tile says about it counts, whatever the next one has.
    it("sees none where its own tile says it is no building", () => {
      const gone = new LittleTown(AT_THE_RIM).draw(lawn, walls, 7).features;
      expect(withOwn(gone).groundAt(at)).toBe("outside");
    });

    // Its parts are as new as the house: a market that is only a roof is open.
    it("takes the parts of such a house from the same tile", () => {
      const market = new LittleTown(AT_THE_RIM)
        .draw(house, walls, 7)
        .draw({ "building:part": "roof" }, walls, 8);
      expect(withOwn([], market).groundAt(at)).toBe("outside");
    });
  });

  // Why this test matters: a place in a hall is moved within its cell, and only
  // the point itself tells the hall from the flats behind its wall.
  it("tells a usable house from the one beside it for a point too", () => {
    const town = new LittleTown(IN_A_TILE)
      .draw(house, [-40, -40, 40, 40])
      .draw(house, [40, -40, 80, 40])
      .draw(lawn, [-38, -38, 38, 38]);
    const houses = mapOf(town);
    const at = (x: number) => town.frame.toLatLng({ x, y: 0 });
    expect(houses.isInHouse(at(0))).toBe(true);
    expect(houses.isInHouse(at(0), "trade")).toBe(false);
    expect(houses.isInHouse(at(41), "trade")).toBe(true);
    expect(houses.isInHouse(at(100), "trade")).toBe(false);
    expect(mapOf(town, town.indexOf([])).isInHouse(at(0), "trade")).toBe(
      undefined,
    );
  });

  // Why this test matters: an answer hangs on the tiles around the ground, and
  // never on another tile that only some people hold.
  it("does not hang on tiles that lie elsewhere", () => {
    const town = new LittleTown(IN_A_TILE)
      .draw(house, [-40, -40, 40, 40])
      .draw(lawn, [-30, -30, 30, 30]);
    const tiles = town.tiles();
    const alone = mapOf(town, town.indexOf(tiles.slice(0, 1)));
    const at = town.cellAt(0, 0);
    // The far tile has the house in another state.
    const changed = new LittleTown(IN_A_TILE).draw(
      { building: "no" },
      [-40, -40, 40, 40],
    ).features;
    const far = tiles.at(-1);
    if (far === undefined) throw new Error("no tile");
    const index = town.indexOf([
      ...tiles.slice(0, 1),
      { ...far, features: changed, fetchedAt: 99 },
    ]);
    const answers = gridDisk(at, 8).map((cell) =>
      alone.groundAt(cell, "trade"),
    );
    expect(answers).toContain("usableHouse");
    expect(
      gridDisk(at, 8).map((cell) => mapOf(town, index).groundAt(cell, "trade")),
    ).toEqual(answers);
  });
});
