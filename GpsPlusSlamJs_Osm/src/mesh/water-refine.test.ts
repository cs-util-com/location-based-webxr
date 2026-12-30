import { describe, expect, it } from "vitest";

import {
  cornersOnEdges,
  placeOf,
  totalAreaOf,
  triplesOf,
} from "../test-utils/flat-triangles.js";
import { refineWater, type RefineRules } from "./water-refine.js";

/** A square of water on one side of 0, `size` metres wide, as two triangles. */
function refined(size: number, rules: Partial<RefineRules>) {
  const positions = [0, 0, 0, size, 0, 0, size, 0, size, 0, 0, size];
  const { shoreAt = () => 24, isWake = () => false } = rules;
  const shoreM = [0, 1, 2, 3].map((i) => {
    const [x, z] = placeOf(positions, i);
    return shoreAt(x, -z);
  });
  const middle = (a: number, b: number): number => {
    for (let k = 0; k < 3; k += 1) {
      positions.push((positions[a * 3 + k]! + positions[b * 3 + k]!) / 2);
    }
    return shoreM.push(NaN) - 1;
  };
  const corners = { positions, shoreM, middle };
  const indices = refineWater(corners, [0, 1, 2, 0, 2, 3], { shoreAt, isWake });
  const edges = triplesOf(indices).flatMap(([a, b, c]) =>
    (
      [
        [a, b],
        [b, c],
        [c, a],
      ] as const
    ).map(([from, to]) => {
      const [ax, az] = placeOf(positions, from);
      const [bx, bz] = placeOf(positions, to);
      const at = { x: (ax + bx) / 2, y: -(az + bz) / 2 };
      return { from, to, at, length: Math.hypot(ax - bx, az - bz) };
    }),
  );
  return { positions, shoreM, indices, edges };
}

describe("refineWater", () => {
  // Why this test matters: every triangle costs a phone, and most of the water of
  // a city is open.
  it("leaves alone what is fine enough", () => {
    expect(refined(24, {}).indices).toEqual([0, 1, 2, 0, 2, 3]);
  });

  // Why this test matters: wind and clocks are worked out at the corners and are
  // straight between them; on longer edges the patches of wind get corners.
  it("cuts open water down to 35 m", () => {
    const { edges, positions, indices } = refined(100, {});
    expect(Math.max(...edges.map(({ length }) => length))).toBeLessThan(35.5);
    expect(totalAreaOf(positions, indices)).toBeCloseTo(100 ** 2, 6);
  });

  // Why this test matters: foam hangs on the distance to the bank, and it is only
  // right between two corners that are near each other.
  it("is finer at a bank than away from it", () => {
    const { edges, shoreM } = refined(100, { shoreAt: (x) => Math.min(24, x) });
    const atBank = edges.filter(
      ({ from, to }) => Math.min(shoreM[from]!, shoreM[to]!) < 6,
    );
    expect(Math.max(...atBank.map(({ length }) => length))).toBeLessThan(18);
    expect(Math.max(...edges.map(({ length }) => length))).toBeGreaterThan(18);
  });

  // Why this test matters: a canal has corners at its banks alone. Without one
  // between them all of it is bank, and all of it is foam.
  it("puts a corner into the middle of a canal", () => {
    const { shoreM, positions } = refined(8, {
      shoreAt: (x) => Math.min(x, 8 - x),
    });
    expect(shoreM.length).toBeGreaterThan(4);
    expect(Math.max(...shoreM)).toBeCloseTo(4, 6);
    shoreM.forEach((said, i) => {
      const [x] = placeOf(positions, i);
      expect(said).toBeCloseTo(Math.min(x, 8 - x), 9);
    });
  });

  // Why this test matters: a wake is 5 m wide; an edge that steps over it with
  // both ends outside draws none of it.
  it("finds a wake between two corners", () => {
    // Short enough for open water, and all four corners lie outside.
    const { edges, positions, indices } = refined(24, {
      isWake: (x) => Math.abs(x - 12) < 3,
    });
    const inWake = edges.filter(({ at }) => Math.abs(at.x - 12) < 2);
    expect(inWake.length).toBeGreaterThan(10);
    expect(Math.max(...inWake.map(({ length }) => length))).toBeLessThan(6.1);
    expect(cornersOnEdges(positions, indices)).toEqual([]);
  });
});
