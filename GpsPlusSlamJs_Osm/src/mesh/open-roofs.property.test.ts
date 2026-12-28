/**
 * WHY THESE PROPERTIES MATTER. The posts are invented along an outline of any
 * shape, and the slab from heights the map gives in any combination: a post
 * outside its roof stands in the street, a slab too low is no roof to stand
 * under.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { uniformIn } from "../test-utils/uniform-arbitrary.js";
import { openRoofHeights, roofPosts } from "./open-roofs.js";

const POST_WIDTH_M = 0.25;

describe("open roofs (properties)", () => {
  it("leave room under a slab that stays inside the roof's height", () => {
    fc.assert(
      fc.property(
        uniformIn(0.5, 40),
        uniformIn(0, 1),
        fc.constantFrom("roof", "carport"),
        (totalHeightM, share, building) => {
          const heights = openRoofHeights({ building }, {
            minHeightM: 0,
            eaveHeightM: share * totalHeightM,
            totalHeightM,
            roofShape: "gabled",
          } as Parameters<typeof openRoofHeights>[1]);
          // LOWER THAN THIS it stays a block.
          expect(heights === undefined).toBe(totalHeightM < 2.4);
          if (heights === undefined) return;
          expect(heights.minHeightM).toBeGreaterThanOrEqual(2 - 1e-9);
          expect(heights.eaveHeightM).toBeGreaterThan(heights.minHeightM);
          expect(heights.eaveHeightM).toBeLessThanOrEqual(totalHeightM);
          expect(heights.totalHeightM).toBe(totalHeightM);
        },
      ),
      { numRuns: 500 },
    );
  });

  it("stand on posts that never leave the box of their roof", () => {
    const outline = fc.array(uniformIn(1.5, 40), {
      minLength: 3,
      maxLength: 14,
    });
    fc.assert(
      fc.property(outline, fc.boolean(), (radii, isClockwise) => {
        const ring = radii.map((r, i) => {
          const turn = (2 * Math.PI * i) / radii.length;
          return { x: r * Math.cos(turn), y: r * Math.sin(turn) };
        });
        if (isClockwise) ring.reverse();
        const { positions } = roofPosts([...ring, ring[0]!], 3, 7);
        expect(positions.length).toBeGreaterThan(0);
        const half = POST_WIDTH_M / 2 + 1e-3;
        const isWithin = (value: number, limits: readonly number[]) =>
          value >= Math.min(...limits) - half &&
          value <= Math.max(...limits) + half;
        for (let i = 0; i < positions.length; i += 3) {
          const [x, up, z] = positions.subarray(i, i + 3);
          expect(isWithin(x!, ring.map((p) => p.x))).toBe(true); // prettier-ignore
          expect(isWithin(-z!, ring.map((p) => p.y))).toBe(true); // prettier-ignore
          expect([3, 7]).toContain(up);
        }
      }),
      { numRuns: 300 },
    );
  });
});
