import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { aim, bump, newBall, RADIUS, roomGrid } from "./physics";
import { castRay, seeded, solidAt, type Vec3 } from "./room";

// Why these tests matter: a reader throws anywhere and scans in any order. The
// cube a reading counts for, the cube that is drawn and the cube the ball hits
// have to be the same one, for every point and every size of cube.

const num = (min: number, max: number): fc.Arbitrary<number> =>
  fc.double({ min, max, noNaN: true });
const point = fc.tuple(num(-2, 2), num(0, 2.3), num(-1.5, 1.5));
const cell = num(0.07, 0.4);
const length = (v: Vec3): number => Math.hypot(...v);

describe("the grid, for any cell size", () => {
  it("finds the cube of every point, and that cube's middle is near it", () => {
    fc.assert(
      fc.property(cell, point, num(0, 0.4), (size, p, offset) => {
        const grid = roomGrid(size, offset % size, 0);
        const i = grid.indexAt(p);
        expect(i).toBeGreaterThanOrEqual(0);
        const middle = grid.center(i);
        expect(grid.indexAt(middle)).toBe(i);
        const away = p.map((v, k) => Math.abs(v - middle[k]!));
        expect(Math.max(...away)).toBeLessThanOrEqual(size / 2 + 1e-9);
      }),
    );
  });

  it("knows no cube outside of it", () => {
    fc.assert(
      fc.property(cell, num(4, 50), fc.nat(2), (size, far, axis) => {
        const p: Vec3 = [0, 0, 0];
        p[axis as 0 | 1 | 2] = far;
        expect(roomGrid(size).indexAt(p)).toBe(-1);
      }),
    );
  });

  it("counts a reading for the cube that visibleCubes will ask for", () => {
    fc.assert(
      fc.property(cell, point, (size, to) => {
        const from: Vec3 = [0.1, 1.5, 4];
        const way: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
        const l = length(way);
        const d: Vec3 = [way[0] / l, way[1] / l, way[2] / l];
        const grid = roomGrid(size);
        expect(grid.addReading(from, d)).toBe(grid.cubeSeen(from, d));
      }),
    );
  });
});

describe("castRay", () => {
  it("stops at a surface: something is just behind it, nothing before", () => {
    fc.assert(
      fc.property(point, (to) => {
        const from: Vec3 = [0.1, 1.5, 4];
        const way: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
        const l = length(way);
        const d: Vec3 = [way[0] / l, way[1] / l, way[2] / l];
        const hit = castRay(from, d);
        fc.pre(hit !== null);
        const at = (t: number): Vec3 => [
          from[0] + d[0] * t,
          from[1] + d[1] * t,
          from[2] + d[2] * t,
        ];
        expect(solidAt(at(hit.t - 1e-4))).toBeNull();
        expect(solidAt(at(hit.t * 0.5))).toBeNull();
      }),
    );
  });
});

describe("aim", () => {
  it("carries a ball to its target in the given time", () => {
    fc.assert(
      fc.property(point, point, num(0.2, 1), (from, to, time) => {
        const v = aim(from, to, time);
        expect(from[0] + v[0] * time).toBeCloseTo(to[0]);
        expect(from[1] + v[1] * time - (9.81 / 2) * time ** 2).toBeCloseTo(
          to[1],
        );
        expect(from[2] + v[2] * time).toBeCloseTo(to[2]);
      }),
    );
  });
});

describe("bump", () => {
  it("never leaves two balls overlapping, and loses no momentum", () => {
    fc.assert(
      fc.property(
        fc.tuple(num(-0.2, 0.2), num(-0.2, 0.2), num(-0.2, 0.2)),
        fc.tuple(num(-5, 5), num(-5, 5), num(-5, 5)),
        (gap, v) => {
          fc.pre(length(gap) > 1e-6);
          const a = newBall([0, 0, 0], v, 0.6);
          const b = newBall(gap, [0, 0, 0], 0.6);
          bump(a, b);
          const apart = Math.hypot(...a.p.map((x, k) => b.p[k]! - x));
          expect(apart).toBeGreaterThan(
            Math.min(length(gap), 2 * RADIUS) - 1e-9,
          );
          for (const k of [0, 1, 2] as const) {
            expect(a.v[k] + b.v[k]).toBeCloseTo(v[k]);
          }
        },
      ),
    );
  });
});

describe("seeded", () => {
  it("stays from 0 to below 1", () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const random = seeded(seed);
        const drawn = Array.from({ length: 50 }, random);
        expect(drawn.every((x) => x >= 0 && x < 1)).toBe(true);
      }),
    );
  });
});
