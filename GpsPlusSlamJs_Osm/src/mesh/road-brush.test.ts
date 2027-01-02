import { describe, expect, it } from "vitest";

import { trianglesOf } from "../test-utils/enu-features.js";
import { NearDetailBuilder } from "./near-details.js";
import { roadBrush } from "./road-brush.js";
import type { EnuPoint } from "./enu.js";

const PAINT = { rgb: 0xffffff, reachM: 100 };
const LIFT_M = 0.1;
const STRAIGHT = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
];

function painter(
  points: readonly EnuPoint[],
  height: (p: EnuPoint) => number | undefined = () => 0,
) {
  const out = new NearDetailBuilder();
  const brush = roadBrush(out, points, { highestAt: height }, LIFT_M);
  return { brush, triangles: () => trianglesOf(out.build()) };
}

describe("roadBrush", () => {
  // Why this test matters: "left" and "along" are what every lane and arrow is
  // given in; mirrored here, the whole country drives on the wrong side.
  it("counts along the road and to its left", () => {
    const { brush, triangles } = painter(STRAIGHT);
    expect(brush.lengthM).toBe(100);
    expect(brush.at([30, 2])).toEqual({ x: 30, y: 2 });
    expect(brush.strip([10, 20], [1, 2], PAINT)).toBe(true);
    const corners = triangles().flatMap((t) => t.corners);
    expect(Math.min(...corners.map(({ x }) => x))).toBeCloseTo(10, 4);
    expect(Math.max(...corners.map(({ x }) => x))).toBeCloseTo(20, 4);
    expect(Math.min(...corners.map(({ y }) => y))).toBeCloseTo(1, 4);
    expect(Math.max(...corners.map(({ y }) => y))).toBeCloseTo(2, 4);
    expect(triangles().every(({ up }) => up > 0)).toBe(true);
  });

  // Why this test matters: on level ground a long line is one face; cut every
  // few metres it would cost a city ten times the triangles.
  it("cuts a strip only where the ground asks for it", () => {
    const flat = painter(STRAIGHT);
    flat.brush.strip([5, 45], [0, 0.2], PAINT);
    expect(flat.triangles()).toHaveLength(2);
    const ridge = painter(STRAIGHT, ({ x }) => 2 - Math.abs(x - 24) / 12);
    ridge.brush.strip([4, 44], [0, 0.2], PAINT);
    expect(ridge.triangles()).toHaveLength(4);
    const ridgeTop = Math.max(
      ...ridge.triangles().flatMap((t) => t.corners.map(({ h }) => h)),
    );
    expect(ridgeTop).toBeCloseTo(2 + LIFT_M, 4);
  });

  // Why this test matters: round a bend a line has to keep its distance from
  // the edge of the road, and its two pieces have to meet.
  it("goes round a bend on the bisector", () => {
    const { brush, triangles } = painter([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 50 },
    ]);
    brush.strip([40, 60], [2, 2.2], PAINT);
    const corners = triangles().flatMap((t) => t.corners);
    const inner = corners.filter(
      ({ x, y }) => Math.hypot(x - 48, y - 2) < 0.01,
    );
    expect(inner.length).toBeGreaterThan(1);
    expect(corners.every(({ x, y }) => x <= 48.001 && y >= 1.999)).toBe(true);
  });

  // Why this test matters: a shape's corners come in either order, and one
  // that faces down is not seen at all.
  it("turns every shape upwards, and paints none beyond the road", () => {
    const { brush, triangles } = painter(STRAIGHT);
    const corners = [
      [10, 0],
      [12, 1],
      [12, -1],
    ] as const;
    expect(brush.shape(corners, PAINT)).toBe(true);
    expect(brush.shape([...corners].reverse(), PAINT)).toBe(true);
    expect(triangles().every(({ up }) => up > 0)).toBe(true);
    expect(
      brush.shape(
        [
          [99, 0],
          [101, 1],
          [101, -1],
        ],
        PAINT,
      ),
    ).toBe(false);
    expect(brush.strip([100, 120], [0, 1], PAINT)).toBe(false);
    expect(brush.strip([10, 20], [1, 1], PAINT)).toBe(false);
  });

  // Why this test matters: a road whose surface is missing has nothing to
  // paint on; paint at height 0 would hang in a valley.
  it("paints nothing where the road has no surface", () => {
    const { brush, triangles } = painter(STRAIGHT, () => undefined);
    expect(brush.strip([10, 20], [0, 1], PAINT)).toBe(false);
    expect(triangles()).toEqual([]);
  });
});
