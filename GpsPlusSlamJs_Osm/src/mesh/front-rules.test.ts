import { describe, expect, it } from "vitest";

import type { OsmTags } from "../model/osm-feature.js";
import {
  chooseFront,
  FRONT_GROUND,
  FRONT_LIGHT,
  FRONT_PATTERN,
  frontUseOf,
  type FrontSubject,
} from "./front-rules.js";
import { solveFront } from "./wall-fronts.js";

const subject = (over: Partial<FrontSubject> = {}): FrontSubject => ({
  key: "way/1",
  tags: { building: "yes" },
  heightM: 9,
  areaM2: 200,
  attached: false,
  warm: false,
  ...over,
});
const keys = Array.from({ length: 400 }, (_, i) => `way/${1000 + i}`);

describe("what never gets a window", () => {
  // WHY: a garage, a roof on posts or a lattice tower with rows of windows is
  // the mistake a viewer sees first; no window is always the smaller one.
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

  // WHY: the pieces of a lattice tower say only `building:part=yes`; what they
  // are stands on the outline.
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

  // WHY: six of ten buildings say only `yes`, and the small ones are sheds.
  // The same size in a closed row is a house.
  it("a small low hut that stands alone", () => {
    const hut = subject({ heightM: 3, areaM2: 45 });
    expect(frontUseOf(hut)).toBe("blank");
    expect(frontUseOf({ ...hut, attached: true })).toBe("house");
  });
});

describe("chooseFront", () => {
  // WHY: a visitor who comes back must find the same house, on any device.
  it("gives the same front for the same building", () => {
    for (const key of keys.slice(0, 50)) {
      expect(chooseFront(subject({ key }))).toEqual(
        chooseFront(subject({ key })),
      );
    }
  });

  // WHY: a street where every house has the same pattern is what makes
  // invented windows look invented.
  it("gives neighbours different fronts", () => {
    const row = keys.map((key) =>
      chooseFront(
        subject({ key, tags: { building: "apartments" }, attached: true }),
      ),
    );
    expect(new Set(row.map((f) => f?.id)).size).toBeGreaterThan(4);
    const same = row.filter(
      (f, i) => i > 0 && JSON.stringify(f) === JSON.stringify(row[i - 1]),
    );
    expect(same).toHaveLength(0);
  });

  // WHY: a tag decides over the seed. A house of 1890 with a ribbon of glass
  // would be wrong in a way the map could have told us.
  it("follows the year", () => {
    const patterns = (start_date: string): Set<number | undefined> =>
      new Set(
        keys.map(
          (key) =>
            chooseFront(
              subject({
                key,
                heightM: 30,
                tags: { building: "office", start_date },
              }),
            )?.pattern,
        ),
      );
    const glass = [FRONT_PATTERN.ribbon, FRONT_PATTERN.curtain];
    for (const year of ["1890", "C19", "before 1900-05"]) {
      for (const p of glass) expect(patterns(year)).not.toContain(p);
    }
    for (const p of glass) expect(patterns("2015-06")).toContain(p);
  });

  // WHY: towers stood blank where a use has no type that tall: a mall's tower,
  // a factory of twelve floors, a flat of 88. The largest walls of their city.
  it.each(["house", "apartments", "retail", "industrial", "school", "hotel"])(
    "has windows for a %s of any height",
    (building) => {
      for (const floors of [1, 2, 4, 8, 13, 28, 60, 92, 160]) {
        for (const attached of [true, false]) {
          for (const key of keys.slice(0, 20)) {
            const front = chooseFront(
              subject({
                key,
                attached,
                tags: { building },
                heightM: floors * 3.2,
                levels: floors,
                areaM2: 900,
              }),
            );
            expect(front, `${floors} floors`).toBeDefined();
          }
        }
      }
    },
  );

  // WHY: a hall is told from a block by its mapped floors, not by its height:
  // nine floors in 27 m have windows, not four gates one over another.
  it("counts mapped floors, not metres", () => {
    for (const key of keys) {
      const front = chooseFront(
        subject({
          key,
          tags: { building: "industrial" },
          heightM: 27,
          levels: 9,
        }),
      );
      expect(front?.pattern).not.toBe(FRONT_PATTERN.none);
    }
  });

  // WHY: who is at home in the evening is what lights a town.
  it("lights homes, work and shops apart, and churches not at all", () => {
    const light = (building: string): number | undefined =>
      chooseFront(subject({ tags: { building } }))?.light;
    expect(light("apartments")).toBe(FRONT_LIGHT.home);
    expect(light("office")).toBe(FRONT_LIGHT.work);
    expect(light("retail")).toBe(FRONT_LIGHT.shop);
    expect(light("church")).toBe(FRONT_LIGHT.dark);
  });

  // WHY: every window must fit its own bay and floor in every row of the
  // table, or the shader draws it into the next one.
  it("keeps every window inside its bay and floor", () => {
    const uses = "house apartments office retail industrial church school";
    const more = "hotel train_station parking";
    const fronts = `${uses} ${more}`.split(" ").flatMap((building) =>
      keys.flatMap((key) =>
        [6, 14, 60].map((heightM) => ({
          heightM,
          front: chooseFront(
            subject({ key, tags: { building }, heightM, areaM2: 900 }),
          ),
        })),
      ),
    );
    let solved = 0;
    for (const { front, heightM } of fronts) {
      if (front === undefined) continue;
      const across = front.pattern === FRONT_PATTERN.pair ? 2.3 : 1;
      const bays = [0.8, 1, 1.51, 2, 2.51, 3.51, 20];
      for (const wall of bays.map((n) => n * front.bayM + 1)) {
        const s = solveFront(front, [0, wall], heightM, undefined, true);
        if (s === undefined) continue;
        expect(s.widthShare * across, front.id).toBeLessThan(1);
        expect(s.sillShare + s.heightShare, front.id).toBeLessThan(1);
        expect(s.bays * s.bayM, front.id).toBeLessThan(wall);
        solved += 1;
      }
    }
    expect(solved).toBeGreaterThan(10_000);
  });

  // WHY: a shop needs the height of one; at a dwelling's floor height its
  // glass would touch the windows above.
  it("makes the ground floor of a shop taller", () => {
    const shops = keys
      .map((key) =>
        chooseFront(
          subject({ key, tags: { building: "apartments" }, heightM: 15 }),
        ),
      )
      .filter((f) => f?.ground === FRONT_GROUND.shop);
    expect(shops.length).toBeGreaterThan(20);
    for (const f of shops) expect(f?.groundRatio).toBeGreaterThanOrEqual(1.2);
  });
});
