/**
 * Why this test matters: the jittered crowns of the forest tree shape
 * prototype are seeded, and two of them are not refitted to the unit box, so
 * they stay inside it only through their margins. Every seed, not three hand
 * picked ones, must keep a crown in its box, free of slivers and closed.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  crownBounds,
  edgeUse,
  entries,
  positionsOf,
  seeded,
  signedVolume,
  triangleAreas,
} from "./test-support/forest-tree-shapes.js";

describe("tree shape builders for any seed", () => {
  it.each(entries.filter(([name]) => seeded.has(name)))(
    "%s stays in its box and closed for any seed",
    (_name, entry) => {
      // WHY: some jittered crowns are not refitted to the unit box, so they
      // meet the 0.5 radius limit only through their margins; a seed the
      // three fixed ones miss must not push a crown past it or open a seam.
      fc.assert(
        fc.property(fc.integer({ min: 0, max: 2 ** 31 - 1 }), (seed) => {
          const p = positionsOf(entry.build({ seed }));
          const { minY, maxY, maxR } = crownBounds(p);
          expect(minY).toBeCloseTo(0, 5);
          expect(maxY).toBeCloseTo(1, 5);
          expect(2 * maxR).toBeLessThanOrEqual(entry.width[1] + 1e-6);
          expect(2 * maxR).toBeGreaterThanOrEqual(entry.width[0]);
          expect(Math.min(...triangleAreas(p))).toBeGreaterThan(1e-5);
          for (const count of edgeUse(p).values()) expect(count).toBe(2);
          expect(signedVolume(p)).toBeGreaterThan(0);
        }),
        // A fixed seed: the same 200 crowns every run, so a red run repeats.
        { numRuns: 200, seed: 42 },
      );
    },
  );
});
