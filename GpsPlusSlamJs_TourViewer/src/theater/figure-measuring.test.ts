/**
 * Why these tests matter: a page measures a figure between two frames. On a
 * slow phone each look at the mesh takes milliseconds, and a hundred of them at
 * once let the page stand still under a finger.
 */
import { expect, it, vi } from "vitest";
import { standingFigure, stepFigure } from "../test-support/step-figure";
import type * as FigureBend from "./figure-bend";
import { groundOf } from "./figure-ground";
import { measureLimits, measureOwn, measureStep } from "./figure-player";
import { createSkin } from "./figure-skin";
import { planSheet } from "./library-sheet";
import { stickOf, withHeld } from "./skeleton";
import { guessSkeleton } from "./skeleton-guess";
import { seenStep, stepSkeleton } from "./step-guess";
import { createStepSkin } from "./step-skin";

let looks = 0;
vi.mock("./figure-bend", async (original) => {
  const all = await original<typeof FigureBend>();
  return {
    ...all,
    bendFigure: (...given: Parameters<typeof all.bendFigure>) => {
      looks++;
      all.bendFigure(...given);
    },
  };
});

/** The most looks without a rest, and what came out. */
function mostAtOnce<T>(measuring: Generator<undefined, T>) {
  let most = 0;
  for (;;) {
    looks = 0;
    const { done, value } = measuring.next();
    most = Math.max(most, looks);
    if (done) return { most, value };
  }
}

const pixels = standingFigure();
const { layout, sure } = planSheet([pixels])!;
const guess = guessSkeleton(pixels, layout, sure);
const SWORD = stickOf([-0.19, 0.56], [-0.3, 0.2]);

it.each([
  { name: "with empty hands", skeleton: guess },
  { name: "with a sword", skeleton: withHeld(guess, "R", SWORD) },
])("rests after about twenty looks: $name", ({ skeleton }) => {
  const { limbs } = skeleton;
  const skin = createSkin(groundOf(pixels), skeleton);
  const { most, value } = mostAtOnce(measureLimits(skin, limbs, 1.8));
  expect(most).toBeGreaterThan(10);
  expect(most).toBeLessThanOrEqual(24);
  expect(
    mostAtOnce(measureOwn(skin, 1.8, value, "strike")).most,
  ).toBeLessThanOrEqual(24);
  const seen = seenStep(stepFigure())!;
  const step = stepSkeleton(seen, skeleton, { high: 1, above: 0 });
  const stepSkin = createStepSkin(seen.ground, step.skeleton);
  expect(
    mostAtOnce(measureStep(stepSkin, step.feet, limbs, 1.8, value)).most,
  ).toBeLessThanOrEqual(24);
});
