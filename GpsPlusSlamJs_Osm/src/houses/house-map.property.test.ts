import { cellToBoundary, cellToChildren, gridDisk, latLngToCell } from "h3-js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  type AllocationSetup,
  checkRules,
  findSpots,
} from "../allocate/index.js";
import type { OsmTags } from "../model/osm-feature.js";
import { newGeoEventFor } from "../places/geo-event.js";
import {
  type AffordanceIndex,
  tilesTouching,
} from "../score/affordance-index.js";
import type { OsmTileResult } from "../source/osm-data-source.js";
import { cellCentre } from "../spatial/cell-coverage.js";
import {
  FIELD_RES,
  createH3AllocationGrid,
} from "../spatial/h3-allocation-grid.js";
import { AFFORDANCE_RES } from "../spatial/resolutions.js";
import {
  AT_THE_RIM,
  LittleTown,
  type Metres,
  TOWN_TABLE,
} from "../test-utils/little-town.js";
import { createHouseMap } from "./house-map.js";

const checked = checkRules({
  kinds: [
    {
      kind: "kiosk",
      priority: 1,
      groundSizeM: 6,
      oneFieldIn: 1,
      ratingColumn: "trade",
      minRating: 1.01,
    },
  ],
});
if (!checked.ok) throw new Error(JSON.stringify(checked.mistakes));
const SETUP: AllocationSetup = {
  rules: checked.rules,
  seed: 3,
  grid: createH3AllocationGrid(),
};
const HERE = latLngToCell(AT_THE_RIM.lat, AT_THE_RIM.lng, FIELD_RES);
const FIELDS = gridDisk(HERE, 1).slice(0, 3);
const CELLS = gridDisk(
  latLngToCell(AT_THE_RIM.lat, AT_THE_RIM.lng, AFFORDANCE_RES),
  12,
).filter((_, i) => i % 9 === 0);
const EVENT_BOX = (() => {
  const corners = cellToBoundary(HERE);
  const lats = corners.map(([lat]) => lat);
  const lngs = corners.map(([, lng]) => lng);
  return {
    south: Math.min(...lats),
    north: Math.max(...lats),
    west: Math.min(...lngs),
    east: Math.max(...lngs),
  };
})();

/** All answers a device can give with the tiles it has; undefined is "not yet". */
function answersOf(index: AffordanceIndex): Map<string, unknown> {
  const houses = createHouseMap({ index, table: TOWN_TABLE });
  const answers = new Map<string, unknown>();
  for (const cell of CELLS) {
    answers.set(cell, houses.groundAt(cell, "trade"));
  }
  for (const field of FIELDS) {
    const { cells } = SETUP.grid.cellsOf(field);
    const ratings = index.settledRatings(cells.map(({ cell }) => cell));
    const answer = findSpots(SETUP, field, {
      ratingOf: ratings.ratingOf,
      houses,
    });
    answers.set(field, answer.known ? answer.found : undefined);
  }
  const ratings = index.settledRatings(
    gridDisk(HERE, 1).flatMap((field) => cellToChildren(field, 13)),
  );
  // The heat has to be whole first: a climb over half a map is another matter.
  const event =
    ratings.missingTiles.length > 0
      ? undefined
      : newGeoEventFor({
          user: AT_THE_RIM,
          tiles: [{ bbox: EVENT_BOX }],
          globalSeed: 5,
          eventTime: 0,
          toCell: ({ lat, lng }) => latLngToCell(lat, lng, AFFORDANCE_RES),
          toLatLng: cellCentre,
          heatAt: (cell) => ratings.ratingOf(cell, "trade"),
          neighbours: (cell) => gridDisk(cell, 1),
          steps: 3,
          houses: {
            groundAt: (cell) => houses.groundAt(cell, "trade"),
            hexagonOf: (cell) =>
              cellToChildren(
                latLngToCell(
                  cellCentre(cell).lat,
                  cellCentre(cell).lng,
                  FIELD_RES,
                ),
                AFFORDANCE_RES,
              ),
          },
        });
  answers.set("event", event?.tilesSearched === 1 ? event : undefined);
  return answers;
}

const tags = fc.constantFrom<OsmTags>(
  { building: "yes" },
  { building: "yes" },
  { building: "roof" },
  { "building:part": "yes" },
  { landuse: "grass" },
  { landuse: "grass" },
  { natural: "water" },
);
const box = fc
  .tuple(
    fc.integer({ min: -120, max: 100 }),
    fc.integer({ min: -120, max: 100 }),
    fc.integer({ min: 8, max: 140 }),
    fc.integer({ min: 8, max: 140 }),
  )
  .map(([x, y, wide, high]): Metres => [x, y, x + wide, y + high]);
const town = fc
  .array(fc.tuple(tags, box), { minLength: 3, maxLength: 14 })
  .map((things) => {
    const drawn = new LittleTown(AT_THE_RIM);
    for (const [what, where] of things) drawn.draw(what, where);
    return drawn;
  });
/** Changes the order of a list by one number per entry. */
const mixed = <T>(list: readonly T[], keys: readonly number[]): T[] =>
  list
    .map((one, i) => ({ one, key: keys[i % keys.length] ?? 0 }))
    .sort((a, b) => a.key - b.key)
    .map(({ one }) => one);
const keys = fc.array(fc.double({ min: 0, max: 1, noNaN: true }), {
  minLength: 19,
  maxLength: 19,
});

describe("houses on every device", () => {
  // Why this test matters: a map server lists its objects as it likes. The same
  // town has to have the same places whatever comes first.
  it("gives the same places for map objects in another order", () => {
    fc.assert(
      fc.property(town, keys, (drawn, order) => {
        const plain = answersOf(drawn.indexOf());
        const other = drawn
          .tiles()
          .map((tile) => ({ ...tile, features: mixed(tile.features, order) }));
        expect(answersOf(drawn.indexOf(other))).toEqual(plain);
        expect([...plain.values()]).not.toContain(undefined);
      }),
      { numRuns: 12 },
    );
  }, 30_000);

  // Why this test matters: people walk in from different sides. Whatever one
  // of them was told early has to be what everybody is told in the end.
  it("moves no place when map tiles come in another order", () => {
    // Chance alone may bring the tiles around the town late in every run, and
    // then nothing is answered early. In this run they come first.
    const { lat, lng } = AT_THE_RIM;
    const needed = tilesTouching({
      south: lat,
      north: lat,
      west: lng,
      east: lng,
    });
    const plain = new LittleTown(AT_THE_RIM).draw(
      { building: "yes" },
      [-40, -40, 40, 40],
    );
    const neededFirst = plain
      .tiles()
      .map(({ tile }) => (needed.includes(tile) ? 0 : 1));
    let early = 0;
    fc.assert(
      fc.property(town, keys, (drawn, order) => {
        const final = answersOf(drawn.indexOf());
        const index = drawn.indexOf([]);
        const near = mixed(drawn.tiles().slice(0, 7), order);
        const far: OsmTileResult[] = drawn.tiles().slice(7);
        for (const tile of [...near, ...far]) {
          index.acceptTile(tile);
          if (far.includes(tile) && tile !== far.at(-1)) continue;
          for (const [what, answer] of answersOf(index)) {
            if (answer === undefined) continue;
            expect([what, answer]).toEqual([what, final.get(what)]);
            if (near.slice(0, 4).includes(tile)) early++;
          }
        }
        expect(answersOf(index)).toEqual(final);
      }),
      { numRuns: 7, examples: [[plain, neededFirst]] },
    );
    expect(early).toBeGreaterThan(0);
  }, 30_000);
});
