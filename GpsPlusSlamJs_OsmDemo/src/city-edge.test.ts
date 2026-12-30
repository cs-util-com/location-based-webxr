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

/** The way from a place to the nearest side; 0 in a convex outline. */
const everySide = (
  parts: readonly (readonly { x: number; z: number }[])[],
  x: number,
  z: number,
) => {
  let best = Infinity;
  for (const outline of parts) {
    let left = 0;
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length]!;
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      if (dx * (z - a.z) - dz * (x - a.x) >= 0) left += 1;
      const t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz);
      const on = Math.min(1, Math.max(0, t));
      best = Math.min(best, Math.hypot(a.x + dx * on - x, a.z + dz * on - z));
    });
    if (outline.length > 0 && left === outline.length) return 0;
  }
  return best;
};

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

  // WHY THIS TEST MATTERS. Most cells and sides are passed over without being
  // measured, because the page stood still while every one was. A side passed
  // over wrongly moves the fog's edge, and only for some arrangements.
  it("has the distance that measuring every side gives", () => {
    // Rows of six-sided cells with a gap, a far one, and one without a side.
    const parts = Array.from({ length: 19 }, (_, i) => {
      const x = (i % 5) * 900 + (Math.floor(i / 5) % 2) * 450;
      const z = Math.floor(i / 5) * 780;
      return Array.from({ length: 6 }, (_, k) => ({
        x: x + 520 * Math.cos((k * Math.PI) / 3 + 0.5),
        z: z + 520 * Math.sin((k * Math.PI) / 3 + 0.5),
      }));
    }).filter((_, i) => i !== 7);
    parts.push([], square(-4000, 3000, 300));
    const map = cityEdgeMap(parts)!;
    const n = FOG_EDGE_CELLS;
    const step = (2 * map.halfM) / n;
    let furthest = 0;
    for (let i = 0; i < n * n; i++) {
      const x = map.centre.x - map.halfM + ((i % n) + 0.5) * step;
      const z = map.centre.z - map.halfM + (Math.floor(i / n) + 0.5) * step;
      const expected = everySide(parts, x, z);
      furthest = Math.max(furthest, Math.abs(map.data[i]! - expected));
    }
    expect(furthest).toBeLessThan(0.001);
  });

  // WHY: a page that loads has no cell yet, and a map made of none would have
  // no size: its middle and every distance in it would be no number.
  it("is nothing without a cell", () => {
    expect(cityEdgeMap([])).toBeUndefined();
  });
});
