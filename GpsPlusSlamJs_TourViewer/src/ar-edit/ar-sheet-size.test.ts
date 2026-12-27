/**
 * Why these tests matter: the sheet covers the camera picture of somebody
 * who stands outdoors holding the phone up. However it is dragged, a part
 * of the scene has to stay in view, and a sheet let go near the bottom
 * must go, not stay as a strip too low to use.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { SHEET_LIMITS, SHEET_SHARE, sheetRelease } from "./ar-sheet-size.js";

describe("the sheet's height", () => {
  it("opens at two thirds and leaves at least 30 % of the scene", () => {
    expect(SHEET_SHARE).toBe(0.66);
    expect(SHEET_LIMITS).toEqual({ min: 0.3, max: 0.7, dismiss: 0.2 });
    expect(sheetRelease(SHEET_SHARE)).toBe(SHEET_SHARE);
  });

  it("keeps a height between the limits", () => {
    expect(sheetRelease(0.5)).toBe(0.5);
  });

  it("snaps up to the least height and down to the most", () => {
    expect(sheetRelease(0.21)).toBe(0.3);
    expect(sheetRelease(0.71)).toBe(0.7);
    expect(sheetRelease(0.99)).toBe(0.7);
  });

  it("goes when let go under the last limit, or with no height to share", () => {
    expect(sheetRelease(0.19)).toBeNull();
    expect(sheetRelease(Number.NaN)).toBeNull();
  });

  // Why: a drag past the top overshoots by any amount, and one that ends
  // on a limit must not fall on the wrong side of it.
  it("rests within the limits or goes, wherever it is let go (property)", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.double({ min: -2, max: 3, noNaN: true }),
          fc.constantFrom(0.2, 0.3, 0.7, 0, 1),
        ),
        (share) => {
          const rests = sheetRelease(share);
          expect(rests === null).toBe(share < 0.2);
          const at = rests ?? 0.3;
          expect(at).toBeGreaterThanOrEqual(0.3);
          expect(at).toBeLessThanOrEqual(0.7);
          // Where it may rest it stays, so a second release changes nothing.
          expect(sheetRelease(at)).toBe(at);
          const within = share >= 0.3 && share <= 0.7;
          expect(within ? rests : share).toBe(share);
        },
      ),
    );
  });
});
