/**
 * Why these tests matter: the figure bends where its neck is said to be. In
 * the wrong place the picture is torn across the face or the belly, and a
 * saved character does not say where its neck is.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { findHead } from "./head-finder";
import { drawn, oval, person, rect } from "./test-pictures";

describe("the head of a picture", () => {
  it("ends at the narrow place under it", () => {
    const { layout, sure } = findHead(
      drawn(200, 400, [
        oval(100, 80, 50, 60),
        rect(85, 130, 30, 30),
        rect(50, 150, 100, 230),
      ]),
    )!;
    expect(sure).toBe("neck");
    expect(layout.crownTop * 400).toBeCloseTo(20, -1);
    expect(layout.neck * 400).toBeGreaterThan(132);
    expect(layout.neck * 400).toBeLessThan(152);
  });

  // Why this test matters: a raised hand is narrow at the wrist as well, and
  // often higher than the head.
  it("is not a hand that is raised over it", () => {
    const { layout } = findHead(
      drawn(200, 400, [
        oval(100, 110, 40, 45),
        rect(86, 150, 28, 24),
        rect(55, 170, 90, 210),
        rect(145, 60, 12, 130),
        oval(151, 50, 13, 13),
      ]),
    )!;
    expect(layout.neck * 400).toBeGreaterThan(148);
    expect(layout.neck * 400).toBeLessThan(175);
    expect(layout.crownTop * 400).toBeCloseTo(65, -1);
  });

  it("is a third of a figure that has no neck, and says so", () => {
    const { layout, sure } = findHead(
      drawn(200, 400, [rect(50, 20, 100, 360)]),
    )!;
    expect(sure).toBe("guess");
    expect(layout.neck).toBeCloseTo((20 + 120) / 400, 2);
  });

  it("is nowhere in an empty picture", () => {
    expect(findHead(drawn(20, 40, []))).toBeNull();
  });

  // Why this test matters: image AIs draw heads of a quarter and of half the
  // figure alike. Each size is looked for, not only the king's.
  it("is found for heads from small to very large", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.14, max: 0.5, noNaN: true }),
        fc.double({ min: 0.6, max: 1.5, noNaN: true }),
        (headPart, wide) => {
          const { picture, neck } = person({ headPart, wide });
          const found = findHead(picture)!;
          expect(found.sure).toBe("neck");
          expect(Math.abs(found.layout.neck - neck)).toBeLessThan(0.04);
        },
      ),
      { numRuns: 40 },
    );
  });
});
