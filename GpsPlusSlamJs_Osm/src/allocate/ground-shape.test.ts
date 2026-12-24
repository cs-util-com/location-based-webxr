import { describe, expect, it } from "vitest";

import {
  type Outline,
  cellShapeOf,
  circleShape,
  covers,
  depthIn,
  groundDistance,
  marginIn,
  moved,
  outlineShape,
  reachesTo,
  sidesOf,
} from "./ground-shape.js";

const box = (width: number, height = width): Outline => [
  { x: -width / 2, y: -height / 2 },
  { x: width / 2, y: -height / 2 },
  { x: width / 2, y: height / 2 },
  { x: -width / 2, y: height / 2 },
];
const cell = cellShapeOf(box(6));
const first = (shape: ReturnType<typeof circleShape>) => {
  const [ground] = shape.turned;
  if (ground === undefined) throw new Error("no direction");
  return ground;
};

/** How many cells of a 6 m grid with a middle at 0 lie under a ground. */
function cellsUnder(shape: ReturnType<typeof circleShape>, direction = 0) {
  const ground = shape.turned[direction];
  if (ground === undefined) throw new Error("no direction");
  let count = 0;
  for (let x = -60; x <= 60; x += 6) {
    for (let y = -60; y <= 60; y += 6) {
      if (covers(ground, cell, { x, y })) count++;
    }
  }
  return count;
}

describe("circleShape", () => {
  // Why this test matters: a circle looks the same from every side. Turning it
  // eight times made each try without room eight times as long.
  it("has one direction, an outline has eight", () => {
    expect(circleShape(5).turned.map((one) => one.directionDeg)).toEqual([0]);
    expect(outlineShape(box(18)).turned).toHaveLength(8);
  });
});

describe("covers", () => {
  // Why this test matters: a cell that is missed puts a place on water; one
  // too many leaves good ground empty.
  it("finds the cells under a circle and an outline", () => {
    // Radius 3 only touches the four next cells, 4 lies on them, and 5 reaches
    // the corners at 4.24 m too.
    expect(cellsUnder(circleShape(3))).toBe(1);
    expect(cellsUnder(circleShape(4))).toBe(5);
    expect(cellsUnder(circleShape(5))).toBe(9);
    expect(cellsUnder(outlineShape(box(18)))).toBe(9);
    expect(cellsUnder(outlineShape(box(18, 6)))).toBe(3);
    expect(cellsUnder(outlineShape(box(18, 6)), 2)).toBe(3);
  });

  // Why this test matters: a ground smaller than a cell has no edge that
  // crosses one and no cell middle inside of it.
  it("finds the cell around a ground smaller than it", () => {
    const small = first(outlineShape(box(1)));
    expect(covers(small, cell, { x: 2, y: 2 })).toBe(true);
    expect(covers(first(circleShape(0.5)), cell, { x: 2, y: 2 })).toBe(true);
    expect(covers(small, cell, { x: 4, y: 0 })).toBe(false);
  });
});

describe("marginIn", () => {
  // Why this test matters: the margin alone keeps places of two fields apart.
  it("counts from the edge of the ground, not from its middle", () => {
    const sides = sidesOf(box(100));
    const at = { x: 20, y: 0 };
    expect(depthIn(sides, at)).toBeCloseTo(30);
    for (const shape of [circleShape(10), outlineShape(box(20))]) {
      const reaches = reachesTo(sides, first(shape));
      expect(marginIn(sides, reaches, at)).toBeCloseTo(20);
      expect(marginIn(sides, reaches, { x: 60, y: 0 })).toBeCloseTo(-20);
    }
  });

  // Why this test matters: a border may be listed in either way around.
  it("does not ask which way around a border is listed", () => {
    expect(depthIn(sidesOf([...box(100)].reverse()), { x: 0, y: 0 })).toBe(50);
  });
});

describe("groundDistance", () => {
  // Why this test matters: distances are promised from edge to edge.
  it("measures from edge to edge", () => {
    const circle = { corners: [{ x: 0, y: 0 }], roundM: 10 };
    const next = { corners: [{ x: 50, y: 0 }], roundM: 5 };
    const square = { corners: moved(box(20), { x: 0, y: 40 }), roundM: 0 };
    expect(groundDistance(circle, next)).toBeCloseTo(35);
    expect(groundDistance(circle, square)).toBeCloseTo(20);
    expect(groundDistance(square, circle)).toBeCloseTo(20);
    expect(groundDistance(circle, circle)).toBe(0);
  });
});

describe("outlineShape", () => {
  // Why this test matters: an app draws its outline around the point of the
  // place, which need not be the middle of the ground.
  it("keeps the way from the point of the place to its ground", () => {
    const shape = outlineShape(moved(box(4), { x: 10, y: 0 }));
    expect(shape.radiusM).toBeCloseTo(Math.hypot(2, 2));
    expect(shape.turned[0]?.offset).toEqual({ x: 10, y: 0 });
    expect(shape.turned[2]?.offset.x).toBeCloseTo(0);
    expect(shape.turned[2]?.offset.y).toBeCloseTo(-10);
  });

  // Why this test matters: a scanned outline can have hundreds of corners, and
  // each is tried 80 times in 8 directions.
  it("takes the box around an outline with more than 32 corners", () => {
    const round = Array.from({ length: 33 }, (_, i) => ({
      x: 5 * Math.cos((i * 2 * Math.PI) / 33),
      y: 5 * Math.sin((i * 2 * Math.PI) / 33),
    }));
    expect(first(outlineShape(round)).corners).toHaveLength(4);
    expect(first(outlineShape(round.slice(1))).corners).toHaveLength(32);
  });

  // Why this test matters: a corner that is no number would make every
  // comparison false and place a ground anywhere.
  it("refuses what is no outline", () => {
    expect(() => outlineShape(box(4).slice(2))).toThrow(RangeError);
    expect(() => outlineShape([...box(4), { x: Number.NaN, y: 0 }])).toThrow(
      RangeError,
    );
  });
});
