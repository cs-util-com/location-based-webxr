import { describe, expect, it } from "vitest";

import { NEAR_EXTRAS } from "./near-extras.js";

describe("NEAR_EXTRAS", () => {
  // Why this test matters: the order of the table is the order of the build.
  // One line at its own place keeps two new extras apart, and a build the same.
  it("is in the order of the alphabet", () => {
    const names = Object.keys(NEAR_EXTRAS);
    expect(names).toEqual([...names].sort());
  });
});
