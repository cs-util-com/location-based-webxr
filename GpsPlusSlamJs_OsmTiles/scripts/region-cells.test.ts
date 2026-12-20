import { cellToLatLng, latLngToCell } from "h3-js";
import { cellToBoundingBox } from "osm-h3/source/overpass-query";
import { describe, expect, it } from "vitest";
import { parsePoly, regionCells, regionContains } from "./region-cells";

// Why these tests matter: a cell whose box reaches over the extract's border
// gets an answer with ground missing, and it looks like a complete tile. No
// later check can see it, so the choice of cells is the only guard.

const ring = (name: string, points: [number, number][]): string =>
  [
    name,
    ...points.map(([lng, lat]) => `   ${lng.toExponential(6)}   ${lat}`),
    "END",
  ].join("\n");
const square = (
  west: number,
  south: number,
  east: number,
  north: number,
): [number, number][] => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];
const poly = (...rings: string[]): string =>
  ["region", ...rings, "END", ""].join("\n");

describe("parsePoly", () => {
  // The published files: exponent numbers, `!` before a hole's name.
  it("reads outer rings and holes", () => {
    const rings = parsePoly(
      poly(
        ring("1", square(7, 47, 8, 48)),
        ring("!2", square(7, 47, 7.1, 47.1)),
      ),
    );
    expect(rings.map((r) => r.hole)).toEqual([false, true]);
    expect(rings[0]?.points[1]).toEqual([8, 47]);
  });

  // A cut download must not become a smaller region without a word.
  it("refuses a cut file, a line that is no point, and a file without an area", () => {
    const whole = poly(ring("1", square(7, 47, 8, 48)));
    expect(() => parsePoly(whole.slice(0, whole.indexOf("END")))).toThrow(
      /no END|not a point/,
    );
    // Cut between two rings: the ring that is missing may be a hole.
    expect(() => parsePoly(whole.slice(0, whole.lastIndexOf("END")))).toThrow(
      /file's END/,
    );
    expect(() => parsePoly("r\n1\n 7 47\n 8 x\n 8 48\nEND\nEND")).toThrow(
      /not a point/,
    );
    expect(() => parsePoly("<html>\nEND")).toThrow(/no outer ring/);
  });
});

// Both crossings lie east of the box. Losing one admits a whole exterior tile.
it("rejects a box west of a shallow edge in both windings", () => {
  const south = -8e-323;
  const box = { west: 0, south, east: 0.0005, north: 0.01 };
  const triangle = [
    [0.001, south],
    [0, -1],
    [95.72, 0],
    [0.001, south],
  ] as const;
  for (const points of [triangle, [...triangle].reverse()]) {
    expect(regionContains([{ hole: false, points }])(box)).toBe(false);
  }
});

describe("regionCells", () => {
  it("splits the cells into inside and border, sorted and without overlap", () => {
    const { inside, border } = regionCells(
      parsePoly(poly(ring("1", square(7.5, 46.8, 7.9, 47.1)))),
    );
    expect(inside.length).toBeGreaterThan(50);
    expect(border.length).toBeGreaterThan(10);
    expect(inside).toEqual([...inside].sort());
    expect(inside.filter((cell) => border.includes(cell))).toEqual([]);
    expect(inside).toContain(latLngToCell(46.95, 7.7, 7));
    for (const cell of inside) {
      const box = cellToBoundingBox(cell);
      expect(box.west > 7.5 && box.east < 7.9).toBe(true);
      expect(box.south > 46.8 && box.north < 47.1).toBe(true);
    }
  });

  // The corner test alone would pass these two: a border spike that enters
  // the box without reaching a corner, and a hole smaller than the box.
  it("refuses a cell that a spike or a small hole of the border reaches into", () => {
    const cell = latLngToCell(46.95, 7.7, 7);
    const [lat, lng] = cellToLatLng(cell);
    const spike = square(7.5, 46.8, 7.9, 47.1);
    spike.splice(1, 0, [lng - 0.001, 46.8], [lng, lat], [lng + 0.001, 46.8]);
    const hole = ring(
      "!2",
      square(lng - 0.001, lat - 0.001, lng + 0.001, lat + 0.001),
    );
    for (const text of [
      poly(ring("1", spike)),
      poly(ring("1", square(7.5, 46.8, 7.9, 47.1)), hole),
    ]) {
      const { inside, border } = regionCells(parsePoly(text));
      expect(border).toContain(cell);
      expect(inside).not.toContain(cell);
      expect(inside.length).toBeGreaterThan(50);
    }
  });

  // No border line touches such a cell's box, so only the hole itself can
  // say that the extract has nothing there.
  it("refuses a cell that lies wholly inside a large hole", () => {
    const cell = latLngToCell(46.95, 7.7, 7);
    const [lat, lng] = cellToLatLng(cell);
    const { inside } = regionCells(
      parsePoly(
        poly(
          ring("1", square(7.4, 46.7, 8, 47.2)),
          ring("!2", square(lng - 0.1, lat - 0.1, lng + 0.1, lat + 0.1)),
        ),
      ),
    );
    expect(inside).not.toContain(cell);
    expect(inside.length).toBeGreaterThan(50);
  });
});
