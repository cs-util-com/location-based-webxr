/**
 * Why these tests matter: a page measures a figure between two frames. On a
 * slow phone each look at the mesh takes milliseconds, and a hundred of them at
 * once let the page stand still under a finger.
 */
import { describe, expect, it, vi } from "vitest";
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

describe.each([
  { name: "with empty hands", skeleton: guess, laden: [] },
  {
    ...{ name: "with a sword", laden: ["R"] },
    skeleton: withHeld(guess, "R", SWORD),
  },
])("a figure $name", ({ skeleton, laden }) => {
  const { limbs } = skeleton;
  const skin = createSkin(groundOf(pixels), skeleton);
  // Measured once for all of them: it takes a second.
  const { most, value } = mostAtOnce(measureLimits(skin, limbs, 1.8));

  it("rests after about twenty looks", () => {
    expect(most).toBeGreaterThan(10);
    expect(most).toBeLessThanOrEqual(24);
  });

  it("rests as often with the drawing of a movement", () => {
    const own = mostAtOnce(measureOwn(skin, 1.8, value, "strike"));
    expect(own.most).toBeLessThanOrEqual(24);
  });

  it("rests as often with the drawing of a step", () => {
    const seen = seenStep(stepFigure())!;
    const step = stepSkeleton(seen, skeleton, { high: 1, above: 0 });
    const stepSkin = createStepSkin(seen.ground, step.skeleton);
    const own = mostAtOnce(measureStep(stepSkin, step.feet, limbs, 1.8, value));
    expect(own.most).toBeLessThanOrEqual(24);
  });

  // Why: an arm with something in its hand swings a little in a walk, and not
  // like an empty one.
  it("is known by what it holds", () => {
    expect(value.arms.laden).toEqual(laden);
  });
});
