import { describe, expect, it } from "vitest";

import { NO_VARIANTS, variantsAtBoot } from "./choice.js";

describe("the variant switches of the link", () => {
  // WHY THIS TEST MATTERS: the variants are prototypes. A link without a
  // switch must draw exactly the shipped page.
  it("are all off without a key", () => {
    expect(variantsAtBoot("?lat=1&lng=2")).toEqual(NO_VARIANTS);
  });

  // WHY THIS TEST MATTERS: a picture is shown beside its link, so a link has
  // to open the look its number names, up to the last one.
  it("read the number of each look", () => {
    expect(variantsAtBoot("?areas=18&statues=4&signs=1&roofdetails=3")).toEqual(
      { areas: 18, statues: 4, signs: 1, roofdetails: 3 },
    );
  });

  // WHY THIS TEST MATTERS: a number without a look would draw nothing at all
  // where today's look belongs.
  it("are off for anything that is no look", () => {
    for (const bad of ["19", "0", "-1", "1.5", "x", "", " 2", "1e0"]) {
      expect(variantsAtBoot(`?areas=${bad}`).areas).toBe(0);
    }
    expect(variantsAtBoot("?statues=5&signs=5&roofdetails=4")).toEqual(
      NO_VARIANTS,
    );
  });
});
