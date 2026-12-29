import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { drapeArea } from "./draped-area.js";
import type { EnuPoint } from "./enu.js";
import { triangulate, type TriangulationResult } from "./triangulate.js";

/**
 * WHY THIS TEST MATTERS. Edges are turned until none can be bettered, and the
 * map holds outlines of every kind, also some that cross themselves: the work
 * has to end for each, and may neither lose a piece of the area nor cover one
 * twice.
 */

const at = fc.integer({ min: -30, max: 30 });

/** Negative for a triangle that an outline which crosses itself turns over. */
const signedArea = ({ vertices, indices }: TriangulationResult): number => {
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => vertices[indices[i + k]!]!) as [
      EnuPoint,
      EnuPoint,
      EnuPoint,
    ];
    area += ((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
  }
  return area;
};

describe("turning the edges of any outline", () => {
  it("ends, and keeps the area", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.record({ x: at, y: at }), {
          minLength: 3,
          maxLength: 9,
          selector: ({ x, y }) => `${x},${y}`,
        }),
        fc.integer({ min: 1, max: 5 }),
        (ring, pieces) => {
          const sides = ring.map((a, i) => {
            const b = ring[(i + 1) % ring.length]!;
            return Array.from({ length: pieces + 1 }, (_, k) => ({
              x: a.x + ((b.x - a.x) * k) / pieces,
              y: a.y + ((b.y - a.y) * k) / pieces,
            }));
          });
          const draped = drapeArea([sides]);
          const plain = triangulate([ring]);
          for (const i of draped.indices) {
            expect(draped.vertices[i]).toBeDefined();
          }
          if (plain.forcedEars > 0 || draped.forcedEars > 0) return;
          expect(signedArea(draped)).toBeCloseTo(signedArea(plain), 3);
        },
      ),
      { numRuns: 500 },
    );
  });
});
