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

/** Why this test matters: in a wide window copies stand beside the figure, and
 *  their faces were hidden behind the names. The point that a person moves has
 *  its name all the same. */
it("no name covers a copy, and the chosen one is always there", () => {
  const far = fc.record({
    left: fc.double({ min: -100, max: 390, noNaN: true }),
    top: fc.double({ min: 0, max: 700, noNaN: true }),
  });
  fc.assert(
    fc.property(
      fc.array(fc.tuple(spot, fc.boolean()), { minLength: 1, maxLength: 15 }),
      fc.array(far, { maxLength: 6 }),
      (points, corners) => {
        const taken = corners.map(({ left, top }) => ({
          ...{ left, top, right: left + 90, bottom: top + 140 },
        }));
        const names = points.map(([at, isLeft], i) => ({
          ...{ name: String(i), at, width: 105 },
          side: isLeft ? ("left" as const) : ("right" as const),
        }));
        const seen = names.filter(
          ({ at: { y } }) => y >= free.top && y <= free.bottom,
        );
        const placed = placeNames(names, figure, free, taken, "0");
        const covers = placed.filter(({ left, top }) =>
          taken.some(
            (one) =>
              left < one.right &&
              left + 105 > one.left &&
              top < one.bottom &&
              top + NAMES.height > one.top,
          ),
        );
        // Only where there is no room at all around its point.
        expect(covers.length === 0 || placed.length === 1).toBe(true);
        expect(covers.filter(({ name }) => name !== "0")).toEqual([]);
        expect(placed.some(({ name }) => name === "0")).toBe(
          seen.some(({ name }) => name === "0"),
        );
      },
    ),
  );
});

/** Why this test matters: two names of fifteen look like a fault. */
it("shows the chosen name alone at its point where most have no room", () => {
  const at = { x: 160, y: 300 };
  const names = (["left", "left", "left", "right"] as const).map((side, i) => ({
    ...{ name: String(i), side, width: 60 },
    at: { ...at, y: at.y + 30 * i },
  }));
  const copy = { left: 0, top: 150, right: 125, bottom: 500 };
  const beside = { name: "3", left: figure.right + NAMES.air };
  expect(placeNames(names, figure, free, [copy])).toMatchObject([beside]);
  expect(placeNames(names, figure, free, [copy], "1")).toEqual([
    { name: "1", left: 130, top: 294, from: { x: 160, y: 330 } },
  ]);
  // One that has its place in the column keeps it.
  const [last] = placeNames(names, figure, free, [copy], "3");
  expect(last).toMatchObject(beside);
});

/** Why this test matters: over its point is the best place, but there may be the
 *  feet of the copy above. */
it("finds the free side of a point for the chosen name", () => {
  const names = [
    { name: "a", side: "left" as const, width: 60, at: { x: 190, y: 220 } },
  ];
  const beside = { left: 0, top: 150, right: 125, bottom: 500 };
  const above = { left: 126, top: 100, right: 260, bottom: 210 };
  expect(placeNames(names, figure, free, [beside, above], "a")).toEqual([
    { name: "a", left: 160, top: 234, from: { x: 190, y: 220 } },
  ]);
});

/** Why this test matters: one name of three looks as if two were forgotten. */
it("shows no name of a side where most have no room", () => {
  const names = [0, 1, 2].map((i) => ({
    ...{ name: String(i), side: "right" as const, width: 60 },
    at: { x: 200, y: 220 + 60 * i },
  }));
  const [low, lower] = [250, 310].map((top) => ({
    ...{ left: 260, top, right: 380, bottom: 600 },
  }));
  expect(placeNames(names, figure, free, [low!])).toEqual([]);
  expect(placeNames(names, figure, free, [lower!])).toHaveLength(2);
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
