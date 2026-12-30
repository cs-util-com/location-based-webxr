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
  // Why this test matters: this is the band one sees along a city street,
  // from the kerb out, on both sides, and nowhere else.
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

  // Why this test matters: one mistyped width would pave a kilometre, and the
  // points added on hilly ground would fill the memory.
  it("does not believe a footpath of a kilometre", () => {
    const path = way(2, { highway: "footway", width: "3000" }, [
      [-100, 7],
      [100, 7],
    ]);
    // As a footpath without a width: 2 m, its far edge at 8 m.
    expect(paved([street(), path, ...blocks], [30, 7.8], [30, 8.2])).toEqual([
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

  // Why this test matters: a city at the mouth of a river holds one water area
  // of hundreds of kilometres. Filing all of it threw, and the page then drew
  // nothing of that map cell.
  it("takes an area of hundreds of kilometres beside the street", () => {
    const river = box(
      3,
      { natural: "water" },
      [-150_000, -300_000, 150_000, -3.5],
    );
    expect(paved([street(), ...blocks, river], [0, 4.5], [0, -4.5])).toEqual([
      true,
      false,
    ]);
  });

  // Why this test matters: the loop of a running track is no filled area. A
  // street inside it, as on a sports campus, has its pavements.
  it("lays them inside the loop of a running track, not on the track", () => {
    const track = box(
      5,
      { leisure: "track", sport: "running" },
      [-60, -90, 64.7, 90],
    );
    expect(
      paved([street(), track, ...blocks], [0, 4], [0, -4], [64.7, 4]),
    ).toEqual([true, true, false]);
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

  // Why this test matters: the band was straight between points 12 m apart, so
  // a rise between them left brown holes in the pavement. Points everywhere
  // would cure it too, at several times the triangles.
  it("gets more points where the ground rises over it, and only there", () => {
    const over = (ground: (x: number, y: number) => number) => {
      const bands = buildPavements([street(), ...blocks], {
        frame,
        window,
        groundHeightM: (p) => {
          const { x, y } = frame.toEnu(p);
          return ground(x, y);
        },
      }).map(({ mesh }) => ({ mesh, liftM: 0 }));
      const { lowestAt } = roadGroundIndex(bands);
      let mostM = -Infinity;
      for (let x = -99; x < 99; x += 0.5) {
        for (const y of [-5.5, -4.4, -3.2, 3.2, 4.4, 5.5]) {
          mostM = Math.max(mostM, ground(x, y) - lowestAt({ x, y })!);
        }
      }
      const triangles = bands.reduce(
        (n, { mesh }) => n + mesh.triangleCount,
        0,
      );
      return { mostM, triangles };
    };
    const plain = over(() => 5).triangles;
    // A slope is no rise over the band.
    expect(over((x, y) => 0.1 * x + 0.2 * y).triangles).toBe(plain);
    // A crest along the middle of the left band, and one across both.
    const crest = over((_x, y) => Math.max(0, 0.6 - 0.1 * Math.abs(y - 4.4)));
    expect(crest.mostM).toBeLessThan(0.1);
    const hump = over((x) => Math.max(0, 2 - 0.2 * Math.abs(x - 7)));
    expect(hump.mostM).toBeLessThan(0.1);
    expect(hump.triangles).toBeGreaterThan(plain);
    expect(hump.triangles).toBeLessThan(plain * 1.6);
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
