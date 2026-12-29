/**
 * Why these tests matter: the guess is all that a person sees at first. A hand
 * that is taken for a hip, or a left for a right, costs more to put right than
 * no guess at all, and a point that is only made up has to say so.
 */
import { describe, expect, it } from "vitest";
import { DRAWN_FIGURES } from "../checks/theater-skeleton/drawn-figures";
import { drawn, oval, rect } from "../test-support/figure-pixels";
import { cutTo, pixelsOfDrawn } from "../test-support/shape-pixels";
import { mageSkeleton } from "../test-support/set-skeletons";
import { toLine } from "./figure-ground";
import type { Pixels } from "./figure-picture";
import { planSheet } from "./library-sheet";
import { isUnsure, type PointName } from "./skeleton";
import { guessSkeleton } from "./skeleton-guess";

const guessed = (id: string) =>
  guessedIn(pixelsOfDrawn(DRAWN_FIGURES.find((one) => one.id === id)!));

function guessedIn(whole: Pixels) {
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

  type Shapes = Parameters<typeof drawn>[2];
  /** Thick, from one place to another. */
  const bar =
    (
      [ax, ay]: readonly [number, number],
      [bx, by]: readonly [number, number],
      wide: number,
    ): Shapes[number] =>
    (x, y) =>
      toLine([x, y], [ax, ay], [bx, by]) <= wide / 2;
  /** Someone whose hair hides the neck, out of the middle of the picture as one
   *  is that holds something at one side, with what else is given. */
  const aside = (...others: Shapes): Pixels =>
    drawn(600, 410, [
      oval(380, 60, 55, 55),
      rect(325, 60, 110, 60),
      rect(315, 95, 130, 130),
      rect(315, 220, 55, 185),
      rect(390, 220, 55, 185),
      ...others,
    ]);

  // What a figure holds at one side moves it out of the middle of its picture.
  // The whole skeleton stood beside the figure then.
  it.each([
    [
      "a sword",
      [bar([318, 130], [290, 225], 26), bar([288, 225], [110, 345], 12)],
    ],
    ["a shield", [oval(260, 190, 75, 100)]],
    [
      "a staff",
      [
        bar([318, 130], [280, 170], 26),
        bar([275, 20], [275, 405], 10),
        oval(275, 24, 24, 22),
      ],
    ],
  ])("stands in the figure and not beside it that has %s", (_, others) => {
    const { at } = guessedIn(aside(...others));
    expect(isNear(at("crown"), [380, 5], 15)).toBe(true);
    expect(isNear(at("neck"), [380, 75], 30)).toBe(true);
    expect(isNear(at("hips"), [380, 210], 35)).toBe(true);
    expect(isNear(at("footR"), [342, 385], 25)).toBe(true);
    expect(isNear(at("footL"), [418, 385], 25)).toBe(true);
  });

  // The gap between two arms goes on where that between the legs ends. Taken
  // for one, the hips were in the chest.
  it("has its hips under the belt when the arms stand far apart", () => {
    const { at } = guessedIn(
      drawn(400, 400, [
        oval(200, 40, 28, 34),
        rect(188, 60, 24, 30),
        rect(150, 82, 100, 126),
        // A cloth hangs between the legs, a little beside the middle.
        rect(186, 200, 10, 90),
        bar([158, 95], [90, 230], 26),
        bar([242, 95], [310, 230], 26),
        bar([165, 200], [140, 390], 34),
        bar([235, 200], [260, 390], 34),
      ]),
    );
    expect(at("hips")[1]).toBeGreaterThan(180);
    expect(at("hips")[1]).toBeLessThan(240);
  });

  // A coat hides where the legs part. With the hips at its hem only the shoes
  // walked.
  it("has its hips in the body and not at the hem of a coat", () => {
    const { at } = guessedIn(
      drawn(400, 400, [
        oval(200, 40, 28, 34),
        rect(188, 60, 24, 30),
        rect(150, 82, 100, 240),
        rect(158, 300, 30, 95),
        rect(212, 300, 30, 95),
      ]),
    );
    expect(at("hips")[1]).toBeGreaterThan(185);
    expect(at("hips")[1]).toBeLessThan(250);
    expect(isNear(at("footR"), [173, 380], 25)).toBe(true);
  });

  // Large ears are as wide as shoulders. The neck went up into the face.
  it("keeps the neck that was seen under large ears", () => {
    const { at } = guessedIn(
      drawn(400, 400, [
        oval(200, 70, 48, 62),
        bar([100, 60], [300, 60], 24),
        rect(186, 125, 28, 30),
        rect(150, 148, 100, 130),
        rect(155, 270, 35, 120),
        rect(210, 270, 35, 120),
      ]),
    );
    expect(at("neck")[1]).toBeGreaterThan(120);
  });

  // A wide sleeve hangs lower than the hand that holds the staff over it, and
  // was taken for the hand: the staff was found by nobody then.
  it("has the hand on a staff over a wide sleeve", () => {
    const { at, skeleton } = guessedIn(
      drawn(400, 400, [
        oval(200, 40, 28, 34),
        rect(188, 60, 24, 30),
        rect(140, 82, 120, 310),
        bar([245, 100], [312, 150], 30),
        // The sleeve.
        rect(258, 120, 54, 110),
        bar([318, 30], [318, 395], 9),
        oval(318, 150, 11, 11),
      ]),
    );
    expect(isNear(at("handL"), [318, 152], 24)).toBe(true);
    expect(Object.keys(skeleton.held!)).toEqual(["L"]);
  });
});
