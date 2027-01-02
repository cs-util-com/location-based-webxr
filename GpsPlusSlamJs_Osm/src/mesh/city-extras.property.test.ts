import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  chooseCityExtras,
  CITY_EXTRAS,
  type CityExtraName,
} from "./city-extras.js";

const names = Object.keys(CITY_EXTRAS) as CityExtraName[];
const silent = (message: string): never => {
  throw new Error(message);
};

describe("chooseCityExtras, for any link", () => {
  // Why this test matters: the choice is part of every build key. The same
  // extras in another order would build the whole city again.
  it("gives one answer however a link orders its names", () => {
    const some = fc.subarray([...names, "all"]);
    fc.assert(
      fc.property(some, some, (added, left) => {
        const ask = (a: string[], b: string[]) =>
          chooseCityExtras({ with: a.join(), without: b.join() }, silent);
        const got = ask(added, left);
        expect(ask([...added].reverse(), [...left, ...left])).toEqual(got);
        expect(got).toEqual(names.filter((name) => got.includes(name)));
        expect(got.some((name) => left.includes(name))).toBe(false);
      }),
    );
  });
});
