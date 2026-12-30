/**
 * Why these tests matter: a stretch is tens of MB on a phone's graphics card.
 * One held too many closes the tab, one let go too early leaves a hole in
 * the picture while the person walks over the seam.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { opacityAt, SEAM_M, stretchesToHold } from "./near-stretches.js";

const WALK = [1, 2, 3, 4, 5].map((number) => ({
  number,
  fromM: (number - 1) * 30,
  toM: number * 30,
}));

describe("the stretches a viewer holds", () => {
  it.each<[string, number, number, number[]]>([
    ["the first one, then the next", 0, 2, [1, 2]],
    ["the one stood in before all others", 75, 2, [3, 4]],
    ["ahead before behind", 75, 5, [3, 4, 2, 5, 1]],
    ["behind when the walk ends", 140, 2, [5, 4]],
    ["one alone", 75, 1, [3]],
    ["the next one at the seam itself", 60, 1, [3]],
  ])("are %s", (_what, atM, keep, held) => {
    expect(stretchesToHold(WALK, atM, keep)).toEqual(held);
  });

  // Why: a phone holds two. Just behind a seam the stretch that was left is
  // still in the picture; swapped for the next one there, it would vanish
  // before the eyes, and a step back would load it again.
  it("keep the stretch just left until it is out of the picture", () => {
    const held = (atM: number, loaded: number[]) =>
      stretchesToHold(WALK, atM, 2, loaded);
    expect(held(30 + SEAM_M - 0.1, [1, 2])).toEqual([2, 1]);
    expect(held(30 + SEAM_M + 0.1, [1, 2])).toEqual([2, 3]);
    // Somebody who starts there never saw it.
    expect(held(30, [])).toEqual([2, 3]);
  });

  it("skip one that is not there", () => {
    const without = WALK.filter((s) => s.number !== 2);
    expect(stretchesToHold(without, 29, 2)).toEqual([1, 3]);
    expect(stretchesToHold([], 29, 2)).toEqual([]);
  });

  // Why: whatever is seen must be held, for any place and any number from
  // two on; else the seam has a hole.
  it("hold everything that is seen", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 150, noNaN: true }),
        fc.integer({ min: 2, max: 6 }),
        (atM, keep) => {
          const all = WALK.map((s) => s.number);
          const held = stretchesToHold(WALK, atM, keep, all);
          expect(held.length).toBe(Math.min(keep, WALK.length));
          expect(new Set(held).size).toBe(held.length);
          // The one about to come in is loaded by then or simply not there
          // yet; the ones stood in or just left must be held.
          const seen = WALK.filter(
            (s) => s.fromM <= atM && opacityAt(s, atM, 0) > 0,
          ).map((s) => s.number);
          expect(held).toEqual(expect.arrayContaining(seen));
        },
      ),
    );
  });
});

describe("how much of a stretch is seen", () => {
  const second = WALK[1]!;
  it("is all of it from inside, and nothing from afar", () => {
    expect(opacityAt(second, 30, 0)).toBe(1);
    expect(opacityAt(second, 60, 0)).toBe(1);
    expect(opacityAt(second, 30 - SEAM_M, 0)).toBe(0);
    expect(opacityAt(second, 5, 0)).toBe(0);
  });

  it("grows towards its seam", () => {
    expect(opacityAt(second, 30 - SEAM_M / 2, 0)).toBeCloseTo(0.5, 6);
  });

  it("is all of every stretch off the walk", () => {
    expect(opacityAt(second, 140, 0.5)).toBe(1);
    expect(opacityAt(second, 140, 0.25)).toBe(0.5);
  });
});
