/**
 * WHY THIS PROPERTY MATTERS. A fountain stands on ground of any shape. Water
 * under the ground, or over the rim, looks like no fountain at all, and one
 * height that is not a number breaks the mesh of every barrier around it.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { uniformIn } from "../test-utils/uniform-arbitrary.js";
import { FOUNTAIN_FREEBOARD_M, fountainBasin } from "./fountain-basin.js";

const RIM = { heightM: 0.6, thicknessM: 0.4 };

/** A ring round the origin: a radius in metres for each of its corners. */
const ring = fc
  .array(uniformIn(1, 20), {
    minLength: 3,
    maxLength: 12,
  })
  .map((radii) => {
    const corners = radii.map((r, i) => {
      const turn = (2 * Math.PI * i) / radii.length;
      return { x: r * Math.cos(turn), y: r * Math.sin(turn) };
    });
    return [...corners, corners[0]!];
  });
const slope = uniformIn(-0.5, 0.5);

describe("fountainBasin (properties)", () => {
  it("holds level water over all of its ground and below its rim", () => {
    fc.assert(
      fc.property(ring, slope, slope, (corners, east, north) => {
        const groundAt = (p: { x: number; y: number }) =>
          200 + p.x * east + p.y * north;
        const { mesh, water } = fountainBasin([corners], RIM, groundAt)!;
        const heights = [...mesh.positions].filter((_, i) => i % 3 === 1);
        expect([...mesh.positions].every(Number.isFinite)).toBe(true);
        const grounds = corners.map(groundAt);
        const highest = Math.max(...grounds);
        expect(Math.max(...heights)).toBeCloseTo(highest + RIM.heightM, 3);
        expect(Math.min(...heights)).toBeCloseTo(Math.min(...grounds), 3);
        expect(water).toHaveLength(1);
        const [{ start, end }] = water as [(typeof water)[number]];
        for (const height of heights.slice(start, end)) {
          expect(height).toBeGreaterThan(highest);
          expect(height).toBeCloseTo(
            highest + RIM.heightM - FOUNTAIN_FREEBOARD_M,
            3,
          );
        }
      }),
      { numRuns: 200 },
    );
  });
});
