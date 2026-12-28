/**
 * Why these tests matter: a head that turns by a skeleton has to look like the
 * one in the theater, which people know. The two are written apart, so this is
 * what holds them together.
 */
import { describe, expect, it } from "vitest";
import { drawn, oval, rect } from "../test-support/figure-pixels";
import { madeSkeleton } from "../test-support/made-skeleton";
import { AT_REST, bendFigure, isAwayAt } from "./figure-bend";
import { groundOf } from "./figure-ground";
import { outlineOf } from "./figure-picture";
import { createSkin } from "./figure-skin";
import { createFigureWarp } from "./figure-warp";

const H = 240;
const pixels = drawn(120, H, [
  oval(60, 36, 24, 24),
  rect(54, 50, 12, 20),
  rect(32, 64, 56, 176),
]);
const skin = createSkin(groundOf(pixels), madeSkeleton());

describe("a head that turns", () => {
  it.each([0.4, 0.9, -0.7, 3])(
    "goes as far as in the theater, turned by %d",
    (turn) => {
      const outline = outlineOf(pixels);
      const warp = createFigureWarp({
        sizeM: 1,
        layout: { crownTop: 0.05, neck: 0.25 },
        points: Array.from({ length: skin.count }, (_, i) => ({
          x: skin.x[i]!,
          y: skin.y[i]!,
        })),
        outlineAt: (y) => {
          const { mid, half } = outline(H - y * H);
          return { mid: mid / H, half: half / H };
        },
      });
      const theirs: number[] = [];
      const yaw = turn + Math.PI;
      const { isAway } = warp(
        {
          ...{ bodyYaw: yaw, headYaw: yaw, neckYaw: 0, bodyPitch: 0 },
          ...{ bodyRoll: 0, headPitch: 0, headRoll: 0 },
          ...{ bob: 0, lift: 0, headLag: 0 },
        },
        0,
        (i, x) => (theirs[i] = x),
      );
      const own = new Float32Array(2 * skin.count);
      const moment = { ...AT_REST, turn, headTurn: turn };
      bendFigure(skin, moment, own);
      expect(isAwayAt(moment)).toBe(isAway);
      let seen = 0;
      for (let i = 0; i < skin.count; i++) {
        // Where one of the two has a softer neck they differ.
        if (skin.head[i]! < 0.97) continue;
        expect(Math.abs(own[2 * i]! - theirs[i]!)).toBeLessThan(0.012);
        seen++;
      }
      expect(seen).toBeGreaterThan(20);
    },
  );
});

it("stands as it was drawn when it rests", () => {
  const at = new Float32Array(2 * skin.count);
  bendFigure(skin, AT_REST, at);
  for (let i = 0; i < skin.count; i++) {
    expect(at[2 * i]).toBeCloseTo(skin.x[i]!, 5);
    expect(at[2 * i + 1]).toBeCloseTo(skin.y[i]!, 5);
  }
});
