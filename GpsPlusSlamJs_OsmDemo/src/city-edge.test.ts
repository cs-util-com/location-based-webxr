import { describe, expect, it } from "vitest";

import { FOG_EDGE_CELLS } from "gps-plus-slam-app-framework/visualization/atmosphere/ground-fog-maps";

import { cityEdgeMap } from "./city-edge.js";

/** A square outline of half width `r` around x, z. */
const square = (x: number, z: number, r: number) => [
  { x: x - r, z: z - r },
  { x: x + r, z: z - r },
  { x: x + r, z: z + r },
  { x: x - r, z: z + r },
];

const read = (map: ReturnType<typeof cityEdgeMap>, x: number, z: number) => {
  if (map === undefined) throw new Error("no map");
  const at = (v: number, c: number) =>
    Math.min(
      FOG_EDGE_CELLS - 1,
      Math.max(
        0,
        Math.floor(((v - c) / (2 * map.halfM) + 0.5) * FOG_EDGE_CELLS),
      ),
    );
  const i = at(z, map.centre.z) * FOG_EDGE_CELLS + at(x, map.centre.x);
  return map.data[i]!;
};

describe("cityEdgeMap", () => {
  // WHY THIS TEST MATTERS. The fog begins where this map is
  // above 0. A cell read as outside would be veiled while its
  // houses stand in it.
  it("is 0 in every loaded cell and the distance to the nearest one outside", () => {
    const map = cityEdgeMap([square(0, 0, 1000), square(2000, 0, 1000)]);
    const texelM = (2 * map!.halfM) / FOG_EDGE_CELLS;
    expect(read(map, 0, 0)).toBe(0);
    expect(read(map, 2500, 500)).toBe(0);
    // Between the two cells there is no edge.
    expect(read(map, 1000, 0)).toBe(0);
    expect(Math.abs(read(map, 0, 2000) - 1000)).toBeLessThanOrEqual(texelM);
    expect(
      Math.abs(read(map, -1700, -1700) - Math.hypot(700, 700)),
    ).toBeLessThanOrEqual(texelM);
  });

  // WHY: a page that loads has no cell yet, and a map made of none would have
  // no size: its middle and every distance in it would be no number.
  it("is nothing without a cell", () => {
    expect(cityEdgeMap([])).toBeUndefined();
  });
});
