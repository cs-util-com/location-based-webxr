import { describe, expect, it } from "vitest";

import {
  along,
  curve,
  item,
  Lens,
  lengthOf,
  randomFrom,
  toGround,
  toPlan,
  V,
  wrap,
} from "./geometry";

// Why these tests matter: a finger is turned into a place of the park by going
// the projection backwards. A mistake there makes the person run away from the
// finger. The walks and the readings must also be the same on every visit.

describe("the projection", () => {
  it("finds the place on the ground that a pixel shows", () => {
    const lens = new Lens(17, 140, -60);
    const [x, y] = lens.at(12.5, -3.25);
    const back = lens.ground(x, y);
    expect(back.x).toBeCloseTo(12.5, 9);
    expect(back.y).toBeCloseTo(-3.25, 9);
  });

  it("goes from the plan to the ground and back", () => {
    expect(toPlan(toGround(V(47, 56)))).toEqual(V(47, 56));
  });

  it("draws what is higher further up", () => {
    const lens = new Lens(10, 0, 0);
    expect(lens.at(3, 4, 2)[1]).toBeLessThan(lens.at(3, 4)[1]);
    expect(lens.at(3, 4, 2)[0]).toBe(lens.at(3, 4)[0]);
  });
});

describe("along", () => {
  const line = [V(0, 0), V(3, 0), V(3, 4)];

  it("measures a line from its beginning", () => {
    expect(lengthOf(line)).toBe(7);
    expect(along(line, 0)).toEqual(V(0, 0));
    expect(along(line, 5)).toEqual(V(3, 2));
  });

  it("stays at the end of a line that is over", () => {
    expect(along(line, 7)).toEqual(V(3, 4));
    expect(along(line, 100)).toEqual(V(3, 4));
  });
});

describe("curve", () => {
  it("runs from the first to the last of its points in small steps", () => {
    const line = curve([
      [0, 0],
      [5, 2],
      [9, -1],
    ]);
    expect(line[0]).toEqual(V(0, 0));
    expect(line.at(-1)).toEqual(V(9, -1));
    const steps = line.slice(1).map((p, i) => lengthOf([item(line, i), p]));
    expect(Math.max(...steps)).toBeLessThan(0.6);
  });
});

describe("randomFrom", () => {
  it("gives the same numbers for the same seed", () => {
    const five = (next: () => number) => Array.from({ length: 5 }, next);
    expect(five(randomFrom(17).gauss)).toEqual(five(randomFrom(17).gauss));
    expect(five(randomFrom(17).next)).not.toEqual(five(randomFrom(18).next));
  });

  it("scatters around zero with a deviation of about one", () => {
    const { gauss } = randomFrom(3);
    const all = Array.from({ length: 4000 }, gauss);
    const mean = all.reduce((n, v) => n + v, 0) / all.length;
    const spread = all.reduce((n, v) => n + (v - mean) ** 2, 0) / all.length;
    expect(Math.abs(mean)).toBeLessThan(0.05);
    expect(Math.abs(spread - 1)).toBeLessThan(0.1);
  });
});

describe("item and wrap", () => {
  it("rejects a place outside of a list", () => {
    expect(item(["a", "b"], 1)).toBe("b");
    expect(() => item([], 0)).toThrow(RangeError);
  });

  it("keeps an angle within half a turn", () => {
    expect(wrap(2 * Math.PI + 1)).toBeCloseTo(1, 9);
    expect(wrap(-0.5 - 2 * Math.PI)).toBeCloseTo(-0.5, 9);
  });
});
