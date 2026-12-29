import { describe, expect, it } from "vitest";

import { cityEdgeMap, EDGE_MAP_CELLS, type EdgePart } from "./city-edge.js";

/** A square outline of half width `r` around x, z. */
const square = (x: number, z: number, r: number) => [
  { x: x - r, z: z - r },
  { x: x + r, z: z - r },
  { x: x + r, z: z + r },
  { x: x - r, z: z + r },
];

/** House corners every `stepM` over a square: a town, or a few farms. */
const houses = (x: number, z: number, r: number, stepM: number) => {
  const out: number[] = [];
  for (let i = x - r; i < x + r; i += stepM) {
    for (let j = z - r; j < z + r; j += stepM) out.push(i, 5, j);
  }
  return new Float32Array(out);
};

const part = (over: Partial<EdgePart>): EdgePart => ({
  outline: square(0, 0, 1000),
  houses: [],
  shift: { x: 0, z: 0 },
  ...over,
});

const read = (map: ReturnType<typeof cityEdgeMap>, x: number, z: number) => {
  if (map === undefined) throw new Error("no map");
  const at = (v: number, c: number) =>
    Math.min(
      EDGE_MAP_CELLS - 1,
      Math.max(
        0,
        Math.floor(((v - c) / (2 * map.halfM) + 0.5) * EDGE_MAP_CELLS),
      ),
    );
  const i = (at(z, map.centre.z) * EDGE_MAP_CELLS + at(x, map.centre.x)) * 2;
  return { beyondM: map.data[i]!, town: map.data[i + 1]! };
};

describe("cityEdgeMap", () => {
  // WHY THIS TEST MATTERS. The haze and the far town begin where this map is
  // above 0. A cell read as outside would be veiled and painted over while its
  // houses stand in it.
  it("is 0 in every loaded cell and the distance to the nearest one outside", () => {
    const map = cityEdgeMap([
      part({}),
      part({ outline: square(2000, 0, 1000) }),
    ]);
    const texelM = (2 * map!.halfM) / EDGE_MAP_CELLS;
    expect(read(map, 0, 0).beyondM).toBe(0);
    expect(read(map, 2500, 500).beyondM).toBe(0);
    // Between the two cells there is no edge.
    expect(read(map, 1000, 0).beyondM).toBe(0);
    expect(Math.abs(read(map, 0, 2000).beyondM - 1000)).toBeLessThanOrEqual(
      texelM,
    );
    expect(
      Math.abs(read(map, -1700, -1700).beyondM - Math.hypot(700, 700)),
    ).toBeLessThanOrEqual(texelM);
  });

  // WHY: the same rule stands at the edge of a city and of a village. Only
  // where houses reach the edge does the town go on beyond it.
  it("goes on as a town only where the houses reach the edge", () => {
    const map = cityEdgeMap([
      part({
        // Houses in the east half; in the west two farms.
        houses: [houses(500, 0, 500, 20), houses(-900, 0, 10, 10)],
      }),
    ]);
    expect(read(map, 1500, 0).town).toBeGreaterThan(0.9);
    expect(read(map, -1500, 0).town).toBeLessThan(0.1);
  });

  // WHY: parts are built in the frame of the anchor of their time; after a
  // walk they are drawn with a shift, and the edge has to follow the houses.
  it("moves the houses with their part's shift", () => {
    const map = cityEdgeMap([
      part({ houses: [houses(-500, 0, 500, 20)], shift: { x: 1000, z: 0 } }),
    ]);
    expect(read(map, 1500, 0).town).toBeGreaterThan(0.9);
    expect(read(map, -1500, 0).town).toBeLessThan(0.1);
  });

  // WHY: a page that loads has no cell yet, and a map made of none would have
  // no size: its middle and every distance in it would be no number.
  it("is nothing without a cell", () => {
    expect(cityEdgeMap([])).toBeUndefined();
  });
});
