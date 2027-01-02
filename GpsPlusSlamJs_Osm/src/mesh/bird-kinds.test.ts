import { describe, expect, it } from "vitest";

import type { Climate } from "../region/index.js";
import { birdOf, type BirdHabitat } from "./bird-kinds.js";

const seen = (habitat: BirdHabitat, climate: Climate) =>
  new Set(
    Array.from({ length: 400 }, (_, seed) => birdOf(habitat, climate, seed)),
  );

describe("birdOf", () => {
  // Why this test matters: a swan on a pond in the tropics or an egret on a
  // lawn in the north gives an invented bird away at once.
  it("keeps birds of cool and of warm places apart", () => {
    expect(seen("afloat", "temperate")).toContain("swan");
    for (const warm of ["tropical-wet", "tropical-dry", "desert"] as const) {
      expect(seen("afloat", warm)).not.toContain("swan");
      expect(seen("bank", warm)).toContain("egret");
    }
    for (const cool of ["temperate", "continental", "boreal"] as const) {
      expect(seen("bank", cool)).not.toContain("egret");
      expect(seen("sky", cool)).toEqual(new Set([undefined]));
    }
    expect(seen("square", "polar")).toEqual(new Set([undefined]));
  });

  // Why this test matters: the same pond has to have the same birds at the
  // next visit, and ponds are not all alike.
  it("is the same for a seed and varies over seeds", () => {
    expect(birdOf("afloat", "temperate", 9)).toBe(
      birdOf("afloat", "temperate", 9),
    );
    expect(seen("afloat", "temperate").size).toBeGreaterThan(2);
  });
});
