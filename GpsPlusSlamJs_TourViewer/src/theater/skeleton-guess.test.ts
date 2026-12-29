/**
 * Why these tests matter: the guess is all that a person sees at first. A hand
 * that is taken for a hip, or a left for a right, costs more to put right than
 * no guess at all, and a point that is only made up has to say so.
 */
import { describe, expect, it } from "vitest";
import { DRAWN_FIGURES } from "../checks/theater-skeleton/drawn-figures";
import { cutTo, pixelsOfDrawn } from "../test-support/shape-pixels";
import { mageSkeleton } from "../test-support/set-skeletons";
import { planSheet } from "./library-sheet";
import { isUnsure, type PointName } from "./skeleton";
import { guessSkeleton } from "./skeleton-guess";

function guessed(id: string) {
  const figure = DRAWN_FIGURES.find((one) => one.id === id)!;
  const whole = pixelsOfDrawn(figure);
  const { box, layout, sure } = planSheet([whole])!;
  const skeleton = guessSkeleton(cutTo(whole, box), layout, sure);
  /** In pixels of the drawing. */
  const at = (name: PointName) => {
    const [x, y] = skeleton.points[name];
    return [x * box.h + box.x + box.w / 2, y * box.h + box.y] as const;
  };
  return { skeleton, at };
}

const isNear = (
  [x, y]: readonly [number, number],
  [tx, ty]: readonly [number, number],
  px: number,
): boolean => Math.hypot(x - tx, y - ty) <= px;

describe("the guessed skeleton", () => {
  it("finds the arms of a figure that holds them away from its body", () => {
    const { at, skeleton } = guessed("arms-apart");
    for (const [side, way] of [
      ["R", -1],
      ["L", 1],
    ] as const) {
      expect(isNear(at(`hand${side}`), [200 + way * 152, 455], 30)).toBe(true);
      expect(isNear(at(`elbow${side}`), [200 + way * 108, 345], 40)).toBe(true);
      expect(isNear(at(`foot${side}`), [200 + way * 50, 760], 35)).toBe(true);
      expect(skeleton.limbs[`arm${side}`].swings).toBe(true);
      expect(isUnsure(skeleton, `hand${side}`)).toBe(false);
    }
  });

  it("says that the legs under a robe are made up", () => {
    const { skeleton } = guessed("robe");
    for (const name of ["hips", "kneeR", "footL"] as const) {
      expect(isUnsure(skeleton, name)).toBe(true);
    }
  });

  it("lets an arm rest that lies on the body or holds something", () => {
    const { limbs } = guessed("guard").skeleton;
    expect([limbs.armR.swings, limbs.armL.swings]).toEqual([false, false]);
  });

  // The drawn mage stands for a figure whose skeleton was set by hand: what is
  // measured on it says something only while the two fit.
  it("is near the skeleton set by hand on the figure with a staff", () => {
    const { points } = guessed("mage").skeleton;
    const own = mageSkeleton().points;
    for (const name of ["crown", "neck", "handR", "handL", "footL"] as const) {
      expect(isNear(points[name], own[name], 0.02), name).toBe(true);
    }
  });
});
