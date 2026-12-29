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
import { AT_REST, bendFigure } from "./figure-bend";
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

  /** Two legs under a body, with a slit of `slit` cells between them. */
  const twoLegs = (slit: number, shift: number): Pixels =>
    drawn(120, 240, [
      rect(20, 0, 80, 120),
      rect(20, 0, 40 + shift, 240),
      rect(60 + shift + slit, 0, 40 - shift - slit, 240),
    ]);

  // Large and small squares lie beside each other at a slit. A point that is
  // in the middle of a longer side and goes its own way opens a crack through
  // which the background is seen.
  it("has no point that leaves the side it lies on when it bends", () => {
    let seen = 0;
    for (let shift = 0; shift < 4; shift++) {
      const skin = skinOf(twoLegs(5, shift));
      const at = new Float32Array(2 * skin.count);
      const legR = { upper: 0.4, lower: -0.3 };
      const armL = { upper: 0.3, lower: 0.2 };
      const limbs = { ...AT_REST.limbs, legR, armL };
      bendFigure(skin, { ...AT_REST, turn: 0.6, lean: 0.1, limbs }, at);
      const { index, x, y, count } = skin;
      const piece = piecesOf(skin);
      for (let t = 0; t < index.length; t += 3) {
        const o = index[t]!;
        for (const end of [index[t + 1]!, index[t + 2]!]) {
          for (let i = 0; i < count; i++) {
            const off =
              Math.abs(x[i]! - (x[o]! + x[end]!) / 2) +
              Math.abs(y[i]! - (y[o]! + y[end]!) / 2);
            if (off > 1e-6 || piece[i] !== piece[o]) continue;
            seen++;
            for (const k of [0, 1]) {
              const middle = (at[2 * o + k]! + at[2 * end + k]!) / 2;
              expect(at[2 * i + k]).toBeCloseTo(middle, 6);
            }
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(10);
  });

  // The edge of a picture is soft: it goes on for a cell beyond what counts as
  // solid. Cut off there it looks like stairs, above all beside an arm.
  it.each([3, 4, 5, 8])(
    "reaches over the soft edge on both sides of a slit of %d cells",
    (slit) => {
      for (let shift = 0; shift < 4; shift++) {
        const pixels = twoLegs(slit, shift);
        const { x, y, index } = skinOf(pixels);
        /** How often the mesh lies over the middle of a cell. */
        const over = (cx: number, cy: number): number => {
          const [px, py] = [(cx + 0.5 - 60) / 240, 1 - (cy + 0.5) / 240];
          let times = 0;
          for (let t = 0; t < index.length; t += 3) {
            const [o, a, b] = [index[t]!, index[t + 1]!, index[t + 2]!];
            const p = (px - x[o]!) / (x[a]! - x[o]!);
            const q = (py - y[o]!) / (y[b]! - y[o]!);
            if (p > 0 && q > 0 && p + q < 1) times++;
          }
          return times;
        };
        // Not in the middle of a triangle's long side.
        const row = 180;
        expect(over(60 + shift, row) + over(60 + shift, row + 1)).not.toBe(0);
        const right = 60 + shift + slit - 1;
        expect(over(right, row) + over(right, row + 1)).not.toBe(0);
      }
    },
  );
});
