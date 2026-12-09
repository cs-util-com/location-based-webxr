import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  FOREST_MAX_HEIGHT_M,
  FOREST_MAX_OFFSET_M,
  FOREST_MAX_WIDTH_M,
  decodeForestTree,
  packForestTrees,
  type ForestTreeFields,
} from "./forest-tile-pack.js";

/**
 * WHY THIS PROPERTY MATTERS. Every tree of every tile passes through this
 * record, so the quantisation bound must hold for all of them, not for a
 * hand-picked few: positions to half a centimetre, heights to 5 cm, widths to
 * 2.5 cm, and anything past the record's range saturates and is counted
 * rather than wrapping into a small tree.
 *
 * Arbitraries draw integers and map them (a bounded `fc.double` is not the
 * bound it reads as).
 */
const field = (max: number, step: number) =>
  fc.integer({ min: 0, max: Math.round(max / step) }).map((n) => n * step);

const treeArb: fc.Arbitrary<ForestTreeFields> = fc.record({
  x: fc.integer({ min: -3_276_700, max: 3_276_700 }).map((n) => n / 10_000),
  y: fc.integer({ min: -3_276_700, max: 3_276_700 }).map((n) => n / 10_000),
  groundM: fc.integer({ min: -500_000, max: 9_000_000 }).map((n) => n / 1000),
  heightM: field(40, 0.001),
  widthM: field(20, 0.001),
  leaf: fc.constantFrom("broad", "needle"),
  source: fc.constantFrom("wood", "orchard", "row", "hedge"),
  colourSeed: fc.integer({ min: 0, max: 255 }),
  yawRad: fc.integer({ min: 0, max: 62_831 }).map((n) => n / 10_000),
  rank: fc.integer({ min: 0, max: 255 }),
  dither: fc.integer({ min: 0, max: 255 }),
  slot: fc.integer({ min: 0, max: 255 }),
});

describe("forest tree record, properties", () => {
  it("round-trips within quantisation, with every clamp counted", () => {
    fc.assert(
      fc.property(fc.array(treeArb, { maxLength: 30 }), (trees) => {
        const { words, clamped } = packForestTrees(trees);
        let expectedClamped = 0;
        trees.forEach((t, k) => {
          const d = decodeForestTree(words, k);
          expect(Math.abs(d.x - t.x)).toBeLessThanOrEqual(0.005 + 1e-9);
          expect(Math.abs(d.y - t.y)).toBeLessThanOrEqual(0.005 + 1e-9);
          expect(d.groundM).toBe(Math.fround(t.groundM));
          const over =
            t.heightM > FOREST_MAX_HEIGHT_M || t.widthM > FOREST_MAX_WIDTH_M;
          if (over) expectedClamped++;
          expect(
            Math.abs(d.heightM - Math.min(t.heightM, FOREST_MAX_HEIGHT_M)),
          ).toBeLessThanOrEqual(0.05 + 1e-9);
          expect(
            Math.abs(d.widthM - Math.min(t.widthM, FOREST_MAX_WIDTH_M)),
          ).toBeLessThanOrEqual(0.025 + 1e-9);
          const turn = 2 * Math.PI;
          const dYaw = Math.abs(d.yawRad - (t.yawRad % turn));
          expect(Math.min(dYaw, turn - dYaw)).toBeLessThanOrEqual(
            turn / 512 + 1e-9,
          );
          expect([
            d.leaf,
            d.source,
            d.colourSeed,
            d.rank,
            d.dither,
            d.slot,
          ]).toEqual([
            t.leaf,
            t.source,
            t.colourSeed,
            t.rank,
            t.dither,
            t.slot,
          ]);
        });
        expect(clamped).toBe(expectedClamped);
        expect(FOREST_MAX_OFFSET_M).toBeCloseTo(327.67, 6);
      }),
      { numRuns: 200 },
    );
  });
});
