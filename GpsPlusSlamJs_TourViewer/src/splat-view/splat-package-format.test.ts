/**
 * Why these tests matter: a stretch can be missing from a file, and the
 * points of the line at the edge of the hole are where two readers of the
 * same rule come apart. A point given to no stretch, or to the wrong one,
 * puts a viewer's camera beside the splats.
 */
import { describe, expect, it } from "vitest";

import { isWalkedLine, stretchAt } from "./splat-package-format.js";

describe("the stretch a point of the line belongs to", () => {
  /** Stretch 3, from 40 to 60 m, is not in the file. */
  const listed = [
    { number: 1, fromM: 0, toM: 20 },
    { number: 2, fromM: 20, toM: 40 },
    { number: 4, fromM: 60, toM: 80 },
  ];
  it.each([
    [0, 1],
    [19.99, 1],
    // The next one starts here, so the point is that one's.
    [20, 2],
    // None starts here: the last photo is still of the stretch it ends.
    [40, 2],
    [40.01, undefined],
    [59.99, undefined],
    [60, 4],
    [80, 4],
    [80.01, undefined],
    [-1, undefined],
  ])("is at %d m number %s", (atM, number) => {
    expect(stretchAt(atM, listed)?.number).toBe(number);
    expect(stretchAt(atM, [...listed].reverse())?.number).toBe(number);
  });

  it("is a stretch of no length too, and none where none is listed", () => {
    expect(stretchAt(0, [{ fromM: 0, toM: 0 }])).toEqual({ fromM: 0, toM: 0 });
    expect(stretchAt(0, [])).toBeUndefined();
  });

  // Why: somebody who stood still leaves stretches of no length at the metre
  // where the next one starts. The one that goes on from there has the point;
  // a viewer that took another one would wait for a stretch it never loads.
  it("is the one that goes on where several start at the same metre", () => {
    const same = [
      { number: 1, fromM: 0, toM: 0 },
      { number: 2, fromM: 0, toM: 0 },
      { number: 3, fromM: 0, toM: 30 },
    ];
    expect(stretchAt(0, same)?.number).toBe(3);
    expect(stretchAt(0, [...same].reverse())?.number).toBe(3);
  });
});

describe("isWalkedLine", () => {
  // Why this test matters: one number that is not finite becomes null in
  // JSON, and the whole record or file would be refused for a line.
  it("has a point in every piece, finite numbers, directions, and metres that run on", () => {
    const good = { atM: 0, position: [0, 1, 2], look: [0, 0, -1] };
    expect(isWalkedLine([[good], [good, good]])).toBe(true);
    expect(isWalkedLine([])).toBe(true);
    // Rounded to a hundredth, a direction is not exactly of length 1.
    for (const x of [0.91, 1.09]) {
      expect(isWalkedLine([[{ ...good, look: [x, 0, 0] }]])).toBe(true);
    }
    expect(isWalkedLine([[{ ...good, atM: 5 }], [good]])).toBe(true);
    for (const bad of [
      [[{ ...good, atM: Number.NaN }]],
      [[{ ...good, position: [0, Number.NaN, 2] }]],
      [[{ ...good, look: [0, 1, Number.POSITIVE_INFINITY] }]],
      [[{ ...good, look: [0.89, 0, 0] }]],
      [[{ ...good, look: [1.11, 0, 0] }]],
      [[{ ...good, atM: 2 }, good]],
      [[{ ...good, position: [0, 1] }]],
      [[[0, 1, 2]]],
      [[good], []],
      [good],
      null,
    ]) {
      expect(isWalkedLine(bad)).toBe(false);
    }
  });
});
