/**
 * Why these tests matter: what a figure wears hangs before its legs. Where the
 * nearer leg lies over it, or two legs that pass each other fold it into itself,
 * the cloth looks torn.
 */
import { describe, expect, it } from "vitest";
import { madeSkeleton } from "../test-support/made-skeleton";
import { stepFigure } from "../test-support/step-figure";
import { AT_REST, bendFigure, strainOf } from "./figure-bend";
import { HIDDEN, STRENGTH } from "./figure-player";
import { walkPose } from "./figure-walk";
import { geometryOf } from "./posed-figure";
import { SIDES } from "./skeleton";
import { seenStep, stepSkeleton } from "./step-guess";
import { createStepSkin } from "./step-skin";

/** A skirt, one to the knees and a coat. */
const LONG = [30, 50, 80];

const stepIn = (skirt: number) => {
  const seen = seenStep(stepFigure({ rear: -0.2, front: 0.35, skirt }))!;
  const { skeleton, feet, clothes } = stepSkeleton(seen, madeSkeleton(), {
    ...{ high: 1, above: 0 },
  });
  const skin = createStepSkin(seen.ground, skeleton, clothes);
  const heightOf = (side: "R" | "L") => 1 - clothes.out[side][1] - skin.below;
  /** Points about the middle of a leg, from so far to so far over the place
   *  where it comes out. */
  const about = (side: "R" | "L", from: number, to: number): number[] =>
    Array.from({ length: skin.count }, (_, i) => i).filter(
      (i) =>
        Math.abs(skin.x[i]! - clothes.out[side][0]) < 0.03 &&
        skin.y[i]! - heightOf(side) >= from &&
        skin.y[i]! - heightOf(side) <= to,
    );
  return { skin, skeleton, feet, about };
};

describe.each(LONG)("under clothes %d pixels long", (skirt) => {
  const { skin, skeleton, feet, about } = stepIn(skirt);

  it("both legs lie behind the cloth, the farther one behind the nearer", () => {
    const { aheadZ, awayZ } = geometryOf(skin, skeleton.limbs, {
      uvOf: (x, y) => [x, y],
    });
    const zOf = (z: Float32Array, side: "R" | "L", from: number, to: number) =>
      about(side, from, to).map((i) => z[i]!);
    const cloth = SIDES.flatMap((side) => zOf(aheadZ, side, 0, 0.04));
    const [near, far] = SIDES.map((side) => zOf(aheadZ, side, -0.09, -0.04));
    expect(Math.min(...cloth)).toBeGreaterThan(Math.max(...near!));
    expect(Math.min(...near!)).toBeGreaterThan(Math.max(...far!));
    const behind = SIDES.map((side) => zOf(awayZ, side, -0.09, -0.04));
    expect(Math.max(...behind[0]!)).toBeLessThan(Math.min(...behind[1]!));
  });

  // Why: a mesh that folds more makes the whole walk calmer.
  it("legs that pass each other hardly fold it, at the wild end", () => {
    const at = new Float32Array(2 * skin.count);
    let most = 0;
    for (let second = 0; second < 8; second += 0.1) {
      const walk = walkPose(skin, {
        ...{ seed: 41, second, heading: Math.PI / 2, feet },
        ...{ strength: STRENGTH.most, legs: 1, upper: 1, narrow: 0 },
        swings: { armR: 1, armL: 1, legR: 1, legL: 1 },
      });
      bendFigure(skin, { ...AT_REST, walk }, at);
      most = Math.max(most, strainOf(skin, at).seams.folded);
    }
    expect(most).toBeLessThan(HIDDEN.folded);
  });
});
