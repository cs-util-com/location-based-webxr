import { describe, expect, it } from "vitest";

import { loadSite } from "../test-utils/load-fixtures.js";
import { parseOverpassJson } from "../model/overpass-parser.js";
import { barrierColour } from "./barrier-colours.js";
import { seededBuildingColours } from "./building-palette.js";
import { buildCity } from "./city.js";
import {
  DEFAULT_CITY_COLOUR_SCHEME,
  FOREST_MAX_TONES,
  PAINTED_CITY_PALETTE,
  PAINTED_TONES,
  validateCityColourScheme,
  type CityColourScheme,
} from "./colour-scheme.js";
import { enuFrameAt } from "./enu.js";
import { roadColour } from "./feature-colours.js";
import {
  deriveFieldBoundary,
  deriveFieldTones,
  deriveMeadowTones,
  FIELD_TONE_COUNT,
  MEADOW_TONE_COUNT,
} from "./field-parcels.js";
import { srgbToLinear } from "./srgb.js";

/** Every key of a map set to one colour. */
function fill<K>(map: ReadonlyMap<K, number>, colour: number): Map<K, number> {
  return new Map([...map.keys()].map((k) => [k, colour]));
}

/** A scheme whose every layer is one flat colour, tags painted over. */
function flatScheme(c: {
  wall: number;
  pitched: number;
  flat: number;
  road: number;
}): CityColourScheme {
  const d = DEFAULT_CITY_COLOUR_SCHEME;
  return {
    ...d,
    honourColourTags: false,
    walls: [c.wall],
    pitchedRoofs: [c.pitched],
    flatRoofs: [c.flat],
    roads: fill(d.roads, c.road),
    roadSurfaces: fill(d.roadSurfaces, c.road),
    sidewalk: c.road,
    defaultRoad: c.road,
    // Zebra paint lands in the road chunks too, by the same raw rule.
    markings: c.road,
    trackBed: c.road,
    trackRail: c.road,
    barriers: fill(d.barriers, c.wall),
    barrierMaterials: fill(d.barrierMaterials, c.wall),
  };
}

const heidelberg = loadSite("heidelberg-altstadt");
const heidelbergFeatures = parseOverpassJson(heidelberg.payload).features;
const heidelbergGround = { frame: enuFrameAt(heidelberg.centre) };

describe("DEFAULT_CITY_COLOUR_SCHEME", () => {
  // WHY: the default is the scheme every consumer without one draws in; it
  // must itself pass the validation a demo's schemes pass, or the rule
  // "a scheme lists every colour" would be one the default breaks.
  it("validates", () => {
    expect(validateCityColourScheme(DEFAULT_CITY_COLOUR_SCHEME)).toBe(
      DEFAULT_CITY_COLOUR_SCHEME,
    );
  });

  // WHY: the default is built from the tables that own today's colours, not a
  // copy; a copy would drift from the tables the existing tests pin.
  it("is today's ground and land use", () => {
    expect(DEFAULT_CITY_COLOUR_SCHEME.ground).toBe(0x6b7280);
    expect(DEFAULT_CITY_COLOUR_SCHEME.landUse.get("park")).toBe(0x7a866c);
    expect(DEFAULT_CITY_COLOUR_SCHEME.landUse.size).toBe(27);
    expect(DEFAULT_CITY_COLOUR_SCHEME.roadsBySurface).toBe(true);
    expect(DEFAULT_CITY_COLOUR_SCHEME.honourColourTags).toBe(true);
  });

  // WHY: the forest renderer picks a crown's tone from these lists by its
  // colour seed; the default must be the greens the forest look was chosen
  // in (six broadleaf, four darker conifer tones), within the renderer's cap.
  it("holds the forest look's broadleaf and conifer tones", () => {
    expect(DEFAULT_CITY_COLOUR_SCHEME.forestBroadleafTones).toEqual([
      0x3f6b2a, 0x4a7530, 0x36602a, 0x557d33, 0x2f5a26, 0x5e8236,
    ]);
    expect(DEFAULT_CITY_COLOUR_SCHEME.forestNeedleTones).toEqual([
      0x24452a, 0x2a4d2d, 0x1f3f27, 0x30552f,
    ]);
    expect(FOREST_MAX_TONES).toBe(16);
  });

  // WHY: the default parcels must read as today's farmland and meadow, only
  // lighter and darker, so a site with fields keeps its colours with the
  // parcels on; a tone off the farmland's hue would be a look change.
  it("derives its parcel tones and boundary from its farmland and meadow", () => {
    const d = DEFAULT_CITY_COLOUR_SCHEME;
    const farmland = d.landUse.get("farmland") ?? 0;
    expect(d.fieldTones).toEqual(deriveFieldTones(farmland));
    expect(d.meadowTones).toEqual(
      deriveMeadowTones(d.landUse.get("meadow") ?? 0),
    );
    expect(d.fieldBoundary).toBe(deriveFieldBoundary(farmland));
    expect(d.fieldTones).toHaveLength(FIELD_TONE_COUNT);
    expect(d.meadowTones).toHaveLength(MEADOW_TONE_COUNT);
  });
});

describe("validateCityColourScheme", () => {
  const d = DEFAULT_CITY_COLOUR_SCHEME;
  // WHY: each case is a way a hand-written scheme goes wrong; a scheme that
  // passed with any of them would draw NaN, black or the default's colour
  // where its author meant their own.
  it.each([
    ["not an object", null],
    ["a string", "today"],
    ["a non-boolean flag", { ...d, honourColourTags: 1 }],
    ["a colour out of range", { ...d, ground: 0x1000000 }],
    ["a negative colour", { ...d, sidewalk: -1 }],
    ["a fractional colour", { ...d, defaultRoad: 1.5 }],
    ["an empty tone list", { ...d, walls: [] }],
    ["a bad tone", { ...d, flatRoofs: [0x111111, Number.NaN] }],
    ["a plain object for a map", { ...d, roads: { residential: 0 } }],
    [
      "a missing map key",
      { ...d, landUse: new Map([...d.landUse].filter(([k]) => k !== "park")) },
    ],
    ["an unknown map key", { ...d, trees: new Map([...d.trees, ["oak", 0]]) }],
    [
      "a bad map colour",
      { ...d, barriers: new Map([...d.barriers, ["hedge", 0x1000000]]) },
    ],
    ["a non-boolean barrier flag", { ...d, honourBarrierTags: 1 }],
    ["no flat town list at all", { ...d, flatTownRoofs: undefined }],
    ["a bad flat town tone", { ...d, flatTownRoofs: [0x111111, -1] }],
    ["a softening below 0", { ...d, tagSoftening: -0.1 }],
    ["a softening above 1", { ...d, tagSoftening: 1.1 }],
    ["a softening that is no number", { ...d, tagSoftening: Number.NaN }],
    ["a non-boolean material flag", { ...d, honourMaterialTags: "yes" }],
    ["an empty tower list", { ...d, towerWalls: [] }],
    ["an empty broadleaf forest list", { ...d, forestBroadleafTones: [] }],
    [
      "a conifer forest list over the renderer's cap",
      { ...d, forestNeedleTones: Array<number>(FOREST_MAX_TONES + 1).fill(0) },
    ],
    ["a bad forest tone", { ...d, forestNeedleTones: [0x24452a, -1] }],
    // The tint's tone lists are fixed: every look shares one raster whose
    // parcel bytes index exactly that many palette entries.
    [
      "a field tone list one short",
      { ...d, fieldTones: d.fieldTones.slice(1) },
    ],
    [
      "a field tone list one long",
      { ...d, fieldTones: [...d.fieldTones, 0x123456] },
    ],
    [
      "a meadow tone list one short",
      { ...d, meadowTones: d.meadowTones.slice(1) },
    ],
    ["a bad meadow tone", { ...d, meadowTones: [0, 0, 0, 0x1000000] }],
    // A sparse list has the right length but no colours: forEach skips the
    // holes, so only an indexed check catches it.
    [
      "a sparse field tone list",
      { ...d, fieldTones: new Array<number>(FIELD_TONE_COUNT) },
    ],
    [
      "a sparse meadow tone list",
      { ...d, meadowTones: new Array<number>(MEADOW_TONE_COUNT) },
    ],
    ["a field boundary out of range", { ...d, fieldBoundary: -1 }],
    ["a tower height of NaN", { ...d, towerFromM: Number.NaN }],
    ["a tower height of 0", { ...d, towerFromM: 0 }],
    ["a negative tower height", { ...d, towerFromM: -5 }],
    ["a tower height as text", { ...d, towerFromM: "40" }],
    ["a negative jitter", { ...d, wallJitterL: -1 }],
    ["a NaN jitter", { ...d, wallJitterL: Number.NaN }],
    ["a jitter above the cap", { ...d, wallJitterL: 25 }],
    ["a plain object for the materials", { ...d, materialWalls: {} }],
    [
      "a material key that would never be read",
      { ...d, materialWalls: new Map([["Brick", 0x8f695e]]) },
    ],
    [
      "a material key holding a list (only a list's first entry is read)",
      { ...d, materialWalls: new Map([["brick;glass", 0x8f695e]]) },
    ],
    [
      "an empty material key",
      { ...d, materialWalls: new Map([["", 0x8f695e]]) },
    ],
    [
      "a bad material colour",
      { ...d, materialWalls: new Map([["brick", -1]]) },
    ],
  ])("refuses %s", (_name, scheme) => {
    expect(() => validateCityColourScheme(scheme)).toThrow(RangeError);
  });

  // WHY: the height, material and jitter rules take values the plain lists
  // do not (a height that may be infinite, a free-keyed map); a scheme that
  // uses them as intended must pass.
  it("accepts a scheme that uses the tower, material and jitter rules", () => {
    const rules = {
      ...d,
      towerWalls: [0x4d565c, 0x838789],
      towerFromM: 40,
      honourMaterialTags: true,
      materialWalls: new Map([
        ["glass", 0x4d565c],
        ["brick", 0x8f695e],
      ]),
      wallJitterL: 3,
    };
    expect(validateCityColourScheme(rules)).toBe(rules);
  });

  // WHY: `buildCity` is the boundary; a bad scheme must stop the build there
  // rather than draw a half-switched city.
  it("is applied at the buildCity boundary", () => {
    expect(() =>
      buildCity([], heidelbergGround, {
        window: heidelberg.bbox,
        colours: { ...d, walls: [] },
      }),
    ).toThrow(RangeError);
  });
});

describe("a scheme's colours land in the buffers by the layer's rule", () => {
  // WHY: building chunks are converted to linear light and road chunks stay
  // raw. A scheme author picking one hex for both gets a lighter road; this
  // pins that the two rules hold for a scheme's colours exactly as for
  // today's, so the trap is a documented fact, not a surprise.
  const colours = {
    wall: 0x806040,
    pitched: 0x604020,
    flat: 0x404040,
    road: 0x808080,
  };
  const city = buildCity(heidelbergFeatures, heidelbergGround, {
    window: heidelberg.bbox,
    roads: true,
    colours: flatScheme(colours),
  });

  it("converts building, roof, barrier and fountain colours to linear", () => {
    const water = flatScheme(colours).landUse.get("water")!;
    const allowed = [colours.wall, colours.pitched, colours.flat, water].map(
      (c) => [16, 8, 0].map((s) => srgbToLinear(((c >> s) & 0xff) / 255)),
    );
    let vertices = 0;
    for (const chunk of city.buildings) {
      const c = chunk.colors ?? new Float32Array(0);
      for (let i = 0; i < c.length; i += 3) {
        const hit = allowed.some((rgb) =>
          rgb.every((v, k) => Math.abs((c[i + k] ?? -1) - v) < 1e-6),
        );
        expect(hit).toBe(true);
        vertices++;
      }
    }
    expect(vertices).toBeGreaterThan(1000);
  });

  it("writes road colours raw", () => {
    const raw = [0x80 / 255, 0x80 / 255, 0x80 / 255];
    let vertices = 0;
    for (const chunk of city.roads) {
      const c = chunk.colors ?? new Float32Array(0);
      for (let i = 0; i < c.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          expect(c[i + k]).toBeCloseTo(raw[k] ?? -1, 6);
        }
        vertices++;
      }
    }
    expect(vertices).toBeGreaterThan(1000);
  });

  // WHY: trees follow the scheme too (a switch needs the rebuild for them),
  // keyed by class, with the per-tree lightness jitter kept.
  it("colours trees from the scheme's palette", () => {
    const trees = fill(DEFAULT_CITY_COLOUR_SCHEME.trees, 0x204060);
    const built = buildCity(heidelbergFeatures, heidelbergGround, {
      window: heidelberg.bbox,
      colours: { ...DEFAULT_CITY_COLOUR_SCHEME, trees },
    });
    const all = built.trees;
    expect(all.length).toBeGreaterThan(10);
    for (const t of all) {
      // Blue is the largest channel of 0x204060 at any jitter.
      expect(t.colour & 0xff).toBeGreaterThan((t.colour >> 16) & 0xff);
    }
  });
});

describe("honourColourTags", () => {
  const tagged = {
    building: "house",
    "building:colour": "#ff0000",
    "roof:colour": "#00ff00",
  };
  const over = flatScheme({
    wall: 0x111111,
    pitched: 0x222222,
    flat: 0x333333,
    road: 0,
  });

  // WHY: a realistic scheme keeps a mapper's colour, a stylised one paints
  // over it; both halves of the flag are the decision.
  it("keeps building and roof colour tags when true", () => {
    expect(seededBuildingColours(tagged, undefined, "way/1", true)).toEqual({
      wall: 0xff0000,
      roof: 0x00ff00,
    });
  });

  it("paints over them when false", () => {
    expect(
      seededBuildingColours(tagged, undefined, "way/1", true, over),
    ).toEqual({
      wall: 0x111111,
      roof: 0x222222,
    });
    expect(
      seededBuildingColours(tagged, undefined, "way/1", false, over).roof,
    ).toBe(0x333333);
  });

  // WHY: the rule for a building's colour tag holds for a barrier's too; a
  // stylised scheme mixes no tagged colour in, but still colours by material.
  it("leaves barriers out when only the buildings' tags are wanted", () => {
    const fence = { barrier: "fence", colour: "#ff0000" };
    const d = DEFAULT_CITY_COLOUR_SCHEME;
    const own = barrierColour({ barrier: "fence" }, d);
    expect(barrierColour(fence, d)).not.toBe(own);
    expect(barrierColour(fence, { ...d, honourBarrierTags: false })).toBe(own);
  });

  it("covers a barrier's colour tag, not its material", () => {
    const wall = { barrier: "wall", colour: "#ff0000" };
    expect(barrierColour(wall)).not.toBe(barrierColour({ barrier: "wall" }));
    expect(barrierColour(wall, over)).toBe(0x111111);
    const brick = new Map(over.barrierMaterials).set("brick", 0x445566);
    expect(
      barrierColour(
        { barrier: "wall", material: "brick", colour: "red" },
        { ...over, barrierMaterials: brick },
      ),
    ).toBe(0x445566);
  });
});

describe("roadsBySurface", () => {
  // WHY: Heidelberg is heavily surface-tagged (sett, asphalt, paving stones),
  // so a scheme that colours roads by class (Map) would draw almost nothing
  // by class while surface beats class. False must let the class win for car
  // roads, and pedestrian classes keep their class either way.
  const residential = heidelbergFeatures.filter(
    (f) => f.tags["highway"] === "residential" && f.tags["surface"] === "sett",
  );
  const byClass: CityColourScheme = {
    ...DEFAULT_CITY_COLOUR_SCHEME,
    roadsBySurface: false,
    roads: new Map(DEFAULT_CITY_COLOUR_SCHEME.roads).set(
      "residential",
      0xffee00,
    ),
  };

  it("finds sett-tagged residential ways at Heidelberg", () => {
    expect(residential.length).toBeGreaterThan(3);
  });

  it("colours them by surface by default and by class when false", () => {
    for (const way of residential) {
      expect(roadColour(way.tags)).toBe(
        DEFAULT_CITY_COLOUR_SCHEME.roadSurfaces.get("sett"),
      );
      expect(roadColour(way.tags, byClass)).toBe(0xffee00);
    }
  });

  it("keeps a pedestrian class first either way", () => {
    const footway = { highway: "footway", surface: "asphalt" };
    expect(roadColour(footway, byClass)).toBe(roadColour(footway));
  });
});

describe("the painted city palette", () => {
  it("spreads over the default into a valid scheme that keeps every other colour", () => {
    // Why this test matters: a consumer writes the painted look as a spread,
    // so the palette must hold every land-use class and the exact tone
    // counts the validator demands, and must not carry a building, road or
    // tree colour that would repaint more than the ground.
    const scheme = { ...DEFAULT_CITY_COLOUR_SCHEME, ...PAINTED_CITY_PALETTE };
    expect(() => validateCityColourScheme(scheme)).not.toThrow();
    expect(Object.keys(PAINTED_CITY_PALETTE).sort()).toEqual([
      "fieldBoundary",
      "fieldTones",
      "ground",
      "landUse",
      "meadowTones",
    ]);
    expect(PAINTED_CITY_PALETTE.fieldTones).toHaveLength(FIELD_TONE_COUNT);
    expect(PAINTED_CITY_PALETTE.meadowTones).toHaveLength(MEADOW_TONE_COUNT);
  });

  it("paints every land-use class in one of its named tones", () => {
    // Why this test matters: each class takes the tone of its nearest kind;
    // a colour from outside the named tones is an unrecorded look change.
    const tones = new Set<number>(Object.values(PAINTED_TONES));
    expect([...PAINTED_CITY_PALETTE.landUse.keys()]).toEqual([
      ...DEFAULT_CITY_COLOUR_SCHEME.landUse.keys(),
    ]);
    for (const [cls, rgb] of PAINTED_CITY_PALETTE.landUse) {
      expect(tones.has(rgb), cls).toBe(true);
    }
    expect(PAINTED_CITY_PALETTE.ground).toBe(PAINTED_TONES.base);
    expect(PAINTED_CITY_PALETTE.landUse.get("industrial")).toBe(
      PAINTED_TONES.built,
    );
  });

  it("pins every land-use colour, tone array and boundary of the painted palette", () => {
    // Why this test matters: the library exports the painted palette, so a
    // changed tone, land-use mapping or boundary must fail here in the
    // library's own suite rather than only in a downstream digest test.
    expect(PAINTED_TONES).toEqual({
      base: 0xa9b56a,
      meadow: 0x9cbc5c,
      field: 0xc9b45a,
      paleField: 0xd9c983,
      village: 0xc8b89a,
      built: 0xb8afa0,
      scrub: 0x7b9549,
      forest: 0x3c5528,
      orchard: 0x97b45a,
      pitch: 0x86b35a,
      water: 0x4f8088,
      town: 0xd6cfca,
      clay: 0xb8735a,
      court: 0x7d9a94,
    });
    expect(PAINTED_CITY_PALETTE.ground).toBe(0xa9b56a);
    expect([...PAINTED_CITY_PALETTE.landUse.entries()]).toEqual([
      ["residential", 0xc8b89a],
      ["commercial", 0xb8afa0],
      ["industrial", 0xb8afa0],
      ["railway", 0xb8afa0],
      ["institutional", 0xb8afa0],
      ["construction", 0xb8afa0],
      ["farmyard", 0xc8b89a],
      ["farmland", 0xc9b45a],
      ["meadow", 0x9cbc5c],
      ["grass", 0x9cbc5c],
      ["park", 0x9cbc5c],
      ["orchard", 0x97b45a],
      ["allotments", 0x97b45a],
      ["cemetery", 0x9cbc5c],
      ["wood", 0x3c5528],
      ["scrub", 0x7b9549],
      ["wetland", 0x7b9549],
      ["sand", 0xd9c983],
      ["sport", 0x86b35a],
      ["water", 0x4f8088],
      ["pitch", 0x86b35a],
      ["court", 0x7d9a94],
      ["playground", 0x86b35a],
      ["parking", 0xb8afa0],
      ["square", 0xb8afa0],
      ["town", 0xd6cfca],
      ["clay", 0xb8735a],
    ]);
    expect(PAINTED_CITY_PALETTE.fieldTones).toEqual([
      0xc9b45a, 0xd6c470, 0xa8b64e, 0x8fae4a, 0xbba36a, 0x9a7d54, 0x7fa449,
      0xc4c96b, 0xb4c05c, 0xd9c983,
    ]);
    expect(PAINTED_CITY_PALETTE.meadowTones).toEqual([
      0x9cbc5c, 0xa4c262, 0x8fb457, 0xb0c46a,
    ]);
    expect(PAINTED_CITY_PALETTE.fieldBoundary).toBe(0x928843);
  });
});
