import {
  cellToBoundary,
  cellToLatLng,
  cellsToMultiPolygon,
  gridDisk,
  latLngToCell,
} from "h3-js";
import { enuFrameAt } from "osm-h3";
import { Triangle, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { buildAreaTiles, RIM_REACH_M } from "./area-tiles.js";

const ORIGIN = { lat: 48.2, lng: 16.37 };
const CENTRE = latLngToCell(ORIGIN.lat, ORIGIN.lng, 13);
const frame = enuFrameAt(ORIGIN);

function areaOf(cells: string[]) {
  return {
    cells,
    outline: cellsToMultiPolygon(cells).map((polygon) =>
      polygon.map((ring) => ring.map(([lat, lng]) => ({ lat, lng }))),
    ),
  };
}

/** The field at the vertex next to a place, among the ground's vertices. */
function fieldAt(tiles: ReturnType<typeof buildAreaTiles>, cell: string) {
  const [lat, lng] = cellToLatLng(cell);
  const at = frame.toEnu({ lat, lng });
  const { positions } = tiles.mesh;
  for (let i = 0; i < positions.length / 3; i++) {
    const d = Math.hypot(
      positions[i * 3]! - at.x,
      -positions[i * 3 + 2]! - at.y,
    );
    if (d < 0.01) return [...tiles.field.slice(i * 4, i * 4 + 4)];
  }
  throw new Error("no vertex at the tile's middle");
}

describe("the tiles of an area", () => {
  // WHY THIS TEST MATTERS: every look but the web is drawn from the distance
  // to the area's edge. A wrong one draws lines through the middle.
  it("knows how far each tile's middle is from the area's edge", () => {
    const tiles = buildAreaTiles(areaOf(gridDisk(CENTRE, 3)), { frame });
    const [lat, lng] = cellToBoundary(CENTRE)[0]!;
    const corner = frame.toEnu({ lat, lng });
    const middle = frame.toEnu({
      lat: cellToLatLng(CENTRE)[0],
      lng: cellToLatLng(CENTRE)[1],
    });
    const apothem =
      Math.hypot(corner.x - middle.x, corner.y - middle.y) *
      Math.cos(Math.PI / 6);
    const rimTile = gridDisk(CENTRE, 3).at(-1)!;
    expect(fieldAt(tiles, rimTile)[0]).toBeCloseTo(apothem, 0);
    expect(fieldAt(tiles, CENTRE)[0]).toBeGreaterThan(apothem * 3.5);
    // How far the tile's own edge is, for the web between the tiles.
    expect(fieldAt(tiles, CENTRE)[1]).toBeCloseTo(apothem, 0);
  });

  // WHY THIS TEST MATTERS: where an area is one tile wide, both ends of an
  // inner tile edge lie on the area's edge. Without a point between them the
  // whole inner edge would be drawn as outline.
  it("draws no outline across a narrow place", () => {
    const pair = gridDisk(CENTRE, 1).slice(0, 2);
    const { field } = buildAreaTiles(areaOf(pair), { frame });
    const between = [...field].filter(
      (value, i) => i % 4 === 0 && value > 0.5 && field[i + 1] === 0,
    );
    expect(between).toHaveLength(2);
  });

  // WHY THIS TEST MATTERS: an area on a slope has to lie on it, and its wall
  // to start there; one NaN height would delete the whole draw.
  it("lies on the ground, the wall standing on it", () => {
    const { mesh, field } = buildAreaTiles(
      areaOf([CENTRE]),
      {
        frame,
        groundHeightM: () => 7,
      },
      { wallM: 2 },
    );
    const heights = [...mesh.positions].filter((_, i) => i % 3 === 1);
    expect(new Set(heights)).toEqual(new Set([7, 9]));
    heights.forEach((height, i) =>
      expect(field[i * 4 + 2]).toBe(height === 9 ? 1 : 0),
    );
    // One ground triangle and one wall of two per side.
    expect(mesh.triangleCount).toBe(6 + 12);
  });

  // WHY THIS TEST MATTERS: a tile wound the wrong way is culled, and the whole
  // area vanishes from above while every count still reports it.
  it("faces up", () => {
    const { mesh } = buildAreaTiles(areaOf([CENTRE]), { frame });
    const at = (i: number) => [0, 2].map((k) => mesh.positions[i * 3 + k]!);
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => at(mesh.indices[t + k]!));
      const [ux, uz] = [b![0]! - a![0]!, b![1]! - a![1]!];
      const [vx, vz] = [c![0]! - a![0]!, c![1]! - a![1]!];
      expect(uz * vx - ux * vz).toBeGreaterThan(0);
    }
  });

  // WHY THIS TEST MATTERS: a plate wound the wrong way is culled, a plate that
  // starts over the ground hovers, and the sides are what makes it costly.
  it("builds a tile as a low plate with sides, facing out", () => {
    const { mesh } = buildAreaTiles(
      areaOf([CENTRE]),
      { frame },
      { plateM: 0.4 },
    );
    expect(mesh.triangleCount).toBe(4 + 12);
    const at = (i: number) =>
      new Vector3().fromArray(mesh.positions, mesh.indices[i]! * 3);
    const [lat, lng] = cellToLatLng(CENTRE);
    const { x, y } = frame.toEnu({ lat, lng });
    const inside = new Vector3(x, 0, -y);
    const heights = [...mesh.positions].filter((_, i) => i % 3 === 1);
    expect(Math.max(...heights)).toBeCloseTo(0.4);
    expect(Math.min(...heights)).toBeLessThan(0);
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const face = new Triangle(at(t), at(t + 1), at(t + 2));
      const out = face.getMidpoint(new Vector3()).sub(inside);
      expect(face.getNormal(new Vector3()).dot(out)).toBeGreaterThan(0);
    }
  });

  // WHY THIS TEST MATTERS: one look draws a tile by its own score and one only
  // the tiles' corners. A value that is not the tile's own, or corners without
  // the change of sign, would still draw something, only the wrong thing.
  it("tells each tile's own score and its corners", () => {
    const cells = gridDisk(CENTRE, 1);
    const { own } = buildAreaTiles(areaOf(cells), { frame }, {}, (cell) =>
      cell === CENTRE ? 1 : 0.25,
    );
    const tiles = Array.from({ length: own.length / 3 }, (_, i) =>
      own.slice(i * 3, i * 3 + 3),
    );
    const best = tiles.filter(([, good]) => good === 1);
    expect(best.map(([side]) => side)).toEqual([0, 1, -1, 1, -1, 1, -1]);
    expect(new Set(tiles.map(([, , lot]) => lot)).size).toBe(cells.length);
  });

  // WHY THIS TEST MATTERS: the search is cut off, and the cut has to read as
  // "far inside", never as "at the edge".
  it("reads as far inside beyond its reach", () => {
    const tiles = buildAreaTiles(areaOf(gridDisk(CENTRE, 5)), { frame });
    expect(fieldAt(tiles, CENTRE)[0]).toBe(RIM_REACH_M);
  });
});
