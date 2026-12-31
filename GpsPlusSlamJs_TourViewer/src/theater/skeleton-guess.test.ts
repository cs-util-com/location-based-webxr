/**
 * Why these tests matter: the guess is all that a person sees at first. A hand
 * that is taken for a hip, or a left for a right, costs more to put right than
 * no guess at all, and a point that is only made up has to say so.
 */
import { describe, expect, it } from "vitest";
import { DRAWN_FIGURES } from "../checks/theater-skeleton/drawn-figures";
import { drawn, oval, painted, rect } from "../test-support/figure-pixels";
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

  /** Someone stocky: a big head with large ears whose chin is before the chest,
   *  pads that are wider than the shoulders, a cloth between the legs, a broad
   *  blade over a guard in the right hand, and the left hand open. In one colour
   *  when `isPlain`. */
  function stocky(isPlain = false) {
    const skin = [150, 175, 80] as const;
    const cloth = isPlain ? skin : ([130, 80, 50] as const);
    const steel = isPlain ? skin : ([170, 170, 175] as const);
    return guessedIn(
      painted(480, 440, [
        // Legs, and the cloth that hangs between them.
        [skin, bar([200, 290], [185, 400], 42)],
        [skin, bar([280, 290], [295, 400], 42)],
        [skin, oval(178, 418, 34, 14)],
        [skin, oval(302, 418, 34, 14)],
        [cloth, rect(178, 160, 124, 150)],
        [cloth, bar([240, 300], [240, 345], 26)],
        // The arm with the blade: pad, arm, blade, guard, handle, fist.
        [skin, bar([180, 185], [158, 235], 36)],
        [skin, bar([158, 235], [105, 260], 34)],
        [steel, bar([82, 232], [50, 70], 26)],
        [steel, bar([60, 240], [108, 230], 8)],
        [cloth, bar([92, 260], [104, 315], 12)],
        [skin, oval(95, 262, 23, 23)],
        // The open hand: a sleeve, a palm, and long fingers.
        [skin, bar([300, 185], [338, 215], 36)],
        [cloth, bar([341, 220], [354, 246], 38)],
        [skin, oval(360, 268, 18, 16)],
        [skin, bar([366, 274], [376, 308], 20)],
        [skin, bar([353, 276], [345, 300], 10)],
        // Pads that reach up beside the chin.
        [cloth, oval(172, 156, 42, 44)],
        [cloth, oval(308, 156, 42, 44)],
        // The head: ears, and a jaw that ends on the chest.
        [skin, bar([125, 78], [355, 78], 22)],
        [skin, bar([165, 90], [315, 90], 24)],
        [skin, oval(240, 85, 56, 78)],
      ]),
    );
  }

  // Without this the ears made a jaw look like a neck: the neck sat on the
  // nose, the shoulders beside the mouth, and the arms and hips hung from there.
  it("finds the neck under a chin that is before the chest", () => {
    const { at, skeleton } = stocky();
    expect(isNear(at("neck"), [240, 162], 14)).toBe(true);
    expect(isNear(at("shoulderR"), [176, 168], 17)).toBe(true);
    expect(isNear(at("shoulderL"), [304, 168], 17)).toBe(true);
    expect(isUnsure(skeleton, "neck")).toBe(false);
  });

  // A blade as broad as an arm was taken for the arm, and the hand was on it or
  // on its guard: the wrist bent in the middle of the sword.
  it("has the hand in the fist under the guard of a broad blade", () => {
    const { at, skeleton } = stocky();
    expect(isNear(at("handR"), [95, 262], 16)).toBe(true);
    expect(isNear(at("elbowR"), [158, 232], 17)).toBe(true);
    expect(skeleton.limbs.armR.swings).toBe(false);
  });

  // The same without any colour: the fist is found by the outline alone.
  it("finds that fist in a plain outline too", () => {
    expect(isNear(stocky(true).at("handR"), [95, 262], 16)).toBe(true);
  });

  // The far end of the arm is a finger, and a wrist there moves the palm like
  // one more joint.
  it("has the hand in the palm and not at the end of a finger", () => {
    const { at } = stocky();
    expect(isNear(at("handL"), [363, 278], 10)).toBe(true);
    expect(isNear(at("elbowL"), [338, 216], 17)).toBe(true);
  });

  // The gap beside a cloth was taken for the place where the legs part: the
  // hips were aside of the middle and too low or, with a wrong neck, too high.
  it("has the hips under the belt over a cloth between the legs", () => {
    const { at, skeleton } = stocky();
    expect(isNear(at("hips"), [240, 278], 17)).toBe(true);
    expect(isUnsure(skeleton, "hips")).toBe(true);
  });

  // A whole arm in the colour of the face is no patch of a hand: its middle is
  // the elbow.
  it("leaves the hand at the end of an arm that has the face's colour", () => {
    const { at } = guessed("robot");
    expect(isNear(at("handR"), [70, 545], 25)).toBe(true);
    expect(isNear(at("handL"), [330, 545], 25)).toBe(true);
  });
});
