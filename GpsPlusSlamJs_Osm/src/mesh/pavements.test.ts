import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { buildCity } from "./city.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";
import {
  buildPavements,
  PAVEMENT_WIDTH_M,
  pavementLiftM,
  pavementSides,
} from "./pavements.js";
import { roadGroundIndex } from "./road-surface.js";

const frame = enuFrameAt({ lat: 40, lng: 10 });
const at = (x: number, y: number) => frame.toLatLng({ x, y });
const sw = at(-300, -300);
const ne = at(300, 300);
const window = { south: sw.lat, west: sw.lng, north: ne.lat, east: ne.lng };

const way = (
  id: number,
  tags: Record<string, string>,
  points: readonly (readonly [number, number])[],
): OsmFeature =>
  ({
    type: "way",
    id,
    tags,
    geometry: points.map(([x, y]) => at(x, y)),
  }) as unknown as OsmFeature;

const box = (
  id: number,
  tags: Record<string, string>,
  [x0, y0, x1, y1]: readonly [number, number, number, number],
): OsmFeature =>
  way(id, tags, [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ]);

/** A street from west to east, 6 m wide, between two rows of closed blocks. */
const street = (tags: Record<string, string> = {}) =>
  way(1, { highway: "residential", ...tags }, [
    [-100, 0],
    [100, 0],
  ]);
const blocks = [
  box(10, { building: "yes" }, [-150, 8, 150, 60]),
  box(11, { building: "yes" }, [-150, -60, 150, -8]),
];

/** Whether each point is paved, in the bands of `features`. */
const paved = (
  features: readonly OsmFeature[],
  ...points: readonly (readonly [number, number])[]
): boolean[] => {
  const index = roadGroundIndex(
    buildPavements(features, { frame, window }).map(({ mesh }) => ({
      mesh,
      liftM: 0,
    })),
  );
  return points.map(
    ([x, y]) => index.highestAt({ x, y } satisfies EnuPoint) !== undefined,
  );
};

describe("buildPavements", () => {
  // Why this test matters: this is the band the owner of a city street sees
  // beside it: from the kerb out, on both sides, and nowhere else.
  it("lays a band along both sides of a street between closed blocks", () => {
    const edge = 3 + PAVEMENT_WIDTH_M;
    expect(
      paved(
        [street(), ...blocks],
        [0, 3.2],
        [0, edge - 0.1],
        [0, -3.2],
        [0, -edge + 0.1],
        [0, edge + 0.2],
        [0, 0],
      ),
    ).toEqual([true, true, true, true, false, false]);
  });

  // Why this test matters: a country road and a street between gardens have
  // no pavement unless the map says so.
  it("lays none where no town is, unless it is mapped", () => {
    expect(paved([street()], [0, 4])).toEqual([false]);
    expect(paved([street({ sidewalk: "both" })], [0, 4])).toEqual([true]);
  });

  // Why this test matters: the map's word wins over the guess, side by side.
  it("follows the sidewalk tags of each side", () => {
    const sides = (tags: Record<string, string>) =>
      paved([street(tags), ...blocks], [0, 4], [0, -4]);
    expect(sides({ sidewalk: "no" })).toEqual([false, false]);
    expect(sides({ sidewalk: "left" })).toEqual([true, false]);
    expect(sides({ sidewalk: "right" })).toEqual([false, true]);
    expect(sides({ "sidewalk:left": "no" })).toEqual([false, true]);
    expect(pavementSides({ "sidewalk:both": "separate" })).toEqual([
      "yes",
      "yes",
    ]);
    expect(pavementSides({})).toEqual([undefined, undefined]);
  });

  // Why this test matters: a mapped footpath says how wide the pavement is.
  // Without the rule a strip of soil stays between the band and the path.
  it("reaches as far as the footpath beside the street", () => {
    const path = way(2, { highway: "footway" }, [
      [-100, 7],
      [100, 7],
    ]);
    const crossing = way(3, { highway: "footway" }, [
      [0, -20],
      [0, 20],
    ]);
    const all = [street(), path, crossing, ...blocks];
    expect(paved(all, [30, 7.8], [30, 8.2], [30, -5.8], [30, -6.2])).toEqual([
      true,
      false,
      true,
      false,
    ]);
  });

  // Why this test matters: a strip of grass between a street and its houses
  // is mapped with care; paving it would undo that.
  it("leaves mapped grass alone", () => {
    const grass = box(4, { landuse: "grass" }, [-100, 3, 100, 8]);
    expect(paved([street(), grass, ...blocks], [0, 4], [0, -4])).toEqual([
      false,
      true,
    ]);
  });

  // Why this test matters: motorways have none, and a bridge brings its own
  // surface; a band on the ground under it would lie in the river.
  it("skips motorways and what a bridge carries", () => {
    expect(paved([street({ highway: "motorway" }), ...blocks], [0, 4])).toEqual(
      [false],
    );
    const carried = buildPavements([street(), ...blocks], {
      frame,
      window,
      isCarried: () => true,
    });
    expect(carried).toEqual([]);
  });

  // Why this test matters: seen from above every triangle has to face up, or
  // the band is culled, and it has to lie under the streets that cross it.
  it("faces up, lies on the ground and below every road", () => {
    const [band] = buildPavements([street(), ...blocks], {
      frame,
      window,
      groundHeightM: ({ lat }) => frame.toEnu({ lat, lng: 10 }).y / 10,
    });
    const { positions, indices } = band!.mesh;
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => {
        const v = indices[t + k]! * 3;
        return [positions[v]!, positions[v + 2]!] as const;
      }) as [
        readonly [number, number],
        readonly [number, number],
        readonly [number, number],
      ];
      const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
      expect(up).toBeGreaterThan(0);
    }
    for (let v = 0; v < positions.length; v += 3) {
      expect(positions[v + 1]).toBeCloseTo(
        -positions[v + 2]! / 10 + pavementLiftM(),
        4,
      );
    }
    expect(pavementLiftM()).toBeLessThan(0);
  });

  // Why this test matters: a caller that draws no ground (AR) must not get
  // bands, so the city builds them only when asked.
  it("comes with the city's roads only when asked", () => {
    const build = (pavements?: boolean) =>
      buildCity(
        [street(), ...blocks],
        { frame },
        {
          window,
          roads: pavements === undefined ? true : { pavements },
        },
      ).roads.reduce((sum, { mesh }) => sum + mesh.triangleCount, 0);
    expect(build(true)).toBeGreaterThan(build());
    expect(build(false)).toBe(build());
  });
});
