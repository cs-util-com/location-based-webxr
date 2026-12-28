import { describe, expect, it } from "vitest";

import {
  DEFAULT_PALETTE_COLOURS,
  FLAT_ROOF_TONES,
  PITCHED_ROOF_TONES,
  WALL_TONES,
  seededBuildingColours,
  softenTagged,
  type PaletteColours,
} from "./building-palette.js";
import { houseColour } from "./house-colours.js";
import { rgbToLab } from "./cielab.js";

/**
 * WHY THESE TESTS MATTER. The city takes V2's look: untagged buildings in warm seeded tones, not the class
 * colours. A palette fails quietly: every house the same tone, a part striped
 * against its outline, a material tag overriding the palette, a tagged colour
 * lost. None throws, so each is asserted.
 */
describe("seededBuildingColours", () => {
  it("keeps V2's tones: six walls, five clay and two slate roofs, four flat greys", () => {
    expect(WALL_TONES).toHaveLength(6);
    expect(PITCHED_ROOF_TONES).toHaveLength(7);
    expect(FLAT_ROOF_TONES).toHaveLength(4);
  });

  it("is the same colour for the same key, every time", () => {
    const a = seededBuildingColours(
      { building: "house" },
      undefined,
      "way/7",
      true,
    );
    const b = seededBuildingColours(
      { building: "house" },
      undefined,
      "way/7",
      true,
    );
    expect(a).toEqual(b);
  });

  it("spreads keys over every tone", () => {
    const walls = new Set<number>();
    const pitched = new Set<number>();
    const flat = new Set<number>();
    for (let i = 0; i < 400; i++) {
      walls.add(seededBuildingColours({}, undefined, `way/${i}`, true).wall);
      pitched.add(seededBuildingColours({}, undefined, `way/${i}`, true).roof);
      flat.add(seededBuildingColours({}, undefined, `way/${i}`, false).roof);
    }
    expect([...walls].sort()).toEqual([...WALL_TONES].sort());
    expect([...pitched].sort()).toEqual([...PITCHED_ROOF_TONES].sort());
    expect([...flat].sort()).toEqual([...FLAT_ROOF_TONES].sort());
  });

  it("picks the roof list by the roof's shape", () => {
    for (let i = 0; i < 50; i++) {
      const key = `way/${i}`;
      expect(PITCHED_ROOF_TONES).toContain(
        seededBuildingColours({}, undefined, key, true).roof,
      );
      expect(FLAT_ROOF_TONES).toContain(
        seededBuildingColours({}, undefined, key, false).roof,
      );
    }
  });

  it("lets building:colour and roof:colour win, the part's then its outline's", () => {
    const own = seededBuildingColours(
      { "building:colour": "#112233", "roof:colour": "#445566" },
      { "building:colour": "#ffffff", "roof:colour": "#000000" },
      "way/1",
      true,
    );
    expect(own).toEqual({ wall: 0x112233, roof: 0x445566 });
    const outline = seededBuildingColours(
      {},
      { "building:colour": "red", "roof:colour": "#000000" },
      "way/1",
      false,
    );
    expect(outline).toEqual({ wall: 0xff0000, roof: 0x000000 });
  });

  it("ignores building:material under the palette", () => {
    const plain = seededBuildingColours({}, undefined, "way/9", true);
    const brick = seededBuildingColours(
      { "building:material": "brick" },
      undefined,
      "way/9",
      true,
    );
    expect(brick).toEqual(plain);
  });

  it("ignores a colour tag that does not parse", () => {
    const plain = seededBuildingColours({}, undefined, "way/3", true);
    expect(
      seededBuildingColours(
        { "building:colour": "#gggggg", "roof:colour": "constructor" },
        undefined,
        "way/3",
        true,
      ),
    ).toEqual(plain);
  });

  it("never throws on a key that is not a string", () => {
    expect(() =>
      seededBuildingColours(
        {},
        undefined,
        undefined as unknown as string,
        true,
      ),
    ).not.toThrow();
  });
});

/**
 * WHY THESE TESTS MATTER (city look exploration 2026-11-15, direction B). A
 * scheme may tell towers from walk-ups, read `building:material` and jitter
 * each building's lightness. The order of those rules is the design: a
 * mapper's colour beats a material, a material beats the height, the height
 * beats the plain list, and the jitter comes last. A wrong order draws a
 * plausible city in the wrong colours, so each step is asserted on its own,
 * with one-tone lists so the winning rule is visible in the result.
 */
describe("seededBuildingColours under scheme rules", () => {
  const RULES: PaletteColours = {
    ...DEFAULT_PALETTE_COLOURS,
    honourColourTags: true,
    walls: [0x111111],
    towerWalls: [0x222222],
    towerFromM: 40,
    honourMaterialTags: true,
    materialWalls: new Map([
      ["brick", 0x333333],
      ["glass", 0x444444],
    ]),
    wallJitterL: 0,
  };
  const wall = (
    tags: Record<string, string>,
    heightM: number,
    colours: PaletteColours = RULES,
    outline?: Record<string, string>,
  ): number =>
    seededBuildingColours(tags, outline, "way/5", false, colours, heightM).wall;

  it("keeps the default free of every new rule", () => {
    // Why: the default is what every app without a scheme draws; its golden
    // digests (`colour-identity.test.ts`) hold only while these stay off.
    expect(DEFAULT_PALETTE_COLOURS.towerWalls).toBe(WALL_TONES);
    expect(DEFAULT_PALETTE_COLOURS.towerFromM).toBe(Number.POSITIVE_INFINITY);
    expect(DEFAULT_PALETTE_COLOURS.honourMaterialTags).toBe(false);
    expect(DEFAULT_PALETTE_COLOURS.materialWalls.size).toBe(0);
    expect(DEFAULT_PALETTE_COLOURS.wallJitterL).toBe(0);
    for (let i = 0; i < 50; i++) {
      const key = `way/${i}`;
      const plain = seededBuildingColours({}, undefined, key, true);
      expect(
        seededBuildingColours(
          { "building:material": "glass" },
          undefined,
          key,
          true,
          DEFAULT_PALETTE_COLOURS,
          400,
        ),
      ).toEqual(plain);
    }
  });

  it("draws the tower list at and above towerFromM, the walls below it", () => {
    expect(wall({}, 39.9)).toBe(0x111111);
    expect(wall({}, 40)).toBe(0x222222);
    expect(wall({}, 250)).toBe(0x222222);
  });

  it("treats a missing or unreadable height as no tower", () => {
    expect(
      seededBuildingColours({}, undefined, "way/5", false, RULES).wall,
    ).toBe(0x111111);
    expect(wall({}, Number.NaN)).toBe(0x111111);
    expect(wall({}, Number.POSITIVE_INFINITY)).toBe(0x111111);
  });

  it("lets a material tag beat the height, the part's then its outline's", () => {
    expect(wall({ "building:material": "brick" }, 250)).toBe(0x333333);
    expect(wall({}, 10, RULES, { "building:material": "glass" })).toBe(
      0x444444,
    );
    expect(
      wall({ "building:material": "brick" }, 10, RULES, {
        "building:material": "glass",
      }),
    ).toBe(0x333333);
  });

  it("reads a material tag as OSM writes it: case, spaces, the first of a list", () => {
    expect(wall({ "building:material": " Glass " }, 10)).toBe(0x444444);
    expect(wall({ "building:material": "brick;concrete" }, 10)).toBe(0x333333);
  });

  it("falls through a material the scheme does not name", () => {
    expect(wall({ "building:material": "adobe" }, 10)).toBe(0x111111);
    expect(wall({ "building:material": "adobe" }, 60)).toBe(0x222222);
  });

  it("ignores material tags when honourMaterialTags is false", () => {
    const off = { ...RULES, honourMaterialTags: false };
    expect(wall({ "building:material": "brick" }, 10, off)).toBe(0x111111);
  });

  it("lets a colour tag beat a material tag", () => {
    expect(
      wall({ "building:colour": "#abcdef", "building:material": "brick" }, 60),
    ).toBe(0xabcdef);
  });

  it("leaves the roof to its own rules", () => {
    const tagged = seededBuildingColours(
      { "building:material": "brick" },
      undefined,
      "way/5",
      false,
      { ...RULES, wallJitterL: 5 },
      250,
    );
    expect(tagged.roof).toBe(
      seededBuildingColours({}, undefined, "way/5", false, RULES).roof,
    );
  });

  it("jitters the picked wall's lightness, whichever rule picked it", () => {
    // Why: one material maps to one tone, so a block of 100 glass towers
    // would be one flat colour without the jitter; it must reach the
    // material, tower and plain picks alike, and use most of its range.
    const jittered = { ...RULES, wallJitterL: 3 };
    for (const [tags, heightM, base] of [
      [{}, 10, 0x111111],
      [{}, 60, 0x222222],
      [{ "building:material": "brick" }, 10, 0x333333],
    ] as const) {
      const shifts = new Set<number>();
      let largest = 0;
      for (let i = 0; i < 200; i++) {
        const got = seededBuildingColours(
          tags,
          undefined,
          `way/${i}`,
          false,
          jittered,
          heightM,
        ).wall;
        const d = rgbToLab(got).l - rgbToLab(base).l;
        shifts.add(Math.round(d * 10));
        largest = Math.max(largest, Math.abs(d));
      }
      expect(shifts.size).toBeGreaterThan(10);
      expect(largest).toBeGreaterThan(2);
    }
  });

  it("jitters a colour tag too, as the last step", () => {
    const tag = { "building:colour": "#808080" };
    const keys = Array.from({ length: 50 }, (_, i) => `way/${i}`);
    const walls = new Set(
      keys.map(
        (key) =>
          seededBuildingColours(tag, undefined, key, false, {
            ...RULES,
            wallJitterL: 3,
          }).wall,
      ),
    );
    expect(walls.size).toBeGreaterThan(5);
  });
});

/**
 * WHY THESE TESTS MATTER. A look that keeps the mapped colours and stays one
 * picture has to change them, by a known amount: none at 0 (the mapper's
 * colour, byte for byte), all the lightness at 1, and never the hue, or a
 * blue tower turns into a beige one and the tag was read for nothing.
 */
describe("softened colour tags", () => {
  const cream = [0xf7efda, 0xf3e7cb];
  const hue = (rgb: number): number => {
    const { a, b } = rgbToLab(rgb);
    return (Math.atan2(b, a) * 180) / Math.PI;
  };
  const chroma = (rgb: number): number => {
    const { a, b } = rgbToLab(rgb);
    return Math.hypot(a, b);
  };
  const look = (tagSoftening: number): PaletteColours => ({
    ...DEFAULT_PALETTE_COLOURS,
    walls: cream,
    pitchedRoofs: [0xa05a3c],
    flatRoofs: [0xa05a3c],
    flatTownRoofs: [0xd8d2c4],
    towerWalls: [0x8fa0ac],
    towerFromM: 40,
    tagSoftening,
  });
  const tags = { "building:colour": "#1a3c8a", "roof:colour": "#202020" };
  const paint = (strength: number, heightM = 10, flatTown = false) =>
    seededBuildingColours(
      tags,
      undefined,
      "way/5",
      false,
      look(strength),
      heightM,
      flatTown,
    );

  it("leaves a tagged colour as mapped at strength 0", () => {
    expect(paint(0)).toEqual({ wall: 0x1a3c8a, roof: 0x202020 });
    for (const tone of [0x000000, 0xffffff, 0x123456, 0xff0000]) {
      expect(softenTagged(tone, cream, 0)).toBe(tone);
    }
  });

  it("gives the list's lightness at strength 1 and keeps the hue", () => {
    const mean = (rgbToLab(0xf7efda).l + rgbToLab(0xf3e7cb).l) / 2;
    for (const tone of [0x1a3c8a, 0x8a2a1a, 0x2a6a3a, 0x000000, 0x777777]) {
      const soft = softenTagged(tone, cream, 1);
      expect(Math.abs(rgbToLab(soft).l - mean)).toBeLessThan(1);
    }
    for (const tone of [0x1a3c8a, 0x8a2a1a, 0x2a6a3a]) {
      const turn = Math.abs(hue(softenTagged(tone, cream, 1)) - hue(tone));
      expect(Math.min(turn, 360 - turn)).toBeLessThan(6);
    }
  });

  it("moves further with every step of the strength", () => {
    const at = [0, 0.25, 0.5, 0.75, 1].map((s) =>
      softenTagged(0x8a2a1a, cream, s),
    );
    for (let i = 1; i < at.length; i++) {
      expect(rgbToLab(at[i]!).l).toBeGreaterThan(rgbToLab(at[i - 1]!).l);
      expect(chroma(at[i]!)).toBeLessThan(chroma(at[i - 1]!));
    }
  });

  it("invents no hue for a grey", () => {
    expect(chroma(softenTagged(0x777777, [0xa05a3c], 1))).toBeLessThan(1);
  });

  it("pulls toward the list the building would draw from without its tag", () => {
    // A tagged tower goes toward the tower tones, a tagged flat roof among
    // towers toward the flat town's, not toward the clay.
    const l = (rgb: number): number => rgbToLab(rgb).l;
    expect(Math.abs(l(paint(1, 60, true).wall) - l(0x8fa0ac))).toBeLessThan(1);
    expect(Math.abs(l(paint(1).roof) - l(0xa05a3c))).toBeLessThan(1);
    expect(Math.abs(l(paint(1, 10, true).roof) - l(0xd8d2c4))).toBeLessThan(1);
  });

  it("takes a tall building of a pitched town for no tower", () => {
    // Why this test matters: what stands over 40 m in an old town is a
    // steeple, a town hall or a palace with a dome, and the tower
    // list would give it walls of grey-blue glass.
    const of = (flatTown: boolean, colours = look(0)) =>
      seededBuildingColours(
        {},
        undefined,
        "way/5",
        false,
        colours,
        60,
        flatTown,
      ).wall;
    expect(of(true)).toBe(0x8fa0ac);
    expect(cream).toContain(of(false));
    // A scheme without roof tones for a flat town never asks, so its tower
    // rule holds everywhere.
    expect(of(false, { ...look(0), flatTownRoofs: [] })).toBe(0x8fa0ac);
  });

  it("takes a tall place of worship of a flat town for no tower", () => {
    // Why this test matters: a cathedral between flat roofs is over 40 m
    // high too, and stood there in the grey-blue glass of an office tower.
    const of = (
      t: Record<string, string>,
      outline?: Record<string, string>,
      colours = look(0),
    ) =>
      seededBuildingColours(t, outline, "way/5", false, colours, 60, true).wall;
    for (const building of ["church", "cathedral", "mosque", "temple"])
      expect(cream).toContain(of({ building }));
    expect(cream).toContain(
      of({ building: "yes", amenity: "place_of_worship" }),
    );
    // A spire mapped as a part: only its outline says what it belongs to.
    expect(cream).toContain(
      of({ "building:part": "yes" }, { building: "cathedral" }),
    );
    expect(of({ building: "office" })).toBe(0x8fa0ac);
    // A scheme that never asks what town it is in keeps its rule.
    expect(
      of({ building: "church" }, undefined, { ...look(0), flatTownRoofs: [] }),
    ).toBe(0x8fa0ac);
  });

  it("softens no material tone and no picked tone", () => {
    const rules = {
      ...look(1),
      honourMaterialTags: true,
      materialWalls: new Map([["brick", 0x8f695e]]),
    };
    const of = (t: Record<string, string>) =>
      seededBuildingColours(t, undefined, "way/5", true, rules, 10);
    expect(of({ "building:material": "brick" }).wall).toBe(0x8f695e);
    expect(cream).toContain(of({}).wall);
    expect(of({}).roof).toBe(0xa05a3c);
  });
});

describe("mapped colours as house colours", () => {
  const paint = (
    houseColours: boolean,
    tags: Record<string, string>,
    outline?: Record<string, string>,
  ) =>
    seededBuildingColours(tags, outline, "way/5", true, {
      ...DEFAULT_PALETTE_COLOURS,
      houseColours,
    });

  it("reaches walls and roofs, also through the outline", () => {
    // Why: the switch is read in one place for four tags; a part that took its
    // outline's raw red would stand beside calm walls.
    const red = { "building:colour": "red", "roof:colour": "blue" };
    expect(paint(false, red)).toEqual({ wall: 0xff0000, roof: 0x0000ff });
    const calm = { wall: houseColour("red"), roof: houseColour("blue") };
    expect(paint(true, red)).toEqual(calm);
    expect(paint(true, { "building:part": "yes" }, red)).toEqual(calm);
  });

  it("leaves an untagged house in the scheme's own tones", () => {
    // Why: the tones of the lists are muted already.
    expect(paint(true, {})).toEqual(paint(false, {}));
  });
});

describe("a mapped roof material under house colours", () => {
  const roofOf = (
    tags: Record<string, string>,
    outline?: Record<string, string>,
    houseColours = true,
    key = "way/5",
  ) =>
    seededBuildingColours(tags, outline, key, true, {
      ...DEFAULT_PALETTE_COLOURS,
      houseColours,
    });
  const lab = (rgb: number) => rgbToLab(rgb);

  it("decides the roof where no colour is mapped", () => {
    // Why: 6 100 mapped tile roofs took a random tone, two in seven of them
    // slate grey, and green copper roofs came out brown.
    for (let i = 0; i < 40; i++) {
      const at = (material: string) =>
        lab(
          roofOf({ "roof:material": material }, undefined, true, `way/${i}`)
            .roof,
        );
      expect(at("roof_tiles").a).toBeGreaterThan(8);
      expect(at("copper").a).toBeLessThan(-5);
      expect(Math.hypot(at("slate").a, at("slate").b)).toBeLessThan(6);
    }
  });

  it("takes the wall's colour for stone", () => {
    // Why: a stone tower wore a ring of red tiles under its stone spire.
    const { wall, roof } = roofOf({
      "building:colour": "#726555",
      "roof:material": "stone",
    });
    expect(roof).toBe(wall);
  });

  it("asks the part first, then its outline, and a colour before a material", () => {
    // Why: a stone part of a building with a red roof is not red.
    const red = { "roof:colour": "#8a4a3a" };
    const stone = roofOf({ "roof:material": "stone" }, red);
    expect(stone.roof).toBe(stone.wall);
    expect(roofOf({}, { "roof:material": "stone" }).roof).toBe(roofOf({}).wall);
    expect(roofOf({ ...red, "roof:material": "copper" }).roof).toBe(
      roofOf(red).roof,
    );
  });

  it("changes nothing for an unknown material or a scheme that does not ask", () => {
    // Why: `roof:material` is free text, and the other apps' cities stay as
    // they are.
    const plain = roofOf({});
    for (const material of ["constructor", "", "asbestos"])
      expect(roofOf({ "roof:material": material })).toEqual(plain);
    expect(roofOf({ "roof:material": "copper" }, undefined, false)).toEqual(
      plain,
    );
  });
});
