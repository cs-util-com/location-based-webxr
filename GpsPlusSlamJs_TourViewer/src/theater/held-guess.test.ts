/**
 * Why these tests matter: a staff that is found spares a person the setting of
 * three points, and a robe or a hat that is taken for one goes stiff, which
 * nobody would know how to put right.
 */
import { expect, it } from "vitest";
import { DRAWN_FIGURES } from "../checks/theater-skeleton/drawn-figures";
import { BUILT_IN_OUTLINES } from "../test-support/built-in-outlines";
import { drawn as picture, rect } from "../test-support/figure-pixels";
import { mageSkeleton } from "../test-support/set-skeletons";
import { cutTo, pixelsOfDrawn } from "../test-support/shape-pixels";
import { groundOf } from "./figure-ground";
import { guessHeld, withGuessedHeld } from "./held-guess";
import { planSheet } from "./library-sheet";
import { withHeld } from "./skeleton";
import { guessSkeleton } from "./skeleton-guess";

const drawn = DRAWN_FIGURES.map((figure) => {
  const whole = pixelsOfDrawn(figure);
  const { box, layout, sure } = planSheet([whole])!;
  return { id: figure.id, pixels: cutTo(whole, box), layout, sure };
});

it("finds the staff for a skeleton from before, but not against a person", () => {
  const { pixels } = drawn.find(({ id }) => id === "mage")!;
  const ground = groundOf(pixels);
  const { held, limbs } = withGuessedHeld(ground, mageSkeleton());
  expect(Object.keys(held!)).toEqual(["L"]);
  const ends = [held!.L!.end, held!.L!.tip].sort((a, b) => a[1] - b[1]);
  expect(ends[0]![0]).toBeCloseTo(0.227, 2);
  expect(ends[0]![1]).toBeLessThan(0.12);
  expect(ends[1]![1]).toBeGreaterThan(0.97);
  expect(limbs.armL.swings).toBe(false);
  const nothing = withHeld(mageSkeleton(), "L", null);
  expect(withGuessedHeld(ground, nothing)).toBe(nothing);
});

it("finds nothing on figures that show no such thing", () => {
  const others = [
    ...BUILT_IN_OUTLINES.map((one) => ({ ...one, sure: "neck" as const })),
    ...drawn.filter(({ id }) => id !== "mage"),
  ];
  for (const { id, pixels, layout, sure } of others) {
    expect(guessSkeleton(pixels, layout, sure).held, id).toEqual({});
  }
});

/** A body with the left hand at its side, half way down, and what is beside it.
 *  400 by 400: the body reaches from -0.15 to 0.15. */
const besideBody = (...shapes: readonly ReturnType<typeof rect>[]) => {
  const { points } = mageSkeleton();
  const arm = { shoulderL: [0.1, 0.2], elbowL: [0.13, 0.36] } as const;
  return guessHeld(
    groundOf(picture(400, 400, [rect(140, 40, 120, 360), ...shapes])),
    { points: { ...points, ...arm, handL: [0.16, 0.5125] } },
  );
};

// A sword on the back shows its hilt on the far side of the body. Taken for one
// thing with the blade in the hand, the whole body between them went stiff.
it("ends a blade in the hand, whatever is on its line across the body", () => {
  const blade = rect(260, 200, 110, 10);
  const { L } = besideBody(blade, rect(90, 200, 50, 10));
  expect(Math.max(L!.tip[0], L!.end[0])).toBeCloseTo(0.42, 1);
  expect(Math.min(L!.tip[0], L!.end[0])).toBeGreaterThan(0.1);
});

// Fringes of a robe hang beside a hand, thin and a little too short.
it("takes no fringe beside a hand for a stick", () => {
  const sleeve = rect(260, 185, 24, 40);
  const fringe = (long: number) => rect(284, 203, long, 4);
  expect(besideBody(sleeve, fringe(24))).toEqual({});
  expect(Object.keys(besideBody(sleeve, fringe(60)))).toEqual(["L"]);
});
