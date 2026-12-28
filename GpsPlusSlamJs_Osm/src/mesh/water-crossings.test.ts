import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import { waterCrossings } from "./water-crossings.js";

/**
 * WHY THESE TESTS MATTER. Whether a pillar may stand in a river depends on how
 * far the bridge has to go over it. Mapped water comes in pieces that meet
 * under bridges, and an arm of the sea has no area at all, only its coast.
 */
const frame = enuFrameAt({ lat: 40, lng: 10 });
type Points = readonly (readonly [number, number])[];
let id = 0;
const way = (tags: Record<string, string>, points: Points): OsmFeature => ({
  type: "way",
  id: ++id,
  tags,
  geometry: points.map(([x, y]) => frame.toLatLng({ x, y })),
});
const area = (tags: Record<string, string>, x0: number, x1: number) =>
  way(tags, [
    [x0, -500],
    [x1, -500],
    [x1, 500],
    [x0, 500],
    [x0, -500],
  ]);
const WATER = { natural: "water" };
const EAST = { x: 1, y: 0 };

/** The metres of water to the west and east of a place, whole. */
function at(features: OsmFeature[], x: number, along = EAST) {
  const found = waterCrossings(features, frame)({ x, y: 3 }, along);
  return found?.map(Math.round);
}

describe("waterCrossings", () => {
  it("gives the water on both sides of a place, and nothing on land", () => {
    const river = [area(WATER, -40, 60)];
    expect(at(river, 0)).toEqual([-40, 60]);
    expect(at(river, 50)).toEqual([-90, 10]);
    expect(at(river, 70)).toBeUndefined();
    expect(at([], 0)).toBeUndefined();
  });

  it("measures along the bridge, not across the river", () => {
    const along = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
    expect(at([area(WATER, -40, 60)], 0, along)).toEqual([-57, 85]);
  });

  it("joins water that is mapped in pieces, and ends at an island", () => {
    // Why: a river is cut where its name changes, often under a bridge.
    const pieces = [area(WATER, -40, 10), area(WATER, 10, 60)];
    expect(at(pieces, 0)).toEqual([-40, 60]);
    const arms = [area(WATER, -40, 10), area(WATER, 30, 60)];
    expect(at(arms, 0)).toEqual([-40, 10]);
  });

  it("knows the sea from its coast line", () => {
    // The land lies on the left of a coast line, the sea on its right.
    const west = way({ natural: "coastline" }, [
      [-100, -500],
      [-100, 500],
    ]);
    const east = way({ natural: "coastline" }, [
      [200, 500],
      [200, -500],
    ]);
    expect(at([west, east], 0)).toEqual([-100, 200]);
    expect(at([west, east], -150)).toBeUndefined();
    // ONE COAST ALONE IS NO ANSWER: a map cell holds the near bank of an arm
    // of the sea and not the far one, behind which the land goes on.
    expect(at([west], 0)).toBeUndefined();
  });

  it("takes water in a tunnel for none", () => {
    expect(at([area({ ...WATER, tunnel: "yes" }, -40, 60)], 0)).toBeUndefined();
  });
});
