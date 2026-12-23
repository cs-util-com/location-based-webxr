/**
 * Why these tests matter: a stretch can be missing from a file, and the
 * points of the line at the edge of the hole are where two readers of the
 * same rule come apart. A point given to no stretch, or to the wrong one,
 * puts a viewer's camera beside the splats.
 */
import { describe, expect, it } from "vitest";

import { stretchAt } from "./splat-package-format.js";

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
});
