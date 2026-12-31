/**
 * Why these tests matter: a person sets each point once. A hip joint that
 * stays behind when the hips are moved, or a leg that is before and behind the
 * other one at once, is work done twice.
 */
import { describe, expect, it } from "vitest";
import { madeSkeleton } from "../test-support/made-skeleton";
import { plainHeld, withHeld, withLimb, withPoint } from "./skeleton";

describe("a moved point", () => {
  it("takes both hip joints along with the hips, also one set by hand", () => {
    const own = withPoint(madeSkeleton(), "hipL", [0.11, 0.6], 0.8);
    const { points, sure } = withPoint(own, "hips", [0.05, 0.5], 0.8);
    expect(points.hips).toEqual([0.05, 0.5]);
    expect(points.hipR).toEqual([0, 0.47]);
    expect(points.hipL).toEqual([0.16, 0.52]);
    expect(points.kneeL).toEqual(own.points.kneeL);
    expect(sure.hips).toBe(1);
  });

  it("moves a hip joint alone", () => {
    const before = madeSkeleton();
    const { points } = withPoint(before, "hipR", [-0.1, 0.6], 0.8);
    expect(points).toEqual({ ...before.points, hipR: [-0.1, 0.6] });
  });

  it("stays in the picture, and what goes along keeps its distance", () => {
    const before = madeSkeleton();
    const { points } = withPoint(before, "hips", [9, 9], 0.4);
    expect(points.hipL[0]).toBeCloseTo(0.2, 6);
    expect(points.hips[1]).toBeCloseTo(1, 6);
    expect(points.hips[0] - points.hipR[0]).toBeCloseTo(0.05, 6);
  });
});

it("puts one leg behind when the other one comes before it", () => {
  const { limbs } = withLimb(madeSkeleton(), "legR", { front: true });
  expect([limbs.legR.front, limbs.legL.front]).toEqual([true, false]);
  const arms = withLimb(madeSkeleton(), "armR", { front: false }).limbs;
  expect([arms.armR.front, arms.armL.front]).toEqual([false, true]);
});

// Why: a thing in a hand holds the arm still by itself, and that is no word of a
// person about the arm. One that a person said goes with the next one.
it("knows a limb that a person holds still from one that is so by itself", () => {
  const still = withLimb(madeSkeleton(), "armR", { swings: false });
  expect(still.limbs.armR.isHeldStill).toBe(true);
  expect(withLimb(still, "armR", { front: false }).limbs.armR.isHeldStill).toBe(
    true,
  );
  const thing = plainHeld(still, "R");
  expect(withHeld(still, "R", thing).limbs.armR.isHeldStill).toBe(true);
  const free = withLimb(still, "armR", { swings: true });
  expect(free.limbs.armR).toEqual(madeSkeleton().limbs.armR);
  const { armR } = withHeld(free, "R", thing).limbs;
  expect(armR).toEqual({ ...free.limbs.armR, swings: false });
});
