/**
 * Why these tests matter: a person mends only what the page points at. A
 * warning at the wrong drawing, or one that stays after the drawing was left
 * out, sends them looking for a fault that is not there.
 */
import { describe, expect, it } from "vitest";
import { drawingChecks, whyItStays } from "./drawing-checks";
import type { ShownFigure } from "./skeleton-slice";

const figure = (
  count: number,
  more: { readonly wrong?: boolean; readonly out?: number } = {},
): ShownFigure => ({
  ...{ key: "k", name: "K", aspect: 0.5, own: [] },
  rest: { crown: 0, feet: 1, middle: 0 },
  drawings: Array.from({ length: count }, (_, index) => ({
    ...{ index, name: String(index), wide: 1, high: 1 },
    isOut: index === more.out,
  })),
  isBackTheWrongWay: more.wrong === true,
});
const lively = { jitter: true, bodyDiff: 0.12 };
const at = (...given: Parameters<typeof drawingChecks>) => [
  ...drawingChecks(...given).keys(),
];

describe("what is wrong with a drawing", () => {
  it("is said at the back that has the item in the wrong hand, until that is out", () => {
    const found = drawingChecks(figure(16, { wrong: true }), null);
    expect([...found.keys()]).toEqual([4]);
    expect(found.get(4)!.long).toMatch(/^What your character holds .*wrong/);
    expect(at(figure(16, { wrong: true, out: 4 }), null)).toEqual([]);
    expect(at(figure(16), null)).toEqual([]);
  });

  it("is said at the first drawing when the sheet has no back at all", () => {
    expect(at(figure(4), null)).toEqual([0]);
    // One that a person left out is known to them, and one figure alone has
    // no sheet that could have a back.
    expect(at(figure(8, { out: 4 }), null)).toEqual([]);
    expect(at(figure(0), null)).toEqual([]);
  });

  it("is said at a talking drawing as long as it talks as drawn", () => {
    const check = lively;
    expect(at(figure(16), { talk: "drawn", check })).toEqual([1]);
    expect(at(figure(16), { talk: "steady", check })).toEqual([]);
    const calm = { jitter: false, bodyDiff: 0.01 };
    expect(at(figure(16), { talk: "drawn", check: calm })).toEqual([]);
  });
});

describe("why a drawing has to stay", () => {
  it("is said for the first row, and for one that is not saved", () => {
    for (const index of [0, 1, 2, 3]) {
      expect(whyItStays(index, true)).toContain("cannot be left out");
    }
    for (const index of [4, 7, 8, 15]) {
      expect(whyItStays(index, true)).toBe("");
      expect(whyItStays(index, false)).toContain("Save the character first");
    }
  });
});
