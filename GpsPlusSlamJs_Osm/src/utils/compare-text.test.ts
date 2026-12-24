import { describe, expect, it } from "vitest";

import { compareText } from "./compare-text.js";

describe("compareText", () => {
  // Why this test matters: `sort` may do anything with a comparison that calls
  // each of two equal texts the larger one.
  it("gives 0 for equal texts and opposite signs for others", () => {
    expect(compareText("way/1", "way/1")).toBe(0);
    expect(compareText("way/1", "way/2")).toBe(-1);
    expect(compareText("way/2", "way/1")).toBe(1);
  });

  // Why this test matters: two phones set to different languages sort by
  // language differently, and an order that decides places may not.
  it("sorts by code unit, not by language", () => {
    expect(["\u00e4", "z", "a", "Z"].sort(compareText)).toEqual([
      "Z",
      "a",
      "z",
      "\u00e4",
    ]);
  });
});
