import { describe, expect, it } from "vitest";

import { loadSite } from "../../test-utils/load-fixtures.js";
import { parseOverpassJson } from "../../model/overpass-parser.js";
import { buildBuildings, type BuildingVolume } from "../../mesh/buildings.js";
import { enuFrameAt } from "../../mesh/enu.js";
import {
  buildObstacleIndex,
  type Obstacle,
  type ObstacleIndex,
} from "../../nav/obstacles.js";

/**
 * The obstacle index takes the heights the screen draws.
 *
 * WHY THIS FILE MATTERS. An agent decides from the index whether a building
 * blocks it; the viewer decides from the drawn roof. With invented roofs a
 * building the map says nothing about is drawn at an invented height, and an
 * index still at the library's 6 m would let agents step over roofs the
 * screen shows, or stop at ones it does not. One planner feeds both; these
 * checks hold the two together on every captured site. The index plans in a
 * frame of its own, so they also hold that a roof does not depend on it.
 */

const SITES = [
  "heidelberg-altstadt",
  "lucerne-meggen",
  "nyc-park-slope",
  "berlin-alexanderplatz",
  "woodland-hinterzarten",
  "cologne-cathedral",
  "london-tower-bridge",
  "london-westminster",
  "manhattan-midtown",
  "sylt-westerland",
  "tokyo-shinjuku",
  "lucerne-reuss",
] as const;

/** Tolerance matching `toBeCloseTo(..., 2)`: half of 10^-2 m (5 mm). */
const HEIGHT_TOLERANCE_M = 0.005;

/** Every building obstacle's height, by feature key (the tallest piece). */
function heightsOf(index: ObstacleIndex): Map<string, number> {
  const heights = new Map<string, number>();
  const seen = new Set<Obstacle>();
  for (const cell of index.cells) {
    for (const obstacle of index.obstaclesIn(cell)) {
      // One obstacle is filed under every cell it covers; inspect it once.
      if (seen.has(obstacle)) continue;
      seen.add(obstacle);
      heights.set(
        obstacle.feature,
        Math.max(heights.get(obstacle.feature) ?? 0, obstacle.heightM),
      );
    }
  }
  return heights;
}

/**
 * Compares every ground-level outline volume against its indexed height,
 * returning how many were compared and a readable entry for each mismatch.
 */
function compareHeights(
  drawn: readonly BuildingVolume[],
  indexed: ReadonlyMap<string, number>,
  matches: (indexedM: number, drawnM: number) => boolean,
): { compared: number; mismatches: string[] } {
  let compared = 0;
  const mismatches: string[] = [];
  for (const volume of drawn) {
    const height = indexed.get(volume.feature);
    // Passable volumes (an arch, a canopy) and parts are not compared:
    // the first are not indexed, the second never invented.
    if (height === undefined || volume.parentFeature !== undefined) continue;
    if (volume.heights.minHeightM > 0) continue;
    compared += 1;
    if (!matches(height, volume.heights.totalHeightM)) {
      mismatches.push(
        `${volume.feature}: indexed ${height} m, drawn ${volume.heights.totalHeightM} m`,
      );
    }
  }
  return { compared, mismatches };
}

describe.each(SITES)("invented heights in the obstacle index at %s", (id) => {
  const site = loadSite(id);
  const features = parseOverpassJson(site.payload).features;
  const frame = enuFrameAt(site.centre);

  it("indexes every building at the height it is drawn", () => {
    const drawn = buildBuildings(features, { frame, inventedRoofs: true });
    // Water is clipped to the site box so kilometre-scale water relations do
    // not dominate index construction; `clipWaterTo` affects water banks only,
    // never building heights.
    const indexed = heightsOf(
      buildObstacleIndex(features, undefined, { clipWaterTo: site.bbox }),
    );
    const { compared, mismatches } = compareHeights(
      drawn,
      indexed,
      (a, b) => Math.abs(a - b) < HEIGHT_TOLERANCE_M,
    );
    expect(mismatches).toEqual([]);
    expect(compared).toBeGreaterThan(0);
  });

  it("keeps the library heights with the option off", () => {
    const drawn = buildBuildings(features, { frame });
    const indexed = heightsOf(
      buildObstacleIndex(features, undefined, {
        clipWaterTo: site.bbox,
        inventedRoofs: false,
      }),
    );
    const { compared, mismatches } = compareHeights(drawn, indexed, Object.is);
    expect(mismatches).toEqual([]);
    expect(compared).toBeGreaterThan(0);
  });
});
