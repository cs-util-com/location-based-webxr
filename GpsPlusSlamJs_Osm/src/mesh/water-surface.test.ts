import { describe, expect, it } from "vitest";

import type { HeightfieldData } from "../elevation/heightfield.js";
import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";
import {
  buildWaterSurface,
  WATER_WAVES,
  type WaterSurfaceMesh,
} from "./water-surface.js";

const frame = enuFrameAt({ lat: 50, lng: 7 });
const BOX = { minX: -120, minY: -120, maxX: 120, maxY: 120 };
let id = 0;

const ringOf = (points: readonly (readonly [number, number])[]): LatLng[] =>
  points.map(([x, y]) => frame.toLatLng({ x, y }));

function way(
  points: readonly (readonly [number, number])[],
  tags: OsmTags,
  closed = true,
): OsmFeature {
  const line = ringOf(points);
  return {
    type: "way",
    id: ++id,
    tags,
    geometry: closed ? [...line, line[0]!] : line,
  };
}

const square = (
  from: number,
  to: number,
  tags: OsmTags = { natural: "water" },
): OsmFeature =>
  way(
    [
      [from, from],
      [to, from],
      [to, to],
      [from, to],
    ],
    tags,
  );

const outline = (from: number, to: number): LatLng[] => {
  const feature = square(from, to);
  return feature.type === "way" ? [...feature.geometry] : [];
};

/** A 12 m grid over the box whose posts have the height `at` says. */
function gridOf(at: (p: EnuPoint) => number, datum = 0): HeightfieldData {
  const side = 21;
  const heights = new Float32Array(side * side);
  for (let row = 0; row < side; row += 1) {
    for (let col = 0; col < side; col += 1) {
      heights[row * side + col] = at({ x: col * 12 - 120, y: row * 12 - 120 });
    }
  }
  return {
    heights,
    side,
    extentM: 120,
    centreEnu: { x: 0, y: 0 },
    datum,
    hasData: true,
    missing: 0,
    total: side * side,
    reliefM: 0,
    nearReliefM: 0,
  };
}

const build = (
  features: readonly OsmFeature[],
  grid: HeightfieldData | undefined = gridOf(() => 0),
): WaterSurfaceMesh => buildWaterSurface(features, { frame, grid, box: BOX });

/** The triangles as ENU corners with their heights. */
function triangles(mesh: WaterSurfaceMesh) {
  const corner = (i: number) => {
    const at = mesh.indices[i]! * 3;
    const [x, up, z] = mesh.positions.subarray(at, at + 3);
    return { x: x!, y: -z!, up: up! };
  };
  return Array.from({ length: mesh.indices.length / 3 }, (_, i) => [
    corner(i * 3),
    corner(i * 3 + 1),
    corner(i * 3 + 2),
  ]);
}

const areaOf = ([a, b, c]: ReturnType<typeof triangles>[number]): number =>
  ((b!.x - a!.x) * (c!.y - a!.y) - (b!.y - a!.y) * (c!.x - a!.x)) / 2;

const totalArea = (mesh: WaterSurfaceMesh): number =>
  triangles(mesh).reduce((sum, t) => sum + areaOf(t), 0);

const covers = (mesh: WaterSurfaceMesh, x: number, y: number): number =>
  triangles(mesh).filter(([a, b, c]) => {
    const side = (p: EnuPoint, q: EnuPoint) =>
      (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x);
    return side(a!, b!) > 0 && side(b!, c!) > 0 && side(c!, a!) > 0;
  }).length;

describe("buildWaterSurface", () => {
  // Why this test matters: the exact edge is the whole point; an area a few
  // percent off is the blurred paint's edge again.
  it("covers a mapped pond exactly, facing up", () => {
    const mesh = build([square(-31, 47)]);
    expect(totalArea(mesh)).toBeCloseTo(78 * 78, 0);
    expect(triangles(mesh).every((t) => areaOf(t) > 0)).toBe(true);
  });

  // Why this test matters: an island that is water shows houses in the lake.
  it("leaves an island out", () => {
    const lake = {
      type: "relation",
      id: ++id,
      tags: { natural: "water", type: "multipolygon" },
      members: [
        {
          type: "way",
          ref: 1,
          role: "outer",
          geometry: outline(-60, 60),
        },
        {
          type: "way",
          ref: 2,
          role: "inner",
          geometry: outline(-17, 13),
        },
      ],
    } as unknown as OsmFeature;
    const mesh = build([lake]);
    expect(totalArea(mesh)).toBeCloseTo(120 * 120 - 30 * 30, 0);
    expect(covers(mesh, 0.3, 1)).toBe(0);
  });

  // Why this test matters: two surfaces at one height flicker, and
  // transparent ones draw the overlap twice as dark.
  it("draws overlapping areas once", () => {
    const mesh = build([square(-50, 20), square(-10, 55)]);
    expect(totalArea(mesh)).toBeCloseTo(70 * 70 + 65 * 65 - 30 * 30, 0);
    expect(covers(mesh, 5.1, 7)).toBe(1);
  });

  // Why this test matters: the paint draws a pier over the water, and the
  // surface above the paint would drown it.
  it("leaves out what lies over the water", () => {
    const pier = way(
      [
        [-5, -40],
        [5, -40],
        [5, 80],
        [-5, 80],
      ],
      { man_made: "pier", area: "yes" },
    );
    const mesh = build([square(-50, 50), pier]);
    expect(totalArea(mesh)).toBeCloseTo(100 * 100 - 10 * 90, 0);
    expect(covers(mesh, 0.2, 0.1)).toBe(0);
  });

  // Why this test matters: a running track is mapped as a loop, and the paint
  // draws it as a band. A pond inside it lost all of its water.
  it("keeps a pond inside the loop of a running track", () => {
    const track = square(-70, 70, { leisure: "track", sport: "running" });
    expect(totalArea(build([square(-50, 50), track]))).toBeCloseTo(100 ** 2, 0);
    // The band itself, 6 m wide, lies over the water it crosses.
    const across = build([square(-90, 90), track]);
    expect(covers(across, 0.3, 1)).toBe(1);
    expect(covers(across, 70.4, 1)).toBe(0);
    expect(totalArea(across)).toBeCloseTo(180 ** 2 - 4 * 140 * 6, -2);
  });

  // Why this test matters: a covered river must not show on the street.
  it("draws no water below ground and no centre line", () => {
    const mesh = build([
      square(-20, 20, { natural: "water", tunnel: "culvert" }),
      way(
        [
          [-50, 0],
          [50, 3],
        ],
        { waterway: "river" },
        false,
      ),
    ]);
    expect(mesh.indices).toHaveLength(0);
    expect(mesh.blocks).toHaveLength(0);
  });

  // Why this test matters: the sea has no area in the map, only a coast with
  // the sea on its right; it must end exactly there.
  it("fills the sea to the right of the coast", () => {
    // Runs south at x = 7, so the sea lies in the west.
    const coast = way(
      [
        [7, 300],
        [7, -300],
      ],
      { natural: "coastline" },
      false,
    );
    const mesh = build([coast]);
    expect(totalArea(mesh)).toBeCloseTo(127 * 240, 0);
    expect(covers(mesh, 6, 1.2)).toBe(1);
    expect(covers(mesh, 8, 1.2)).toBe(0);
  });

  // Why this test matters: which side is sea is asked again on the west side of
  // each square a coast enters there. A coast that runs north to south never
  // does; taken the wrong way round, land and sea swap in steps of 12 m.
  it("fills the right side of a coast that runs east or west", () => {
    const coast = (points: readonly (readonly [number, number])[]) =>
      build([way(points, { natural: "coastline" }, false)]);
    const [west, east] = [
      [-300, -23],
      [300, 37],
    ] as const;
    // At the middle it lies at y = 7: 127 m of the box to the south.
    const toTheEast = coast([west, east]);
    expect(totalArea(toTheEast)).toBeCloseTo(127 * 240, 0);
    expect(covers(toTheEast, 1, 5)).toBe(1);
    expect(covers(toTheEast, 1, 9)).toBe(0);
    const toTheWest = coast([east, west]);
    expect(totalArea(toTheWest)).toBeCloseTo(113 * 240, 0);
    expect(covers(toTheWest, 1, 5)).toBe(0);
    expect(covers(toTheWest, 1, 9)).toBe(1);
  });

  // Why this test matters: ground and water split each square along the same
  // diagonal. On another one the ground comes through the water.
  it("lies on the ground's own triangles", () => {
    // WITH A PRODUCT OF BOTH: a sum of one function of x and one of y is the
    // same surface on either diagonal.
    const height = ({ x, y }: EnuPoint) =>
      Math.sin(x / 20) * 3 + Math.cos(y / 14) * 2 + (x * y) / 500;
    const grid = gridOf(height, 1.5);
    const mesh = build([square(-31, 47)], grid);
    for (const corners of triangles(mesh)) {
      // The middle of a triangle lies inside one ground triangle.
      const x = (corners[0]!.x + corners[1]!.x + corners[2]!.x) / 3;
      const y = (corners[0]!.y + corners[1]!.y + corners[2]!.y) / 3;
      const up = (corners[0]!.up + corners[1]!.up + corners[2]!.up) / 3;
      const [col, row] = [Math.floor(x / 12), Math.floor(y / 12)];
      const post = (c: number, r: number) =>
        Math.fround(height({ x: c * 12, y: r * 12 }));
      const [u, v] = [x / 12 - col, y / 12 - row];
      const [sw, se] = [post(col, row), post(col + 1, row)];
      const [nw, ne] = [post(col, row + 1), post(col + 1, row + 1)];
      const ground =
        u > v
          ? sw + u * (se - sw) + v * (ne - se)
          : sw + v * (nw - sw) + u * (ne - nw);
      expect(up).toBeCloseTo(ground - 1.5, 3);
    }
  });

  // Why this test matters: a lake of a square kilometre has 14,000 triangles
  // of ground, and nothing of their shape is seen in level water.
  it("merges level water into fewer triangles than the ground has", () => {
    const squares = 16 * 16;
    expect(build([square(-96, 96)]).indices.length / 3).toBeLessThan(squares);
  });

  // Why this test matters: where a corner lies on the middle of another
  // triangle's edge, single pixels stay open and the bright paint below shows
  // through as a dotted line across the water.
  it("lets level faces meet corner to corner", () => {
    const mesh = build([square(-96, 96)]);
    const corners = triangles(mesh).flat();
    for (const [a, b, c] of triangles(mesh)) {
      for (const [p, q] of [
        [a!, b!],
        [b!, c!],
        [c!, a!],
      ] as const) {
        const length = Math.hypot(q.x - p.x, q.y - p.y);
        const between = corners.filter((at) => {
          const along =
            ((at.x - p.x) * (q.x - p.x) + (at.y - p.y) * (q.y - p.y)) /
            length ** 2;
          const off =
            ((at.x - p.x) * (q.y - p.y) - (at.y - p.y) * (q.x - p.x)) / length;
          return along > 0.01 && along < 0.99 && Math.abs(off) < 0.01;
        });
        expect(between).toEqual([]);
      }
    }
  });

  // Why this test matters: a pond with the waves of a lake looks like a sea
  // storm in a bathtub.
  it("gives small water small waves", () => {
    const wavesOf = (features: OsmFeature[]) => new Set(build(features).waves);
    const f32 = Math.fround;
    expect(wavesOf([square(-5, 5)])).toEqual(new Set([f32(WATER_WAVES.pond)]));
    expect(wavesOf([square(-50, 50)])).toEqual(
      new Set([f32(WATER_WAVES.river)]),
    );
    // As wide as an arm of the sea: twice its area by its shore is 200 m.
    expect(wavesOf([square(-200, 200)])).toEqual(
      new Set([f32(WATER_WAVES.sea)]),
    );
    expect(wavesOf([square(-150, 150)])).toEqual(
      new Set([f32(WATER_WAVES.river)]),
    );
  });

  // Why this test matters: the page looks at the blocks alone to decide
  // whether water has to move; a missing one stands still in plain view.
  it("names the blocks that hold water", () => {
    const mesh = build(
      [square(-31, 47)],
      gridOf(() => 5),
    );
    expect(mesh.blocks.length % 4).toBe(0);
    for (const corner of triangles(mesh).flat()) {
      const inside = Array.from({ length: mesh.blocks.length / 4 }, (_, i) =>
        mesh.blocks.subarray(i * 4, i * 4 + 4),
      ).some(
        ([x, up, z, radius]) =>
          Math.hypot(corner.x - x!, corner.up - up!, -corner.y - z!) <=
          radius! + 1e-3,
      );
      expect(inside).toBe(true);
    }
  });

  // Why this test matters: before the heights come the ground is flat at 0,
  // and so is the water on it.
  it("works without heights", () => {
    const mesh = buildWaterSurface([square(-31, 47)], {
      frame,
      grid: undefined,
      box: BOX,
    });
    expect(totalArea(mesh)).toBeCloseTo(78 * 78, 0);
    expect(
      new Set(
        triangles(mesh)
          .flat()
          .map((c) => c.up),
      ),
    ).toEqual(new Set([0]));
  });

  // Why this test matters: a fountain's water stands in its basin, over the
  // ground, and level even where the square slopes.
  it("stands a fountain's water in its basin", () => {
    const basin = square(-6, 6, { amenity: "fountain" });
    const mesh = build(
      [basin],
      gridOf(({ x }) => x / 10),
    );
    const heights = triangles(mesh)
      .flat()
      .map((c) => c.up);
    expect(totalArea(mesh)).toBeCloseTo(144, 0);
    expect(Math.max(...heights)).toBeCloseTo(Math.min(...heights), 5);
    expect(heights[0]).toBeGreaterThan(0.6 + 0.6 - 0.15);
  });
});
