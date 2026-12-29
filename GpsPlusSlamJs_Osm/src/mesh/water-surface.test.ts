import { describe, expect, it } from "vitest";

import type { HeightfieldData } from "../elevation/heightfield.js";
import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";
import { buildWaterSurface, type WaterSurfaceMesh } from "./water-surface.js";
import { SHORE_REACH_M } from "./water-banks.js";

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
  // Why this test matters: 0 is exactly a line of the ground's grid. A post on a
  // bank is in or out, and counted as both it turns land into water beside it.
  it.each([
    [0, 0, 47, 47],
    [-47, -47, 0, 0],
    [0, -47, 47, 0],
    [-47, 0, 0, 47],
  ])("covers a lake on the grid's lines: %i, %i to %i, %i", (w, s, e, n) => {
    const lake = [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
    ] as const;
    const mesh = build([way(lake, { natural: "water" })]);
    expect(totalArea(mesh)).toBeCloseTo(47 ** 2, 0);
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const [x, y] = [mesh.positions[i]!, -mesh.positions[i + 2]!];
      expect(Math.min(x - w, e - x, y - s, n - y)).toBeGreaterThan(-0.01);
    }
  });

  // Why this test matters: the same for banks that run through a post at an angle.
  it("covers a lake with its corners on the grid's lines", () => {
    const points = [
      [0, -40],
      [40, 0],
      [0, 40],
      [-40, 0],
    ] as const;
    const mesh = build([way(points, { natural: "water" })]);
    expect(totalArea(mesh)).toBeCloseTo(80 ** 2 / 2, 0);
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const [x, y] = [mesh.positions[i]!, mesh.positions[i + 2]!];
      expect(Math.abs(x) + Math.abs(y)).toBeLessThan(40.01);
    }
  });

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
    const squares = 20 * 20;
    expect(build([square(-900, 900)]).indices.length / 3).toBeLessThan(squares);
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

  const river = (widthM: number, tags: OsmTags = { water: "river" }) => {
    const [ax, ay, bx, by] = [-100, -57, 100, 38];
    const length = Math.hypot(bx - ax, by - ay);
    const [nx, ny] = [(ay - by) / length, (bx - ax) / length];
    const area = way(
      [
        [ax, ay],
        [bx, by],
        [bx + nx * widthM, by + ny * widthM],
        [ax + nx * widthM, ay + ny * widthM],
      ],
      { natural: "water", ...tags },
    );
    /** Metres from one bank, and from the end it starts at. */
    const seen = ({ x, y }: EnuPoint) => ({
      across: (x - ax) * nx + (y - ay) * ny,
      along: (x - ax) * ny - (y - ay) * nx,
    });
    return { area, seen, length };
  };

  // Why this test matters: foam lies where the bank is. Too small a distance in
  // the middle of a river draws foam across it, too large a one none at all.
  it("says how far the bank is, at the corners and between them", () => {
    for (const widthM of [3, 7, 60]) {
      const { area, seen, length } = river(widthM);
      const mesh = build([area]);
      let deepest = 0;
      triangles(mesh).forEach((corners, t) => {
        const shore = [0, 1, 2].map(
          (k) => mesh.shoreM[mesh.indices[t * 3 + k]!]!,
        );
        corners.forEach((p, k) => {
          const q = corners[(k + 1) % 3]!;
          const real = (at: EnuPoint) => {
            const { across } = seen(at);
            return Math.min(across, widthM - across);
          };
          const { along } = seen(p);
          if (along < 30 || along > length - 30) return;
          deepest = Math.max(deepest, shore[k]!);
          expect(shore[k]).toBeCloseTo(Math.min(real(p), SHORE_REACH_M), 2);
          // Foam is at most 2 m wide: only there a middle has to be right.
          const middle = real({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
          const said = (shore[k]! + shore[(k + 1) % 3]!) / 2;
          const least = middle > 2 ? Math.min(1, widthM / 8) : -1;
          expect(said).toBeGreaterThan(least);
        });
      });
      expect(deepest).toBeGreaterThan(Math.min(SHORE_REACH_M, widthM / 2) - 2);
    }
  });

  // Why this test matters: a basin or a dock drawn square to the map has two
  // banks along lines of equal y, and water is worked out between such lines.
  // 0 is exactly a line of the ground's grid as well.
  it.each([
    [-31, 47],
    [0, 47],
    [-47, 0],
  ])("knows all four banks of a lake from %f to %f", (from, to) => {
    const mesh = build([square(from, to)]);
    const atBank = { west: 0, east: 0, south: 0, north: 0 };
    mesh.shoreM.forEach((said, i) => {
      const [x, y] = [mesh.positions[i * 3]!, -mesh.positions[i * 3 + 2]!];
      const to4 = {
        west: x - from,
        east: to - x,
        south: y - from,
        north: to - y,
      };
      const real = Math.min(...Object.values(to4), SHORE_REACH_M);
      expect(said).toBeCloseTo(real, 2);
      for (const side of ["west", "east", "south", "north"] as const) {
        if (to4[side] < 0.01) atBank[side] += 1;
      }
    });
    for (const count of Object.values(atBank)) expect(count).toBeGreaterThan(4);
  });

  // Why this test matters: where two lakes share such a line, or a pier lies on
  // it, the shared part is no bank and the rest still is.
  it("asks a bank from west to east piece by piece", () => {
    const box = (west: number, south: number, east: number, north: number) =>
      way(
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
        ],
        { natural: "water" },
      );
    // The northern one lies on the western half of the southern one's side.
    const mesh = build([box(-60, -50, 60, 5), box(-60, 5, 0, 50)]);
    const shoreAt = (x: number, y: number): number => {
      let [nearest, said] = [Infinity, NaN];
      mesh.shoreM.forEach((shore, i) => {
        const away = Math.hypot(
          mesh.positions[i * 3]! - x,
          -mesh.positions[i * 3 + 2]! - y,
        );
        if (away < nearest) [nearest, said] = [away, shore];
      });
      return said;
    };
    expect(shoreAt(-30, 5)).toBe(SHORE_REACH_M);
    expect(shoreAt(36, 5)).toBeCloseTo(0, 2);
  });

  // Why this test matters: a coast says by its direction where the sea is; a
  // coast that runs due west has it in the north.
  it.each([
    [-300, 300, -1],
    [300, -300, 1],
  ])("knows the bank of a coast from x = %i to %i", (from, to, seaSide) => {
    const coast = way(
      [
        [from, 7],
        [to, 7],
      ],
      { natural: "coastline" },
      false,
    );
    const mesh = build([coast]);
    expect(mesh.shoreM.length).toBeGreaterThan(0);
    mesh.shoreM.forEach((said, i) => {
      const out = (-mesh.positions[i * 3 + 2]! - 7) * seaSide;
      expect(out).toBeGreaterThan(-0.01);
      expect(said).toBeCloseTo(Math.min(out, SHORE_REACH_M), 2);
    });
  });

  // Why this test matters: a river is mapped in pieces, and not always with
  // the same nodes. A bank between them is a line of foam across the river.
  it("sees no bank between two pieces of the same river", () => {
    for (const gap of [0, 0.045]) {
      const piece = (points: readonly (readonly [number, number])[]) =>
        way(points, { natural: "water" });
      const mesh = build([
        piece([
          [-70, -21],
          [3, -20],
          [-2, 45],
          [-70, 44],
        ]),
        piece([
          [3 + gap, -20],
          [70, -21],
          [70, 44],
          [-2 + gap, 45],
        ]),
      ]);
      let seen = 0;
      mesh.shoreM.forEach((shore, i) => {
        const [x, z] = [mesh.positions[i * 3]!, mesh.positions[i * 3 + 2]!];
        if (Math.abs(x) > 8 || Math.abs(z + 12) > 7) return;
        seen += 1;
        expect(shore).toBe(SHORE_REACH_M);
      });
      expect(seen).toBeGreaterThan(0);
    }
  });

  // Why this test matters: where the loaded map ends the river goes on.
  it("sees no bank where the ground ends", () => {
    const mesh = build([square(-900, 900)]);
    expect(new Set(mesh.shoreM)).toEqual(new Set([SHORE_REACH_M]));
  });

  // Why this test matters: every corner of a basin is at its rim, so distances
  // would say that all of its water is bank.
  it("draws no bank in a basin", () => {
    const mesh = build([square(-6, 6, { amenity: "fountain" })]);
    expect(new Set(mesh.shoreM)).toEqual(new Set([SHORE_REACH_M]));
  });

  // Why this test matters: a river moves the way it is mapped, and what stands
  // beside it does not.
  it("carries the river and leaves the lake", () => {
    const line = way(
      [
        [-115, -30],
        [115, 79],
      ],
      { waterway: "river" },
      false,
    );
    const mesh = build([river(60).area, line]);
    const flow = Array.from({ length: mesh.waves.length }, (_, i) => [
      mesh.flow[i * 2]!,
      mesh.flow[i * 2 + 1]!,
    ]);
    // East and north: z runs south.
    expect(flow.every(([x, z]) => x! > 0.5 && z! < -0.2)).toBe(true);
    const lake = build([river(60, { water: "lake" }).area, line]);
    expect(new Set(lake.flow)).toEqual(new Set([0]));
  });

  // Why this test matters: the wake is drawn from the corners alone.
  it("draws the wake of a pillar on small triangles", () => {
    const line = way(
      [
        [-115, -30],
        [115, 79],
      ],
      { waterway: "river" },
      false,
    );
    const mesh = buildWaterSurface([river(60).area, line], {
      frame,
      grid: gridOf(() => 0),
      box: BOX,
      pillars: [
        { x: -40, y: 5, along: { x: 0, y: 1 }, alongM: 1.2, acrossM: 6 },
      ],
    });
    const inWake = [...mesh.wake].filter((wake) => wake > 0.5).length;
    expect(inWake).toBeGreaterThan(8);
    expect(totalArea(mesh)).toBeCloseTo(totalArea(build([river(60).area])), 1);
  });

  // Why this test matters: wind is worked out at the corners; on a long edge
  // it is a straight smear.
  it("has no edge longer than 35 m", () => {
    for (const corners of triangles(build([square(-900, 900)]))) {
      corners.forEach((p, k) => {
        const q = corners[(k + 1) % 3]!;
        expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(35);
      });
    }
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
