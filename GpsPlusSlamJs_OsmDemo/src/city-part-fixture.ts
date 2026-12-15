/**
 * City parts and worker replies for tests: an empty part to spread over, and
 * the replies a pass brings with or without one.
 *
 * @see city-part-fixture.ts.md
 */

import type { BuiltCity } from "./refresh-cycle.js";
import type { CityPart, RegionSlabs } from "./worker/protocol.js";

/** The frame origin of every fixture part unless a test says otherwise. */
export const FIXTURE_ORIGIN = { lat: 50.9413, lng: 6.9583 };

/** A part with no geometry; `over` fills in what the test is about. */
export function cityPart(over: Partial<CityPart> = {}): CityPart {
  return {
    cell: "city",
    buildKey: "test",
    frameOrigin: FIXTURE_ORIGIN,
    buildings: [],
    trees: [],
    furniture: [],
    plates: [],
    plateCount: 0,
    poi: [],
    roads: [],
    roadCount: 0,
    volumes: 0,
    parts: 0,
    guessedHeights: 0,
    approximateRoofs: 0,
    inventedRoofCount: 0,
    fallbackBuildings: 0,
    barriers: 0,
    ...over,
  };
}

/** What a pass brings that built `part`, or built nothing. */
export function builtCity(
  part?: CityPart,
  regions: RegionSlabs["regions"] = [],
): BuiltCity {
  return {
    city: {
      cells: ["city"],
      owed: 0,
      ...(part === undefined ? {} : { part }),
    },
    slabs: { regions, frameOrigin: FIXTURE_ORIGIN },
    underground: [],
  };
}
