/**
 * Why this test matters: one texel is about 2.4 km, so a cut that is off by
 * one, overlaps or leaves a gap puts the wrong land under a city. That must
 * hold for any place: over a tile's corner, at a pole, across the date line.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { planGroundCut } from "./globe-ground-cut.js";

const TILE_PX = 256;

const cutAnywhere = fc
  .record({
    level: fc.integer({ min: 0, max: 5 }),
    west: fc.double({ min: -180, max: 180, noNaN: true }),
    south: fc.double({ min: -90, max: 89, noNaN: true }),
    width: fc.double({ min: 0.001, max: 2, noNaN: true }),
    height: fc.double({ min: 0.001, max: 1, noNaN: true }),
  })
  .map(({ level, west, south, width, height }) => ({
    level,
    box: { west, south, east: west + width, north: south + height },
  }));

describe("planGroundCut for any box", () => {
  it("covers every texel of the cut once, from inside its tiles", () => {
    fc.assert(
      fc.property(cutAnywhere, ({ box, level }) => {
        const plan = planGroundCut(box, level);
        const hits = new Uint8Array(plan.columns * plan.rows);
        for (const p of plan.parts) {
          expect(Math.min(p.columns, p.rows)).toBeGreaterThan(0);
          expect(Math.min(p.fromX, p.fromY)).toBeGreaterThanOrEqual(0);
          expect(p.fromX + p.columns).toBeLessThanOrEqual(TILE_PX);
          expect(p.fromY + p.rows).toBeLessThanOrEqual(TILE_PX);
          expect(p.tile.x).toBeGreaterThanOrEqual(0);
          expect(p.tile.x).toBeLessThan(2 * 2 ** level);
          expect(p.tile.y).toBeGreaterThanOrEqual(0);
          expect(p.tile.y).toBeLessThan(2 ** level);
          for (let y = p.toY; y < p.toY + p.rows; y++) {
            for (let x = p.toX; x < p.toX + p.columns; x++) {
              hits[y * plan.columns + x]! += 1;
            }
          }
        }
        expect(hits.every((n) => n === 1)).toBe(true);
      }),
    );
  });

  it("has a texel to spare on each side, up to the poles", () => {
    fc.assert(
      fc.property(cutAnywhere, ({ box, level }) => {
        const { box: cut } = planGroundCut(box, level);
        const texelDeg = 180 / 2 ** level / TILE_PX - 1e-9;
        expect(box.west - cut.west).toBeGreaterThanOrEqual(texelDeg);
        expect(cut.east - box.east).toBeGreaterThanOrEqual(texelDeg);
        expect(cut.north).toBeGreaterThanOrEqual(
          Math.min(90, box.north + texelDeg),
        );
        expect(cut.south).toBeLessThanOrEqual(
          Math.max(-90, box.south - texelDeg),
        );
      }),
    );
  });
});
