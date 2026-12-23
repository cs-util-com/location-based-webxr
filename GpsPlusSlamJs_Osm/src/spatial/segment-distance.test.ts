import { describe, expect, it } from "vitest";

import { pointToSegment, segmentDistance } from "./segment-distance.js";

const at = (x: number, y: number) => ({ x, y });

describe("segmentDistance", () => {
  // Why this test matters: the four end points alone would call a crossing
  // some distance, and a wall or a ground would be walked or built over.
  it("is 0 for pieces that cross", () => {
    expect(segmentDistance(at(-5, 0), at(5, 0), at(0, -5), at(0, 5))).toBe(0);
  });

  // Why this test matters: the nearest point is often inside of a piece, not
  // at an end.
  it("measures side by side and end to end", () => {
    expect(segmentDistance(at(0, 0), at(4, 0), at(2, 3), at(9, 3))).toBe(3);
    expect(segmentDistance(at(0, 0), at(1, 0), at(4, 4), at(9, 9))).toBe(5);
  });

  // Why this test matters: a circle is handed over as its middle alone.
  it("takes a piece without length as a point", () => {
    expect(segmentDistance(at(0, 0), at(0, 0), at(3, 4), at(3, 4))).toBe(5);
    expect(pointToSegment(at(3, 4), at(0, 0), at(0, 0))).toBe(5);
  });
});
