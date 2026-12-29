import { describe, expect, it } from "vitest";

import { mappedWidthM, type WidthKind } from "./mapped-width.js";

describe("mappedWidthM", () => {
  // Why this test matters: these are the widest ways of their kind found in the
  // map. A limit that refuses one of them redraws a real place too narrow.
  it.each<[WidthKind, string, number]>([
    ["square", "65", 65],
    ["square", "34", 34],
    ["carriageway", "32", 32],
    ["carriageway", "27.4", 27.4],
    ["path", "20", 20],
    ["jetty", "20 m", 20],
    ["running-track", "14", 14],
  ])("believes a %s of %s", (kind, width, metres) => {
    expect(mappedWidthM({ width }, kind)).toBeCloseTo(metres, 6);
  });

  // Why this test matters: one such width covered a town, or filled the memory
  // of the page, and each builder had to think of it by itself.
  it("refuses what no way of the kind can be", () => {
    for (const [kind, widest] of [
      ["carriageway", 60],
      ["path", 30],
      ["square", 100],
      ["running-track", 60],
      ["jetty", 100],
    ] as const) {
      expect(mappedWidthM({ width: String(widest) }, kind)).toBe(widest);
      for (const width of [String(widest + 1), "3000", "0", "-3", "wide", ""]) {
        expect(mappedWidthM({ width }, kind)).toBeUndefined();
      }
      expect(mappedWidthM({}, kind)).toBeUndefined();
    }
  });
});
