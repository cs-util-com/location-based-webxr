import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { mappedWidthM, type WidthKind } from "./mapped-width.js";

const WIDEST: Record<WidthKind, number> = {
  carriageway: 60,
  path: 30,
  square: 100,
  "running-track": 60,
  jetty: 100,
};

describe("mappedWidthM (property)", () => {
  // Why this test matters: `width` is free text. Whatever somebody typed there,
  // a width that is no number deletes the way from the picture, and one of
  // nothing or of kilometres breaks what is drawn along it.
  it("answers a width the kind can have, or nothing, for any text", () => {
    // About 50 of the 1000 are believed; that real widths are is held by
    // `mapped-width.test.ts`. MOSTLY NUMBERS WITH A UNIT: hardly any random text is a length at all,
    // and most random doubles are next to nothing or beyond the moon.
    const number = fc.oneof(
      { weight: 3, arbitrary: fc.integer({ min: -99, max: 999 }) },
      fc.integer({ min: -20_000, max: 20_000 }).map((v) => v / 100),
      fc.double(),
      fc.integer(),
    );
    const length = fc
      .tuple(number, fc.constantFrom("", " m", "m", " km", "'", " ft", ";3"))
      .map(([value, unit]) => `${value}${unit}`);
    const text = fc.oneof(
      { weight: 4, arbitrary: length },
      fc.string(),
      fc.string({ unit: "binary" }),
    );
    const kinds = fc.constantFrom(...(Object.keys(WIDEST) as WidthKind[]));
    fc.assert(
      fc.property(text, kinds, (width, kind) => {
        const widthM = mappedWidthM({ width }, kind);
        if (widthM === undefined) return;
        expect(Number.isFinite(widthM)).toBe(true);
        expect(widthM).toBeGreaterThan(0);
        expect(widthM).toBeLessThanOrEqual(WIDEST[kind]);
      }),
      { numRuns: 1000 },
    );
  });
});
