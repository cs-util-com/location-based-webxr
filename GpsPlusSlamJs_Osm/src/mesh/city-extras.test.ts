import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  chooseCityExtras,
  CITY_EXTRAS,
  cityExtrasInAr,
  type CityExtra,
  type CityExtraName,
} from "./city-extras.js";

const list: Readonly<Record<string, CityExtra>> = CITY_EXTRAS;
const names = Object.keys(list) as CityExtraName[];
const usual = names.filter((name) => list[name]!.isUsual);
const silent = (message: string): never => {
  throw new Error(message);
};

describe("CITY_EXTRAS", () => {
  // Why this test matters: a name is typed into links and split at commas. One
  // with a capital letter or a comma could never be asked for, and one called
  // `all` would switch on every other. The order keeps two new lines apart.
  it("has names a link can carry, in the order of the alphabet", () => {
    for (const name of names) expect(name).toMatch(/^(?!all$)[a-z][a-z0-9-]*$/);
    expect(names).toEqual([...names].sort());
  });
});

describe("chooseCityExtras", () => {
  // Why this test matters: a visitor's link names none, and must show exactly
  // what the list calls usual.
  it("gives the usual ones without a word in the link", () => {
    expect(chooseCityExtras({}, silent)).toEqual(usual);
    expect(chooseCityExtras({ with: null, without: "" }, silent)).toEqual(
      usual,
    );
  });

  // Why this test matters: a before and after picture is two links. What one
  // leaves out and the other has must be that one extra and nothing else.
  it("adds and leaves out by name, leaving out being the stronger", () => {
    const only = { with: "graves", without: "all" };
    expect(chooseCityExtras(only, silent)).toEqual(["graves"]);
    expect(chooseCityExtras({ without: " Graves " }, silent)).not.toContain(
      "graves",
    );
    const both = { with: "all,graves", without: "graves" };
    expect(chooseCityExtras(both, silent)).not.toContain("graves");
    expect(chooseCityExtras({ with: "all" }, silent)).toEqual(names);
    expect(chooseCityExtras({ without: "all" }, silent)).toEqual([]);
  });

  // Why this test matters: a mistyped name silently showing the usual city
  // would pass for a picture with the extra in it. `constructor` is a name
  // every plain object answers to.
  it("says which names it does not know, once for each key", () => {
    const said: string[] = [];
    const asked = { with: "grave,constructor", without: "graves,crs" };
    const got = chooseCityExtras(asked, (message) => said.push(message));
    expect(got).not.toContain("graves");
    expect(said).toEqual([
      'with: "grave,constructor" ignored: no such extra',
      'without: "crs" ignored: no such extra',
    ]);
  });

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

describe("cityExtrasInAr", () => {
  // Why this test matters: an invented thing over the camera picture stands on
  // the real street. Only what its line in the list allows may pass.
  it("keeps only what the list allows there", () => {
    const allowed = names.filter((name) => list[name]!.isInAr === true);
    expect(cityExtrasInAr(names)).toEqual(allowed);
    expect(cityExtrasInAr(["graves"])).toEqual([]);
    expect(cityExtrasInAr([])).toEqual([]);
  });
});
