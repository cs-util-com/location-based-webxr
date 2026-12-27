import { describe, expect, it } from "vitest";

import {
  aim,
  type Ball,
  bump,
  type Grid,
  newBall,
  RADIUS,
  roomGrid,
  STEP,
  stepBall,
} from "./physics";
import { seeded, solidAt, type Vec3 } from "./room";
import { solidRoom } from "./solid-room";

// Why these tests matter: the page claims that a ball knows only the scanned
// cubes, and that the same recording with the same throw gives the same path.
// Both have to be true of its own physics.

const FROM: Vec3 = [0.2, 1.7, 1.2];
/** onto the coffee table */
const THROW = aim(FROM, [-0.1, 0.5, 0.2], 0.5);

function path(ball: Ball, room: Grid): Vec3[] {
  return Array.from({ length: 6 / STEP }, () => {
    stepBall(ball, room);
    return [...ball.p] as Vec3;
  });
}

const { grid, total } = solidRoom(0.16, 0.17);

describe("a ball in the room", () => {
  it("takes exactly the same path every time", () => {
    const first = path(newBall(FROM, THROW, 0.6), grid);
    expect(path(newBall(FROM, THROW, 0.6), grid)).toEqual(first);
  });

  it("bounces, stays above the floor and comes to rest", () => {
    const ball = newBall(FROM, THROW, 0.6);
    const heights = path(ball, grid).map((p) => p[1]);
    expect(ball.hits).toBeGreaterThan(1);
    expect(Math.min(...heights)).toBeGreaterThan(0);
    expect(ball.asleep).toBe(true);
  });

  it("falls through everything that was not scanned", () => {
    const ball = newBall(FROM, THROW, 0.6);
    path(ball, roomGrid(0.16));
    expect(ball.hits).toBe(0);
    expect(ball.p[1]).toBeLessThan(-5);
  });

  it("is pushed out of a cube that appears around it", () => {
    const ball = newBall([-0.1, 0.02, 0.9], [0, 0, 0], 0.6);
    path(ball, grid);
    expect(ball.p[1]).toBeGreaterThan(RADIUS - 0.02);
  });
});

describe("bump", () => {
  it("wakes a sleeping ball and parts the two", () => {
    const a = newBall([0, 1, 0], [1, 0, 0], 0.6);
    const b = newBall([RADIUS, 1, 0], [0, 0, 0], 0.6);
    b.asleep = true;
    bump(a, b);
    expect(b.asleep).toBe(false);
    expect(b.p[0] - a.p[0]).toBeCloseTo(2 * RADIUS);
    expect(b.v[0]).toBeGreaterThan(a.v[0]);
  });

  it("leaves two sleeping balls alone", () => {
    const a = newBall([0, 1, 0], [0, 0, 0], 0.6);
    const b = newBall([RADIUS, 1, 0], [0, 0, 0], 0.6);
    a.asleep = b.asleep = true;
    bump(a, b);
    expect(a.p).toEqual([0, 1, 0]);
  });
});

describe("the grid", () => {
  it("fills the room it was made for and nothing behind the walls", () => {
    const table = grid.indexAt([-0.1, 0.44, 0.3]);
    expect(solidAt([-0.1, 0.44, 0.3])).not.toBeNull();
    expect(grid.solid[table]).toBe(1);
    expect(total).toBeGreaterThan(500);
    expect(grid.solid[grid.indexAt([0, 1.8, 0.8])]).toBe(0);
  });
});

describe("seeded", () => {
  it("repeats for the same seed", () => {
    const draw = (): number[] => {
      const random = seeded(3);
      return [random(), random(), random()];
    };
    expect(draw()).toEqual(draw());
  });
});
