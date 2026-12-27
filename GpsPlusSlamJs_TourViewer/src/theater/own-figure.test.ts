/**
 * Why these tests matter: what a play says of a figure comes from a file too.
 * A height of nothing or a neck above the crown gives numbers with which
 * nothing can be drawn, and a made-up name would name a file elsewhere.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  FIGURE_FILE,
  figureFile,
  figureIn,
  figureNamed,
  isOwnId,
  libraryIdOf,
  sizeOfFigure,
} from "./own-figure";

const ADA = { figureId: "ada1", heightM: 1.7, crownTop: 0.1, neck: 0.3 };

describe("what a play says of a figure", () => {
  it("is taken without fields that nobody knows", () => {
    expect(figureIn({ ...ADA, url: "https://example.org" })).toEqual(ADA);
    const whole = { ...ADA, neckX: -0.1, hasMouths: true, hasBack: true };
    expect(figureIn(whole)).toEqual(whole);
    expect(figureIn({ ...ADA, neckX: 0, hasMouths: "yes" })).toEqual(ADA);
    expect(figureIn({ ...ADA, hasBack: 1 })).toEqual(ADA);
  });

  it.each<[string, unknown]>([
    ["nothing", null],
    ["a name that leads elsewhere", { ...ADA, figureId: "../ada" }],
    ["no name", { ...ADA, figureId: undefined }],
    ["no height", { ...ADA, heightM: 0 }],
    ["a height that is no number", { ...ADA, heightM: "1.7" }],
    ["the height of a tower", { ...ADA, heightM: 100 }],
    ["a crown over the picture", { ...ADA, crownTop: -0.1 }],
    ["a neck above the crown", { ...ADA, neck: 0.05 }],
    ["a neck under the feet", { ...ADA, neck: 1 }],
    ["no neck", { ...ADA, neck: null }],
  ])("is not taken with %s", (_, value) => {
    expect(figureIn(value)).toBeNull();
  });
});

describe("its names", () => {
  it("lead to the figure and to its picture file, and only to that", () => {
    const libraryId = libraryIdOf("ada1");
    expect(isOwnId(libraryId)).toBe(true);
    expect(isOwnId("builtin:king")).toBe(false);
    expect(figureNamed([ADA], libraryId)).toBe(ADA);
    expect(figureNamed([ADA], "own:bob")).toBeUndefined();
    expect(figureNamed(undefined, libraryId)).toBeUndefined();
    expect(figureFile("ada1")).toMatch(FIGURE_FILE);
    for (const no of ["figure-.png", "figure-a/b.png", "figure-a.png.part"]) {
      expect(no).not.toMatch(FIGURE_FILE);
    }
  });
});

describe("how large it is", () => {
  // Why this test matters: a raised hand or a tall hat of a drawing must not
  // make the person smaller. The height is the one of the body.
  it("is as tall as it was set, from its feet to its crown", () => {
    const share = fc.double({ min: 0, max: 0.9, noNaN: true });
    fc.assert(
      fc.property(share, share, (crownTop, part) => {
        const neck = crownTop + (1 - crownTop) * part;
        const { sizeM, headM } = sizeOfFigure({ heightM: 1.7, crownTop, neck });
        expect(sizeM * (1 - crownTop)).toBeCloseTo(1.7, 9);
        // In the middle of the head.
        const [crownM, neckM] = [1.7, sizeM * (1 - neck)];
        expect(headM).toBeCloseTo((crownM + neckM) / 2, 9);
      }),
    );
  });
});
