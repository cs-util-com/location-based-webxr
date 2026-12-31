import { describe, expect, it } from "vitest";

import { cityGround } from "../mesh/city.js";
import { enuFrameAt } from "../mesh/enu.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { buildCityWater } from "./city-water.js";

const frame = enuFrameAt({ lat: 50, lng: 7 });

/** A closed way round a square of `half` m, `x` m east of the origin. */
const squareAt = (
  x: number,
  half: number,
  tags: OsmFeature["tags"],
): OsmFeature => {
  const ring = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ].map(([e, n]) => frame.toLatLng({ x: x + e! * half, y: n! * half }));
  return { type: "way", id: x + 1, tags, geometry: ring };
};

/** A painted window that reaches `reach` m from the origin. */
const windowOf = (reach: number) => {
  const low = frame.toLatLng({ x: -reach, y: -reach });
  const high = frame.toLatLng({ x: reach, y: reach });
  return { south: low.lat, west: low.lng, north: high.lat, east: high.lng };
};

const eastmost = (positions: Float32Array): number =>
  positions.reduce((most, x, i) => (i % 3 === 0 ? Math.max(most, x) : most), 0);

const build = (features: readonly OsmFeature[], reach: number) =>
  buildCityWater({
    features,
    ground: cityGround(frame, undefined),
    grid: undefined,
    window: windowOf(reach),
  });

describe("buildCityWater", () => {
  // Why this test matters: a river's area reaches far past the map cells that
  // are held. Where the paint ends the surface would lie on bare ground.
  it("ends with the painted ground", () => {
    const river = squareAt(0, 5000, { natural: "water" });
    const { surface } = build([river], 600);
    expect(eastmost(surface.positions)).toBeGreaterThanOrEqual(600);
    expect(eastmost(surface.positions)).toBeLessThan(625);
  });

  // Why this test matters: the page draws the paint 5 km wide, and an exact
  // sea out there is a hundred thousand triangles nobody can tell from paint.
  it("reaches no farther than the fine heights", () => {
    const sea = squareAt(0, 9000, { natural: "water" });
    const { surface } = build([sea], 5000);
    expect(eastmost(surface.positions)).toBeLessThan(2425);
  });

  // Why this test matters: who draws the surface softens it where it is cut off.
  // The map data ends sooner on some sides than on others, so the size of the
  // city does not say where that is.
  it("says where it was cut off", () => {
    const river = squareAt(0, 5000, { natural: "water" });
    const near = build([river], 600).box;
    expect(near.maxX).toBeCloseTo(600, 0);
    expect(near.minY).toBeCloseTo(-600, 0);
    expect(build([river], 5000).box).toEqual({
      minX: -2400,
      minY: -2400,
      maxX: 2400,
      maxY: 2400,
    });
  });

  // Why this test matters: a jet beyond the water it belongs to stands on
  // ground whose fountain is not drawn.
  it("has the jets of the fountains within", () => {
    const fountain = { amenity: "fountain" };
    const { jets } = build(
      [squareAt(100, 4, fountain), squareAt(900, 4, fountain)],
      600,
    );
    expect(jets).toHaveLength(1);
    expect(jets[0]!.x).toBeCloseTo(100, 3);
  });
});
