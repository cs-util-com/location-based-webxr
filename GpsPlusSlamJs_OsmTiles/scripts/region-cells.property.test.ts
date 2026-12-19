import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { regionContains, type RegionRing } from "./region-cells";

// Why this test matters: `regionContains` decides from border crossings and
// one corner. The definition is simpler (every point of the box is inside),
// so any box it accepts is checked against the definition by sampling.

/** A star-shaped ring around (0, 0): simple for any radii, often concave. */
const star = fc
  .array(fc.double({ min: 0.2, max: 2, noNaN: true }), {
    minLength: 3,
    maxLength: 24,
  })
  .map((radii): RegionRing => ({
    hole: false,
    points: radii.map((radius, i) => {
      const angle = (2 * Math.PI * i) / radii.length;
      return [radius * Math.cos(angle), radius * Math.sin(angle)] as const;
    }),
  }));

/** The definition for a star: the point is within the edge of its sector. */
function inStar(ring: RegionRing, x: number, y: number): boolean {
  const n = ring.points.length;
  return ring.points.some(([ax, ay], i) => {
    const [bx, by] = ring.points[(i + 1) % n] as readonly [number, number];
    const area = ax * by - ay * bx;
    const a = (x * by - y * bx) / area;
    const b = (ax * y - ay * x) / area;
    return a >= -1e-9 && b >= -1e-9 && a + b <= 1 + 1e-9;
  });
}

describe("regionContains", () => {
  it("accepts a box only when every sampled point of it is inside", () => {
    let accepted = 0;
    fc.assert(
      fc.property(
        star,
        fc.double({ min: -2, max: 2, noNaN: true }),
        fc.double({ min: -2, max: 2, noNaN: true }),
        fc.double({ min: 0.01, max: 1, noNaN: true }),
        (ring, west, south, size) => {
          const box = { west, south, east: west + size, north: south + size };
          const samples = Array.from({ length: 121 }, (_, i) =>
            inStar(
              ring,
              west + (size * (i % 11)) / 10,
              south + (size * Math.floor(i / 11)) / 10,
            ),
          );
          if (regionContains([ring])(box)) {
            accepted++;
            expect(samples).not.toContain(false);
          }
        },
      ),
      { numRuns: 1000 },
    );
    // Not vacuous: the generators do produce boxes inside.
    expect(accepted).toBeGreaterThan(20);
  });
});
