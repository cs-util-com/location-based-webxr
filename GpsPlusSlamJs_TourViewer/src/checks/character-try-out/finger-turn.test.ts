/**
 * Why these tests matter: a second finger that lands or leaves must never
 * make the figure jump, and a finger that the browser takes away must let it
 * go, or it stays bent for good.
 */
import { describe, expect, it } from "vitest";
import type { GestureEvent } from "../../ar-edit/ar-gesture";
import { createFingerTurn } from "./finger-turn";
import { LIMITS } from "./head-angles";

const down = (id: number, x: number, y: number): GestureEvent => ({
  kind: "down",
  touch: { id, x, y },
  timeMs: 0,
  on: { part: null, itemId: null },
});
const move = (...touches: [number, number, number][]): GestureEvent => ({
  kind: "move",
  touches: touches.map(([id, x, y]) => ({ id, x, y })),
});
const up = (id: number): GestureEvent => ({ kind: "up", id, timeMs: 0 });

/** The head is above 200 px, and the figure is 400 px tall. */
const fingers = () =>
  createFingerTurn({
    partAt: (y) => (y < 200 ? "head" : "body"),
    spanPx: () => 400,
  });

describe("fingers on the figure", () => {
  it("hold it only while one is down", () => {
    const turn = fingers();
    expect(turn.held()).toBeNull();
    turn.send(down(1, 100, 100));
    expect(turn.held()).toEqual({ yaw: 0, pitch: 0, roll: 0 });
    turn.send(up(1));
    expect(turn.held()).toBeNull();
  });

  it("turn the head or the whole figure, as they land", () => {
    const turn = fingers();
    turn.send(down(1, 100, 100));
    turn.send(move([1, 400, 100]));
    expect(turn.held()!.yaw).toBeCloseTo(LIMITS.headYaw, 9);
    turn.send(up(1));
    turn.send(down(2, 100, 300));
    turn.send(move([2, 400, 300]));
    expect(turn.held()!.yaw).toBeCloseTo(Math.PI, 9);
  });

  it("tilt the head when two turn, the way they turn", () => {
    const turn = fingers();
    turn.send(down(1, 100, 100));
    turn.send(down(2, 200, 100));
    // The right one goes down: clockwise.
    turn.send(move([2, 200, 120]));
    expect(turn.held()!.roll).toBeCloseTo(Math.atan2(20, 100), 6);
  });

  it("do not make it jump when the second one lands or leaves", () => {
    const turn = fingers();
    turn.send(down(1, 100, 100));
    turn.send(move([1, 130, 110]));
    const before = turn.held();
    turn.send(down(2, 10, 390));
    expect(turn.held()).toEqual(before);
    turn.send(move([1, 120, 100], [2, 20, 380]));
    const twisted = turn.held();
    turn.send({ kind: "cancel", id: 1 });
    expect(turn.held()).toEqual(twisted);
    turn.send({ kind: "cancel", id: 2 });
    expect(turn.held()).toBeNull();
  });
});
