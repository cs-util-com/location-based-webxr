import {
  cellToBoundary,
  cellToLatLng,
  cellsToMultiPolygon,
  gridDisk,
  latLngToCell,
} from "h3-js";
import { describe, expect, it } from "vitest";

import { AREA_RIM_REACH_M, buildAreaTiles } from "./area-tiles.js";
import { enuFrameAt } from "./enu.js";

const ORIGIN = { lat: 48.2, lng: 16.37 };
const CENTRE = latLngToCell(ORIGIN.lat, ORIGIN.lng, 13);
const frame = enuFrameAt(ORIGIN);

type Tiles = ReturnType<typeof buildAreaTiles>;

function areaOf(cells: string[]) {
  return {
    cells,
    outline: cellsToMultiPolygon(cells).map((polygon) =>
      polygon.map((ring) => ring.map(([lat, lng]) => ({ lat, lng }))),
    ),
  };
}

const enuOf = ([lat, lng]: readonly [number, number]) =>
  frame.toEnu({ lat, lng });

/** Metres to the area's edge and to the tile's edge at a tile's middle. */
function middleOf(tiles: Tiles, cell: string): [number, number] {
  const at = enuOf(cellToLatLng(cell));
  for (let i = 0; i < tiles.positions.length / 3; i++) {
    const east = tiles.positions[i * 3]! - at.x;
    const north = -tiles.positions[i * 3 + 2]! - at.y;
    if (Math.hypot(east, north) < 0.05) {
      return [tiles.edges[i * 2]!, tiles.edges[i * 2 + 1]!];
    }
  }
  throw new Error("no point at the tile's middle");
}

/** Whether a place lies in a triangle, seen from above. */
function covers(tiles: Tiles, cell: string): boolean {
  const at = enuOf(cellToLatLng(cell));
  const { positions, indices } = tiles;
  // A little off the middle, which is a corner of six triangles.
  const [px, pz] = [at.x + 0.4, -at.y + 0.3];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => {
      const i = indices[t + k]! * 3;
      return [positions[i]!, positions[i + 2]!] as const;
    });
    const side = (u: readonly number[], v: readonly number[]) =>
      (v[0]! - u[0]!) * (pz - u[1]!) - (v[1]! - u[1]!) * (px - u[0]!);
    const sides = [side(a!, b!), side(b!, c!), side(c!, a!)];
    if (sides.every((s) => s > 0) || sides.every((s) => s < 0)) return true;
  }
  return false;
}

const apothem = (() => {
  const middle = enuOf(cellToLatLng(CENTRE));
  const corner = enuOf(cellToBoundary(CENTRE)[0]!);
  return (
    Math.hypot(corner.x - middle.x, corner.y - middle.y) * Math.cos(Math.PI / 6)
  );
})();

describe("buildAreaTiles", () => {
  // WHY THIS TEST MATTERS: the outline and the web are drawn from these two
  // distances alone. A wrong one draws lines through the middle of an area.
  it("knows how far each tile's middle is from both edges", () => {
    const tiles = buildAreaTiles(areaOf(gridDisk(CENTRE, 3)), { frame });
    const rimTile = gridDisk(CENTRE, 3).at(-1)!;
    expect(middleOf(tiles, rimTile)[0]).toBeCloseTo(apothem, 0);
    expect(middleOf(tiles, CENTRE)[0]).toBeGreaterThan(apothem * 3.5);
    expect(middleOf(tiles, CENTRE)[1]).toBeCloseTo(apothem, 0);
  });

  // WHY THIS TEST MATTERS: the search for the edge is cut off, and beyond the
  // cut a point has to read as far inside, never as on the edge.
  it("reads as far inside beyond its reach", () => {
    const tiles = buildAreaTiles(areaOf(gridDisk(CENTRE, 5)), { frame });
    expect(middleOf(tiles, CENTRE)[0]).toBe(AREA_RIM_REACH_M);
  });

  // WHY THIS TEST MATTERS: where an area is one tile wide, both ends of an
  // inner tile edge lie on the area's edge. Without a point between them the
  // whole inner edge would be drawn as outline.
  it("draws no outline across a narrow place", () => {
    const pair = gridDisk(CENTRE, 1).slice(0, 2);
    const { edges } = buildAreaTiles(areaOf(pair), { frame });
    const splits = [...edges].filter(
      (rim, i) => i % 2 === 0 && rim > 0.5 && edges[i + 1] === 0,
    );
    // One, shared by the two tiles.
    expect(splits).toHaveLength(1);
  });

  // WHY THIS TEST MATTERS: a full circle has thousands of tiles that are
  // built and sent on every tap. Neighbours that do not share their corners
  // more than double both.
  it("shares the corners of neighbouring tiles", () => {
    const cells = gridDisk(CENTRE, 10);
    const { positions, triangleCount } = buildAreaTiles(areaOf(cells), {
      frame,
    });
    expect(triangleCount).toBe(cells.length * 6);
    // A middle and two corners per tile, and what the rim adds.
    expect(positions.length / 3).toBeLessThan(cells.length * 3.4);
  });

  // WHY THIS TEST MATTERS: a building inside a park is a hole in its area. A
  // tile drawn there claims a place that did not score.
  it("leaves a hole open and covers every part of an area", () => {
    const ring = gridDisk(CENTRE, 2).filter((cell) => cell !== CENTRE);
    const away = gridDisk(CENTRE, 9).at(-1)!;
    const tiles = buildAreaTiles(areaOf([...ring, away]), { frame });
    expect(covers(tiles, CENTRE)).toBe(false);
    expect(covers(tiles, ring[0]!)).toBe(true);
    expect(covers(tiles, away)).toBe(true);
    // The hole's own edge is an edge of the area.
    expect(middleOf(tiles, ring[0]!)[0]).toBeCloseTo(apothem, 0);
  });

  // WHY THIS TEST MATTERS: one height for a whole area cuts into a hill at
  // one end and floats at the other.
  it("takes the ground's height at every point", () => {
    const { positions } = buildAreaTiles(areaOf(gridDisk(CENTRE, 4)), {
      frame,
      groundHeightM: (at) => 50 + frame.toEnu(at).x * 0.2,
    });
    for (let i = 0; i < positions.length; i += 3) {
      expect(positions[i + 1]).toBeCloseTo(50 + positions[i]! * 0.2, 2);
    }
  });

  // WHY THIS TEST MATTERS: a single NaN deletes the whole draw in three.js,
  // without an error.
  it("puts a point without a height at 0", () => {
    const { positions } = buildAreaTiles(areaOf([CENTRE]), {
      frame,
      groundHeightM: () => Number.NaN,
    });
    expect([...positions].every(Number.isFinite)).toBe(true);
  });

  // WHY THIS TEST MATTERS: a tile wound the wrong way is culled, and the whole
  // area vanishes from above while every count still reports it.
  it("faces up", () => {
    const pair = gridDisk(CENTRE, 1).slice(0, 2);
    const { positions, indices } = buildAreaTiles(areaOf(pair), { frame });
    const at = (i: number) => [positions[i * 3]!, positions[i * 3 + 2]!];
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => at(indices[t + k]!));
      const [ux, uz] = [b![0]! - a![0]!, b![1]! - a![1]!];
      const [vx, vz] = [c![0]! - a![0]!, c![1]! - a![1]!];
      expect(uz * vx - ux * vz).toBeGreaterThan(0);
    }
  });

  // WHY THIS TEST MATTERS: a pass can bring an area with nothing in it, and
  // that must be an empty mesh rather than an exception in the worker.
  it("is empty for an area without tiles", () => {
    const tiles = buildAreaTiles({ cells: [], outline: [] }, { frame });
    expect(tiles.triangleCount).toBe(0);
    expect(tiles.positions).toHaveLength(0);
  });
});
