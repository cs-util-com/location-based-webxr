import { describe, expect, it } from "vitest";

import { currentOf } from "./water-current.js";
import type { WaterLine } from "./water-kinds.js";

const line = (
  points: readonly (readonly [number, number])[],
  speed = 1,
): WaterLine => ({ speed, points: points.map(([x, y]) => ({ x, y })) });

describe("currentOf", () => {
  // Why this test matters: a river that runs uphill is seen at once.
  it("runs along the line, in its direction", () => {
    const current = currentOf([
      line([
        [-600, 0],
        [600, 0],
      ]),
    ]);
    const [east, north] = current(10, 90);
    expect(east).toBeCloseTo(1, 6);
    expect(north).toBeCloseTo(0, 6);
  });

  // Why this test matters: lines are cut into many short ways and nodes; a
  // node every few metres must not make its part of the river count for more.
  it("does not depend on how a line is cut", () => {
    const whole = currentOf([
      line([
        [-600, 0],
        [0, 0],
        [0, 600],
      ]),
    ]);
    const many = Array.from({ length: 201 }, (_, i) => -600 + i * 3);
    const cut = currentOf([
      line([...many.map((x) => [x, 0] as const), [0, 600]]),
    ]);
    const [a, b] = [whole(-20, 40), cut(-20, 40)];
    expect(b[0]).toBeCloseTo(a[0], 1);
    expect(b[1]).toBeCloseTo(a[1], 1);
  });

  // Why this test matters: a canal, a lake and the sea do not flow, and a
  // river two streets away does not move them.
  it("is still without a river near", () => {
    const canal = line(
      [
        [-600, 0],
        [600, 0],
      ],
      0,
    );
    expect(currentOf([canal])(0, 5)).toEqual([0, 0]);
    expect(currentOf([])(0, 5)).toEqual([0, 0]);
    const river = line([
      [-600, 0],
      [600, 0],
    ]);
    expect(currentOf([river])(0, 400)).toEqual([0, 0]);
  });
});
