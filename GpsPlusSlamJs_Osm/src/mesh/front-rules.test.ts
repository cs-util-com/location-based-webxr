import { describe, expect, it } from "vitest";

import type { OsmTags } from "../model/osm-feature.js";
import { frontRegions } from "./front-regions.js";
import {
  chooseFront,
  FRONT_LIGHT,
  type FrontChoice,
  type FrontSubject,
} from "./front-rules.js";

const subject = (over: Partial<FrontSubject> = {}): FrontSubject => ({
  key: "way/1",
  tags: { building: "yes" },
  heightM: 9,
  areaM2: 200,
  attached: false,
  region: "europe",
  ...over,
});
const keys = Array.from({ length: 400 }, (_, i) => `way/${1000 + i}`);
const choices = (over: Partial<FrontSubject>): FrontChoice[] =>
  keys.flatMap((key) => chooseFront(subject({ key, ...over })) ?? []);
const ids = (over: Partial<FrontSubject>): Set<string> =>
  new Set(choices(over).map(({ id }) => id));

describe("what never gets a window", () => {
  // Why this test matters: a garage, a roof on posts or a lattice tower with
  // rows of windows is the mistake a viewer sees first; no window is always
  // the smaller one.
  it.each<OsmTags>([
    { building: "garage" },
    { building: "roof" },
    { building: "carport" },
    { building: "yes", man_made: "tower" },
    { building: "yes", man_made: "storage_tank" },
    { building: "industrial", power: "substation" },
    { building: "yes", historic: "monument" },
    { "building:part": "roof" },
    { "building:part": "column" },
    { "building:part": "spire" },
  ])("%o", (tags) => {
    for (const heightM of [3, 30, 300]) {
      expect(chooseFront(subject({ tags, heightM }))).toBeUndefined();
    }
  });

  // Why this test matters: the pieces of a lattice tower say only
  // `building:part=yes`; what they are stands on the outline.
  it("a part of such a building", () => {
    expect(
      chooseFront(
        subject({
          tags: { "building:part": "yes", height: "57" },
          outline: { building: "yes", man_made: "tower" },
        }),
      ),
    ).toBeUndefined();
  });

  // Why this test matters: six of ten buildings say only `yes`, and the small
  // ones are sheds. The same size in a closed row is a house.
  it("a small low hut that stands alone", () => {
    const hut = { heightM: 3, areaM2: 45 };
    expect(choices(hut)).toHaveLength(0);
    expect(
      new Set(choices({ ...hut, attached: true }).map((c) => c.use)),
    ).toEqual(new Set(["house"]));
  });

  // Why this test matters: a large low building nobody described may be a
  // barn or a cinema. Painted boxes on it are worse than a plain wall.
  it("a hall that is only guessed", () => {
    const wide = { heightM: 8, areaM2: 3000, levels: 2 };
    expect(choices(wide).map((c) => c.use)).not.toContain("hall");
    expect(choices({ ...wide, tags: { building: "industrial" } }).length).toBe(
      keys.length,
    );
  });

  // Why this test matters: an old round tower is a keep or a gasholder more
  // often than an office, and flat windows look wrong around a bend.
  it("an old round building, where a modern one has bands of glass", () => {
    const office = (start_date: string) => ({
      curved: true,
      heightM: 30,
      tags: { building: "office", start_date },
    });
    expect(choices(office("1850"))).toHaveLength(0);
    expect(ids(office("1970"))).toEqual(new Set(["office-ribbon"]));
  });
});

describe("chooseFront", () => {
  // Why this test matters: a visitor who comes back must find the same house,
  // on any device.
  it("gives the same front for the same building", () => {
    expect(choices({})).toEqual(choices({}));
  });

  // Why this test matters: a street where every house has the same pattern is
  // what makes invented windows look invented.
  it("gives neighbours different fronts", () => {
    const row = choices({ tags: { building: "apartments" }, attached: true });
    expect(new Set(row.map((f) => f.id)).size).toBeGreaterThan(4);
    const same = row.filter((f, i) => {
      const next = row[i + 1];
      return (
        next !== undefined &&
        f.id === next.id &&
        Math.abs(f.widthM / f.heightM - next.widthM / next.heightM) < 0.005 &&
        f.frame === next.frame &&
        Math.abs(f.bayM - next.bayM) < 0.05
      );
    });
    expect(same).toHaveLength(0);
  });

  // Why this test matters: the owner of a map looks for the kinds of house he
  // knows. Use, age and place must each change the picture.
  it("tells uses, ages and regions apart", () => {
    const flats = (start_date: string, region: FrontSubject["region"]) =>
      ids({
        region,
        heightM: 15,
        attached: true,
        tags: { building: "apartments", start_date },
      });
    expect(flats("1890", "europe")).toContain("tenement");
    expect(flats("1890", "america")).toContain("tenement-sash");
    expect(flats("1890", "europe")).not.toContain("tenement-sash");
    expect(flats("2010", "eastasia")).toContain("mansion-japan");
    expect(flats("2010", "europe")).not.toContain("mansion-japan");
    expect(flats("1965", "europe")).toContain("infill");
  });

  // Why this test matters: a tag decides over the seed. A house of 1890 with a
  // band of glass would be wrong in a way the map could have told us.
  it("follows the year", () => {
    const glazings = (start_date: string): Set<string> =>
      new Set(
        choices({
          heightM: 30,
          tags: { building: "office", start_date },
        }).map((c) => c.glazing),
      );
    for (const year of ["1890", "C19", "before 1900-05"]) {
      expect(glazings(year)).not.toContain("ribbon");
      expect(glazings(year).size).toBeGreaterThan(0);
    }
    expect(glazings("2015-06")).toContain("ribbon");
  });

  // Why this test matters: a named tower stood blank where its use has no type
  // that tall: a mall's tower, a factory of twelve floors. What the map names
  // has windows; only what it does not name may stay plain.
  it.each(["house", "apartments", "retail", "industrial", "school", "hotel"])(
    "has windows for a %s of any height",
    (building) => {
      for (const levels of [1, 2, 4, 8, 13, 28, 60, 92, 160]) {
        for (const attached of [true, false]) {
          const found = choices({
            attached,
            tags: { building },
            heightM: levels * 3.2,
            levels,
            areaM2: 900,
          });
          expect(found, `${levels} floors`).toHaveLength(keys.length);
        }
      }
    },
  );

  // Why this test matters: who is at home in the evening is what lights a town.
  // Why this test matters: bands of office glass under the tiled roof of an old
  // square are what a viewer sees first; where the map names the roof it says
  // more about the age than any guess.
  it("reads the age of a house in a row from its roof", () => {
    const old = (roof: string): number => {
      const tags = { building: "office", "roof:shape": roof };
      const all = choices({ tags, attached: true, heightM: 14 });
      const isOld = all.filter(
        ({ era }) => era === "old" || era === "interwar",
      );
      return isOld.length / all.length;
    };
    expect(old("gabled")).toBeGreaterThan(0.85);
    expect(old("flat")).toBeLessThan(0.4);
  });

  it("lights homes, work and shops apart, and churches not at all", () => {
    const light = (building: string): number | undefined =>
      chooseFront(subject({ tags: { building } }))?.light;
    expect(light("apartments")).toBe(FRONT_LIGHT.home);
    expect(light("office")).toBe(FRONT_LIGHT.work);
    expect(light("retail")).toBe(FRONT_LIGHT.shop);
    expect(light("church")).toBe(FRONT_LIGHT.dark);
  });

  // Why this test matters: a shop needs the height of one; at a dwelling's
  // floor height its glass would touch the windows above.
  it("makes the ground floor of a shop taller", () => {
    const shops = choices({
      tags: { building: "apartments" },
      heightM: 15,
    }).filter((f) => f.ground === "shop");
    expect(shops.length).toBeGreaterThan(20);
    for (const f of shops) expect(f.groundRatio).toBeGreaterThanOrEqual(1.2);
  });
});

describe("frontRegions", () => {
  // Why this test matters: one region named wrong
  // gives a whole country the houses of another.
  it.each([
    ["europe", 52.5, 13.4],
    ["europe", 48.85, 2.35],
    ["britain", 51.5, -0.1],
    ["america", 40.7, -74],
    ["south", 41.4, 2.2],
    ["eastasia", 35.7, 139.7],
    ["tropic", 6.5, 3.4],
    ["tropic", 19, 72.8],
  ] as const)("%s at %d, %d", (region, lat, lng) => {
    expect(frontRegions()({ lat, lng }, 0.5)).toBe(region);
  });
});
