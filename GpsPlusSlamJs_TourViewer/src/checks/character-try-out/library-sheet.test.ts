/**
 * Why these tests matter: the figure's code takes a picture whose full height
 * is the figure's height. The maker saves cells with air around the figure,
 * so an uncut one would float over the floor and be too small.
 */
import { describe, expect, it } from "vitest";
import { PERSON_M, planSheet } from "./library-sheet";
import { drawn, oval, person, rect } from "./test-pictures";

const plain = person({ headPart: 0.25, wide: 1 }).picture;

describe("the plan of a saved character's pictures", () => {
  it("cuts the air away, and stands it as tall as a person", () => {
    const { box, size, scale } = planSheet([plain, plain, plain])!;
    expect(Math.abs(box.y - 256 * 0.04)).toBeLessThan(2);
    expect(Math.abs(box.y + box.h - 256 * 0.96)).toBeLessThan(2);
    expect(size.sizeM * scale).toBeCloseTo(PERSON_M, 9);
    expect(size.headM).toBeGreaterThan(size.sizeM * 0.75);
    expect(size.headM).toBeLessThan(size.sizeM);
  });

  // Why this test matters: the warp mirrors a picture about its middle, where
  // the maker has put the legs. A cut that follows one long arm would let the
  // figure step aside when it turns round.
  it("keeps the legs in the middle beside a long arm", () => {
    const pointing = drawn(200, 400, [
      oval(100, 70, 30, 40),
      rect(60, 120, 80, 260),
      rect(140, 160, 55, 20),
    ]);
    const { box } = planSheet([pointing, pointing, pointing])!;
    expect(box.x + box.w / 2).toBeCloseTo(100, 6);
    expect(box.x).toBeLessThanOrEqual(5);
  });

  // Why this test matters: a hand that goes up while it talks must not be cut
  // off, nor make the whole figure smaller.
  it("holds a hand that only a talking picture raises", () => {
    const calm = drawn(200, 400, [
      oval(100, 130, 30, 40),
      rect(60, 180, 80, 200),
    ]);
    const waving = drawn(200, 400, [
      oval(100, 130, 30, 40),
      rect(60, 180, 80, 200),
      rect(130, 40, 14, 160),
    ]);
    const { box, size } = planSheet([calm, waving, calm])!;
    expect(box.y).toBe(40);
    expect((size.sizeM * (380 - 90)) / box.h).toBeCloseTo(PERSON_M, 1);
  });

  it("is nothing for an empty picture", () => {
    const empty = drawn(20, 40, []);
    expect(planSheet([empty, plain, plain])).toBeNull();
  });
});
