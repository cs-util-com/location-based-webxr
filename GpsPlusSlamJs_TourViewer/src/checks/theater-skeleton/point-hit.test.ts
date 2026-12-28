/**
 * Why these tests matter: a press while the first figure is still being
 * fetched must not break the page, and a thumb between two points must take
 * the one it is on.
 */
import { expect, it } from "vitest";
import { madeSkeleton } from "../../test-support/made-skeleton";
import { POINTS } from "../../theater/skeleton";
import { skeletonHit } from "./point-hit";

const PX = 1000;
const { points: spots } = madeSkeleton();
const points = new Map(
  POINTS.map((name) => {
    const [x, y] = spots[name];
    return [name, { x: x * PX, y: y * PX }] as const;
  }),
);
const hit = (x: number, y: number, isTouch = true) =>
  skeletonHit(points, { x, y }, isTouch);

it("hits nothing while there is no figure", () => {
  expect(skeletonHit(new Map(), { x: 100, y: 100 }, true)).toBeNull();
});

it("takes the nearest point, a finger from further away than a mouse", () => {
  // The right hip joint is at -50, 550 and the hips at 0, 580.
  expect(hit(-30, 560)).toEqual({ is: "point", name: "hipR" });
  expect(hit(-15, 575)).toEqual({ is: "point", name: "hips" });
  expect(hit(-160, 575)).toEqual({ is: "point", name: "handR" });
  expect(hit(-160, 575, false)).toBeNull();
});

it("takes a limb between its points, and the ground beside it", () => {
  expect(hit(-65, 865)).toEqual({ is: "limb", name: "legR" });
  expect(hit(-65, 865, false)).toEqual({ is: "limb", name: "legR" });
  expect(hit(-120, 865)).toBeNull();
});
