/**
 * Unit tests for `uniqueObstacles`.
 *
 * Why these tests matter:
 * An obstacle is filed under every H3 cell its rings cover, and a single OSM
 * feature (such as a multipolygon building with several outer polygons) can
 * produce several distinct `Obstacle` instances that share one `feature` key.
 * Consumers rely on `uniqueObstacles` to visit each obstacle once without
 * collapsing distinct instances that share a feature key; deduplicating by
 * `obstacle.feature` instead of object identity would silently drop polygons
 * and miscount obstacles.
 *
 * @see obstacle-index.ts.md
 */

import { describe, expect, it } from "vitest";

import type { OsmFeatureKey } from "../model/osm-feature.js";
import type { Obstacle, ObstacleIndex } from "../nav/obstacles.js";
import { uniqueObstacles } from "./obstacle-index.js";

function stubIndex(
  entries: Readonly<Record<string, readonly Obstacle[]>>,
): ObstacleIndex {
  const byCell = new Map<string, readonly Obstacle[]>(Object.entries(entries));
  return {
    cells: new Set(byCell.keys()),
    obstaclesIn(cell: string): readonly Obstacle[] {
      return byCell.get(cell) ?? [];
    },
  };
}

function stubObstacle(feature: OsmFeatureKey, xOffset: number): Obstacle {
  return {
    feature,
    heightM: 10,
    rings: [
      [
        { x: xOffset, y: 0 },
        { x: xOffset + 1, y: 0 },
        { x: xOffset + 1, y: 1 },
        { x: xOffset, y: 0 },
      ],
    ],
  };
}

describe("uniqueObstacles", () => {
  // Why this test matters: an empty index must yield an empty map rather than
  // failing or inventing entries.
  it("returns an empty map for an empty index", () => {
    const result = uniqueObstacles(stubIndex({}));
    expect(result.size).toBe(0);
  });

  // Why this test matters: one obstacle spans multiple H3 cells; scanning the
  // index must deduplicate by instance and collect every cell it appears in.
  it("collapses the same obstacle instance across N cells into one entry with N cells", () => {
    const obstacle = stubObstacle("way/101", 0);
    const cells = ["cell-a", "cell-b", "cell-c"];
    const index = stubIndex({
      "cell-a": [obstacle],
      "cell-b": [obstacle],
      "cell-c": [obstacle],
    });

    const result = uniqueObstacles(index);

    expect(result.size).toBe(1);
    expect(result.get(obstacle)).toEqual(new Set(cells));
  });

  // Why this test matters: a multipolygon building produces several obstacles
  // under one feature key; deduplicating by `obstacle.feature` would merge them
  // and lose distinct polygons and their per-obstacle cell sets.
  it("keeps two distinct obstacle instances with the same feature key as two entries", () => {
    const first = stubObstacle("relation/42", 0);
    const second = stubObstacle("relation/42", 10);
    const index = stubIndex({
      "cell-a": [first],
      "cell-b": [first, second],
      "cell-c": [second],
    });

    const result = uniqueObstacles(index);

    expect(result.size).toBe(2);
    expect(result.get(first)).toEqual(new Set(["cell-a", "cell-b"]));
    expect(result.get(second)).toEqual(new Set(["cell-b", "cell-c"]));
  });
});
