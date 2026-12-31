/**
 * Why these tests matter: a person puts fifteen points where they belong. When
 * the picture around the figure gets another edge, a point that slips by a few
 * pixels is work that has to be done again.
 */
import { describe, expect, it } from "vitest";
import { CUT_SETTINGS } from "../characters/cut-settings";
import { blankImage, type RgbaImage } from "../characters/rgba-image";
import { analyzeSheet } from "../characters/sheet-analyze";
import { madeSkeleton } from "../test-support/made-skeleton";
import { carried, restIn, restOfOldEdge, type Rest } from "./carried-skeleton";
import type { Pixels } from "./figure-picture";
import { plainHeld, spotsOf, withHeld } from "./skeleton";

/** A solid block in a clear picture. */
function block(
  width: number,
  height: number,
  [left, top, right, bottom]: readonly [number, number, number, number],
) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) data[(y * width + x) * 4 + 3] = 255;
  }
  return { width, height, data };
}
const holding = () => {
  const bare = madeSkeleton();
  return withHeld(bare, "R", plainHeld(bare, "R"));
};

describe("a skeleton whose picture has another edge", () => {
  it("stays on its pixels when air is added above and beside", () => {
    // The same block, in a picture that is 15 higher and 6 wider.
    const from = restIn(block(20, 40, [4, 2, 14, 38]));
    const to = restIn(block(26, 55, [7, 17, 17, 53]));
    const before = spotsOf(holding());
    const after = spotsOf(carried(holding(), from, to));
    expect(after.size).toBe(before.size);
    expect(after.size).toBeGreaterThan(15);
    for (const [name, [x, y]] of before) {
      const [nowX, nowY] = after.get(name)!;
      expect(nowX * 55 + 13).toBeCloseTo(x * 40 + 10 + 3, 9);
      expect(nowY * 55).toBeCloseTo(y * 40 + 15, 9);
    }
  });

  it("follows the crown, the feet and the middle of a figure that is larger", () => {
    const from: Rest = { crown: 0.1, feet: 0.9, middle: 0 };
    const to: Rest = { crown: 0, feet: 1, middle: 0.05 };
    const bare = madeSkeleton();
    const given = {
      ...bare,
      points: { ...bare.points, crown: [0, 0.1], footR: [-0.08, 0.9] },
    } as typeof bare;
    const { points, limbs } = carried(given, from, to);
    expect(points.crown[0]).toBeCloseTo(0.05, 9);
    expect(points.crown[1]).toBeCloseTo(0, 9);
    expect(points.footR[0]).toBeCloseTo(-0.05, 9);
    expect(points.footR[1]).toBeCloseTo(1, 9);
    expect(limbs).toEqual(bare.limbs);
  });

  // Why: the guess is known by being the same object as before.
  it("is the same one when nothing moved", () => {
    const rest: Rest = { crown: 0.013, feet: 0.987, middle: 0.0021 };
    const given = holding();
    expect(carried(given, rest, { ...rest })).toBe(given);
  });
});

/** Four figures on white, each with a badge, and with something light grey that
 *  the first cut takes for a shadow: a stick of `long` pixels at one side, or
 *  what lies `below` the feet. */
function greySheet(long: number, below: number): RgbaImage {
  const image = blankImage(1200, 600);
  image.data.fill(255);
  for (const middle of [150, 450, 750, 1050]) {
    const fill = (
      [left, top, right, bottom]: readonly [number, number, number, number],
      colour: readonly [number, number, number],
    ): void => {
      for (let y = top; y < bottom; y++) {
        for (let x = middle + left; x < middle + right; x++) {
          image.data.set(colour, (y * image.width + x) * 4);
        }
      }
    };
    fill([-30, 100, 30, 180], [220, 160, 110]);
    fill([-45, 180, 45, 500], [160, 50, 40]);
    fill([-20, 260, -8, 272], BADGE);
    fill([-45 - long, 300, -45, 312], [201, 201, 201]);
    if (below > 0) fill([-90, 490, -45, 500 + below], [201, 201, 201]);
    if (below > 0) fill([-90, 500, 20, 500 + below], [201, 201, 201]);
  }
  return image;
}
const BADGE = [30, 60, 200] as const;
/** The middle of the badge, counted as the points of a skeleton are. */
function badgeIn({ data, width, height }: RgbaImage): [number, number] {
  let [sumX, sumY, count] = [0, 0, 0];
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4]! > 100 || data[i * 4 + 2]! < 150) continue;
    sumX += (i % width) + 0.5;
    sumY += Math.floor(i / width) + 0.5;
    count++;
  }
  return [(sumX / count - width / 2) / height, sumY / count / height];
}

// Why: to bring a sword back that was taken for a shadow is what the settings
// of a cut are for. The middle of the drawing moves by it, and no point may.
describe("a drawing that a new cut gives another edge", () => {
  it.each([
    ...[10, 25, 40, 55, 70, 85, 100].map((long) => [long, 0] as const),
    ...[6, 16, 40].map((below) => [0, below] as const),
    [80, 16],
  ] as const)(
    "keeps its points: a stick of %i, and %i below the feet",
    (long, below) => {
      const sheet = greySheet(long, below);
      const cutWith = (shadowOn: boolean) => {
        const { frames, first } = analyzeSheet(sheet, {
          ...CUT_SETTINGS,
          shadowOn,
        });
        const idle = frames[0]!;
        return { idle, first, rest: restIn(idle as Pixels) };
      };
      const [old, now] = [cutWith(true), cutWith(false)];
      expect(now.first).not.toEqual(old.first);
      const bare = madeSkeleton();
      const given = {
        ...bare,
        points: { ...bare.points, handR: badgeIn(old.idle) },
      } as typeof bare;
      const there = carried(
        ...([given, old.rest] as const),
        restOfOldEdge(now.rest, now.first, old.first),
      );
      const [x, y] = there.points.handR;
      const [wantedX, wantedY] = badgeIn(now.idle);
      // Pixels of a cell, in which the figure is about 940 high.
      expect(Math.abs(x - wantedX) * now.idle.height).toBeLessThan(1);
      expect(Math.abs(y - wantedY) * now.idle.height).toBeLessThan(1);
      // The settings that are put back put each point back.
      const back = carried(
        ...([there, now.rest] as const),
        restOfOldEdge(old.rest, old.first, now.first),
      );
      for (const [name, [wasX, wasY]] of spotsOf(given)) {
        const [isX, isY] = spotsOf(back).get(name)!;
        expect(isX).toBeCloseTo(wasX, 9);
        expect(isY).toBeCloseTo(wasY, 9);
      }
    },
  );

  // Why: the guess is known by being the same object as before.
  it("moves nothing when the edge is the same", () => {
    const rest: Rest = { crown: 0.013, feet: 0.987, middle: 0.0021 };
    const box = { x0: 7, x1: 90, y0: 11, y1: 301 };
    expect(restOfOldEdge(rest, box, { ...box })).toEqual(rest);
  });
});
