import { describe, expect, it } from "vitest";

import { BICYCLE, BUS, laneArrow, type RoadSymbol } from "./road-symbols.js";

const acrossOf = ({ shapes }: RoadSymbol) =>
  shapes.flat().map(([, across]) => across);

describe("laneArrow", () => {
  // Why this test matters: an arrow that points to the wrong side is worse
  // than no arrow.
  it("points where the lane goes", () => {
    const [left, right] = [laneArrow(["left"])!, laneArrow(["right"])!];
    expect(Math.max(...acrossOf(left))).toBeGreaterThan(0.8);
    expect(Math.min(...acrossOf(left))).toBeGreaterThan(-0.2);
    expect(Math.min(...acrossOf(right))).toBeLessThan(-0.8);
    expect(Math.max(...acrossOf(right))).toBeLessThan(0.2);
  });

  // Why this test matters: a lane that merges or that says nothing has no
  // arrow of its own; a bare stem would be a stray line.
  it("is absent where a lane asks for none", () => {
    for (const turns of [[], ["none"], ["merge_to_left"], ["x"]]) {
      expect(laneArrow(turns)).toBeUndefined();
    }
  });

  // Why this test matters: a lane for two ways has one stem with two heads.
  it("joins several ways in one arrow", () => {
    const both = laneArrow(["through", "right"])!;
    expect(both.shapes.length).toBeGreaterThan(
      laneArrow(["right"])!.shapes.length,
    );
    expect(laneArrow(["right", "right"])).toEqual(laneArrow(["right"]));
  });
});

describe("all signs", () => {
  // Why this test matters: the brush paints convex shapes as fans; a corner
  // that turns inwards would fold a triangle over the lane.
  it("are made of convex shapes that fit a lane and their length", () => {
    const signs = [
      BICYCLE,
      BUS,
      ...[
        "left",
        "right",
        "through",
        "reverse",
        "slight_left",
        "slight_right",
      ].map((turn) => laneArrow([turn])!),
    ];
    for (const { shapes, lengthM } of signs) {
      for (const shape of shapes) {
        const turns = shape.map(([s, t], i) => {
          const [s1, t1] = shape[(i + 1) % shape.length]!;
          const [s2, t2] = shape[(i + 2) % shape.length]!;
          return (s1 - s) * (t2 - t1) - (t1 - t) * (s2 - s1);
        });
        expect(
          turns.every((t) => t >= -1e-9) || turns.every((t) => t <= 1e-9),
        ).toBe(true);
        for (const [along, across] of shape) {
          expect(along).toBeGreaterThanOrEqual(-0.05);
          expect(along).toBeLessThanOrEqual(lengthM + 0.05);
          expect(Math.abs(across)).toBeLessThan(1.3);
        }
      }
    }
  });
});
