/**
 * Why these tests matter: a staff that is found spares a person the setting of
 * three points, and a robe or a hat that is taken for one goes stiff, which
 * nobody would know how to put right.
 */
import { expect, it } from "vitest";
import { DRAWN_FIGURES } from "../checks/theater-skeleton/drawn-figures";
import { BUILT_IN_OUTLINES } from "../test-support/built-in-outlines";
import { mageSkeleton } from "../test-support/set-skeletons";
import { cutTo, pixelsOfDrawn } from "../test-support/shape-pixels";
import { groundOf } from "./figure-ground";
import { withGuessedHeld } from "./held-guess";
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
