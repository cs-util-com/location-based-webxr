/**
 * Why this test matters: two names over each other cannot be read or tapped,
 * and points come very close to each other at the hips and in a small figure.
 */
import fc from "fast-check";
import { expect, it } from "vitest";
import { NAMES, placeNames } from "./name-places";

const free = { left: 0, top: 56, right: 390, bottom: 638 };
const figure = { left: 130, top: 200, right: 250, bottom: 450 };
const spot = fc.record({
  x: fc.double({ min: figure.left, max: figure.right, noNaN: true }),
  y: fc.double({ min: 0, max: 800, noNaN: true }),
});

it("no name covers another one or the figure, and none leaves the screen", () => {
  fc.assert(
    fc.property(
      fc.array(fc.tuple(spot, fc.boolean()), { minLength: 1, maxLength: 15 }),
      (points) => {
        const placed = placeNames(
          points.map(([at, isLeft], i) => ({
            name: String(i),
            at,
            side: isLeft ? ("left" as const) : ("right" as const),
            width: 105,
          })),
          figure,
          free,
        );
        const seen = points.filter(
          ([{ y }]) => y >= free.top && y <= free.bottom,
        );
        expect(placed).toHaveLength(seen.length);
        placed.forEach(({ left, top }, i) => {
          expect(top).toBeGreaterThanOrEqual(free.top);
          expect(top + NAMES.height).toBeLessThanOrEqual(free.bottom);
          expect(left).toBeGreaterThanOrEqual(free.left);
          expect(left + 105).toBeLessThanOrEqual(free.right);
          expect(left + 105 <= figure.left || left >= figure.right).toBe(true);
          for (const other of placed.slice(i + 1)) {
            const isApart =
              left !== other.left ||
              Math.abs(top - other.top) >= NAMES.height - 1e-6;
            expect(isApart).toBe(true);
          }
        });
      },
    ),
  );
});
