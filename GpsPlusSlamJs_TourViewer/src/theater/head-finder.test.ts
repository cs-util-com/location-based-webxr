/**
 * Why these tests matter: the figure bends where its neck is said to be. In
 * the wrong place the picture is torn across the face or the belly, and a
 * saved character does not say where its neck is.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { findHead } from "./head-finder";
import {
  broadFigure,
  drawn,
  oval,
  person,
  rect,
  torchBearer,
} from "../test-support/figure-pixels";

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

  // Why this test matters: a broad fighter carries the head between the
  // shoulders, so the waist is the only narrow place. Taken for the neck, the
  // figure bent at the belly, and nobody was asked.
  it.each(
    [false, true].flatMap((hasTorch) =>
      [0.12, 0.15].flatMap((headPart) =>
        [1.45, 1.6].map((waist) => ({ hasTorch, headPart, waist })),
      ),
    ),
  )(
    "ends over the shoulders, not at the waist: $hasTorch $headPart $waist",
    (one) => {
      const broad = broadFigure({ ...one, shoulders: 2.6 });
      const { layout, sure } = findHead(broad.picture)!;
      expect(sure).toBe("shoulders");
      expect(Math.abs(layout.neck - broad.chin)).toBeLessThan(0.03);
      expect(layout.crownTop).toBeCloseTo(broad.crownTop, 2);
      expect(Math.abs(layout.neckX!)).toBeLessThan(0.01);
    },
  );

  // Why this test matters: with a waist as slim as the head the outline does
  // not tell a waist from a neck under a tall hat. Then the person is asked.
  it("is a guess where the narrow place can be the waist as well", () => {
    const { picture } = broadFigure({
      ...{ headPart: 0.15, waist: 1, shoulders: 2.2, hasTorch: false },
    });
    expect(findHead(picture)!.sure).toBe("guess");
  });

  // Why this test matters: a crown over a wide head widens as a chin over
  // shoulders does. Its neck was found before and must stay the neck.
  it("keeps its neck under a small crown", () => {
    const { layout, sure } = findHead(
      drawn(240, 400, [
        rect(105, 20, 30, 30),
        oval(120, 90, 50, 50),
        rect(105, 135, 30, 22),
        rect(60, 155, 120, 90),
        rect(80, 245, 80, 135),
      ]),
    )!;
    expect(sure).toBe("neck");
    expect(layout.neck * 400).toBeGreaterThan(136);
    expect(layout.neck * 400).toBeLessThan(157);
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

  // Why this test matters: a torch is narrow between hand and flame, and
  // often larger than a small head. Taken for the neck, the figure bent there.
  it.each(
    ([1, -1] as const).flatMap((side) =>
      [0.12, 0.15, 0.25].map((headPart) => ({ side, headPart })),
    ),
  )("is not a torch in a raised hand: $side $headPart", (one) => {
    const { picture, layout, arm } = torchBearer({
      ...{ ...one, gap: 0.04, over: 0.18 },
    });
    // Thin between a hand and a wide flame.
    const { width, height, data } = picture;
    for (let y = 50; y < 80; y++) {
      const row = Array.from({ length: width }, (_, x) => x).filter((x) =>
        arm(x, y),
      );
      for (const x of row.slice(6)) data[(y * width + x) * 4 + 3] = 0;
    }
    const found = findHead(picture)!;
    expect(found.sure).toBe("neck");
    expect(Math.abs(found.layout.neck - layout.neck) * height).toBeLessThan(12);
    expect(found.layout.crownTop).toBeCloseTo(layout.crownTop, 1);
    expect(Math.abs(found.layout.neckX!) * height).toBeLessThan(2);
  });
});
