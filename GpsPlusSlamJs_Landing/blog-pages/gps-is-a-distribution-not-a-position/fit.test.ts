import { describe, expect, it } from "vitest";

import { fitTrack, middleOf, toPark, type Reading } from "./fit";
import { V, type Point } from "./geometry";

// Why these tests matter: the page explains the alignment and the median with
// these numbers, live. If they were wrong, the picture would teach a mistake.

const POSE = { turn: 0.95, shift: V(40, 55) };
const WALK = Array.from({ length: 20 }, (_, i) => V(i * 0.8, (i * 0.3) ** 2));
const readingsAt = (places: readonly Point[]): Reading[] =>
  places.map((local) => ({ ...toPark(local, POSE), local, age: 0 }));

describe("fitTrack", () => {
  it("finds the turn and the shift of a walk without noise", () => {
    const fit = fitTrack(readingsAt(WALK), 2);
    expect(fit.turn).toBeCloseTo(POSE.turn, 9);
    expect(fit.shift.x).toBeCloseTo(POSE.shift.x, 9);
    expect(fit.shift.y).toBeCloseTo(POSE.shift.y, 9);
  });

  it("knows no direction from one spot, and more the longer the walk", () => {
    const spreadOf = (places: readonly Point[]) =>
      fitTrack(readingsAt(places), 2).spread;
    expect(spreadOf(WALK.map(() => V(1, 2)))).toBe(Math.PI);
    expect(spreadOf(WALK)).toBeLessThan(spreadOf(WALK.slice(0, 6)));
  });
});

describe("middleOf", () => {
  it("lets one stray reading move the mean but not the median", () => {
    const good = [V(0, 0), V(1, -1), V(-1, 1), V(0.5, 0.5)];
    const near = middleOf([...good, V(0, 1)]);
    const far = middleOf([...good, V(0, 100)]);
    expect(far.mean.y - near.mean.y).toBeCloseTo(99 / 5, 9);
    expect(far.median).toEqual(near.median);
  });
});
