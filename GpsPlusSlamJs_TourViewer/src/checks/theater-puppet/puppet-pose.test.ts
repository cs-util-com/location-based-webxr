/**
 * Why these tests matter: a sign that is wrong here lets the shadow of the
 * figure fly with it.
 */
import { Quaternion, Vector3 } from "three";
import { expect, it } from "vitest";
import { placedOf } from "./puppet-pose";
import type { PuppetState } from "../../theater/puppet-walk";

const SIZE = { sizeM: 0.3, headM: 0.24 };
const state: PuppetState = {
  ...{ feet: [1, 0.7, 2], groundY: 0.45, isKnown: true, doing: "flying" },
  ...{ yaw: 0.5, squash: 0, strayM: 0 },
};

it("keeps the shadow on the ground below a figure in the air", () => {
  const { feet, head } = placedOf(state, SIZE);
  expect(feet).toEqual([1, 0.45, 2]);
  expect(head.position[1]).toBeCloseTo(0.24 + 0.25);
});

it("stands where it is while no ground is known", () => {
  expect(placedOf({ ...state, groundY: null }, SIZE).feet[1]).toBe(0.7);
});

it("lowers the head and lets it look down in a duck", () => {
  const ducked = { ...state, feet: [1, 0.45, 2] as const, squash: 1, yaw: 0 };
  const { head } = placedOf(ducked, SIZE);
  expect(head.position[1]).toBeLessThan(0.7 * 0.24);
  const looks = new Vector3(0, 0, -1).applyQuaternion(
    new Quaternion(...head.rotation),
  );
  expect(looks.y).toBeLessThan(-0.3);
});
