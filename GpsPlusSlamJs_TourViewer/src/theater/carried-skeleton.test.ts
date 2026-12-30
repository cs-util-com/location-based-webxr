/**
 * Why these tests matter: a person puts fifteen points where they belong. When
 * the picture around the figure gets another edge, a point that slips by a few
 * pixels is work that has to be done again.
 */
import { describe, expect, it } from "vitest";
import { madeSkeleton } from "../test-support/made-skeleton";
import { carried, restIn, type Rest } from "./carried-skeleton";
import { plainHeld, spotsOf, withHeld } from "./skeleton";

/** A solid block in a clear picture. */
function block(
  width: number,
  height: number,
  [left, top, right, bottom]: readonly [number, number, number, number],
) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) data[(y * width + x) * 4 + 3] = 255;
  }
  return { width, height, data };
}
const holding = () => {
  const bare = madeSkeleton();
  return withHeld(bare, "R", plainHeld(bare, "R"));
};

describe("a skeleton whose picture has another edge", () => {
  it("stays on its pixels when air is added above and beside", () => {
    // The same block, in a picture that is 15 higher and 6 wider.
    const from = restIn(block(20, 40, [4, 2, 14, 38]));
    const to = restIn(block(26, 55, [7, 17, 17, 53]));
    const before = spotsOf(holding());
    const after = spotsOf(carried(holding(), from, to));
    expect(after.size).toBe(before.size);
    expect(after.size).toBeGreaterThan(15);
    for (const [name, [x, y]] of before) {
      const [nowX, nowY] = after.get(name)!;
      expect(nowX * 55 + 13).toBeCloseTo(x * 40 + 10 + 3, 9);
      expect(nowY * 55).toBeCloseTo(y * 40 + 15, 9);
    }
  });

  it("follows the crown, the feet and the middle of a figure that is larger", () => {
    const from: Rest = { crown: 0.1, feet: 0.9, middle: 0 };
    const to: Rest = { crown: 0, feet: 1, middle: 0.05 };
    const bare = madeSkeleton();
    const given = {
      ...bare,
      points: { ...bare.points, crown: [0, 0.1], footR: [-0.08, 0.9] },
    } as typeof bare;
    const { points, limbs } = carried(given, from, to);
    expect(points.crown[0]).toBeCloseTo(0.05, 9);
    expect(points.crown[1]).toBeCloseTo(0, 9);
    expect(points.footR[0]).toBeCloseTo(-0.05, 9);
    expect(points.footR[1]).toBeCloseTo(1, 9);
    expect(limbs).toEqual(bare.limbs);
  });

  // Why: the guess is known by being the same object as before.
  it("is the same one when nothing moved", () => {
    const rest: Rest = { crown: 0.013, feet: 0.987, middle: 0.0021 };
    const given = holding();
    expect(carried(given, rest, { ...rest })).toBe(given);
  });
});
