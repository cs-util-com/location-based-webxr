import { describe, expect, it } from "vitest";
import fc from "fast-check";

import type { OsmFeature } from "../model/osm-feature.js";
import { buildCity } from "./city.js";
import { withoutDoubledFaces, type DrawnFaces } from "./doubled-faces.js";
import { enuFrameAt } from "./enu.js";
import { extrudeBuilding } from "./extrude.js";
import type { MeshData } from "./mesh-data.js";
import { FRONT_STEPS, WALL_FRONT_BYTES } from "./wall-fronts.js";

/**
 * WHY THIS FILE MATTERS. Two faces in one plane with two colours flicker
 * whenever the camera moves, at any distance and with any depth buffer. The
 * map holds many: a tower in one wall with its podium, a part on its outline.
 * One of the two has to go, exactly where they overlap: a hole in a wall is
 * worse than the flicker.
 */
const block = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  topM: number,
  baseM = 0,
) =>
  extrudeBuilding(
    [
      [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ],
    ],
    {
      minHeightM: baseM,
      eaveHeightM: topM,
      totalHeightM: topM,
      roofShape: "flat",
    },
  );

const drawn = (
  key: string,
  mesh: ReturnType<typeof block>,
  areaM2: number,
  tier = 1,
): DrawnFaces => ({
  mesh,
  roofVertexRanges: [mesh.roofVertices],
  claim: { tier, areaM2, key },
});

/** The area of the triangles that face `n` on the plane through `at`, m2. */
function areaOn(
  mesh: MeshData,
  n: readonly [number, number, number],
  at: number,
): number {
  let area = 0;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => {
      const v = 3 * mesh.indices[i + k]!;
      return [0, 1, 2].map((j) => mesh.positions[v + j]!);
    }) as [number[], number[], number[]];
    const u = b.map((p, j) => p - a[j]!);
    const v = c.map((p, j) => p - a[j]!);
    const cross = [
      u[1]! * v[2]! - u[2]! * v[1]!,
      u[2]! * v[0]! - u[0]! * v[2]!,
      u[0]! * v[1]! - u[1]! * v[0]!,
    ];
    const length = Math.hypot(...cross);
    if (length === 0) continue;
    const facing = cross.reduce((s, p, j) => s + p * n[j]!, 0) / length;
    const offset = a.reduce((s, p, j) => s + p * n[j]!, 0);
    if (facing > 0.999 && Math.abs(offset - at) < 0.03) area += length / 2;
  }
  return area;
}

// The render frame has north at -z, so a south wall at y = 0 faces +z at 0.
const SOUTH = [0, 0, 1] as const;
const UP = [0, 1, 0] as const;

describe("withoutDoubledFaces", () => {
  it("draws a shared wall once, in the more special volume", () => {
    // Why: a tower on a podium shares its wall; drawn twice, it flickers.
    const podium = drawn("a", block(0, 0, 40, 30, 10), 1200);
    const tower = drawn("b", block(10, 0, 20, 10, 50), 100);
    const [low, high] = withoutDoubledFaces([podium, tower]);
    // The tower keeps its whole wall, the podium loses the 10 x 10 m behind it.
    expect(high).toBe(tower);
    expect(areaOn(high!.mesh, SOUTH, 0)).toBeCloseTo(500, 2);
    expect(areaOn(low!.mesh, SOUTH, 0)).toBeCloseTo(300, 2);
    // Its other walls and its roof are untouched.
    expect(areaOn(low!.mesh, [0, 0, -1], 30)).toBeCloseTo(400, 2);
    expect(areaOn(low!.mesh, UP, 10)).toBeCloseTo(1200, 2);
  });

  it("keeps the windows of a cut wall where they were", () => {
    // Why: a cut wall has new corners. Its windows are counted along the wall
    // from numbers at the corners, so without new ones the buffers no longer
    // fit each other, and with wrong ones the windows slide or stretch.
    const mesh = block(0, 0, 40, 30, 10);
    const count = mesh.positions.length / 3;
    const fronts = new Uint8Array(count * WALL_FRONT_BYTES);
    const view = new DataView(fronts.buffer);
    for (let v = 0; v < count; v += 1) {
      if (mesh.normals[3 * v + 2]! < 0.9) continue;
      // One bay per 2 m along the south wall, one floor per 5 m up.
      const at = v * WALL_FRONT_BYTES;
      view.setInt16(at, (mesh.positions[3 * v]! / 2) * FRONT_STEPS, true);
      view.setInt16(
        at + 2,
        (mesh.positions[3 * v + 1]! / 5) * FRONT_STEPS,
        true,
      );
      fronts.fill(7, at + 4, at + WALL_FRONT_BYTES);
    }
    const podium = { ...drawn("a", mesh, 1200), fronts };
    const tower = {
      ...drawn("b", block(10, 0, 20, 10, 50), 100),
      fronts: undefined,
    };
    const low = withoutDoubledFaces<DrawnFaces>([podium, tower])[0]!;
    const cut = low.mesh.positions.length / 3;
    expect(cut).not.toBe(count);
    expect(low.fronts).toHaveLength(cut * WALL_FRONT_BYTES);
    const read = new DataView(low.fronts!.buffer);
    let corners = 0;
    for (let v = 0; v < cut; v += 1) {
      const at = v * WALL_FRONT_BYTES;
      const south = low.mesh.normals[3 * v + 2]! > 0.9;
      expect(low.fronts![at + 4]).toBe(south ? 7 : 0);
      if (!south) continue;
      corners += 1;
      const [x, y] = [
        low.mesh.positions[3 * v]!,
        low.mesh.positions[3 * v + 1]!,
      ];
      expect(read.getInt16(at, true)).toBeCloseTo((x / 2) * FRONT_STEPS, 0);
      expect(read.getInt16(at + 2, true)).toBeCloseTo((y / 5) * FRONT_STEPS, 0);
    }
    expect(corners).toBeGreaterThan(4);
  });

  it("keeps the part and not the outline, whatever their sizes", () => {
    // Why: the part carries the real colour and roof, the outline a guess.
    const outline = drawn("a", block(0, 0, 10, 10, 10), 100, 1);
    const part = drawn("b", block(0, 0, 20, 10, 10), 200, 2);
    const [low, high] = withoutDoubledFaces([outline, part]);
    expect(high).toBe(part);
    expect(areaOn(low!.mesh, SOUTH, 0)).toBe(0);
    // Roofs in one plane too, and the ranges name only what is left of them.
    expect(areaOn(low!.mesh, UP, 10)).toBe(0);
    expect(low!.roofVertexRanges.every((r) => r.end === r.start)).toBe(true);
  });

  it("draws one of two copies of a building, whatever their order", () => {
    // Why: a building mapped twice must neither flicker nor vanish.
    const one = drawn("a", block(0, 0, 10, 10, 10), 100);
    const two = drawn("b", block(0, 0, 10, 10, 10), 100);
    const count = (items: readonly DrawnFaces[]) =>
      items.map((item) => item.mesh.triangleCount);
    const there = count(withoutDoubledFaces([one, two]));
    const back = count(withoutDoubledFaces([two, one]));
    expect([...there].sort()).toEqual([0, 10]);
    expect(back).toEqual([...there].reverse());
  });

  it("leaves faces that look the other way or lie apart", () => {
    // Why: party walls and fronts a step apart are common; cutting one that
    // is not doubled opens a hole in a house.
    const left = drawn("a", block(0, 0, 10, 10, 10), 100);
    // Back to back: neither is seen from the other's side.
    const right = drawn("b", block(10, 0, 20, 10, 12), 100);
    const near = drawn("c", block(2, 0.05, 8, 5, 8), 30);
    const all = [left, right, near];
    expect(withoutDoubledFaces(all)).toEqual(all);
  });

  it("keeps a roof vertex a roof vertex", () => {
    // Why: the ranges paint the roof's colour; one vertex off paints a wall.
    // The lower block stands clear of the ground, so it has an underside too,
    // whose vertices come after the roof's and are none.
    const low = drawn("a", block(0, 0, 40, 30, 10, 4), 1200);
    const high = drawn("b", block(10, 5, 20, 15, 10), 100, 2);
    const [cut] = withoutDoubledFaces([low, high]);
    const { mesh, roofVertexRanges } = cut!;
    let roof = 0;
    for (let v = 0; v < mesh.positions.length / 3; v += 1) {
      const inRange = roofVertexRanges.some((r) => v >= r.start && v < r.end);
      expect(inRange).toBe(mesh.normals[3 * v + 1]! > 0.5);
      roof += Number(inRange);
    }
    expect(roof).toBeGreaterThan(0);
    expect(areaOn(mesh, UP, 10)).toBeCloseTo(1100, 2);
  });

  it("never opens a hole and never leaves a doubled face", () => {
    // Why this property matters: what is drawn on the shared plane has to be
    // exactly the union of the walls, each spot of it once, however the walls
    // overlap and whichever comes first.
    const wall = fc.record({
      x: fc.integer({ min: 0, max: 12 }),
      width: fc.integer({ min: 1, max: 12 }),
      base: fc.integer({ min: 0, max: 6 }),
      height: fc.integer({ min: 1, max: 12 }),
    });
    fc.assert(
      fc.property(fc.array(wall, { minLength: 2, maxLength: 5 }), (walls) => {
        const items = walls.map(({ x, width, base, height }, i) =>
          drawn(
            `k${i}`,
            block(x, 0, x + width, 5 + i, base + height, base),
            width * (5 + i),
          ),
        );
        const cut = withoutDoubledFaces(items);
        const total = cut.reduce(
          (sum, item) => sum + areaOn(item.mesh, SOUTH, 0),
          0,
        );
        let union = 0;
        for (let x = 0; x < 24; x += 1) {
          for (let y = 0; y < 18; y += 1) {
            union += Number(
              walls.some(
                (w) =>
                  x >= w.x &&
                  x < w.x + w.width &&
                  y >= w.base &&
                  y < w.base + w.height,
              ),
            );
          }
        }
        expect(total).toBeCloseTo(union, 1);
      }),
    );
  });
});

describe("buildCity and two buildings in one wall", () => {
  const frame = enuFrameAt({ lat: 50, lng: 10 });
  const rect = (
    id: number,
    [x0, y0, x1, y1]: readonly [number, number, number, number],
    tags: Record<string, string>,
  ): OsmFeature => ({
    type: "way",
    id,
    tags: { building: "yes", "roof:shape": "flat", ...tags },
    geometry: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
      { x: x0, y: y0 },
    ].map((p) => frame.toLatLng(p)),
  });
  const WINDOW = { south: 49.9, west: 9.9, north: 50.1, east: 10.1 };
  const podium = (colour: string) =>
    rect(1, [0, 0, 40, 30], { height: "10", "building:colour": colour });
  const tower = rect(2, [10, 0, 20, 10], {
    height: "50",
    "building:colour": "#804020",
  });
  const southWalls = (features: readonly OsmFeature[], skip?: string) =>
    buildCity(
      features,
      { frame },
      {
        window: WINDOW,
        ...(skip === undefined ? {} : { skip: (key: string) => key === skip }),
      },
    ).buildings.reduce((sum, c) => sum + areaOn(c.mesh, SOUTH, 0), 0);

  it("draws the shared wall once", () => {
    // Why: the rule only helps a map whose builder applies it to all houses.
    expect(southWalls([podium("#e0d0b0"), tower])).toBeCloseTo(800, 0);
    // In one colour too: the geometry of a city must not hang on its colours,
    // or a city painted in several looks would fit none of them.
    expect(southWalls([podium("#804020"), tower])).toBeCloseTo(800, 0);
  });

  it("cuts nothing for a building that is not drawn", () => {
    // Why: a map is built one cell at a time, and what this build leaves out
    // may look different where it is drawn. A gap in a wall is worse.
    expect(southWalls([podium("#e0d0b0"), tower], "way/2")).toBeCloseTo(400, 0);
  });
});
