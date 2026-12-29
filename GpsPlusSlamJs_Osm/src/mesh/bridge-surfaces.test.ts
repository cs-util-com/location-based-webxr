import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { withBridgeDecks } from "./bridge-decks.js";
import { buildCity } from "./city.js";
import { enuFrameAt } from "./enu.js";
import type { MeshData } from "./mesh-data.js";
import { buildRoads } from "./roads.js";

/**
 * WHY THESE TESTS MATTER. The ways of a bridge are drawn apart, and between
 * them one looked down on the river. The surface that closes the gap can look
 * worse than the gap: it can cover the ways, flicker with them, lie over the
 * street below, join two bridges, or end at the edge of a download.
 */

const frame = enuFrameAt({ lat: 47, lng: 8 });
const at = (x: number, y: number): LatLng => frame.toLatLng({ x, y });
type Points = readonly (readonly [number, number])[];
let id = 0;
const way = (tags: Record<string, string>, points: Points): OsmFeature => ({
  type: "way",
  id: ++id,
  tags,
  geometry: points.map(([x, y]) => at(x, y)),
});
const window = { south: 46, north: 48, west: 7, east: 9 };
/** Land 10 m high, and between x = -100 and 100 a river at 0. */
const river = (p: LatLng): number =>
  Math.abs(frame.toEnu(p).x) >= 99.9 ? 10 : 0;
/** The same, but the land north of y = 5 is 2 m higher. */
const uneven = (p: LatLng): number =>
  river(p) + (river(p) > 0 && frame.toEnu(p).y > 5 ? 2 : 0);

/** 6 m wide. */
const ROAD = { highway: "residential", bridge: "yes" };
const TRAM = { railway: "tram", bridge: "yes" };
const across = (tags: Record<string, string>, y: number): OsmFeature =>
  way(tags, [
    [-100, y],
    [100, y],
  ]);

/** Whether any triangle facing `up` covers a point, and how high there. */
function heightsOver(
  meshes: readonly MeshData[],
  x: number,
  y: number,
  facing: 1 | -1 = 1,
): number[] {
  const found: number[] = [];
  for (const { positions, indices } of meshes) {
    const corner = (i: number) => {
      const k = 3 * indices[i]!;
      return {
        x: positions[k]!,
        y: -positions[k + 2]!,
        h: positions[k + 1]!,
      };
    };
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [corner(t), corner(t + 1), corner(t + 2)];
      const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (area === 0 || Math.sign(area) !== facing) continue;
      const v = ((x - a.x) * (c.y - a.y) - (y - a.y) * (c.x - a.x)) / area;
      const w = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / area;
      if (v < 0 || w < 0 || v + w > 1) continue;
      found.push(a.h + v * (b.h - a.h) + w * (c.h - a.h));
    }
  }
  return found;
}

const drawn = (
  features: readonly OsmFeature[],
  groundHeightM = river,
  options = {},
): MeshData[] =>
  buildCity(
    features,
    { frame, groundHeightM },
    { window, roads: true, ...options },
  ).roads.map((chunk) => chunk.mesh);

/** The ways alone, without what joins them. */
const waysOnly = (
  features: readonly OsmFeature[],
  groundHeightM: typeof river | "flat" = river,
): MeshData[] =>
  buildRoads(
    features,
    groundHeightM === "flat"
      ? { frame }
      : withBridgeDecks({ frame, groundHeightM }, features),
  ).map(({ mesh }) => mesh);
const triangles = (meshes: readonly MeshData[]): number =>
  meshes.reduce((sum, { triangleCount }) => sum + triangleCount, 0);

describe("the ways side by side on a bridge", () => {
  it("lie on one surface from edge to edge, with the tram, from below too", () => {
    // Road to y = 3, tram from 7.5 to 10.5, path from 14 to 16.
    const meshes = drawn([
      across(ROAD, 0),
      across(TRAM, 9),
      across({ highway: "footway", bridge: "yes" }, 15),
    ]);
    for (const x of [-60, 1, 60]) {
      for (const y of [-2.9, 3.5, 7, 9, 12, 13.9, 15.9]) {
        const [top] = heightsOver(meshes, x, y).sort((a, b) => b - a);
        expect(top, `at ${x}, ${y}`).toBeCloseTo(10, 0);
        expect(heightsOver(meshes, x, y, -1).length).toBeGreaterThan(0);
      }
      expect(heightsOver(meshes, x, 16.5)).toEqual([]);
      expect(heightsOver(meshes, x, -3.5)).toEqual([]);
    }
  });

  it("lie over the surface everywhere, also between banks of two heights", () => {
    // WHY: each way was settled between its own ends, up to metres apart.
    const pair = [across(ROAD, 0), across(ROAD, 9)];
    const all = drawn(pair, uneven);
    const ribbons = waysOnly(pair, uneven);
    for (let x = -99.5; x < 100; x += 3.3) {
      for (const y of [-2.9, 0, 2.9, 6.1, 9, 11.9]) {
        const top = Math.max(...heightsOver(all, x, y));
        expect(top).toBeCloseTo(Math.max(...heightsOver(ribbons, x, y)), 5);
      }
      expect(heightsOver(all, x, 4.5)).not.toEqual([]);
    }
  });

  it("take one height in the middle and keep their own at the banks", () => {
    const pair = [across(ROAD, 0), across(ROAD, 9)];
    const { heightFor } = withBridgeDecks(
      { frame, groundHeightM: uneven },
      pair,
    );
    const height = (i: number, x: number) =>
      heightFor!(pair[i]!)!(at(x, 9 * i));
    expect(height(0, 0)).toBeCloseTo(11, 2);
    expect(height(1, 0)).toBeCloseTo(11, 2);
    for (const x of [-100, 100]) {
      expect(height(0, x)).toBeCloseTo(10, 3);
      expect(height(1, x)).toBeCloseTo(12, 3);
    }
    // No step after the bank: half of the way after 15 m.
    expect(height(0, -85)).toBeCloseTo(10.5, 1);
  });

  it("take it at a switch too, far from the banks", () => {
    // WHY: a railway bridge full of switches lay in waves metres high, for each
    // switch kept the height its own tracks had settled to.
    const road = across(ROAD, 0);
    const [track, on, branch] = [
      [
        [-100, 9],
        [0, 9],
      ],
      [
        [0, 9],
        [100, 9],
      ],
      [
        [0, 9],
        [100, 13],
      ],
    ].map((points) => way(TRAM, points as unknown as Points));
    const { heightFor } = withBridgeDecks({ frame, groundHeightM: uneven }, [
      road,
      track!,
      on!,
      branch!,
    ]);
    const switchHeight = heightFor!(track!)!(at(0, 9));
    expect(switchHeight).toBeGreaterThan(10.3);
    expect(switchHeight).toBeLessThan(11.7);
    expect(heightFor!(road)!(at(0, 0))).toBeCloseTo(switchHeight, 0);
  });

  it("take the same height however the map divides them", () => {
    // WHY: a way ends wherever a tag changes. Its two parts counted twice and
    // left a bump in the road beside it.
    const road = way(ROAD, [
      [-100, 0],
      [0, 0],
      [100, 0],
    ]);
    const parts = [-1, 1].map((end) =>
      way(ROAD, [
        [0, 9],
        [100 * end, 9],
      ]),
    );
    const height = (others: OsmFeature[], x: number) =>
      withBridgeDecks({ frame, groundHeightM: uneven }, [road, ...others])
        .heightFor!(road)!(at(x, 0));
    for (const x of [-5, 0, 5]) {
      expect(height(parts, x)).toBeCloseTo(height([across(ROAD, 9)], x), 2);
    }
  });

  it("keep it where another bridge ends beside them", () => {
    const pair = [across(ROAD, 0), across(ROAD, 9)];
    const over = way({ ...ROAD, layer: "2" }, [
      [0, 18],
      [0, 120],
    ]);
    const { heightFor } = withBridgeDecks({ frame, groundHeightM: uneven }, [
      ...pair,
      over,
    ]);
    expect(heightFor!(pair[0]!)!(at(0, 0))).toBeCloseTo(11, 2);
  });

  it("join a wide way whose middle is behind a narrow one", () => {
    // The path from 9.6 to 10.4 is too far, the road from 6 to 14 is not.
    const path = across({ ...ROAD, highway: "footway", width: "0.8" }, 10);
    const wide = across({ ...ROAD, width: "8" }, 10.5);
    const road = across(ROAD, 0);
    const { heightFor } = withBridgeDecks({ frame, groundHeightM: uneven }, [
      road,
      path,
      wide,
    ]);
    const [low, high] = [
      heightFor!(road)!(at(0, 0)),
      heightFor!(wide)!(at(0, 10.5)),
    ];
    expect(low).toBeGreaterThan(10.5);
    expect(low).toBeCloseTo(high, 5);
  });

  it("stay two bridges with a real gap, on two layers, or when they cross", () => {
    const own = across(ROAD, 0);
    const others = [
      across(ROAD, 12.5),
      across({ ...ROAD, layer: "2" }, 8),
      across({ ...ROAD, layer: "0" }, 8),
      way(ROAD, [
        [0, 4],
        [0, 80],
      ]),
    ];
    for (const other of others) {
      expect(heightsOver(drawn([own, other]), 30, 4)).toEqual([]);
    }
    // THE LIMIT: the same pair, half a metre inside it, and a tram 3 m wide.
    for (const near of [across(ROAD, 11.5), across(TRAM, 10)]) {
      expect(heightsOver(drawn([own, near]), 30, 4)).not.toEqual([]);
    }
  });

  it("stay one bridge where the heights deny the layers", () => {
    // WHY: a promenade mapped above the roadway, settled 2 m under it, was
    // hidden by the surface.
    const road = across({ ...ROAD, layer: "1" }, 9);
    const path = across({ highway: "footway", bridge: "yes", layer: "2" }, 0);
    const meshes = drawn([road, path], uneven);
    const on = heightsOver(meshes, 1, 0).sort((a, b) => a - b);
    expect(on).toHaveLength(3);
    expect(on.at(-1)! - on[0]!).toBeLessThan(0.15);
    expect(heightsOver(meshes, 1, 3)[0]).toBeCloseTo(on[0]!, 0);
  });

  it("stay two where the heights deny the layers by a hand's breadth", () => {
    // WHY: two bridges level with each other differ by the noise of the ground.
    const road = across({ ...ROAD, layer: "1" }, 9);
    const path = across({ highway: "footway", bridge: "yes", layer: "2" }, 0);
    const by = (metres: number) => (p: LatLng) =>
      river(p) + (river(p) > 0 && frame.toEnu(p).y > 5 ? metres : 0);
    expect(heightsOver(drawn([road, path], by(0.15)), 1, 3)).toEqual([]);
    expect(heightsOver(drawn([road, path], by(0.4)), 1, 3)).not.toEqual([]);
  });

  it("stay closed over a street, lifted where they would lie on it", () => {
    const street = way({ highway: "residential" }, [
      [30, -80],
      [30, 80],
    ]);
    const pair = [across(TRAM, 0), across(TRAM, 6)];
    // The land under this bridge is hardly lower than its ends.
    const low = (p: LatLng): number => (river(p) > 0 ? 1 : 0);
    const over = (ground: typeof river) =>
      Math.max(...heightsOver(drawn([...pair, street], ground), 30, 3));
    // WHY: a low bridge was cut open over its street, and trains crossed the
    // hole. Now it keeps 4.5 m, its surface a hand's breadth under the ways.
    expect(over(low)).toBeCloseTo(4.4, 1);
    expect(over(river)).toBeCloseTo(9.9, 1);
    expect(heightsOver(drawn(pair, low), 50, 3)[0]).toBeCloseTo(0.9, 1);
  });

  it("leave a narrow path free wherever it crosses", () => {
    // WHY: a piece of the surface is 12 m long, a path 2 m wide.
    const low = (p: LatLng): number => (river(p) > 0 ? 1 : 0);
    const pair = [across(TRAM, 0), across(TRAM, 6)];
    for (let x = 24; x < 38; x += 1) {
      const path = way({ highway: "footway" }, [
        [x, -80],
        [x, 80],
      ]);
      const meshes = drawn([...pair, path], low);
      for (const y of [-1, 1, 3, 5, 7]) {
        const top = Math.max(...heightsOver(meshes, x, y));
        expect(top, `at ${x}, ${y}`).toBeLessThan(0.1);
      }
    }
  });

  it("keep clear of a railway that they would lie on", () => {
    // WHY: rails came up through the surface of a bridge hardly over them.
    const low = (p: LatLng): number => (river(p) > 0 ? 1 : 0);
    const pair = [across(ROAD, 0), across(ROAD, 9)];
    const line: Points = [
      [30, -80],
      [30, 80],
    ];
    const surfaceAt = (x: number, extra: OsmFeature[], ground = low) =>
      Math.max(...heightsOver(drawn([...pair, ...extra], ground), x, 4.5));
    expect(surfaceAt(30, [])).toBeCloseTo(0.9, 1);
    for (const railway of ["rail", "tram"]) {
      const track = way({ railway }, line);
      expect(surfaceAt(30, [track])).toBeCloseTo(4.4, 1);
      // Straight on to the end, which has no way behind it to come down on.
      expect(surfaceAt(60, [track])).toBeCloseTo(4.4, 1);
      // With room to pass it stays closed.
      expect(surfaceAt(30, [track], river)).toBeCloseTo(9.9, 1);
    }
  });

  it("reach the banks, where a track leads onto the bridge", () => {
    const pair = [across(TRAM, 0), across(TRAM, 6)];
    const tracks = [0, 6].flatMap((y) =>
      [-1, 1].map((end) =>
        way({ railway: "tram" }, [
          [100 * end, y],
          [160 * end, y],
        ]),
      ),
    );
    /** Land that tilts across the tracks, so an edge of each lies low. */
    const tilted = (p: LatLng): number =>
      river(p) + (river(p) > 0 ? 0.2 * frame.toEnu(p).y : 0);
    const meshes = drawn([...pair, ...tracks], tilted);
    for (const x of [-99.5, -97, 97, 99.5]) {
      expect(heightsOver(meshes, x, 3), `at ${x}`).not.toEqual([]);
    }
  });

  it("keep their height beside a monorail, and do not reach to it", () => {
    // WHY: its beam hangs at a height of its own, and nobody walks to it.
    const road = across(ROAD, 0);
    const beam = across({ railway: "monorail", bridge: "yes" }, 7);
    const alone = withBridgeDecks({ frame, groundHeightM: uneven }, [road]);
    const both = withBridgeDecks({ frame, groundHeightM: uneven }, [
      road,
      beam,
    ]);
    const middle = (ground: typeof both, one: OsmFeature, y: number) =>
      ground.heightFor!(one)!(at(0, y));
    expect(middle(both, road, 0)).toBe(middle(alone, road, 0));
    expect(middle(both, beam, 7)).toBeCloseTo(12, 2);
    expect(heightsOver(drawn([road, beam], uneven), 1, 4.5)).toEqual([]);
  });

  it("reach the banks, where a road leads onto the bridge", () => {
    // WHY: that road has no headroom under the surface either, for it is on it.
    const pair = [across(ROAD, 0), across(ROAD, 9)];
    const roads = [0, 9].flatMap((y) =>
      [-1, 1].map((end) =>
        way({ highway: "residential" }, [
          [100 * end, y],
          [160 * end, y],
        ]),
      ),
    );
    /** Land that tilts across the roads, so an edge of each lies low. */
    const tilted = (p: LatLng): number =>
      river(p) + (river(p) > 0 ? 0.05 * frame.toEnu(p).y : 0);
    for (const ground of [river, uneven, tilted]) {
      const meshes = drawn([...pair, ...roads], ground);
      for (const x of [-99, -97, -92, 92, 97, 99]) {
        expect(heightsOver(meshes, x, 4.5), `at ${x}`).not.toEqual([]);
      }
    }
  });

  it("reach a bank with a road along it", () => {
    // UNDER the widest gap that is filled: just at it, rounding would decide.
    const pair = [across(ROAD, 0), across(ROAD, 11.9)];
    const quay = way({ highway: "residential" }, [
      [-100, -40],
      [-100, 0],
      [-100, 11.9],
      [-100, 40],
    ]);
    // The land goes on under the first metres of the bridge.
    const land = (p: LatLng): number =>
      Math.abs(frame.toEnu(p).x) >= 95.9 ? 10 : 0;
    const meshes = drawn([...pair, quay], land);
    expect(heightsOver(meshes, -96, 6)).not.toEqual([]);
    expect(heightsOver(meshes, -92, 6)).not.toEqual([]);
  });

  it("reach a steep bank with a road along it", () => {
    // WHY: between the two ways its lower edge lay under the surface.
    const pair = [across(ROAD, 0), across(ROAD, 11.9)];
    const quay = way({ highway: "residential" }, [
      [-100, -40],
      [-100, 0],
      [-100, 11.9],
      [-100, 40],
    ]);
    const steep = (p: LatLng): number => {
      const { x } = frame.toEnu(p);
      return x > 0 ? river(p) : Math.max(0, 10 - 0.15 * (x + 100));
    };
    const banks = (p: LatLng) => (frame.toEnu(p).x < -92 ? steep(p) : river(p));
    const meshes = drawn([...pair, quay], banks);
    for (const x of [-95.5, -94, -91, -89]) {
      expect(heightsOver(meshes, x, 6), `at ${x}`).not.toEqual([]);
    }
  });

  it("leave a street free that another build draws", () => {
    // WHY: the street under the far half of a bridge is in the next download.
    const low = (p: LatLng): number => (river(p) > 0 ? 1 : 0);
    const pair = [across(TRAM, 0), across(TRAM, 6)];
    const street = way({ highway: "residential" }, [
      [30, -80],
      [30, 80],
    ]);
    const without = triangles(drawn(pair, low));
    const meshes = drawn(pair, low, { streets: [street] });
    expect(heightsOver(meshes, 30, 3)).toEqual([]);
    expect(heightsOver(meshes, 60, 3)).not.toEqual([]);
    expect(triangles(meshes)).toBeLessThan(without);
    // A railway too, unless no tracks are drawn.
    const streets = [
      way({ railway: "rail" }, [
        [30, -80],
        [30, 80],
      ]),
    ];
    expect(heightsOver(drawn(pair, low, { streets }), 30, 3)).toEqual([]);
    const noTracks = { streets, roads: { tracks: false } };
    expect(heightsOver(drawn(pair, low, noTracks), 30, 3)).not.toEqual([]);
    // One that leads onto the bridge is no street under it.
    const on = way({ highway: "residential" }, [
      [100, 0],
      [160, 0],
    ]);
    const roads = [across(ROAD, 0), across(ROAD, 9)];
    expect(triangles(drawn(roads, river, { streets: [on] }))).toBe(
      triangles(drawn(roads, river)),
    );
  });

  it("keep their height where a way of the bridge leaves them", () => {
    // WHY: the one that leaves has nothing beside it, and its own height made
    // a dent in the deck.
    const road = way(ROAD, [
      [-100, 0],
      [0, 0],
      [100, 0],
    ]);
    const branch = way(ROAD, [
      [0, 0],
      [0, -60],
    ]);
    const island = (p: LatLng): number =>
      frame.toEnu(p).y < -50 ? 10 : uneven(p);
    const { heightFor } = withBridgeDecks({ frame, groundHeightM: island }, [
      road,
      across(ROAD, 9),
      branch,
    ]);
    expect(heightFor!(road)!(at(0, 0))).toBeCloseTo(11, 1);
    expect(heightFor!(branch)!(at(0, 0))).toBeCloseTo(11, 1);
  });

  it("change nothing of a bridge with one way, nor on flat ground", () => {
    const one = [across(ROAD, 0)];
    // TOO LOW FOR PILLARS, which a high bridge gets whatever its surface is.
    const shallow = (p: LatLng): number => (river(p) > 0 ? 3 : 0);
    expect(triangles(drawn(one, shallow))).toBe(triangles(waysOnly(one)));
    const pair = [across(ROAD, 0), across(ROAD, 9)];
    const flat = buildCity(pair, { frame }, { window, roads: true }).roads;
    expect(triangles(flat.map(({ mesh }) => mesh))).toBe(
      triangles(waysOnly(pair, "flat")),
    );
  });

  it("lie on it without the paint too", () => {
    // WHY: who turns the zebra crossings off does not ask for a bridge in strips.
    const unpainted = { roads: { markings: false } };
    const meshes = drawn([across(ROAD, 0), across(ROAD, 9)], river, unpainted);
    expect(heightsOver(meshes, 1, 4.5)).not.toEqual([]);
  });

  it("lie the same in whatever order they come", () => {
    const all = [across(ROAD, 0), across(TRAM, 9), across(ROAD, 15)];
    const at30 = (features: readonly OsmFeature[]) =>
      Math.max(...heightsOver(drawn(features, uneven), 30, 5));
    expect(at30([...all].reverse())).toBeCloseTo(at30(all), 5);
  });

  it("leave no hole where two cells each draw one of them", () => {
    const [a, b] = [across(ROAD, 0), across(ROAD, 9)];
    const keys = [`way/${a.id}`, `way/${b.id}`];
    const parts = keys.map((other) =>
      drawn([a, b], uneven, { skip: (key: string) => key === other }),
    );
    const both = drawn([a, b], uneven);
    for (const y of [3.5, 4.5, 5.5]) {
      const got = Math.max(...heightsOver(parts.flat(), 1, y));
      expect(got).toBeCloseTo(Math.max(...heightsOver(both, 1, y)), 5);
    }
  });
});

describe("a bridge mapped by its outline", () => {
  const outline = way({ man_made: "bridge" }, [
    [-100, -8],
    [100, -8],
    [100, 8],
    [-100, 8],
    [-100, -8],
  ]);

  it("is drawn to its rim at the height of its way, with an underside", () => {
    const meshes = drawn([across(ROAD, 0), outline]);
    for (const y of [-7.9, 5, 7.9]) {
      expect(heightsOver(meshes, 1, y)[0]).toBeCloseTo(9.8, 2);
      expect(heightsOver(meshes, 1, y, -1)[0]).toBeCloseTo(9.8, 2);
    }
  });

  it("is drawn where its ways are in another build, without paint too", () => {
    // WHY: with the zebra crossings off such an outline left a hole.
    const settled = withBridgeDecks({ frame, groundHeightM: river }, [
      across(ROAD, 0),
      outline,
    ]);
    for (const markings of [true, false]) {
      const { roads } = buildCity([outline], settled, {
        window,
        roads: { markings, tracks: false },
      });
      const [height] = heightsOver(
        roads.map(({ mesh }) => mesh),
        1,
        5,
      );
      expect(height, `markings ${markings}`).toBeCloseTo(9.8, 2);
    }
  });

  it("leaves a track under it free where its ways are in another build", () => {
    // WHY: without a bridge way of its own a build did not look for tracks, so
    // the surface hid one, depending on which download came first.
    const low = (p: LatLng): number => (river(p) > 0 ? 1 : 0);
    const settled = withBridgeDecks({ frame, groundHeightM: low }, [
      across(ROAD, 0),
      outline,
    ]);
    const rail = way({ railway: "rail" }, [
      [30, -80],
      [30, 80],
    ]);
    const topAt = (
      x: number,
      features: readonly OsmFeature[],
      streets: readonly OsmFeature[],
    ) => {
      const options = { window, roads: true, streets };
      const { roads } = buildCity(features, settled, options);
      const meshes = roads.map(({ mesh }) => mesh);
      return Math.max(0, ...heightsOver(meshes, x, 5));
    };
    expect(topAt(60, [outline, rail], [])).toBeCloseTo(0.8, 2);
    expect(topAt(30, [outline, rail], [])).toBeLessThan(0.2);
    expect(topAt(30, [outline], [rail])).toBe(0);
  });

  it("takes the height of its road, not of a monorail beside it", () => {
    // WHY: the beam hangs at a height of its own. The surface would rise to it
    // over the edge of the road.
    const road = across(ROAD, 0);
    const beam = across({ railway: "monorail", bridge: "yes" }, 7);
    const meshes = drawn([road, beam, outline], uneven);
    for (const y of [2.9, 4.5, 6]) {
      const heights = heightsOver(meshes, 1, y);
      expect(Math.max(...heights), `at ${y}`).toBeLessThan(10.1);
    }
    // Alone in it, the beam is all the outline has.
    const [alone] = heightsOver(drawn([beam, outline], uneven), 1, 0);
    expect(alone).toBeCloseTo(11.8, 2);
  });

  it("takes the height of its own ways, not of a bridge that crosses it", () => {
    // WHY: the one below is nearer to most of the outline's corners.
    const low = way({ ...ROAD, layer: "-0" }, [
      [20, -80],
      [20, 80],
    ]);
    const over = across({ ...ROAD, layer: "2" }, 0);
    const [height] = heightsOver(drawn([over, low, outline]), 24, 7);
    expect(height).toBeCloseTo(9.8, 2);
  });

  it("keeps apart from a twin with an outline of its own", () => {
    // WHY: motorway bridges stand in pairs a few metres apart, and one looks
    // through between them.
    const pair = [across(ROAD, 0), across(ROAD, 9)];
    const rim = (from: number, to: number) =>
      way({ man_made: "bridge" }, [
        [-100, from],
        [100, from],
        [100, to],
        [-100, to],
        [-100, from],
      ]);
    const twins = [...pair, rim(-3.5, 3.2), rim(5.8, 12.5)];
    expect(heightsOver(drawn(twins, uneven), 1, 4.5)).toEqual([]);
    const height = (all: readonly OsmFeature[]) =>
      withBridgeDecks({ frame, groundHeightM: uneven }, all).heightFor!(
        pair[0]!,
      )!(at(0, 0));
    expect(height(twins)).toBeCloseTo(10, 2);
    // Outlines that touch are parts of one bridge.
    const parts = [...pair, rim(-3.5, 4.5), rim(4.5, 12.5)];
    expect(height(parts)).toBeCloseTo(11, 2);
    expect(heightsOver(drawn(parts, uneven), 1, 4.4)).not.toEqual([]);
  });

  it("lies on the layer it names", () => {
    // WHY: more pieces of the viaduct lie in the outline of a short footbridge
    // over it than pieces of the footbridge.
    const over = way({ highway: "footway", bridge: "yes", layer: "2" }, [
      [0, -12],
      [0, 12],
    ]);
    const lanes = [-8, -4, 4, 8].map((y) => across(ROAD, y));
    const rim = (tags: Record<string, string>) =>
      way({ man_made: "bridge", ...tags }, [
        [-2, -12],
        [2, -12],
        [2, 12],
        [-2, 12],
        [-2, -12],
      ]);
    const high = (p: LatLng): number =>
      Math.abs(frame.toEnu(p).y) > 11.9 ? 16 : river(p);
    const top = (outline: OsmFeature) =>
      Math.max(...heightsOver(drawn([...lanes, over, outline], high), 1.5, 9));
    expect(top(rim({ layer: "2" }))).toBeCloseTo(15.8, 2);
    // A layer that none of its ways has says nothing.
    expect(top(rim({ layer: "5" }))).toBeCloseTo(top(rim({})), 5);
  });

  it("is found by a way that only crosses it, however short it is", () => {
    const short = way({ man_made: "bridge" }, [
      [-4, -8],
      [4, -8],
      [4, 8],
      [-4, 8],
      [-4, -8],
    ]);
    // Two pieces, and the middle of each lies outside.
    const small = way(ROAD, [
      [-10, 0],
      [10, 0],
    ]);
    expect(heightsOver(drawn([small, short]), 1, 7)).not.toEqual([]);
  });

  it("is not drawn without a way in it, nor when it is a building", () => {
    const beside = across(ROAD, 30);
    expect(heightsOver(drawn([beside, outline]), 1, 7)).toEqual([]);
    const part = { ...outline, tags: { ...outline.tags, building: "yes" } };
    const all = [across(ROAD, 0), part];
    expect(triangles(drawn(all))).toBe(triangles(waysOnly(all)));
  });
});
