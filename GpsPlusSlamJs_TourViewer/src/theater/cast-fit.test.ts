/**
 * Why these tests matter: who is how tall is what the stage is there to show.
 * A figure that is drawn larger than it is beside another one is found out in
 * the room, and one that lies outside of the stage is not found at all.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { scaleOf } from "./cast-fit";

const ROOM = { wide: 360, high: 400, gap: 8, least: 48 };
const KING = { tallM: 1.7, ratio: 0.45 };
const SQUIRREL = { tallM: 0.3, ratio: 0.8 };

describe("the scale of a stage", () => {
  it("lets the tallest one fill it", () => {
    expect(scaleOf([KING], ROOM)).toBeCloseTo(400 / 1.7);
    expect(scaleOf([KING, SQUIRREL], ROOM)).toBeCloseTo(400 / 1.7);
  });

  it("shows a small one alone as small", () => {
    expect(0.3 * scaleOf([SQUIRREL], ROOM)).toBeLessThan(100);
  });

  it("gets smaller until all are seen, and then no more", () => {
    const three = [KING, KING, KING];
    const k = scaleOf(three, ROOM);
    expect(3 * (1.7 * 0.45 * k + 8)).toBeCloseTo(360, 0);
    const many = Array.from({ length: 12 }, () => KING);
    expect(1.7 * scaleOf(many, ROOM)).toBeCloseTo(0.45 * 400);
    const low = { ...ROOM, high: 150 };
    expect(1.7 * scaleOf(many, low)).toBeCloseTo(96);
  });

  it("never reaches over the stage's height", () => {
    const figure = fc.record({
      tallM: fc.double({ min: 0.05, max: 10, noNaN: true }),
      ratio: fc.double({ min: 0.1, max: 4, noNaN: true }),
    });
    fc.assert(
      fc.property(
        fc.array(figure, { maxLength: 32 }),
        fc.integer({ min: 0, max: 900 }),
        (all, high) => {
          const k = scaleOf(all, { ...ROOM, high });
          expect(k).toBeGreaterThanOrEqual(0);
          for (const { tallM } of all) {
            expect(tallM * k).toBeLessThanOrEqual(high + 1e-6);
          }
        },
      ),
    );
  });
});
