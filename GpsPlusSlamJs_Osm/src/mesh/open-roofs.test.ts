import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { buildBuildings, type BuildingVolume } from "./buildings.js";
import { enuFrameAt } from "./enu.js";

/**
 * WHY THIS FILE MATTERS. Platform roofs, petrol stations and market halls were
 * solid blocks down to the ground, the largest things in their city, and an
 * agent walked through walls that were drawn: the obstacle index already took
 * them as open. 1 587 of them in 22 cities.
 */
const frame = enuFrameAt({ lat: 47, lng: 8 });
const canopy = (
  tags: Record<string, string>,
  [w, h]: readonly [number, number] = [70, 8],
  groundHeightM?: (p: { lat: number; lng: number }) => number,
): BuildingVolume => {
  const feature: OsmFeature = {
    type: "way",
    id: 1,
    tags,
    geometry: [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
      { x: 0, y: 0 },
    ].map((p) => frame.toLatLng(p)),
  };
  return buildBuildings([feature], {
    frame,
    ...(groundHeightM === undefined ? {} : { groundHeightM }),
  })[0]!;
};
/** Share of the outline one can look through at `heightM`, from its walls. */
const wallShareAt = (
  { mesh }: BuildingVolume,
  heightM: number,
  perimeter: number,
): number => {
  let length = 0;
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const at = [0, 1, 2].map((k) => {
      const i = 3 * mesh.indices[t + k]!;
      return [...mesh.positions.subarray(i, i + 3)] as [number, number, number];
    });
    // Where the triangle's edges cross the height: one segment, or none.
    const cuts = at.flatMap((a, k) => {
      const b = at[(k + 1) % 3]!;
      if (a[1] > heightM === b[1] > heightM) return [];
      const s = (heightM - a[1]) / (b[1] - a[1]);
      return [[a[0] + s * (b[0] - a[0]), a[2] + s * (b[2] - a[2])]];
    });
    if (cuts.length === 2) {
      length += Math.hypot(
        cuts[0]![0]! - cuts[1]![0]!,
        cuts[0]![1]! - cuts[1]![1]!,
      );
    }
  }
  return length / perimeter;
};

describe("a building=roof", () => {
  it("is a thin roof on posts one can look through", () => {
    const roof = canopy({ building: "roof", height: "5" });
    expect(wallShareAt(roof, 2, 156)).toBeGreaterThan(0.02);
    expect(wallShareAt(roof, 2, 156)).toBeLessThan(0.25);
    expect(wallShareAt(roof, 4.8, 156)).toBeCloseTo(1, 2);
    expect(roof.topHeightM).toBe(5);
  });

  it("holds for a carport, and with a pitched roof", () => {
    expect(
      wallShareAt(canopy({ building: "carport", height: "3" }, [6, 5]), 1, 22),
    ).toBeLessThan(0.3);
    // Why: the unmapped height of a gable is 5 m, more than this roof has; it
    // came down to the ground on both sides.
    const gabled = canopy({
      building: "roof",
      height: "5",
      "roof:shape": "gabled",
    });
    expect(wallShareAt(gabled, 1.5, 156)).toBeLessThan(0.25);
    expect(gabled.topHeightM).toBe(5);
  });

  it("stands above the highest ground under it, its posts on the lowest", () => {
    // Why: on a slope the slab would cut into the hill at one end, or the posts
    // hang in the air at the other.
    const roof = canopy({ building: "roof", height: "5" }, [70, 8], (p) =>
      Math.max(0, frame.toEnu(p).x / 10),
    );
    const heights = [...roof.mesh.positions].filter((_, i) => i % 3 === 1);
    expect(Math.min(...heights)).toBeCloseTo(0, 3);
    expect(wallShareAt(roof, 8, 156)).toBeLessThan(0.25);
  });

  it("leaves what is no open roof, or says where it starts, alone", () => {
    // Why: `building:part=roof` is in one city's import the solid top storey of
    // 5 000 houses, and `min_height` is the mapper's own answer.
    expect(
      wallShareAt(canopy({ "building:part": "roof", height: "5" }), 2, 156),
    ).toBeCloseTo(1, 2);
    expect(
      wallShareAt(canopy({ building: "yes", height: "5" }), 2, 156),
    ).toBeCloseTo(1, 2);
    const floating = canopy({ building: "roof", height: "5", min_height: "3" });
    expect(wallShareAt(floating, 4, 156)).toBeCloseTo(1, 2);
    expect(wallShareAt(floating, 2, 156)).toBe(0);
    // Too low to stand under: a block says more than a table.
    expect(
      wallShareAt(canopy({ building: "roof", height: "2" }), 1, 156),
    ).toBeCloseTo(1, 2);
  });
});
