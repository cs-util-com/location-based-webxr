/**
 * The allocation on stored map data, from the map tiles to the places, in Node
 * and without any page.
 *
 * The site lies near the rim of a map tile, so its fields need tiles that come
 * one after the other. Every tile gets exactly the features whose lines or
 * points lie in its box. An area around the whole box is not among them: the
 * map server does not name it.
 */

import { cellToBoundary, cellToParent, gridDisk, latLngToCell } from "h3-js";
import { describe, expect, it } from "vitest";

import {
  type Allocation,
  type FieldAnswer,
  type FieldSpots,
  checkRules,
  createAllocation,
  findSpots,
} from "../allocate/index.js";
import type { AllocationSetup } from "../allocate/index.js";
import { parseOverpassJson } from "../model/overpass-parser.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { DEFAULT_RULE_TABLE_CSV } from "../rules/default-rules.js";
import { parseRuleTable } from "../rules/rule-table.js";
import { AffordanceIndex } from "../score/affordance-index.js";
import { OVERPASS_SCHEMA_VERSION } from "../source/overpass-query.js";
import { loadSite } from "../test-utils/load-fixtures.js";
import { cellCentre } from "./cell-coverage.js";
import { type Bbox, clipToBbox } from "./clip.js";
import { distanceMetres } from "./distance.js";
import { FIELD_RES, createH3AllocationGrid } from "./h3-allocation-grid.js";
import { FETCH_RES } from "./resolutions.js";

const SITE = loadSite("lucerne-reuss");
const TABLE = parseRuleTable(DEFAULT_RULE_TABLE_CSV, {
  source: "snapshot",
  fetchedAt: 0,
});
const HERE = latLngToCell(SITE.centre.lat, SITE.centre.lng, FIELD_RES);
const VIEW = gridDisk(HERE, 1);
/** The map tiles around the site, the nearest first, as an app loads them. */
const TILES = gridDisk(cellToParent(HERE, FETCH_RES), 1)
  .map((tile) => ({
    tile,
    metres: distanceMetres(SITE.centre, cellCentre(tile)),
  }))
  .sort((a, b) => a.metres - b.metres)
  .map(({ tile }) => tile);

const checked = checkRules({
  kinds: [
    {
      kind: "kiosk",
      priority: 1,
      groundSizeM: 12,
      oneFieldIn: 2,
      distanceToSameM: 60,
      ratingColumn: "walkable",
      atLeastOnePerKm: 0.35,
    },
    {
      kind: "bench",
      priority: 2,
      groundSizeM: 6,
      oneFieldIn: 1,
      distanceToSameM: 20,
      ratingColumn: "walkable",
      minRating: 2,
    },
  ],
});
if (!checked.ok) throw new Error(JSON.stringify(checked.mistakes));
const SETUP: AllocationSetup = {
  rules: checked.rules,
  seed: 7,
  grid: createH3AllocationGrid(),
};

type Point = { readonly lat: number; readonly lng: number };

function boxOf(points: readonly Point[]): Bbox {
  const lats = points.map(({ lat }) => lat);
  const lngs = points.map(({ lng }) => lng);
  return {
    south: Math.min(...lats),
    north: Math.max(...lats),
    west: Math.min(...lngs),
    east: Math.max(...lngs),
  };
}

/** Whether a line crosses a box or a point lies in it. */
const reachesInto = (box: Bbox, positions: readonly Point[]): boolean => {
  const [position] = positions;
  if (position === undefined) return false;
  const line =
    positions.length === 1
      ? ({ kind: "point", position } as const)
      : ({ kind: "linestring", positions } as const);
  return clipToBbox(line, box) !== undefined;
};

function linesOf(feature: OsmFeature): readonly (readonly Point[])[] {
  if (feature.type === "node") return [[feature.position]];
  if (feature.type === "way") return [feature.geometry];
  return feature.members.flatMap(({ geometry, position }) => [
    ...(geometry === undefined ? [] : [geometry]),
    ...(position === undefined ? [] : [[position]]),
  ]);
}

const { lat, lng } = SITE.centre;
/** Water around all the tiles here. Its shore lies in none of their boxes. */
const LAKE: OsmFeature = {
  type: "way",
  id: 1,
  geometry: [
    { lat: lat - 0.2, lng: lng - 0.3 },
    { lat: lat - 0.2, lng: lng + 0.3 },
    { lat: lat + 0.2, lng: lng + 0.3 },
    { lat: lat + 0.2, lng: lng - 0.3 },
    { lat: lat - 0.2, lng: lng - 0.3 },
  ],
  tags: { natural: "water" },
};
const ON_THE_SHORE = latLngToCell(lat - 0.2, lng, FETCH_RES);

const FEATURES = [...parseOverpassJson(SITE.payload).features, LAKE];

/** What a map tile holds: every feature that reaches into its box. */
const RESULTS = new Map(
  [...TILES, ON_THE_SHORE].map((tile) => {
    const box = boxOf(cellToBoundary(tile).map(([lat, lng]) => ({ lat, lng })));
    return [
      tile,
      {
        tile,
        features: FEATURES.filter((feature) =>
          linesOf(feature).some((line) => reachesInto(box, line)),
        ),
        fetchedAt: 0,
        sourceId: "stored",
        schemaVersion: OVERPASS_SCHEMA_VERSION,
        skipped: [],
      },
    ];
  }),
);

/** A device: it has some map tiles, and finds spots where they are enough. */
class Device {
  readonly allocation: Allocation = createAllocation(SETUP);
  private readonly index = new AffordanceIndex({ table: TABLE });
  private readonly found = new Map<string, FieldSpots>();
  /** Looked at since the last tile came: a second look finds no more. */
  private readonly looked = new Set<string>();

  accept(tile: string): void {
    const result = RESULTS.get(tile);
    if (result === undefined) throw new Error(`No tile ${tile}`);
    this.index.acceptTile(result);
    this.looked.clear();
  }

  /** Decides a field as far as the tiles that are here allow. */
  decide(field: string): FieldAnswer {
    const answer = this.allocation.decide(field);
    if (answer.state !== "undecided") return answer;
    // Neighbours share the ground at their borders, so they are rated together.
    const groups = new Map<string, string[]>();
    for (const needed of answer.fields) {
      const group = cellToParent(needed, FIELD_RES - 1);
      groups.set(group, [...(groups.get(group) ?? []), needed]);
    }
    for (const group of groups.values()) this.look(group);
    return this.allocation.decide(field);
  }

  spotsOf(field: string): FieldSpots | undefined {
    return this.found.get(field);
  }

  private look(group: readonly string[]): void {
    const fields = group.filter((field) => !this.looked.has(field));
    for (const field of fields) this.looked.add(field);
    const ratings = this.index.settledRatings(fields.flatMap(cellsNeeded));
    for (const field of fields) {
      const answer = findSpots(SETUP, field, ratings);
      if (!answer.known) continue;
      this.found.set(field, answer.found);
      this.allocation.learn(answer.found);
    }
  }
}

/** The cells whose ratings a field needs, which it tells when it has none. */
function cellsNeeded(field: string): readonly string[] {
  const answer = findSpots(SETUP, field, { ratingOf: () => undefined });
  return answer.known ? [] : answer.unratedCells;
}

const allTiles = (device: Device) => {
  for (const tile of TILES) device.accept(tile);
};

const answersOf = (device: Device, fields: readonly string[]) =>
  new Map(fields.map((field) => [field, device.decide(field)]));

describe("the allocation on stored map data", () => {
  const whole = new Device();
  allTiles(whole);
  const expected = answersOf(whole, VIEW);

  // Why this test matters: the tests below compare answers. If nothing stood
  // anywhere, or the site needed one tile only, they would show nothing.
  it("places something, on ground that needs more than one tile", () => {
    const answers = [...expected.values()];
    expect(answers.map(({ state }) => state)).not.toContain("undecided");
    const placed = answers.filter((answer) => answer.state === "placed");
    expect(new Set(placed.map(({ kind }) => kind))).toEqual(
      new Set(["kiosk", "bench"]),
    );

    const alone = new Device();
    alone.accept(cellToParent(HERE, FETCH_RES));
    const early = [...answersOf(alone, VIEW).values()];
    expect(early.map(({ state }) => state)).toContain("undecided");
  });

  // Why this test matters: two people who reach a place from different sides
  // load the tiles in another order and ask at other times. A place that one
  // of them was shown early must be the place that the other one finds.
  it.each([
    ["backwards", [...TILES].reverse()],
    ["nearest first", TILES],
  ])("gives the same places when the tiles come %s", (_order, order) => {
    const device = new Device();
    let early = 0;
    for (const tile of order) {
      device.accept(tile);
      for (const field of [...VIEW].reverse()) {
        const answer = device.decide(field);
        if (answer.state === "undecided") continue;
        expect(answer).toEqual(expected.get(field));
        if (tile !== order.at(-1)) early++;
      }
    }
    // Only an answer given before the last tile could have been a wrong one.
    // Backwards the last tile is the one every field here lies in.
    expect(early > 0).toBe(order === TILES);
    expect(answersOf(device, VIEW)).toEqual(expected);
  });

  // Why this test matters: someone who came from the shore of a lake has the
  // lake, someone who started in the middle of it has not. The map server does
  // not name it there, and the two still have to see the same places.
  it("gives the same places to one who has a far tile as well", () => {
    expect(RESULTS.get(ON_THE_SHORE)?.features).toEqual([LAKE]);
    for (const tile of TILES) {
      expect(RESULTS.get(tile)?.features).not.toContain(LAKE);
    }
    for (const order of [
      [ON_THE_SHORE, ...TILES],
      [...TILES, ON_THE_SHORE],
    ]) {
      const device = new Device();
      for (const tile of order) device.accept(tile);
      expect(answersOf(device, VIEW)).toEqual(expected);
    }
  });

  // Why this test matters: the promised region of a field reaches farther than
  // the view, so walking in from another side asks for the fields in another
  // order. The same field has to have the same spots then.
  it("gives the same places when another field is asked for first", () => {
    const device = new Device();
    allTiles(device);
    const far = gridDisk(HERE, 3).slice(-2);
    answersOf(device, far);
    expect(answersOf(device, [...VIEW].reverse())).toEqual(
      new Map([...expected].reverse()),
    );
    expect(device.spotsOf(HERE)).toEqual(whole.spotsOf(HERE));
  });
});
