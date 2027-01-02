import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  CONTACT_LIGHT,
  CONTACT_LIGHT_GLSL,
  contactDark,
  contactReachesM,
  footLine,
  shareAtHeight,
  skyShare,
} from "./contact-light.js";

const metres = fc.double({ min: 0, max: 500, noNaN: true });
const share = fc.double({ min: 0, max: 1, noNaN: true });
const slopes = fc.array(fc.double({ min: -50, max: 50, noNaN: true }), {
  minLength: 1,
  maxLength: 16,
});

describe("contact light", () => {
  // WHY: open ground must keep exactly the light it has without the effect,
  // or every meadow and wide square changes its colour.
  it("leaves open ground and the top of the houses alone", () => {
    expect(skyShare([])).toBe(1);
    expect(skyShare([0, 0, -3])).toBe(1);
    expect(contactDark(1)).toBe(1);
    expect(shareAtHeight(1, 0, 0)).toBe(1);
    expect(shareAtHeight(0.2, 20, 24)).toBe(1);
  });

  // WHY: a share outside 0 to 1 would brighten a surface or turn it black.
  it("only ever darkens, and never to black", () => {
    fc.assert(
      fc.property(slopes, metres, metres, (ways, tallM, highM) => {
        const open = skyShare(ways);
        const left = shareAtHeight(open, tallM, highM);
        expect(open).toBeGreaterThan(0);
        expect(left).toBeGreaterThanOrEqual(open - 1e-12);
        expect(left).toBeLessThanOrEqual(1 + 1e-12);
        const dark = contactDark(left) * footLine(highM);
        expect(dark).toBeGreaterThan(0.1);
        expect(dark).toBeLessThanOrEqual(1);
      }),
    );
  });

  // WHY: a wall that got darker with height, or a lane that got lighter with
  // taller houses, would read as a fault at once.
  it("grows lighter with height and darker with taller houses", () => {
    fc.assert(
      fc.property(slopes, metres, metres, (ways, a, b) => {
        const [low, high] = [Math.min(a, b), Math.max(a, b)];
        expect(skyShare(ways.map((s) => Math.abs(s) * 2))).toBeLessThanOrEqual(
          skyShare(ways.map(Math.abs)) + 1e-12,
        );
        expect(shareAtHeight(0.3, 20, high)).toBeGreaterThanOrEqual(
          shareAtHeight(0.3, 20, low) - 1e-12,
        );
        expect(footLine(high)).toBeGreaterThanOrEqual(footLine(low));
      }),
    );
    fc.assert(
      fc.property(share, share, (a, b) => {
        expect(contactDark(Math.max(a, b))).toBeGreaterThanOrEqual(
          contactDark(Math.min(a, b)),
        );
      }),
    );
  });

  // WHY: the reach decides which lanes are lanes: past a wide street nothing
  // darkens, and a reach much beyond it costs reads for nothing seen.
  it("looks from a step before a wall to across a street", () => {
    const reaches = contactReachesM();
    expect(reaches).toHaveLength(CONTACT_LIGHT.steps);
    expect(reaches[0]).toBeLessThan(2);
    expect(reaches.at(-1)).toBeGreaterThan(18);
    expect(reaches.at(-1)).toBeLessThan(40);
  });

  // WHY: the shader computes the same with its own text; a number changed in
  // one twin alone would leave these tests green over another picture.
  it("writes the same numbers into the shader", () => {
    for (const value of [
      CONTACT_LIGHT.floor,
      CONTACT_LIGHT.line,
      CONTACT_LIGHT.lineM,
    ]) {
      expect(CONTACT_LIGHT_GLSL).toContain(String(value));
    }
  });
});
