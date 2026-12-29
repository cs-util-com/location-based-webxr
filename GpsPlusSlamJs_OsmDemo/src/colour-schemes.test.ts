import {
  DEFAULT_CITY_COLOUR_SCHEME,
  rgbToLab,
  seededBuildingColours,
} from "osm-h3";
import { describe, expect, it, vi } from "vitest";

import {
  AR_COLOUR_SCHEME,
  COLOUR_SCHEME_NAMES,
  COLOUR_SCHEMES,
  DEFAULT_COLOUR_SCHEME,
  colourSchemeOf,
  isColourSchemeName,
  resolveColourScheme,
  schemeLinkValue,
  validateColourScheme,
  type ColourScheme,
  type ColourSchemeName,
} from "./colour-schemes.js";
import { DEFAULT_GROUND_SLOPE_COLOURS } from "./ground-slope-colours.js";
import { PLATE_COLOUR, relativeLuminance } from "./surface-colours.js";

describe("the colour-scheme table", () => {
  it("has the library's default look first, by reference, as `today`", () => {
    // Why this test matters: the library's identity test holds the buffers
    // only if the demo hands it the SAME default scheme, and the page colours
    // must be the constants the pixel bounds were measured with.
    expect(COLOUR_SCHEME_NAMES[0]).toBe("today");
    const today = COLOUR_SCHEMES.today;
    expect(today.city).toBe(DEFAULT_CITY_COLOUR_SCHEME);
    expect(today.ground.slope).toBe(DEFAULT_GROUND_SLOPE_COLOURS);
    expect(today.ground.plates).toBe(PLATE_COLOUR);
    expect(today.brightnessTrim).toBe(1);
  });

  it("opens in the painted look, and AR keeps today's", () => {
    // Why this test matters: the page default and the look AR builds are two
    // rules. AR draws no painted ground and no bright light, so a change of
    // the page's default must not reach it.
    expect(DEFAULT_COLOUR_SCHEME).toBe("painted");
    expect(AR_COLOUR_SCHEME).toBe("today");
  });

  it("validates every entry", () => {
    // Why this test matters: the module validates at load, but a test names
    // the failing entry instead of failing every importer at once.
    for (const name of COLOUR_SCHEME_NAMES) {
      expect(() => validateColourScheme(COLOUR_SCHEMES[name])).not.toThrow();
    }
  });
});

describe("validateColourScheme", () => {
  const good = COLOUR_SCHEMES.today;
  const bad = (patch: Partial<ColourScheme>): ColourScheme => ({
    ...good,
    ...patch,
  });

  it("refuses a trim outside 0.5-2, a bad plates colour, a bad slope colour and no label", () => {
    // Why this test matters: a scheme is data written by hand; each of these
    // would otherwise reach a uniform or a material as NaN or a wrong colour.
    for (const brightnessTrim of [0.49, 2.01, Number.NaN]) {
      expect(() => validateColourScheme(bad({ brightnessTrim }))).toThrow(
        RangeError,
      );
    }
    expect(() =>
      validateColourScheme(bad({ brightnessTrim: 0.5 })),
    ).not.toThrow();
    expect(() =>
      validateColourScheme(bad({ brightnessTrim: 2 })),
    ).not.toThrow();
    for (const plates of [-1, 0x1000000, 1.5]) {
      expect(() =>
        validateColourScheme(bad({ ground: { ...good.ground, plates } })),
      ).toThrow(RangeError);
    }
    expect(() =>
      validateColourScheme(
        bad({
          ground: {
            ...good.ground,
            slope: { ...good.ground.slope, rim: [0.2, 1.2, 0.2] },
          },
        }),
      ),
    ).toThrow(RangeError);
    expect(() => validateColourScheme(bad({ label: " " }))).toThrow(TypeError);
  });

  it("refuses a malformed city scheme through the library's validator", () => {
    // Why this test matters: the worker builds from `city`; a missing colour
    // must fail here, not as a half-switched city (plan 4.1).
    const { ground: _omitted, ...cityWithoutGround } = good.city;
    expect(() =>
      validateColourScheme(
        bad({ city: cityWithoutGround as unknown as ColourScheme["city"] }),
      ),
    ).toThrow();
  });
});

describe("names", () => {
  it("knows only the table's own names", () => {
    // Why this test matters: a link is user input; `toString` or
    // `__proto__` must not resolve to a scheme.
    expect(isColourSchemeName("today")).toBe(true);
    for (const name of ["toString", "__proto__", "", "Today", 3, null]) {
      expect(isColourSchemeName(name)).toBe(false);
    }
    // A mesh that names no scheme was built in the plain look, never in the
    // page's default.
    expect(colourSchemeOf("toString")).toBe(COLOUR_SCHEMES.today);
    expect(colourSchemeOf(undefined)).toBe(COLOUR_SCHEMES.today);
  });

  it("names the link's value for a scheme: none for the default", () => {
    // Why this test matters: the page writes this on boot as well as on a
    // switch, so a link naming the default or an unknown scheme loses the
    // parameter at once instead of carrying a name the page does not show.
    expect(schemeLinkValue(resolveColourScheme("neon", () => {}))).toBeNull();
    expect(schemeLinkValue("painted")).toBeNull();
    expect(schemeLinkValue("today")).toBe("today");
    expect(schemeLinkValue("night")).toBe("night");
  });

  it("resolves a link's name: absent silently, unknown with one warning", () => {
    // Why this test matters: an old or mistyped link must open the default
    // and say why once, the `?grade=` rule.
    const warn = vi.fn();
    expect(resolveColourScheme(null, warn)).toBe("painted");
    expect(warn).not.toHaveBeenCalled();
    expect(resolveColourScheme("today", warn)).toBe("today");
    expect(resolveColourScheme("neon", warn)).toBe("painted");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('"neon"');
  });
});

/** CIE L* (0-100) of a packed sRGB colour, from the renderer's own luminance. */
function lightness(colour: number): number {
  const y = relativeLuminance(colour);
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
}

function meanOf(values: readonly number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** The classes a car does not use; the rest are the streets. */
const PATH_CLASSES = new Set([
  "pedestrian",
  "footway",
  "path",
  "steps",
  "cycleway",
  "platform",
  "track",
  "bridleway",
]);

/**
 * Mean L* of the walls, of the car roads with every surface colour, and the
 * ground's. A HEX PROXY, not rendered contrast: roads render their colours
 * raw, so their hex is close to what is drawn, but walls are lit and shaded,
 * roofs are left out, and nothing here sees the light, the fog or the tint.
 */
function groupLightness(scheme: ColourScheme): {
  buildings: number;
  roads: number;
  ground: number;
} {
  // Where a scheme ranks surface first, a `surface` colour replaces the
  // class colour on a car road carrying the tag, so the surfaces are part of
  // what a street can look like.
  const streets = [
    ...[...scheme.city.roads].filter(([key]) => !PATH_CLASSES.has(key)),
    ...(scheme.city.roadsBySurface ? scheme.city.roadSurfaces : []),
  ].map(([, rgb]) => lightness(rgb));
  return {
    buildings: meanOf(scheme.city.walls.map(lightness)),
    roads: meanOf(streets),
    ground: lightness(scheme.city.ground),
  };
}

/**
 * The smallest of the pairwise lightness distances: all three, or without
 * roads against ground for the one scheme exempt from that pair
 * ({@link ROADS_APART_BY_HUE}).
 */
function leastDistance(
  scheme: ColourScheme,
  { roadsAgainstGround = true }: { roadsAgainstGround?: boolean } = {},
): number {
  const { buildings, roads, ground } = groupLightness(scheme);
  return Math.min(
    Math.abs(buildings - roads),
    Math.abs(buildings - ground),
    roadsAgainstGround ? Math.abs(roads - ground) : Number.POSITIVE_INFINITY,
  );
}

/**
 * The one scheme whose roads are told from the ground by hue and chroma
 * rather than by lightness: the painted land cover keeps today's grey roads
 * (car roads mean L* 68.4) on a green-olive base of about the same lightness
 * (L* 71.2), so the lightness rule's roads-against-ground pair cannot hold
 * there. It is exempt from that pair ALONE: buildings stay held against both
 * roads and ground, and its roads are held to {@link
 * MIN_ROAD_GROUND_CHROMA_DISTANCE} instead.
 */
const ROADS_APART_BY_HUE: ColourSchemeName = "painted";

/**
 * The floor, in CIELAB a*b* units (the hue and chroma part of the colour
 * difference, lightness left out), between the ground and EVERY car-road
 * colour of {@link ROADS_APART_BY_HUE}, class and surface alike. Per colour,
 * not a mean, so no road class or surface can sit on the ground's colour.
 * A HEX PROXY like the lightness groups. Measured: class colours 41-47,
 * surfaces from 15.3 (grass) and 20.2 (sand). Swept: 10 and 15 pass; 16
 * fails the grass surface, 21 also sand, 30 eight surfaces; no floor up to
 * 40 fails a class colour.
 */
const MIN_ROAD_GROUND_CHROMA_DISTANCE = 15;

/** The CIELAB a*b* distance of two packed sRGB colours. */
function chromaDistance(one: number, other: number): number {
  const a = rgbToLab(one);
  const b = rgbToLab(other);
  return Math.hypot(a.a - b.a, a.b - b.b);
}

/**
 * The floor on {@link leastDistance}, in L* units. SWEPT in S5 (see
 * `colour-scheme-looks.ts.md`): today's look is the weakest scheme (walls
 * against roads), so a floor above its distance fails the default itself and
 * is the value that reverses the verdict.
 */
const MIN_LIGHTNESS_DISTANCE = 8;

/** The car-road colours a scheme can draw, by the same rule as above. */
function streetColours(scheme: ColourScheme): number[] {
  return [
    ...[...scheme.city.roads].filter(([key]) => !PATH_CLASSES.has(key)),
    ...(scheme.city.roadsBySurface ? scheme.city.roadSurfaces : []),
  ].map(([, rgb]) => rgb);
}

/** The smallest L* distance between the zebra paint and any street. */
function markingsDistance(scheme: ColourScheme): number {
  const paint = lightness(scheme.city.markings);
  return Math.min(
    ...streetColours(scheme).map((rgb) => Math.abs(lightness(rgb) - paint)),
  );
}

/**
 * The floor on {@link markingsDistance}, L* units. A HEX PROXY like the
 * groups above (paint and roads both render raw). Swept over 10 / 15 / 20 /
 * 25 on 2026-11-11: see colour-scheme-looks.ts.md for where each scheme falls.
 */
const MIN_MARKINGS_DISTANCE = 15;

describe("the schemes", () => {
  it("are the plan's ten in its order, then the later looks", () => {
    // Why this test matters: the dropdown order and the link names are the
    // vocabulary for rating them (D5); a renamed key breaks every
    // `?scheme=` link already sent, so a new look is appended, never inserted.
    expect(COLOUR_SCHEME_NAMES).toEqual([
      "today",
      "architect",
      "blueprint",
      "mediterranean",
      "nordic",
      "pastel",
      "map",
      "night",
      "mono",
      "contrast",
      "urban",
      "golden",
      "dusk",
      "bluehour",
      "painted",
      "oldtown",
      "warmworld",
    ]);
  });

  it("keep buildings, roads and ground apart in lightness", () => {
    // Why this test matters: a scheme whose streets match its walls or its
    // ground loses the streets, and the trim scales buildings and roads
    // together, so only the colours can keep them apart. One named scheme
    // keeps its roads apart from the ground by hue instead (its own test).
    for (const name of COLOUR_SCHEME_NAMES) {
      const scheme = COLOUR_SCHEMES[name];
      expect(
        leastDistance(scheme, {
          roadsAgainstGround: name !== ROADS_APART_BY_HUE,
        }),
        `${name}: ${JSON.stringify(groupLightness(scheme))}`,
      ).toBeGreaterThanOrEqual(MIN_LIGHTNESS_DISTANCE);
    }
  });

  it("keep EVERY tower wall tone apart from roads and ground", () => {
    // Why this test matters: a tower draws ONE tone of `towerWalls` on all
    // its walls, so a tone near the ground is a whole tower lost against it,
    // however comfortable the list's mean: a mean check passed while two
    // tones sat within 2 L* of urban's ground. Each tone is held to the floor
    // PLUS the scheme's wall jitter, which shifts a wall by up to
    // `wallJitterL` L* either way.
    for (const name of COLOUR_SCHEME_NAMES) {
      const { city } = COLOUR_SCHEMES[name];
      // The tower rule is off at an infinite height.
      if (!Number.isFinite(city.towerFromM)) continue;
      const { roads, ground } = groupLightness(COLOUR_SCHEMES[name]);
      for (const rgb of city.towerWalls) {
        const l = lightness(rgb);
        const least = Math.min(Math.abs(l - roads), Math.abs(l - ground));
        expect(
          least,
          `${name} tower 0x${rgb.toString(16)}: ${l.toFixed(1)} against roads ${roads.toFixed(1)}, ground ${ground.toFixed(1)}, jitter ${city.wallJitterL}`,
        ).toBeGreaterThanOrEqual(MIN_LIGHTNESS_DISTANCE + city.wallJitterL);
      }
    }
  });

  it("keep EVERY material wall tone apart from roads and ground", () => {
    // Why this test matters: a material-tagged building draws exactly ONE
    // tone, its material's, on every wall, so a mean over the materials says
    // nothing about any one building: a glass tone 2 L* from the ground hid
    // behind a comfortable group mean. Each tone is held to the floor PLUS
    // the scheme's wall jitter: every wall is shifted by up to `wallJitterL`
    // L* either way, so a tone exactly at the floor renders a building that
    // much closer to the ground.
    for (const name of COLOUR_SCHEME_NAMES) {
      const { city } = COLOUR_SCHEMES[name];
      if (!city.honourMaterialTags) continue;
      const { roads, ground } = groupLightness(COLOUR_SCHEMES[name]);
      for (const [material, rgb] of city.materialWalls) {
        const l = lightness(rgb);
        const least = Math.min(Math.abs(l - roads), Math.abs(l - ground));
        expect(
          least,
          `${name} ${material}: ${l.toFixed(1)} against roads ${roads.toFixed(1)}, ground ${ground.toFixed(1)}, jitter ${city.wallJitterL}`,
        ).toBeGreaterThanOrEqual(MIN_LIGHTNESS_DISTANCE + city.wallJitterL);
      }
    }
  });

  it("keep the zebra paint apart from every street it lies on", () => {
    // Why this test matters: paint is drawn raw on a car road; a stripe as
    // light or as dark as its street is no crossing at all. Every car-road
    // colour a scheme can draw (class, and surface when it ranks surface
    // first) is held MIN_MARKINGS_DISTANCE L* away from the paint.
    for (const name of COLOUR_SCHEME_NAMES) {
      const scheme = COLOUR_SCHEMES[name];
      expect(
        markingsDistance(scheme),
        `${name}: paint L* ${lightness(scheme.city.markings).toFixed(1)}`,
      ).toBeGreaterThanOrEqual(MIN_MARKINGS_DISTANCE);
    }
  });

  it("keep the rails apart from their bed and from every street", () => {
    // Why this test matters: two thin rails as light as what they lie on are
    // no track at all, and a tram's rails lie in the street without a bed.
    for (const name of COLOUR_SCHEME_NAMES) {
      const scheme = COLOUR_SCHEMES[name];
      const rail = lightness(scheme.city.trackRail);
      for (const rgb of [scheme.city.trackBed, ...streetColours(scheme)]) {
        expect(
          Math.abs(lightness(rgb) - rail),
          `${name}: rail L* ${rail.toFixed(1)} on 0x${rgb.toString(16)}`,
        ).toBeGreaterThanOrEqual(MIN_MARKINGS_DISTANCE);
      }
    }
  });

  it("keep the plates lighter than the ground", () => {
    // Why this test matters: the plates mark land use on the ground and read
    // only as lighter patches (surface-colours.ts); a darker plate looks like
    // a hole.
    for (const name of COLOUR_SCHEME_NAMES) {
      const scheme = COLOUR_SCHEMES[name];
      expect(relativeLuminance(scheme.ground.plates), name).toBeGreaterThan(
        relativeLuminance(scheme.city.ground),
      );
    }
  });

  it("honour colour tags only in the realistic schemes, and the map colours roads by class", () => {
    // Why this test matters: D7 gives every scheme its own tag rule, and the
    // map's roads are its point: a surface colour would override the class.
    const honouring = COLOUR_SCHEME_NAMES.filter(
      (name) => COLOUR_SCHEMES[name].city.honourColourTags,
    );
    expect(honouring).toEqual([
      "today",
      "mediterranean",
      "nordic",
      "urban",
      "golden",
      "dusk",
      "bluehour",
      "painted",
      "warmworld",
    ]);
    expect(COLOUR_SCHEMES.map.city.roadsBySurface).toBe(false);
  });

  it("leave only Today on the library's default city colours", () => {
    // Why this test matters: Today is the library's default scheme by
    // reference; another scheme sharing that object would hide that it was
    // never tuned.
    for (const name of COLOUR_SCHEME_NAMES.slice(1)) {
      expect(COLOUR_SCHEMES[name].city, name).not.toBe(
        DEFAULT_CITY_COLOUR_SCHEME,
      );
    }
  });

  it("trim the night up and the architect's model down", () => {
    // Why this test matters: the plan's two trims (4.5); night must read at
    // noon, the model must not glare.
    expect(COLOUR_SCHEMES.night.brightnessTrim).toBeGreaterThan(1);
    expect(COLOUR_SCHEMES.architect.brightnessTrim).toBeLessThan(1);
  });
});

describe("the urban scheme (real-albedo grey ladder)", () => {
  const urban = COLOUR_SCHEMES.urban;

  it("is a ladder of real facade, roof and asphalt reflectances", () => {
    // Why this test matters: the look's point is a value ladder at real
    // albedos (walls from dark stone to limestone, aged asphalt, a neutral
    // ground). The hex proxy pins the targets the look was designed to, so a
    // retune that drifts back to one bright beige band fails here.
    const { buildings, roads, ground } = groupLightness(urban);
    expect(buildings).toBeGreaterThan(53);
    expect(buildings).toBeLessThan(57);
    expect(roads).toBeGreaterThan(10);
    expect(roads).toBeLessThan(14);
    expect(ground).toBeGreaterThan(40);
    expect(ground).toBeLessThan(44);
    expect(leastDistance(urban)).toBeGreaterThanOrEqual(MIN_LIGHTNESS_DISTANCE);
    const walls = urban.city.walls.map(lightness);
    // A ladder, not a band: the walls span at least 30 L*.
    expect(Math.max(...walls) - Math.min(...walls)).toBeGreaterThanOrEqual(30);
  });

  it("honours colour tags, colours roads by class, and trims up for its darker walls", () => {
    // Why this test matters: the tags carry real facade colours where mapped;
    // one asphalt family needs the surface colours off; the walls' mean
    // reflectance is well below today's, so the trim compensates.
    expect(urban.city.honourColourTags).toBe(true);
    expect(urban.city.roadsBySurface).toBe(false);
    expect(urban.city.walls).toHaveLength(20);
    expect(urban.city.flatRoofs).toHaveLength(6);
    expect(urban.city.pitchedRoofs).toHaveLength(7);
    expect(urban.city.ground).toBe(0x626462);
    expect(urban.brightnessTrim).toBe(1.6);
  });

  it("tells towers from walk-ups, reads material tags and jitters each building", () => {
    // Why this test matters: a tower is not a walk-up (city look exploration
    // 2026-11-15, direction B). Towers from 40 m draw glass, dark stone,
    // limestone and steel; a mapped material picks its real albedo; a seeded
    // 3 L* jitter breaks up runs of one tone. The values are the design's, so
    // a retune is a deliberate edit here, not drift.
    const city = urban.city;
    expect(city.towerWalls).toEqual([
      0x40484c, 0x7d858b, 0x3c4146, 0x484744, 0x828487, 0xb1aaa0, 0x9d9b96,
      0x838789,
    ]);
    expect(city.towerFromM).toBe(40);
    expect(city.honourMaterialTags).toBe(true);
    expect([...city.materialWalls]).toEqual([
      ["glass", 0x3d474d],
      ["brick", 0x9f786c],
      ["concrete", 0x979692],
      ["stone", 0xb3aa9d],
      ["sandstone", 0xb39c87],
      ["granite", 0x86807d],
      ["metal", 0x888c8e],
      ["plaster", 0xbeb5a7],
      ["wood", 0x977c6a],
    ]);
    expect(city.wallJitterL).toBe(3);
  });

  it("keeps the default's land use, trees and barriers", () => {
    // Why this test matters: the look changes buildings, roads and ground
    // only; vegetation and land use stay today's, so a comparison with today
    // isolates the palette.
    expect(urban.city.landUse).toBe(DEFAULT_CITY_COLOUR_SCHEME.landUse);
    expect(urban.city.trees).toBe(DEFAULT_CITY_COLOUR_SCHEME.trees);
    expect(urban.city.barriers).toBe(DEFAULT_CITY_COLOUR_SCHEME.barriers);
  });
});

/** The prototype's land-cover tones (base, meadows, fields, village, built, scrub, forest, orchard, pitch, water). */
const PROTOTYPE_TONES = new Set([
  0xa9b56a, 0x9cbc5c, 0xa4c262, 0x8fb457, 0xb0c46a, 0xc9b45a, 0xd6c470,
  0xa8b64e, 0x8fae4a, 0xbba36a, 0x9a7d54, 0x7fa449, 0xc4c96b, 0xb4c05c,
  0xd9c983, 0xc8b89a, 0xb8afa0, 0x7b9549, 0x3c5528, 0x97b45a, 0x86b35a,
  0x4f8088,
  // Added to the prototype's: paved town, running tracks and clay, hard courts.
  0xd6cfca, 0xb8735a, 0x7d9a94,
]);

/**
 * The city fields the painted scheme may change; every other is today's. The
 * parcel tones, meadow tones and field boundary are ground-facing too; mapped
 * building colours are read as house colours.
 */
const PAINTED_CITY_FIELDS = [
  "ground",
  "landUse",
  "fieldTones",
  "meadowTones",
  "fieldBoundary",
  "houseColours",
];

describe("the painted scheme", () => {
  const painted = COLOUR_SCHEMES.painted;
  const today = COLOUR_SCHEMES.today;

  it("keeps its place in the list and validates, though it is the default", () => {
    // Why this test matters: the time-of-day looks and the tests above rely
    // on the table's order, so becoming the default must not move an entry.
    expect(COLOUR_SCHEME_NAMES[14]).toBe("painted");
    expect(() => validateColourScheme(painted)).not.toThrow();
  });

  it("keeps today's city colours except the named fields", () => {
    // Why this test matters: the scheme recolours the ground and calms the
    // mapped building colours. A field
    // changed outside this list would repaint buildings, roads or trees
    // unnoticed, and the named list is the one place that says what may differ.
    const keys = new Set([
      ...Object.keys(today.city),
      ...Object.keys(painted.city),
    ]);
    const differing = [...keys].filter(
      (key) =>
        (today.city as unknown as Record<string, unknown>)[key] !==
        (painted.city as unknown as Record<string, unknown>)[key],
    );
    expect(differing.sort()).toEqual([...PAINTED_CITY_FIELDS].sort());
    expect(painted.ground.slope).toBe(today.ground.slope);
    expect(painted.brightnessTrim).toBe(today.brightnessTrim);
  });

  it("paints the ground and every land-use class in the prototype's tones", () => {
    // Why this test matters: the palette is a port of the prototype's land
    // cover, tuned later in the scheme alone; a tone from outside it is an
    // unrecorded look change. The scheme is exempt from today's chroma cap.
    expect(painted.city.ground).toBe(0xa9b56a);
    expect([...painted.city.landUse.keys()]).toEqual([
      ...today.city.landUse.keys(),
    ]);
    for (const [key, rgb] of painted.city.landUse) {
      expect(PROTOTYPE_TONES.has(rgb), `${key} 0x${rgb.toString(16)}`).toBe(
        true,
      );
    }
    expect(painted.city.landUse.get("meadow")).toBe(0x9cbc5c);
    expect(painted.city.landUse.get("farmland")).toBe(0xc9b45a);
    expect(painted.city.landUse.get("wood")).toBe(0x3c5528);
    expect(painted.city.landUse.get("residential")).toBe(0xc8b89a);
    expect(painted.city.landUse.get("water")).toBe(0x4f8088);
  });

  it("paints the parcels, meadows and field boundaries in the prototype's tones", () => {
    // Why this test matters: the parcels are the prototype's look, so its ten
    // field tones and four meadow tones are ported as they are, in order, and
    // its translucent stroke is ported as the opaque colour it shows over
    // the first field tone; a tone from elsewhere is an unrecorded change.
    expect(painted.city.fieldTones).toEqual([
      0xc9b45a, 0xd6c470, 0xa8b64e, 0x8fae4a, 0xbba36a, 0x9a7d54, 0x7fa449,
      0xc4c96b, 0xb4c05c, 0xd9c983,
    ]);
    expect(painted.city.meadowTones).toEqual([
      0x9cbc5c, 0xa4c262, 0x8fb457, 0xb0c46a,
    ]);
    for (const rgb of [
      ...painted.city.fieldTones,
      ...painted.city.meadowTones,
    ]) {
      expect(PROTOTYPE_TONES.has(rgb), `0x${rgb.toString(16)}`).toBe(true);
    }
    // 70 * 0.42 + 0xc9 * 0.58 and so on, rounded: 0x92, 0x88, 0x43.
    const over = (stroke: number, base: number): number =>
      Math.round(stroke * 0.42 + base * 0.58);
    expect(painted.city.fieldBoundary).toBe(
      (over(70, 0xc9) << 16) | (over(75, 0xb4) << 8) | over(35, 0x5a),
    );
  });

  it("keeps every car road apart from its ground by hue and chroma", () => {
    // Why this test matters: this scheme is exempt from the lightness rule's
    // roads-against-ground pair (grey roads on an olive base of the same
    // lightness), so this is what still keeps its streets visible: a road
    // class or surface tinted toward the ground's olive would vanish on it.
    // The exemption is also pinned: it covers this one scheme and only
    // because that pair really fails there, so a retune that restores the
    // lightness gap ends the exemption here.
    expect(ROADS_APART_BY_HUE).toBe("painted");
    const { roads, ground } = groupLightness(painted);
    expect(Math.abs(roads - ground)).toBeLessThan(MIN_LIGHTNESS_DISTANCE);
    for (const rgb of streetColours(painted)) {
      expect(
        chromaDistance(rgb, painted.city.ground),
        `road 0x${rgb.toString(16)}`,
      ).toBeGreaterThanOrEqual(MIN_ROAD_GROUND_CHROMA_DISTANCE);
    }
  });
});

describe("the old town scheme", () => {
  const town = COLOUR_SCHEMES.oldtown;
  /** A warm red or brown roof has a clear a*; a blue one a negative b*. */
  const isWarm = (rgb: number) => rgbToLab(rgb).a >= 12;
  const isBlue = (rgb: number) => rgbToLab(rgb).b <= -4;

  it("is named by the link, and an unknown name still gives the default", () => {
    // Why this test matters: the look is reached by its link value alone; a
    // mistyped one must show the page's default, not this trial.
    const warn = vi.fn();
    expect(resolveColourScheme("oldtown", warn)).toBe("oldtown");
    expect(schemeLinkValue("oldtown")).toBe("oldtown");
    expect(warn).not.toHaveBeenCalled();
    expect(resolveColourScheme("old-town", warn)).toBe("painted");
    expect(resolveColourScheme(null, warn)).toBe("painted");
  });

  it("holds warm red roofs with a few muted blue ones", () => {
    // Why this test matters: the share of blue is the number of blue entries
    // in the list; one entry more or less is the difference between an accent
    // and a patchwork, and a tone that is neither would be a grey roof.
    const roofs = town.city.pitchedRoofs;
    const blue = roofs.filter(isBlue);
    expect(roofs.filter(isWarm).length + blue.length).toBe(roofs.length);
    expect(blue.length / roofs.length).toBeGreaterThanOrEqual(0.08);
    expect(blue.length / roofs.length).toBeLessThanOrEqual(0.2);
    // Muted: a blue that shouted would be the loudest colour of the town.
    for (const rgb of blue) {
      const { a, b } = rgbToLab(rgb);
      expect(Math.hypot(a, b)).toBeLessThan(20);
    }
  });

  it("gives a building the same roof at every build, by its id alone", () => {
    // Why this test matters: a reload must show the same town. The colour has
    // to come from the building's key, not from build order or a counter, and
    // both kinds of roof have to come up over a town's worth of ids.
    const roofOf = (key: string) =>
      seededBuildingColours({}, undefined, key, true, town.city).roof;
    // Ways and relations alike: a courtyard block is mapped as a relation.
    for (const type of ["way", "relation"]) {
      const keys = Array.from({ length: 2000 }, (_, i) => `${type}/${100 + i}`);
      const first = keys.map(roofOf);
      const again = [...keys].reverse().map(roofOf).reverse();
      expect(again, type).toEqual(first);
      const blueShare = first.filter(isBlue).length / first.length;
      expect(blueShare, type).toBeGreaterThan(0.06);
      expect(blueShare, type).toBeLessThan(0.24);
    }
  });

  it("paints over colour tags, so one tagged house does not break the town", () => {
    // Why this test matters: the look is a whole; a mapped grey or pink roof
    // would stand out as the only one not in it.
    expect(town.city.honourColourTags).toBe(false);
    expect(town.city.honourMaterialTags).toBe(false);
    expect(town.city.roadsBySurface).toBe(false);
  });

  it("keeps its streets close to its squares and its water dark and blue", () => {
    // Why this test matters: cream lanes on beige squares with little contrast
    // is the look; the rule above only says how close streets may come to the
    // ground between the towns, not how far they may drift from the squares.
    const square = lightness(town.city.landUse.get("square")!);
    for (const rgb of streetColours(town)) {
      expect(Math.abs(lightness(rgb) - square)).toBeLessThanOrEqual(8);
    }
    const water = rgbToLab(town.city.landUse.get("water")!);
    expect(water.l).toBeLessThan(45);
    expect(water.b).toBeLessThan(-8);
  });
});

describe("the warm scheme for every city", () => {
  const town = COLOUR_SCHEMES.oldtown;
  const world = COLOUR_SCHEMES.warmworld;
  const coloursOf = (
    tags: Record<string, string>,
    at: { pitched?: boolean; heightM?: number; flatTown?: boolean } = {},
  ) =>
    seededBuildingColours(
      tags,
      undefined,
      "way/7",
      at.pitched ?? false,
      world.city,
      at.heightM,
      at.flatTown ?? false,
    );

  it("changes nothing but the choice of wall and roof colour", () => {
    // Why this test matters: ground, streets, fields, trees and water are the
    // look itself; a second value that drifted there would be a new look, and
    // the two could no longer be compared at one camera.
    const changed = Object.keys(world.city).filter(
      (key) =>
        world.city[key as keyof typeof world.city] !==
        town.city[key as keyof typeof town.city],
    );
    expect(changed.sort()).toEqual(
      [
        "flatTownRoofs",
        "honourBarrierTags",
        "honourColourTags",
        "honourMaterialTags",
        "materialWalls",
        "tagSoftening",
        "towerFromM",
        "towerWalls",
      ].sort(),
    );
    expect(world.ground).toBe(town.ground);
    expect(world.brightnessTrim).toBe(town.brightnessTrim);
  });

  it("asks colour, material, height and neighbourhood in this order", () => {
    // Why this test matters: the order is the look's promise. A mapped colour
    // that lost to the tower rule would paint over what a mapper saw, and a
    // tower that lost to the house list would be a cream cottage of 200 m.
    const tower = { heightM: 90, flatTown: true };
    const tags = { "building:colour": "#2f5d8a", "building:material": "brick" };
    const brick = world.city.materialWalls.get("brick");
    const tagged = coloursOf(tags, tower).wall;
    expect(rgbToLab(tagged).b).toBeLessThan(-4);
    expect(coloursOf({ "building:material": "brick" }, tower).wall).toBe(brick);
    expect(world.city.towerWalls).toContain(coloursOf({}, tower).wall);
    expect(world.city.walls).toContain(coloursOf({}, { heightM: 12 }).wall);
    // In a pitched town the tall one is a steeple or a palace, no tower.
    expect(world.city.walls).toContain(coloursOf({}, { heightM: 90 }).wall);
  });

  it("keeps red roofs in a pitched town and none in a tall one", () => {
    // Why this test matters: from above the flat pieces of an old town must
    // stay red like its gables, and a block of towers under clay lids is the
    // fault this scheme is there to end.
    const inOldTown = coloursOf({}, { flatTown: false }).roof;
    const inTallTown = coloursOf({}, { flatTown: true }).roof;
    expect(town.city.flatRoofs).toContain(inOldTown);
    expect(world.city.flatTownRoofs).toContain(inTallTown);
    for (const rgb of world.city.flatTownRoofs) {
      const { l, a, b } = rgbToLab(rgb);
      expect(l).toBeGreaterThan(65);
      expect(Math.hypot(a, b)).toBeLessThan(20);
    }
  });

  it("draws towers and materials warm or grey-blue, never dark", () => {
    // Why this test matters: the dark glass of the urban list is right on its
    // dark ground and would be holes in this light one.
    for (const rgb of [
      ...world.city.towerWalls,
      ...world.city.materialWalls.values(),
    ]) {
      expect(rgbToLab(rgb).l, rgb.toString(16)).toBeGreaterThan(50);
    }
  });
});
