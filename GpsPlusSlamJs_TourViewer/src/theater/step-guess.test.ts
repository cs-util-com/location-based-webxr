/**
 * Why these tests matter: nobody sets the points of the second drawing. A foot
 * whose ankle or tilt is read wrongly walks on its edge, and a drawing that is
 * no step to the right would walk backwards or tangle its legs.
 */
import { describe, expect, it } from "vitest";
import { madeSkeleton } from "../test-support/made-skeleton";
import {
  DRAWN_ANKLES,
  standingFigure,
  STEP_PICTURE,
  stepFigure,
} from "../test-support/step-figure";
import type { Pixels } from "./figure-picture";
import { SIDES } from "./skeleton";
import { seenStep, stepSkeleton } from "./step-guess";

const { w, h } = STEP_PICTURE;
const AS_IT_IS = { high: 1, above: 0 };
const skeletonOf = (pixels: Pixels) =>
  stepSkeleton(seenStep(pixels)!, madeSkeleton(), AS_IT_IS);

describe("the feet of a step", () => {
  it.each([
    { name: "flat", rear: 0, front: 0 },
    { name: "on toes and heel", rear: -0.3, front: 0.35 },
    { name: "one flat, one on its heel", rear: 0, front: 0.25 },
  ])("are found with their tilt: $name", ({ rear, front }) => {
    const { skeleton, feet } = skeletonOf(stepFigure({ rear, front }));
    for (const side of SIDES) {
      const [x, y] = skeleton.points[`foot${side}`];
      const [ax, ay] = DRAWN_ANKLES[side];
      expect(Math.abs(x - (ax - w / 2) / h)).toBeLessThan(0.05);
      expect(Math.abs(y - ay / h)).toBeLessThan(0.045);
    }
    expect(Math.abs(feet.R.tip - rear)).toBeLessThan(0.15);
    expect(Math.abs(feet.L.tip - front)).toBeLessThan(0.15);
  });
});

// Why: a leg that turns inside of a skirt pulls the cloth along.
it("lets the legs begin where they come out of a skirt", () => {
  const [bare, skirted] = [0, 60].map(
    (skirt) => skeletonOf(stepFigure({ skirt })).skeleton.points.hipR[1],
  );
  expect(skirted! - bare!).toBeGreaterThan(0.03);
});

// Why: a staff that goes with the arm alone bends like cloth.
it("keeps what the hand holds, as the drawing shows it", () => {
  const { held } = skeletonOf(stepFigure({ hasStaff: true })).skeleton;
  expect(held?.R).toBeUndefined();
  const { end, tip } = held!.L!;
  expect(Math.abs(end[0] - tip[0])).toBeLessThan(0.02);
  expect(Math.abs(end[1] - tip[1])).toBeGreaterThan(0.45);
  expect(skeletonOf(stepFigure()).skeleton.held).toEqual({});
});

// Why: then the picture from the front is used, which always works.
describe("no walk is made of", () => {
  const flipped = ({ data, width, height }: Pixels): Pixels => ({
    ...{ width, height },
    data: data.map((_, i) => {
      const [p, k] = [i >> 2, i & 3];
      const x = width - 1 - (p % width);
      return data[(Math.floor(p / width) * width + x) * 4 + k]!;
    }),
  });
  it.each([
    { name: "somebody who stands", pixels: standingFigure() },
    { name: "a step to the left", pixels: flipped(stepFigure()) },
    { name: "a robe to the ground", pixels: stepFigure({ skirt: 170 }) },
    { name: "a robe to the ankles", pixels: stepFigure({ skirt: 108 }) },
    {
      name: "a robe over feet that are one on the ground",
      pixels: stepFigure({ skirt: 92, joined: 24 }),
    },
    {
      name: "an empty picture",
      pixels: { width: 9, height: 9, data: new Uint8ClampedArray(324) },
    },
  ])("$name", ({ pixels }) => expect(seenStep(pixels)).toBeNull());
});
