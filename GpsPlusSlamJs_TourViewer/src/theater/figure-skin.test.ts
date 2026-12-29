/**
 * Why these tests matter: two legs with a slit between them that share one
 * point of the mesh pull each other's trousers into a web, and a mesh that
 * falls into pieces where the picture does not is a figure that tears.
 */
import { describe, expect, it } from "vitest";
import { DRAWN_FIGURES } from "../checks/theater-skeleton/drawn-figures";
import { drawn, rect } from "../test-support/figure-pixels";
import { madeSkeleton } from "../test-support/made-skeleton";
import { cutTo, pixelsOfDrawn } from "../test-support/shape-pixels";
import { groundOf } from "./figure-ground";
import type { Pixels } from "./figure-picture";
import { BONE, createSkin, MOST_BONES, type FigureSkin } from "./figure-skin";
import { planSheet } from "./library-sheet";

/** For each point the piece of the mesh it belongs to. */
function piecesOf({ count, index }: FigureSkin): number[] {
  const piece = Array.from({ length: count }, (_, i) => i);
  const root = (i: number): number => {
    let at = i;
    while (piece[at] !== at) at = piece[at]!;
    return at;
  };
  for (let t = 0; t < index.length; t += 3) {
    for (const k of [1, 2]) piece[root(index[t + k]!)] = root(index[t]!);
  }
  return piece.map((_, i) => root(i));
}
const skinOf = (pixels: Pixels): FigureSkin =>
  createSkin(groundOf(pixels), madeSkeleton());

describe("the mesh", () => {
  it("is one piece for a figure that is one", () => {
    for (const figure of DRAWN_FIGURES) {
      const whole = pixelsOfDrawn(figure);
      const skin = skinOf(cutTo(whole, planSheet([whole])!.box));
      expect(new Set(piecesOf(skin)).size, figure.id).toBe(1);
    }
  });

  it.each([3, 4, 5, 6, 7, 8, 9])(
    "is apart at a slit of %d cells, wherever it lies",
    (slit) => {
      for (let shift = 0; shift < 4; shift++) {
        const middle = 60 + shift;
        const pixels = drawn(120, 240, [
          rect(20, 0, middle - 20, 240),
          rect(middle + slit, 0, 100 - middle, 240),
        ]);
        expect(new Set(piecesOf(skinOf(pixels))).size).toBe(2);
      }
    },
  );

  it("gives each point the whole of itself, and the legs none of the arms", () => {
    const whole = pixelsOfDrawn(DRAWN_FIGURES[1]!);
    const skin = skinOf(cutTo(whole, planSheet([whole])!.box));
    for (let i = 0; i < skin.count; i++) {
      const own = skin.shares.subarray(i * MOST_BONES, (i + 1) * MOST_BONES);
      expect(own.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
      const bones = skin.bones.subarray(i * MOST_BONES, (i + 1) * MOST_BONES);
      const isLow = skin.y[i]! < 0.1;
      const strays = [...own].filter(
        (share, k) => isLow && share > 0.05 && bones[k]! < BONE.legR,
      );
      expect(strays).toEqual([]);
    }
  });
});
