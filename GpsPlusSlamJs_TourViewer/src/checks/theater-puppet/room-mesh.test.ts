/**
 * Why these tests matter: the figure's whole behaviour rests on these four
 * answers. A side that counts from the wrong way locks a figure into a chair
 * whose mesh came late, or lets it through a wall.
 */
import { OccupancyGrid } from "gps-plus-slam-app-framework/ar/occupancy-grid";
import { meshOccupiedCells } from "gps-plus-slam-app-framework/ar/occupancy-mesher";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  makeWorldPointSample,
  surfacePatch,
} from "gps-plus-slam-app-framework/test-utils/synthetic-depth-samples";
import { boxesOf, CHAIR, HOLE, madeRoom, TABLE } from "./made-room";
import { createRoomMesh, EMPTY_ROOM } from "./room-mesh";

const room = createRoomMesh(madeRoom());
/** In the middle of the chair. */
const [cx, cz] = [0.47, -0.37];
/** Below the middle of the table. */
const [tx, tz] = [-0.68, -0.7];

describe("the made room", () => {
  it("gives the highest surface within reach", () => {
    expect(room.topAt(0, 0.8, 1)).toBeCloseTo(0);
    expect(room.topAt(cx, cz, 1)).toBeCloseTo(CHAIR.to[1]);
    expect(room.topAt(tx, tz, 1)).toBeCloseTo(TABLE.to[1]);
    expect(room.topAt(tx, tz, 0.3)).toBeCloseTo(0);
  });

  it("knows nothing in the hole and beyond the floor", () => {
    const [x, z] = [
      (HOLE.from[0] + HOLE.to[0]) / 2,
      (HOLE.from[1] + HOLE.to[1]) / 2,
    ];
    expect(room.topAt(x, z, 5)).toBeNull();
    expect(room.topAt(9, 9, 5)).toBeNull();
  });

  it("lets whoever is inside the chair up, and nobody under the table", () => {
    expect(room.insideTop([cx, 0.2, cz], 0.8)).toBeCloseTo(CHAIR.to[1]);
    expect(room.insideTop([cx, 0.2, cz], 0.1)).toBeNull();
    expect(room.insideTop([tx, 0.1, tz], 0.8)).toBeNull();
  });

  it("has a wall from outside, none from inside and none over it", () => {
    const [out, inside] = [-0.05, cz];
    const at = (y: number, z: number) => [cx, y, z] as const;
    const wall = room.wallBetween(at(0.2, out), at(0.2, inside));
    expect(wall![0]).toBeCloseTo(0);
    expect(wall![1]).toBeCloseTo(1);
    expect(room.wallBetween(at(0.2, inside), at(0.2, out))).toBeNull();
    expect(room.wallBetween(at(0.5, out), at(0.5, inside))).toBeNull();
  });

  it("has a ceiling only below the table", () => {
    expect(room.hasCeiling(tx, tz, 0.3, 0.7)).toBe(true);
    expect(room.hasCeiling(tx, tz, 0.7, 1.5)).toBe(false);
    expect(room.hasCeiling(cx, 0.8, 0, 3)).toBe(false);
  });
});

// A gap between two triangles would let a figure fall through a closed floor.
it("has no gap within a floor (property)", () => {
  fc.assert(
    fc.property(
      fc.double({ min: 0, max: 3, noNaN: true }),
      fc.double({ min: 0, max: 3, noNaN: true }),
      (x, z) => {
        const floor = createRoomMesh(
          boxesOf([{ from: [0, -1, 0], to: [3, 0.1, 3] }]),
        );
        expect(floor.topAt(x, z, 1)).toBeCloseTo(0.1);
      },
    ),
  );
});

it("leaves out triangles that are none", () => {
  const broken = createRoomMesh({
    positions: [0, 0, 0, NaN, 0, 0, 1, 0, 0, 0, 0, 1],
    indices: [0, 1, 3, 0, 0, 2, 0, 9, 2],
  });
  expect(broken.topAt(0.1, 0.1, 1)).toBeNull();
  expect(EMPTY_ROOM.topAt(0, 0, 9)).toBeNull();
});

// The framework says nowhere which way its triangles turn; this rests on it.
it("reads the mesh that the framework builds from depth", () => {
  const grid = new OccupancyGrid({ cellSizeM: 0.15 });
  const seen = surfacePatch(() => 0, 1.2, 0.05);
  for (let i = 0; i < 4; i++) {
    grid.addSample(makeWorldPointSample([0, 1.4, 0], seen));
  }
  const built = meshOccupiedCells(grid.getOccupiedCells(1), grid.cellSizeM, {
    mode: "smooth",
    getCellPoint: (cell) => grid.getCellPoint(cell),
  });
  const floor = createRoomMesh(built);
  for (const [x, z] of [
    ...[[0, 0] as const, [0.4, -0.3] as const],
    ...[[-0.77, 0.5] as const, [0.9, 0.9] as const],
  ]) {
    expect(Math.abs(floor.topAt(x, z, 1)!)).toBeLessThan(0.03);
  }
});
