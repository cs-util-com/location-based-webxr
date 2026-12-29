import { describe, expect, it } from "vitest";

import type { LatLng, OsmWay } from "../model/osm-feature.js";
import { buildBarriers } from "./barrier-volumes.js";
import { buildBuildings, inventedRoofPlans } from "./buildings.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";
import type { MeshData } from "./mesh-data.js";
import { wallArea } from "./sloped-walls.js";

/**
 * WHY THESE TESTS MATTER. A wall was drawn level: from end to end of each
 * segment, and as a building from the lowest to the highest ground under all of
 * it. A city wall up a hill became a flat cliff 86 m tall, seen from the whole
 * town. Its top follows the ground, and nothing else may change: a house stays
 * level, a walled yard stays open, a flat town keeps its triangles.
 */

const frame = enuFrameAt({ lat: 47, lng: 8 });
const way = (
  tags: Record<string, string>,
  points: readonly (readonly [number, number])[],
): OsmWay => ({
  type: "way",
  id: 1,
  tags,
  geometry: points.map(([x, y]) => frame.toLatLng({ x, y })),
});
const CITY_WALL = { barrier: "city_wall", height: "10" };
/** 2 m wide and 200 m long. */
const STRIP = [
  [0, 0],
  [200, 0],
  [200, 2],
  [0, 2],
  [0, 0],
] as const;

type Ground = (p: EnuPoint) => number;
const HILL: Ground = ({ x }) => x / 2;
/** Flat, then a slope from x = 100 on. */
const BEND: Ground = ({ x }) => Math.max(0, x - 100) / 2;
const onGround = (ground: Ground) => ({
  frame,
  groundHeightM: (p: LatLng) => ground(frame.toEnu(p)),
});

/** The largest and smallest height of the corners over the ground there. */
function overGround(mesh: MeshData, ground: Ground): [number, number] {
  const over: number[] = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const [x, y, z] = mesh.positions.subarray(i, i + 3) as unknown as number[];
    over.push(y! - ground({ x: x!, y: -z! }));
  }
  return [Math.min(...over), Math.max(...over)];
}
/** The height over the ground at points spread over every triangle on top. */
function overWholeTop(mesh: MeshData, ground: Ground): number[] {
  const { positions: p, normals, indices } = mesh;
  const over: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => {
      const v = 3 * indices[i + k]!;
      return { x: p[v]!, y: -p[v + 2]!, up: p[v + 1]!, isTop: normals[v + 1]! };
    }) as [Spot, Spot, Spot];
    if (a.isTop < 0.5) continue;
    for (let u = 0; u <= 20; u += 1) {
      for (let v = 0; u + v <= 20; v += 1) {
        const mix = (key: "x" | "y" | "up") =>
          (a[key] * u + b[key] * v + c[key] * (20 - u - v)) / 20;
        over.push(mix("up") - ground({ x: mix("x"), y: mix("y") }));
      }
    }
  }
  return over;
}
type Spot = EnuPoint & { up: number; isTop: number };
/** The height of the top edge over the ground at `x`, between the corners. */
function topAt(mesh: MeshData, x: number): number {
  const { positions: p, indices } = mesh;
  let top = -Infinity;
  for (let i = 0; i < indices.length; i += 3) {
    for (const [a, b] of [
      [0, 1],
      [1, 2],
      [2, 0],
    ] as const) {
      const [v, w] = [3 * indices[i + a]!, 3 * indices[i + b]!];
      const t = (x - p[v]!) / (p[w]! - p[v]!);
      if (t >= 0 && t <= 1)
        top = Math.max(top, p[v + 1]! + t * (p[w + 1]! - p[v + 1]!));
    }
  }
  return top;
}

describe("the top of a wall", () => {
  it("follows the ground along one long segment", () => {
    const line = way(CITY_WALL, [
      [0, 0],
      [200, 0],
    ]);
    for (const ground of [HILL, BEND]) {
      const [volume] = buildBarriers([line], onGround(ground));
      for (const x of [1, 50, 99, 130, 199]) {
        const over = topAt(volume!.mesh, x) - ground({ x, y: 0 });
        // Within what a bend between two looks at the ground can hide.
        expect(Math.abs(over - 10)).toBeLessThan(0.8);
      }
      const [low, high] = overGround(volume!.mesh, ground);
      // THE FAULT: 60 m over the ground at its low end, 40 m in it at the other.
      expect(high).toBeLessThan(10.7);
      expect(low).toBeGreaterThan(-0.7);
    }
  });

  it("follows the ground where the map gives the wall by its outline", () => {
    const wall = way({ ...CITY_WALL, building: "yes" }, STRIP);
    const [volume] = buildBarriers([wall], onGround(HILL));
    const [low, high] = overGround(volume!.mesh, HILL);
    expect(high).toBeLessThan(10.1);
    expect(low).toBeGreaterThan(-0.5);
    // CLOSED ABOVE, not two thin walls along the outline: the top covers it.
    let area = 0;
    const { positions: p, normals, indices } = volume!.mesh;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[i + k]!) as [
        number,
        number,
        number,
      ];
      if (normals[a + 1]! < 0.5) continue;
      const cross =
        (p[b + 2]! - p[a + 2]!) * (p[c]! - p[a]!) -
        (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!);
      expect(cross).toBeGreaterThan(0); // seen from above
      area += cross / 2;
    }
    expect(area).toBeCloseTo(400, 0);
    // ONCE: not as a level building too.
    expect(buildBuildings([wall], onGround(HILL))).toEqual([]);
  });

  /** 2 m wide: 100 m along x, then 100 m along y. */
  const BENT_STRIP = [
    [0, 0],
    [100, 0],
    [100, 100],
    [98, 100],
    [98, 2],
    [0, 2],
    [0, 0],
  ] as const;
  it.each([
    ["a straight strip", STRIP, BEND],
    [
      "a strip round a corner",
      BENT_STRIP,
      ({ x, y }: EnuPoint) => Math.max(0, x + y - 60) / 2,
    ],
  ] as const)("follows the ground over all of %s", (_, points, ground) => {
    // WHY: its corners did, but a triangle from one end to the other crossed
    // the bend of the ground: the top stood 35 m over it in place of 10.
    const wall = way(CITY_WALL, points);
    const [volume] = buildBarriers([wall], onGround(ground));
    const over = overWholeTop(volume!.mesh, ground);
    expect(Math.max(...over)).toBeLessThan(10.8);
    expect(Math.min(...over)).toBeGreaterThan(9.2);
  });

  it("needs no more triangles on level or evenly rising ground", () => {
    // WHY: a town has thousands of fences.
    const line = way({ barrier: "fence" }, [
      [0, 0],
      [200, 0],
    ]);
    const count = (ground: Ground) =>
      buildBarriers([line], onGround(ground))[0]!.mesh.triangleCount;
    expect(count(() => 5)).toBe(10);
    expect(count(HILL)).toBe(10);
    expect(count(BEND)).toBeGreaterThan(10);
  });

  it("has no faces inside where it bends", () => {
    // WHY: the ends of its pieces, back to back, showed as dark lines across
    // the wall. A wall along x may have faces that look along x only at its ends.
    const line = way(CITY_WALL, [
      [0, 0],
      [200, 0],
    ]);
    const [volume] = buildBarriers([line], onGround(BEND));
    const { positions: p, normals } = volume!.mesh;
    const ends = new Set<number>();
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(normals[i]!) > 0.5) ends.add(Math.round(p[i]!));
    }
    expect([...ends].sort((a, b) => a - b)).toEqual([0, 200]);
  });

  it("is where the ground is known when an end of it is not", () => {
    // WHY: an unknown height read as 0 would draw a wall down from the hill.
    const line = way(CITY_WALL, [
      [0, 0],
      [200, 0],
    ]);
    const half: Ground = ({ x }) => (x < 100 ? 300 : NaN);
    const [volume] = buildBarriers([line], onGround(half));
    expect(overGround(volume!.mesh, () => 300)).toEqual([0, 10]);
  });
});

describe("a wall mapped by its outline", () => {
  const square = (side: number) =>
    [
      [0, 0],
      [side, 0],
      [side, side],
      [0, side],
      [0, 0],
    ] as const;
  it.each([
    ["a city wall", CITY_WALL, STRIP, true],
    [
      "a wall that is a building",
      { barrier: "wall", building: "yes" },
      STRIP,
      true,
    ],
    // `building=no` says that it is none, so this is the line round a yard.
    [
      "a closed wall that is no building",
      { barrier: "wall", building: "no" },
      STRIP,
      false,
    ],
    ["a hedge as an area", { barrier: "hedge", area: "yes" }, STRIP, true],
    // The line round a narrow yard: filled, one could not walk in it.
    ["a closed wall", { barrier: "wall" }, STRIP, false],
    [
      "a tower of the wall",
      { ...CITY_WALL, building: "yes" },
      square(8),
      false,
    ],
    ["a walled town", CITY_WALL, square(400), false],
    ["a fenced building", { barrier: "fence", building: "yes" }, STRIP, false],
    [
      "a wall with a roof",
      { ...CITY_WALL, "roof:shape": "gabled" },
      STRIP,
      false,
    ],
    ["a buried wall", { ...CITY_WALL, layer: "-1" }, STRIP, false],
  ] as const)("%s: %#", (_, tags, points, isWall) => {
    // WHY: each of the others is a thing a filled wall would spoil.
    expect(wallArea(way(tags, points), frame) !== undefined).toBe(isWall);
  });

  it("stays open where a gate is mapped in it", () => {
    // WHY: the index of obstacles opens there, and a filled wall would not.
    const gate = {
      type: "node" as const,
      id: 2,
      tags: { barrier: "gate" },
      position: frame.toLatLng({ x: 100, y: 0 }),
    };
    const wall = way(CITY_WALL, [[0, 0], [100, 0], ...STRIP.slice(1)]);
    const triangles = (features: Parameters<typeof buildBarriers>[0]) =>
      buildBarriers(features, { frame })[0]!.mesh.triangleCount;
    expect(triangles([wall])).toBe(2 * 5 + 3);
    expect(triangles([wall, gate])).toBeGreaterThan(20);
    // Not a building either: one of those was never drawn with an opening.
    const noBuilding = { ...wall, tags: { ...CITY_WALL, building: "no" } };
    expect(triangles([noBuilding, gate])).toBe(triangles([wall, gate]));
  });

  it.each([
    ["where the outline starts", 0, 0, STRIP],
    // One corner within the opening: it takes two points and adds two.
    [
      "beside another corner",
      100,
      0,
      [[0, 0], [99, 0], [100, 0], ...STRIP.slice(1)],
    ],
  ] as const)("stays open at a gate %s", (_, x, y, points) => {
    // WHY: the outline has as many points as before then, and the wall was
    // filled across a gate that the index of obstacles leaves open.
    const gate = {
      type: "node" as const,
      id: 2,
      tags: { barrier: "gate" },
      position: frame.toLatLng({ x, y }),
    };
    const wall = way(CITY_WALL, points);
    const triangles = (features: Parameters<typeof buildBarriers>[0]) =>
      buildBarriers(features, { frame })[0]!.mesh.triangleCount;
    expect(triangles([wall, gate])).toBeGreaterThan(triangles([wall]) + 10);
  });

  it("keeps its foot on the bridge that carries it", () => {
    // WHY: sunk into the ground as on a hillside, it hung out under the deck.
    const wall = way({ ...CITY_WALL, bridge: "yes" }, STRIP);
    const onDeck = {
      frame,
      heightFor: () => (p: LatLng) => HILL(frame.toEnu(p)),
    };
    const lowest = (options: Parameters<typeof buildBarriers>[1]) =>
      overGround(buildBarriers([wall], options)[0]!.mesh, HILL)[0];
    expect(lowest(onDeck)).toBeCloseTo(0, 3);
    expect(lowest(onGround(HILL))).toBeCloseTo(-0.3, 3);
  });

  it("tells where it stands when the map has it as a building", () => {
    // WHY: the buildings leave it out, and with it went the marker of the place.
    const [asBuilding, asPart, plain] = [
      { ...CITY_WALL, building: "yes" },
      { ...CITY_WALL, "building:part": "yes" },
      CITY_WALL,
    ].map((tags) => buildBarriers([way(tags, STRIP)], onGround(HILL))[0]!);
    for (const wall of [asBuilding, asPart]) {
      expect(wall!.place?.footprint).toHaveLength(4);
      expect(wall!.place?.topM).toBeCloseTo(110, 1);
    }
    expect(plain!.place).toBeUndefined();
  });

  it("is no house whose roof is invented", () => {
    // WHY: the drawn town plans its roofs without the wall. The index of
    // obstacles asks for the same plan, and with one house more in it the
    // houses round the wall could get other heights than are drawn.
    const wall = way({ ...CITY_WALL, building: "yes" }, STRIP);
    const house = {
      ...way({ building: "yes" }, [
        [0, 20],
        [12, 20],
        [12, 30],
        [0, 30],
        [0, 20],
      ]),
      id: 2,
    };
    const planned = inventedRoofPlans([wall, house], frame);
    expect([...planned.keys()]).toEqual(["way/2"]);
  });

  it("replaces the building it is a part of, as any part does", () => {
    // WHY: left out before the parts were counted, the wall covered nothing,
    // and the whole outline stood in its place as a block of 20 m.
    const outline = way({ building: "yes", height: "20" }, STRIP);
    const wall = {
      ...way(
        { barrier: "city_wall", "building:part": "yes", height: "6" },
        STRIP,
      ),
      id: 2,
    };
    const built = (parts: readonly OsmWay[]) =>
      buildBuildings([outline, ...parts], onGround(HILL)).map(
        ({ feature }) => feature,
      );
    expect(built([])).toEqual(["way/1"]);
    expect(built([wall])).toEqual([]);
    expect([...inventedRoofPlans([outline, wall], frame).keys()]).toEqual([]);
    const [drawn] = buildBarriers([wall], onGround(HILL));
    expect(overGround(drawn!.mesh, HILL)[1]).toBeCloseTo(6, 3);
  });

  it("holds up the part of the building that stands on it", () => {
    // WHY: a part over nothing is drawn down to the street, so without the wall
    // under it a walkway on top became a second wall.
    const flat: Ground = () => 0;
    const outline = way({ building: "yes", height: "23" }, STRIP);
    const tagged = (id: number, tags: Record<string, string>) => ({
      ...way({ "building:part": "yes", ...tags }, STRIP),
      id,
    });
    const wall = tagged(2, { barrier: "city_wall", height: "20" });
    const walkway = tagged(3, { min_height: "20", height: "23" });
    const [only, ...more] = buildBuildings(
      [outline, wall, walkway],
      onGround(flat),
    );
    expect(more).toEqual([]);
    expect(only!.feature).toBe("way/3");
    expect(overGround(only!.mesh, flat)[0]).toBeCloseTo(20, 3);
  });
});
