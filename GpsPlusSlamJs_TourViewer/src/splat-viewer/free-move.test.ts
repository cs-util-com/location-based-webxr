/**
 * Why these tests matter: a sign that is wrong here flies a person backwards
 * or turns the place away from the finger, and a tap that measures wrongly
 * puts them inside a wall. Where things are in the picture is asked of a real
 * camera.
 */
import type { Vector3 } from "gps-plus-slam-app-framework/core";
import { describe, expect, it } from "vitest";

import { seenIn } from "../test-support/splat-viewer-camera.js";
import {
  easedView,
  goneTo,
  hitBy,
  kept,
  mixed,
  moved,
  pivotIn,
  type Place,
  placeOf,
  topSpeedIn,
  turned,
  turnedRound,
} from "./free-move.js";
import type { PathPose } from "./walk-path.js";

const VIEW: PathPose = { position: [1, 1.5, 2], yaw: 0.7, pitch: 0.3 };
/** A wall of splats, 5 cm apart, 4 m before the start. */
const WALL: Vector3[] = Array.from({ length: 81 * 81 }, (_, i) => [
  ((i % 81) - 40) * 0.05,
  (Math.floor(i / 81) - 40) * 0.05,
  -4,
]);
const START: PathPose = { position: [0, 0, 0], yaw: 0, pitch: 0 };
const room = placeOf(WALL)!;
const KEEP = { share: 0.35, leastM: 0.6 };

describe("a step", () => {
  it("goes where one looks, also up", () => {
    const to = moved(VIEW, { ahead: 2 }).position;
    const seen = seenIn(VIEW, [to[0], to[1], to[2]])!;
    expect(seen.x).toBeCloseTo(0);
    expect(seen.y).toBeCloseTo(0);
    expect(to[1]).toBeGreaterThan(1.5);
  });

  it("goes to the right of the picture, and straight up", () => {
    const ahead = moved(VIEW, { ahead: 3 });
    const right = moved(ahead, { right: 1 }).position;
    const over = moved(ahead, { up: 1 }).position;
    expect(seenIn(VIEW, [...right])!.x).toBeGreaterThan(0.2);
    expect(seenIn(VIEW, [...over])!.y).toBeGreaterThan(0.2);
    expect(over[0]).toBeCloseTo(ahead.position[0]);
  });
});

it("looks up no further than nearly straight up", () => {
  expect(turned(VIEW, 0, 9).pitch).toBe(1.45);
  expect(turned(VIEW, 0, -9).pitch).toBe(-1.45);
});

it("keeps the point it turns round in the middle of the picture", () => {
  const pivot = moved(VIEW, { ahead: 3 }).position;
  const after = turnedRound(VIEW, 3, 1.1, -0.5);
  const seen = seenIn(after, [...pivot])!;
  expect(seen.x).toBeCloseTo(0);
  expect(seen.y).toBeCloseTo(0);
  expect(after.position).not.toEqual(VIEW.position);
});

describe("a place", () => {
  it("is as large as most of its splats, not as its strays", () => {
    const place = placeOf([...WALL, [900, 0, 0], [0, 900, 0]])!;
    expect(place.farM).toBeLessThan(3);
    expect(place.middle[2]).toBeCloseTo(-4);
    expect(placeOf([])).toBeNull();
  });

  // Why: with the garden behind the window counted in, one shoots through the
  // living room.
  it("is not made larger by a background far behind it", () => {
    const sky = Array.from({ length: WALL.length / 5 }, (_, i): Vector3 => {
      const turn = i * 2.4;
      return [40 * Math.cos(turn), i % 9, 40 * Math.sin(turn)];
    });
    const { farM } = placeOf([...WALL, ...sky])!;
    expect(farM / room.farM).toBeGreaterThan(0.8);
    expect(farM / room.farM).toBeLessThan(1.2);
  });

  // Why: a file may hold nothing but haze, and somebody must be able to move
  // in that too.
  it("is as large as its boxes when no splat is solid", () => {
    const place = placeOf(
      [],
      [
        { min: [0, 0, 0], max: [2, 2, 2] },
        { min: [2, 0, 0], max: [6, 1, 3] },
      ],
    )!;
    expect(place.middle).toEqual([3, 1, 1.5]);
    expect(place.farM).toBeCloseTo(Math.hypot(6, 2, 3) / 2);
    expect(pivotIn(place, START)).toBeGreaterThan(1);
    expect(goneTo(place, START, { x: 0, y: 0 }, KEEP)).toBeNull();
  });

  // Why: a walking pace crosses a bathroom in a second.
  it("is moved through as fast as its size allows", () => {
    const of = (farM: number): number => topSpeedIn({ ...room, farM });
    expect([of(0.5), of(5), of(100)]).toEqual([0.5, 1.5, 5]);
  });

  it("lets nobody get lost", () => {
    const place: Place = { ...room, middle: [0, 0, 0], farM: 2 };
    const near: PathPose = { ...VIEW, position: [5, 0, 0] };
    expect(kept(near, place)).toBe(near);
    expect(kept({ ...VIEW, position: [60, 0, 0] }, place).position).toEqual([
      6, 0, 0,
    ]);
  });
});

describe("what is pointed at", () => {
  it("is the wall, through a stray splat before it", () => {
    expect(hitBy([...WALL, [0, 0, -1]], [0, 0, 0], [0, 0, -1])).toBeCloseTo(4);
  });
  it("is nothing where there is nothing", () => {
    expect(hitBy(WALL, [0, 0, 0], [0, 0, 1])).toBeNull();
    expect(goneTo(room, turned(START, 3, 0), { x: 0, y: 0 }, KEEP)).toBeNull();
  });

  it("is faced from nearer by after a double tap", () => {
    const tap = { x: 0.3, y: 0.2 };
    const gone = goneTo(room, START, tap, KEEP)!;
    // The tapped point of the wall, 4 m away.
    const seen = seenIn(gone.view, [1.2, 0.8, -4])!;
    expect(seen.x).toBeCloseTo(0, 1);
    expect(seen.y).toBeCloseTo(0, 1);
    expect(gone.view.position[2]).toBeLessThan(-2);
    expect(gone.leftM).toBeCloseTo(Math.hypot(4, 1.2, 0.8) * 0.35, 1);
  });

  it("is what the place is turned round, never far away", () => {
    expect(pivotIn(room, START)).toBeCloseTo(4);
    const far = WALL.map(([x, y]): Vector3 => [x * 4, y * 4, -40]);
    expect(pivotIn(placeOf(far)!, START)).toBe(8);
  });
});

describe("the camera on its way", () => {
  it("gets there, and says so with the very view it goes to", () => {
    let at = START;
    for (let i = 0; i < 400 && at !== VIEW; i++)
      at = easedView(at, VIEW, 0.016);
    expect(at).toBe(VIEW);
  });
  it("turns the short way round", () => {
    const from = { ...START, yaw: 3 };
    const half = mixed(from, { ...START, yaw: -3 }, 0.5);
    expect(Math.abs(half.yaw)).toBeGreaterThan(3);
  });
});
