/**
 * Property tests for the map of the city's edge.
 *
 * WHY THIS FILE MATTERS. Every value goes into a texture that two shaders read
 * at each pixel of the ground. One that is no number spreads over its
 * neighbours by the filter, and a distance above 0 in a loaded cell lays fog
 * over standing houses. Cells come in any number and arrangement.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { FOG_EDGE_CELLS } from "gps-plus-slam-app-framework/visualization/atmosphere/ground-fog-maps";

import { cityEdgeMap } from "./city-edge.js";

const SPAN_M = 6000;
const metres = fc.double({ min: -SPAN_M, max: SPAN_M, noNaN: true });

/** A six-sided cell, turned and placed anywhere. */
const cell = fc
  .record({
    x: metres,
    z: metres,
    radiusM: fc.double({ min: 5, max: 1600, noNaN: true }),
    turn: fc.double({ min: 0, max: Math.PI, noNaN: true }),
  })
  .map(({ x, z, radiusM, turn }) => ({
    centre: { x, z },
    radiusM,
    part: Array.from({ length: 6 }, (_, i) => ({
      x: x + radiusM * Math.cos(turn + (i * Math.PI) / 3),
      z: z + radiusM * Math.sin(turn + (i * Math.PI) / 3),
    })),
  }));

describe("cityEdgeMap, for any cells", () => {
  it("covers them all, is 0 in each, and holds only distances", () => {
    fc.assert(
      fc.property(fc.array(cell, { minLength: 1, maxLength: 5 }), (cells) => {
        const map = cityEdgeMap(cells.map(({ part }) => part))!;
        const n = FOG_EDGE_CELLS;
        expect(map.data).toHaveLength(n * n);
        const { centre, halfM } = map;
        for (const { part } of cells) {
          for (const { x, z } of part) {
            expect(Math.abs(x - centre.x)).toBeLessThan(halfM);
            expect(Math.abs(z - centre.z)).toBeLessThan(halfM);
          }
        }
        // Collected, not asserted one by one: 9,216 squares a map.
        const wrong: string[] = [];
        for (let i = 0; i < n * n; i++) {
          const x = centre.x + (((i % n) + 0.5) / n - 0.5) * 2 * halfM;
          const z =
            centre.z + ((Math.floor(i / n) + 0.5) / n - 0.5) * 2 * halfM;
          const beyondM = map.data[i]!;
          if (!(beyondM >= 0 && beyondM < 4 * halfM)) wrong.push("distance");
          for (const { centre: c, radiusM } of cells) {
            const awayM = Math.hypot(x - c.x, z - c.z);
            // Inside a hexagon's inner circle, and never nearer to the edge
            // than its outer one.
            if (awayM < radiusM * 0.86 && beyondM !== 0) wrong.push("inside");
            if (beyondM > Math.max(0, awayM - radiusM * 0.86) + 0.1)
              wrong.push("too far");
          }
        }
        expect([...new Set(wrong)]).toEqual([]);
      }),
      { numRuns: 25 },
    );
  });
});
