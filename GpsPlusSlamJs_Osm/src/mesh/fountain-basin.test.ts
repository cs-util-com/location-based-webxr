import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { buildBarriers } from "./barrier-volumes.js";
import { enuFrameAt } from "./enu.js";
import { FOUNTAIN_FREEBOARD_M, fountainBasin } from "./fountain-basin.js";

/**
 * WHY THESE TESTS MATTER. A fountain mapped as an area was a flat patch of
 * paving. The basin must show its water, so the surface has to lie inside the
 * rim, below its top and level, also where the square slopes.
 */
const RIM = { heightM: 0.6, thicknessM: 0.4 };
const SQUARE = [
  { x: 0, y: 0 },
  { x: 6, y: 0 },
  { x: 6, y: 6 },
  { x: 0, y: 6 },
  { x: 0, y: 0 },
];

const heights = (positions: Float32Array, start = 0, end = Infinity) => {
  const out: number[] = [];
  for (let v = start; v < Math.min(end, positions.length / 3); v++) {
    out.push(positions[v * 3 + 1]!);
  }
  return out;
};

describe("fountainBasin", () => {
  it("lays level water below the rim, also on a slope", () => {
    const basin = fountainBasin([SQUARE], RIM, (p) => 10 + p.x * 0.1)!;
    const [range] = basin.water;
    const water = heights(basin.mesh.positions, range!.start, range!.end);
    expect(water.length).toBeGreaterThanOrEqual(4);
    const top = Math.max(...heights(basin.mesh.positions));
    expect(top).toBeCloseTo(10.6 + RIM.heightM, 4);
    for (const y of water) expect(y).toBeCloseTo(top - FOUNTAIN_FREEBOARD_M, 4);
    expect(Math.min(...heights(basin.mesh.positions))).toBeCloseTo(10, 4);
  });

  it("faces the water up", () => {
    const { mesh } = fountainBasin([SQUARE], RIM, () => 0)!;
    const [a, b, c] = [0, 1, 2].map((i) => {
      const v = mesh.indices[i]! * 3;
      return [mesh.positions[v]!, mesh.positions[v + 2]!] as const;
    });
    const up =
      (b![1] - a![1]) * (c![0] - a![0]) - (b![0] - a![0]) * (c![1] - a![1]);
    expect(up).toBeGreaterThan(0);
  });

  it("builds nothing for a ring that encloses nothing", () => {
    expect(fountainBasin([SQUARE.slice(0, 2)], RIM, () => 0)).toBeUndefined();
  });

  it("is what a fountain area becomes among the barriers", () => {
    const frame = enuFrameAt({ lat: 49, lng: 8 });
    const fountain: OsmFeature = {
      type: "way",
      id: 1,
      tags: { amenity: "fountain" },
      geometry: SQUARE.map((p) => frame.toLatLng(p)),
    };
    const [volume] = buildBarriers([fountain], { frame });
    expect(volume?.heightM).toBe(RIM.heightM);
    expect(volume?.water).toHaveLength(1);
  });
});
