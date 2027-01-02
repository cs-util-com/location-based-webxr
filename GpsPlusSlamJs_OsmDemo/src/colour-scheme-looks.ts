/**
 * The colour schemes beside today's look: drafts rated on the phone and tuned
 * per look. Each is a spread of the default with its overrides, so a field
 * nobody overrides stays today's.
 *
 * WHY THE MAPS ARE REBUILT FROM THE DEFAULT'S KEYS. The library's validator
 * refuses a map that lacks one of the default's keys or adds an unknown one,
 * so every map here is the default's map with each value replaced
 * (`recolour`), never a hand-written list that could miss a road class.
 *
 * WHAT THE TESTS DEMAND (not their taste): every entry validates; buildings,
 * roads and ground keep a minimum lightness distance (the painted land cover
 * holds its roads apart from its ground by hue and chroma instead); plates
 * stay lighter than the ground. Only the default is held to the library's
 * land-use chroma cap, which keeps the heat ramp the loudest colour.
 *
 * @see colour-scheme-looks.ts.md
 */

import {
  DEFAULT_CITY_COLOUR_SCHEME,
  deriveFieldBoundary,
  deriveFieldTones,
  deriveMeadowTones,
  PAINTED_CITY_PALETTE,
  PAINTED_TONES,
  withRoadTones,
  type CityColourScheme,
} from "osm-h3";

import type { ColourScheme } from "./colour-schemes.js";
import { DEFAULT_GROUND_SLOPE_COLOURS } from "./ground-slope-colours.js";
import { PLATE_COLOUR } from "./surface-colours.js";

const D = DEFAULT_CITY_COLOUR_SCHEME;

/** `map` with every value replaced by `pick(key, value)`. */
function recolour<K extends string>(
  map: ReadonlyMap<K, number>,
  pick: (key: K, value: number) => number,
): ReadonlyMap<K, number> {
  return new Map([...map].map(([key, value]) => [key, pick(key, value)]));
}

/** Road classes by the role a map gives them. */
const MAJOR_ROADS = new Set([
  "motorway",
  "motorway_link",
  "trunk",
  "trunk_link",
  "primary",
  "primary_link",
]);
const MIDDLE_ROADS = new Set([
  "secondary",
  "secondary_link",
  "tertiary",
  "tertiary_link",
]);
/** Classes a car does not use: paths, steps, tracks, platforms. */
const PATH_ROADS = new Set([
  "pedestrian",
  "footway",
  "path",
  "steps",
  "cycleway",
  "platform",
  "track",
  "bridleway",
]);

interface RoadTones {
  readonly major: number;
  /** `primary` and its link, when they differ from the other major roads. */
  readonly primary?: number;
  readonly middle: number;
  readonly minor: number;
  readonly paths: number;
  readonly sidewalk: number;
  /** The zebra paint, drawn raw on the car roads. */
  readonly markings: number;
  /** A railway track's ballast, and the rails on it and in the streets. */
  readonly trackBed: number;
  readonly trackRail: number;
  /** Surface colours read only when `roadsBySurface` is true; absent keeps today's. */
  readonly surfaces?: number;
}

function roadsOf(
  tones: RoadTones,
): Pick<
  CityColourScheme,
  | "roads"
  | "roadSurfaces"
  | "sidewalk"
  | "defaultRoad"
  | "markings"
  | "trackBed"
  | "trackRail"
> {
  const roleOf = (key: string): number => {
    if (tones.primary !== undefined && key.startsWith("primary")) {
      return tones.primary;
    }
    if (MAJOR_ROADS.has(key)) return tones.major;
    if (MIDDLE_ROADS.has(key)) return tones.middle;
    if (PATH_ROADS.has(key)) return tones.paths;
    return tones.minor;
  };
  const surfaces = tones.surfaces;
  return {
    roads: recolour(D.roads, roleOf),
    roadSurfaces:
      surfaces === undefined
        ? D.roadSurfaces
        : recolour(D.roadSurfaces, () => surfaces),
    sidewalk: tones.sidewalk,
    defaultRoad: tones.minor,
    markings: tones.markings,
    trackBed: tones.trackBed,
    trackRail: tones.trackRail,
  };
}

/** Land-use classes by the colour group they take. */
const GREEN_CLASSES = new Set([
  "meadow",
  "grass",
  "park",
  "orchard",
  "allotments",
  "cemetery",
  "pitch",
  "playground",
  "sport",
  "court",
]);
const WOOD_CLASSES = new Set(["wood", "scrub", "wetland"]);
const FIELD_CLASSES = new Set(["farmland", "farmyard"]);

interface LandTones {
  readonly built: number;
  readonly green: number;
  readonly wood: number;
  readonly field: number;
  readonly water: number;
  readonly sand: number;
}

/**
 * The land-use colours of a look, and the parcel tones, meadow tones and
 * field boundary derived from its field and green tones (lightness steps
 * only), so a look's parcels stay in its own field colour.
 */
function landUseOf(
  tones: LandTones,
): Pick<
  CityColourScheme,
  "landUse" | "fieldTones" | "meadowTones" | "fieldBoundary"
> {
  return {
    landUse: recolour(D.landUse, (key) => {
      if (key === "water") return tones.water;
      if (key === "sand") return tones.sand;
      if (GREEN_CLASSES.has(key)) return tones.green;
      if (WOOD_CLASSES.has(key)) return tones.wood;
      if (FIELD_CLASSES.has(key)) return tones.field;
      return tones.built;
    }),
    fieldTones: deriveFieldTones(tones.field),
    meadowTones: deriveMeadowTones(tones.green),
    fieldBoundary: deriveFieldBoundary(tones.field),
  };
}

function treesOf(broad: number, needle: number): CityColourScheme["trees"] {
  return recolour(D.trees, (key) =>
    key.startsWith("needleleaved") ? needle : broad,
  );
}

function barriersOf(
  wall: number,
  hedge: number,
): Pick<CityColourScheme, "barriers" | "barrierMaterials"> {
  return {
    barriers: recolour(D.barriers, (key) => (key === "hedge" ? hedge : wall)),
    barrierMaterials: recolour(D.barrierMaterials, () => wall),
  };
}

/** Today's slope colours: no scheme retunes the slope treatment yet. */
const SLOPE = DEFAULT_GROUND_SLOPE_COLOURS;

/** Ivory model with pale grey roofs, from the V3 lab's tuned colours. */
export const ARCHITECT: ColourScheme = {
  label: "Architect's model",
  city: {
    ...D,
    honourColourTags: false,
    roadsBySurface: false,
    ground: 0xaaa498,
    walls: [0xf1eee7, 0xe8e4db, 0xeadfc9, 0xe0ded8, 0xebdfc8, 0xe6e1d5],
    pitchedRoofs: [0xd8d6d0, 0xcfccc6, 0xc8c5bf],
    flatRoofs: [0xdcdad5, 0xd2d0cb],
    ...roadsOf({
      major: 0xccc7bd,
      middle: 0xccc7bd,
      minor: 0xccc7bd,
      paths: 0xc2baa9,
      sidewalk: 0xd2cdc3,
      markings: 0xfdfcf8,
      trackBed: 0xbdb7ab,
      trackRail: 0x847e73,
      surfaces: 0xccc7bd,
    }),
    ...barriersOf(0xd8d4cc, 0xb4bfa8),
    trees: treesOf(0xbcc6b0, 0xaebba3),
    ...landUseOf({
      built: 0xaea89c,
      green: 0xb4bfa8,
      wood: 0xa6b29a,
      field: 0xbcb6a0,
      water: 0x9aa8b4,
      sand: 0xc4bba4,
    }),
  },
  ground: { slope: SLOPE, plates: 0xbcb7ac },
  brightnessTrim: 0.9,
};

/** Pale blue drawing on deep navy paper. */
export const BLUEPRINT: ColourScheme = {
  label: "Blueprint",
  city: {
    ...D,
    honourColourTags: false,
    roadsBySurface: false,
    ground: 0x1f3352,
    walls: [0xa9c4e0, 0xb7cfe6, 0x9fbcd9],
    pitchedRoofs: [0x8fadcf, 0x86a4c6],
    flatRoofs: [0x9ab6d4],
    ...roadsOf({
      major: 0xf2f6fa,
      middle: 0xe2ecf6,
      minor: 0xd2e2f2,
      paths: 0x7f9cc0,
      sidewalk: 0xc4d6ea,
      markings: 0x2c4a72,
      trackBed: 0x4a6a96,
      trackRail: 0x16263e,
      surfaces: 0xd2e2f2,
    }),
    ...barriersOf(0x8fadcf, 0x4e6276),
    trees: treesOf(0x5b6f84, 0x4e6276),
    ...landUseOf({
      built: 0x243a5c,
      green: 0x2f4a5e,
      wood: 0x2a4256,
      field: 0x30465e,
      water: 0x14243c,
      sand: 0x3a4a66,
    }),
  },
  ground: { slope: SLOPE, plates: 0x2c4670 },
  brightnessTrim: 1,
};

/** Ochre, sand and whitewash under terracotta; tags honoured. */
export const MEDITERRANEAN: ColourScheme = {
  label: "Mediterranean",
  city: {
    ...D,
    ground: 0x9a8a6c,
    walls: [0xe8c98f, 0xdcb37a, 0xf2e6cf, 0xf5efe2, 0xe0c39a, 0xd9a86c],
    pitchedRoofs: [0xb8603e, 0xa9573a, 0xc4714a, 0x9e4f35],
    flatRoofs: [0xd8cbb4, 0xcfc0a5],
    ...roadsOf({
      major: 0xc9b79c,
      middle: 0xc2b096,
      minor: 0xbba98f,
      paths: 0xd0b98f,
      sidewalk: 0xd2c3a8,
      markings: 0xf6efe2,
      trackBed: 0xb09d80,
      trackRail: 0x5f5240,
    }),
    trees: treesOf(0x6f7a45, 0x5d6a3c),
    ...landUseOf({
      built: 0xa3927a,
      green: 0xb3a46a,
      wood: 0x6f7a45,
      field: 0xbfae74,
      water: 0x3fa7b0,
      sand: 0xd8c595,
    }),
  },
  ground: { slope: SLOPE, plates: 0xb3a58c },
  brightnessTrim: 1,
};

/** Cool greys with wood-red accents under dark slate; tags honoured. */
export const NORDIC: ColourScheme = {
  label: "Nordic",
  city: {
    ...D,
    ground: 0x5d6a5e,
    walls: [0xc9ccce, 0xb8bcc0, 0xd6d8d8, 0x9c4a3c, 0xa65a46, 0xe2e2de],
    pitchedRoofs: [0x4a5058, 0x3f454c, 0x555b62],
    flatRoofs: [0x6b7076, 0x5f6469],
    ...roadsOf({
      major: 0x8a95a2,
      middle: 0x838e9b,
      minor: 0x7c8794,
      paths: 0x8f8a7e,
      sidewalk: 0x969ca4,
      markings: 0xe6eaee,
      trackBed: 0x767a78,
      trackRail: 0x343b3f,
    }),
    trees: treesOf(0x2f4a36, 0x264030),
    ...landUseOf({
      built: 0x667068,
      green: 0x5f7458,
      wood: 0x34503a,
      field: 0x7c8460,
      water: 0x2a4560,
      sand: 0xa8a48e,
    }),
  },
  ground: { slope: SLOPE, plates: 0x7a857c },
  brightnessTrim: 1,
};

/** Soft pink, mint, lavender and butter walls. */
export const PASTEL: ColourScheme = {
  label: "Pastel",
  city: {
    ...D,
    honourColourTags: false,
    roadsBySurface: false,
    ground: 0x93a397,
    walls: [0xf4c6cf, 0xc4ead6, 0xd8cdf0, 0xf6e7a8, 0xf8d9c0, 0xcfe4f2],
    pitchedRoofs: [0xe9dfe6, 0xdcd6e8, 0xe6e0d0],
    flatRoofs: [0xeceae6, 0xe2e0dc],
    ...roadsOf({
      major: 0xc2c0cc,
      middle: 0xc2c0cc,
      minor: 0xc2c0cc,
      paths: 0xd6c3b0,
      sidewalk: 0xd2d0da,
      markings: 0x8e88a8,
      trackBed: 0xb3aeb4,
      trackRail: 0x77727f,
      surfaces: 0xc2c0cc,
    }),
    ...barriersOf(0xe6dcd6, 0x9cc7a0),
    trees: treesOf(0x9cc7a0, 0x8fbf95),
    ...landUseOf({
      built: 0x9ea89f,
      green: 0xb5d6b0,
      wood: 0x8fbf95,
      field: 0xd8e2b0,
      water: 0xa9cbe6,
      sand: 0xeee0b8,
    }),
  },
  ground: { slope: SLOPE, plates: 0xaab8ad },
  brightnessTrim: 1,
};

/** A generic printed road map: roads by class, never by surface. */
export const MAP: ColourScheme = {
  label: "Road map",
  city: {
    ...D,
    honourColourTags: false,
    roadsBySurface: false,
    ground: 0xb8b0a0,
    walls: [0xa4968a, 0x9c8e82, 0xac9e92],
    pitchedRoofs: [0x9a8c80, 0x928478],
    flatRoofs: [0xa09286],
    ...roadsOf({
      major: 0xe8743b,
      primary: 0xf2a65a,
      middle: 0xf7e08a,
      minor: 0xffffff,
      paths: 0xa9744b,
      sidewalk: 0xeeeeee,
      markings: 0x555555,
      trackBed: 0xcfc8ba,
      trackRail: 0x6a625a,
      surfaces: 0xffffff,
    }),
    ...barriersOf(0x8c8278, 0x88b878),
    trees: treesOf(0x88b878, 0x78a868),
    ...landUseOf({
      built: 0xc0b8a8,
      green: 0xb8d8a0,
      wood: 0x9cc490,
      field: 0xe6e2b0,
      water: 0x9ccbe8,
      sand: 0xf0e2b4,
    }),
  },
  ground: { slope: SLOPE, plates: 0xc8c0b2 },
  brightnessTrim: 1,
};

/** Charcoal buildings on near-black ground; trimmed up so it reads at noon. */
export const NIGHT: ColourScheme = {
  label: "Night",
  city: {
    ...D,
    honourColourTags: false,
    roadsBySurface: false,
    ground: 0x101214,
    walls: [0x3a3c40, 0x34363a, 0x404247],
    pitchedRoofs: [0x2c2e32, 0x26282c],
    flatRoofs: [0x303236],
    ...roadsOf({
      major: 0xb8bcc2,
      middle: 0xaeb2b8,
      minor: 0xa4a8ae,
      paths: 0x7a7e84,
      sidewalk: 0x6a6e74,
      markings: 0xeef0f4,
      trackBed: 0x33363b,
      trackRail: 0x74787e,
      surfaces: 0xa4a8ae,
    }),
    ...barriersOf(0x3a3c40, 0x1e3524),
    trees: treesOf(0x1e3524, 0x18301f),
    ...landUseOf({
      built: 0x16181c,
      green: 0x16261a,
      wood: 0x12201a,
      field: 0x1c2418,
      water: 0x0a1220,
      sand: 0x2a2820,
    }),
  },
  ground: { slope: SLOPE, plates: 0x22252a },
  brightnessTrim: 1.4,
};

/** Greys only, for judging form and shading. */
export const MONO: ColourScheme = {
  label: "Monochrome",
  city: {
    ...D,
    honourColourTags: false,
    roadsBySurface: false,
    ground: 0x6e6e6e,
    walls: [0xd0d0d0, 0xc4c4c4, 0xdadada],
    pitchedRoofs: [0x8a8a8a, 0x7c7c7c, 0x969696],
    flatRoofs: [0x9a9a9a, 0x8c8c8c],
    ...roadsOf({
      major: 0xb0b0b0,
      middle: 0xa8a8a8,
      minor: 0xa0a0a0,
      paths: 0x909090,
      sidewalk: 0xb8b8b8,
      markings: 0xf0f0f0,
      trackBed: 0x8a8a8a,
      trackRail: 0x3c3c3c,
      surfaces: 0xa0a0a0,
    }),
    ...barriersOf(0xa8a8a8, 0x5a5a5a),
    trees: treesOf(0x5a5a5a, 0x505050),
    ...landUseOf({
      built: 0x727272,
      green: 0x666666,
      wood: 0x5a5a5a,
      field: 0x7a7a7a,
      water: 0x4a4a4a,
      sand: 0x8a8a8a,
    }),
  },
  ground: { slope: SLOPE, plates: 0x868686 },
  brightnessTrim: 1,
};

/**
 * Large lightness steps; the hues live on the blue-orange axis, which the
 * common red-green deficiencies keep apart, and vegetation differs from the
 * ground by lightness rather than by hue alone.
 */
export const CONTRAST: ColourScheme = {
  label: "High contrast",
  city: {
    ...D,
    honourColourTags: false,
    roadsBySurface: false,
    ground: 0x8c8270,
    walls: [0xf2f2f2, 0xe8e8e8],
    pitchedRoofs: [0xe08a2c, 0xd47f22],
    flatRoofs: [0xb0b0b0],
    ...roadsOf({
      major: 0x101010,
      middle: 0x262626,
      minor: 0x3a3a3a,
      paths: 0xe6a23c,
      sidewalk: 0x5a5a5a,
      markings: 0xffffff,
      trackBed: 0xb8ae9c,
      trackRail: 0xffffff,
      surfaces: 0x3a3a3a,
    }),
    ...barriersOf(0xd8d8d8, 0x1d5c3c),
    trees: treesOf(0x1d5c3c, 0x164a30),
    ...landUseOf({
      built: 0x9a9080,
      green: 0x2f6b4a,
      wood: 0x1d5c3c,
      field: 0xc8b070,
      water: 0x2166ac,
      sand: 0xe6d7a8,
    }),
  },
  ground: { slope: SLOPE, plates: 0xa79d8a },
  brightnessTrim: 1,
};

/**
 * A ladder of real facade albedos, mostly grey with sparse warm accents
 * (city look exploration 2026-11-15, direction A). Walls span limestone to
 * dark stone (reflectance about 0.08-0.50, L* 34-76), roofs are bitumen,
 * gravel, slate and muted clay, and the car roads one aged-asphalt family
 * (drawn raw, so the hex is the reflectance). The walls' mean reflectance is
 * about 0.25 against today's 0.59, which the trim of 1.6 makes up. Tags
 * honoured; land use, trees and barriers stay today's.
 *
 * Height, use and material aware (direction B): a building of 40 m or more
 * draws from glass, dark stone, limestone and steel tones; a mapped
 * `building:material` picks its real albedo (after a colour tag, before
 * the height); every wall then takes a seeded lightness shift of up to 3 L*.
 */
export const URBAN: ColourScheme = {
  label: "Urban greys",
  city: {
    ...D,
    honourColourTags: true,
    roadsBySurface: false,
    ground: 0x626462,
    walls: [
      // limestone and cream
      0xc4baab, 0xbcaf9d, 0xaca597,
      // sand and beige
      0xae9e8c, 0xa69380, 0x968a7a,
      // light concrete
      0xb2b0ad, 0x9ea1a4, 0x92908e,
      // mid grey and granite
      0x83817e, 0x707276,
      // cool blue-grey
      0x81878d, 0x696d73,
      // brick and salmon
      0xa07f72, 0x976d61, 0x8a645b,
      // brownstone
      0x705950, 0x64504a,
      // dark stone or glass
      0x4d5055, 0x575a5c,
    ],
    towerWalls: [
      // Every tone keeps 11 L* (the floor plus the jitter) from the ground
      // (L* 42) and the roads, so no tower meets the ground in lightness.
      // glass blue-grey, dark and light
      0x40484c, 0x7d858b, 0x3c4146,
      // stone, dark and light
      0x484744, 0x828487,
      // light limestone
      0xb1aaa0, 0x9d9b96,
      // steel grey
      0x838789,
    ],
    towerFromM: 40,
    honourMaterialTags: true,
    materialWalls: new Map([
      ["glass", 0x3d474d],
      ["brick", 0x9f786c],
      ["concrete", 0x979692],
      ["stone", 0xb3aa9d],
      ["sandstone", 0xb39c87],
      ["granite", 0x86807d],
      ["metal", 0x888c8e],
      ["plaster", 0xbeb5a7],
      ["wood", 0x977c6a],
    ]),
    wallJitterL: 3,
    flatRoofs: [
      // bitumen
      0x4a4b4e, 0x565452, 0x4a4645,
      // gravel
      0x74726e, 0x858380,
      // white membrane
      0xc4c7c9,
    ],
    pitchedRoofs: [
      // slate
      0x575a5d, 0x64696d, 0x4e5053,
      // muted clay
      0x816156, 0x866d62, 0x715952,
      // zinc
      0x808889,
    ],
    ...roadsOf({
      major: 0x1c1d20,
      middle: 0x1f2023,
      minor: 0x222326,
      paths: 0x55524d,
      sidewalk: 0x5a5855,
      markings: 0xc8c6c0,
      trackBed: 0x4a4742,
      trackRail: 0x9a9894,
      surfaces: 0x222326,
    }),
  },
  ground: { slope: SLOPE, plates: PLATE_COLOUR },
  brightnessTrim: 1.6,
};

/*
 * Low-sun looks, measured against a dusk reference (city look exploration,
 * dusk round). Each keeps urban's real-albedo ladder and its tower and
 * material rules (the settled direction: no invented facade detail, light
 * raised by the trim) and changes what a low sun shows: the asphalt, the
 * ground, the land use and the roof and wall families. Their light (sky
 * balance, veil, exposure) is in `light-settings.ts`, `SCHEME_LIGHT`; the
 * sun itself is the link's (`date` and `time`).
 */

/**
 * Golden hour: honey limestone, sandstone and warm plaster under clay and
 * slate, warm-grey asphalt, dry autumn land use. Made for a sun a few
 * degrees up: the walls facing it glow, the rest stay cool in sky light.
 */
export const GOLDEN: ColourScheme = {
  label: "Golden hour",
  city: {
    ...URBAN.city,
    ground: 0x67635d,
    walls: [
      // honey limestone and cream
      0xcbbca4, 0xc2b196, 0xb8a990,
      // sandstone and ochre plaster
      0xb79c80, 0xad9174, 0xa08872,
      // warm grey render
      0xaaa59c, 0x9a958d,
      // brick and terracotta render
      0xa47a68, 0x9a6c5c, 0x8c6458,
      // brownstone and dark stone
      0x725a4e, 0x5a5452,
    ],
    pitchedRoofs: [
      // clay, aged
      0x8d5f4e, 0x7f5848, 0x98685a,
      // slate
      0x55585c, 0x4d5054,
    ],
    flatRoofs: [
      // bitumen and gravel
      0x4c4a48, 0x5a5652, 0x7a7670, 0x8a857e,
    ],
    ...roadsOf({
      major: 0x232120,
      middle: 0x262423,
      minor: 0x2a2826,
      paths: 0x6a6052,
      sidewalk: 0x5e5a54,
      markings: 0xcfc8bc,
      trackBed: 0x544c42,
      trackRail: 0xa89a88,
      surfaces: 0x2a2826,
    }),
    ...barriersOf(0x8e8476, 0x4c5a38),
    trees: treesOf(0x5c5a30, 0x34442c),
    ...landUseOf({
      built: 0x6c6862,
      green: 0x66683e,
      wood: 0x464e2e,
      field: 0x8a7a52,
      water: 0x4a5866,
      sand: 0xa89878,
    }),
  },
  ground: { slope: SLOPE, plates: 0x7e7a72 },
  brightnessTrim: 1.6,
};

/**
 * Dusk after rain: the sun just set, a slate-blue sky over a warm band at
 * the horizon. Urban's walls and roofs under a cool sky light; the asphalt
 * and the paths wet and dark, the water slate, the greens deep.
 */
export const DUSK: ColourScheme = {
  label: "Dusk after rain",
  city: {
    ...URBAN.city,
    ground: 0x626462,
    ...roadsOf({
      major: 0x16171a,
      middle: 0x18191c,
      minor: 0x1b1c1f,
      paths: 0x4a4946,
      sidewalk: 0x4c4d4e,
      markings: 0xb8b8b4,
      trackBed: 0x3e3d3b,
      trackRail: 0x8e9094,
      surfaces: 0x1b1c1f,
    }),
    ...barriersOf(0x6e6e6c, 0x2c3a2c),
    trees: treesOf(0x2e3c2a, 0x243228),
    ...landUseOf({
      built: 0x5a5c5c,
      green: 0x3e4c38,
      wood: 0x2c3a2c,
      field: 0x5a5644,
      water: 0x56687a,
      sand: 0x8a8476,
    }),
  },
  ground: { slope: SLOPE, plates: 0x707374 },
  brightnessTrim: 1.6,
};

/**
 * Blue hour: the sun a few degrees under the horizon, the sky deep blue
 * above a thin peach glow. Cooler, lighter stone and render (so walls still
 * read in the dim light), dark slate and zinc roofs, dark asphalt.
 */
export const BLUE_HOUR: ColourScheme = {
  label: "Blue hour",
  city: {
    ...URBAN.city,
    ground: 0x626468,
    walls: [
      // pale limestone and white render
      0xcac6be, 0xbfbbb3, 0xb4b2ae,
      // light concrete and blue-grey render
      0xa8acb0, 0x9ca2a8, 0x8e949a,
      // sand, muted
      0xaca294, 0x9e968a,
      // brick, muted
      0x987c74, 0x8a6e66,
      // dark stone or glass
      0x50545a, 0x5c6066,
    ],
    pitchedRoofs: [
      // slate and zinc
      0x4a4e54, 0x54585e, 0x5e646a, 0x747c80,
      // muted clay
      0x765e58,
    ],
    flatRoofs: [
      // bitumen, gravel, membrane
      0x46484c, 0x52545a, 0x72747a, 0xb8bcc0,
    ],
    ...roadsOf({
      major: 0x1a1b1f,
      middle: 0x1c1d21,
      minor: 0x1f2024,
      paths: 0x4e4e50,
      sidewalk: 0x525458,
      markings: 0xc0c2c4,
      trackBed: 0x42434a,
      trackRail: 0x9296a0,
      surfaces: 0x1f2024,
    }),
    ...barriersOf(0x76787c, 0x2e3c34),
    trees: treesOf(0x2e3e34, 0x26342e),
    ...landUseOf({
      built: 0x5e6064,
      green: 0x405046,
      wood: 0x2e3c34,
      field: 0x5c5c54,
      water: 0x4c5e74,
      sand: 0x8c8a84,
    }),
  },
  ground: { slope: SLOPE, plates: 0x72747a },
  brightnessTrim: 1.6,
};

/**
 * Painted land cover: today's city on the library's painted city palette
 * (`PAINTED_CITY_PALETTE`, whose tones are tuned there). Only
 * the ground-facing colours change (the base, the land use and the plates), and
 * mapped building colours are read as house colours; the rest of the buildings,
 * roads and trees stay today's. Exempt from today's
 * land-use chroma cap: this look's land cover is meant to be read as colour.
 * Exempt as well from the roads-against-ground pair of the lightness rule:
 * today's grey roads and the olive base sit about 3 L* apart, so the roads
 * are told from the ground by hue and chroma, and the tests hold every car
 * road colour at least 15 a*b* units from the base instead. The page opens in
 * it, paired with the painted ground appearance.
 */
export const PAINTED: ColourScheme = {
  label: "Painted land",
  city: {
    ...D,
    ...PAINTED_CITY_PALETTE,
    ...withRoadTones(D),
    houseColours: true,
  },
  // The plates read as lighter patches on the base: the village tone.
  ground: { slope: SLOPE, plates: PAINTED_TONES.village },
  brightnessTrim: 1,
};

/** The old town's tones, each used for more than one thing. */
const TOWN = {
  /** The base between the towns: a pale meadow green. */
  green: 0xb2be85,
  lane: 0xe0d2ae,
  square: 0xdbcaa3,
  homes: 0xe9dab3,
  road: 0xded1b0,
} as const;

/** A land-use colour outside the groups of {@link landUseOf}. */
const TOWN_LAND: ReadonlyMap<string, number> = new Map([
  ["square", TOWN.square],
  ["parking", TOWN.square],
  ["farmyard", TOWN.homes],
  ["court", TOWN.homes],
  ["playground", TOWN.homes],
  ["orchard", 0x93a862],
  ["allotments", 0x9aac68],
  ["scrub", 0x83965a],
]);

const TOWN_LAND_USE = landUseOf({
  built: TOWN.homes,
  green: 0xc0cf92,
  wood: 0x93a86e,
  field: 0xdccb8c,
  water: 0x3c6482,
  sand: 0xe2d4a8,
});

/**
 * A warm, hand-tinted old town seen from above: mostly red roofs with a few
 * muted blue ones, cream walls, beige lanes and squares, fields in soft
 * patches of green and ochre. Roofs are picked per building by its seed
 * (`seededBuildingColours`), so the share of blue is its count in the list:
 * 2 of 16. Colour tags are painted over: one mapped grey roof would be the
 * only one outside the look. Its daylight is `OLD_TOWN_LOOK`
 * (`light-settings.ts`).
 */
export const OLD_TOWN: ColourScheme = {
  label: "Warm old town",
  city: {
    ...D,
    honourColourTags: false,
    roadsBySurface: false,
    ground: TOWN.green,
    walls: [0xf7efda, 0xf5ead0, 0xf9f1df, 0xf3e7cb, 0xf8eed4, 0xf6ebd6],
    pitchedRoofs: [
      0xad5c43, 0xb2644a, 0xa35640, 0xb56b4f, 0xaa5f48, 0xa6583f, 0xb87052,
      0x9f5743, 0xb0664c, 0xa95b41, 0xb4694e, 0xa35f49, 0xae6246, 0xb77155,
      0x727f8c, 0x7c8894,
    ],
    flatRoofs: [
      0xb36f55, 0xb97c60, 0xaa6852, 0xbc8467, 0xb0755b, 0xb5795d, 0xae6d57,
      0x848f99,
    ],
    ...roadsOf({
      major: TOWN.road,
      middle: TOWN.road,
      minor: TOWN.road,
      paths: TOWN.lane,
      sidewalk: TOWN.lane,
      markings: 0xffffff,
      trackBed: 0xc4b08c,
      trackRail: 0x75644e,
      surfaces: TOWN.road,
    }),
    ...barriersOf(0xd8c8a4, 0x7f9354),
    trees: treesOf(0xa9ba7c, 0x8fa676),
    ...TOWN_LAND_USE,
    landUse: recolour(
      TOWN_LAND_USE.landUse,
      (key, value) => TOWN_LAND.get(key) ?? value,
    ),
    fieldTones: [
      0xdac888, 0xc3c785, 0xe1d196, 0xb6c07c, 0xd4be7f, 0xcbce92, 0xdecc8b,
      0xbcc381, 0xd3c68d, 0xc7c27e,
    ],
    meadowTones: [0xbbca8e, 0xc1cf95, 0xb6c78a, 0xc3d097],
    fieldBoundary: 0xa5a163,
  },
  ground: { slope: SLOPE, plates: TOWN.square },
  brightnessTrim: 1,
};

/**
 * The warm old town for every city: its ground, streets, fields, trees, water
 * and daylight, and another choice of wall and roof colours. Per building the
 * first hit wins: the mapped colour (softened toward the look by
 * `tagSoftening`), the mapped material, the height, and only then the town's
 * cream and clay. Roofs are clay only in a town whose roofs are mostly pitched,
 * and towers drawn as towers only in one where they are not (`flatTownRoofs`). Fences and walls between plots stay the look's.
 */
export const WARM_WORLD: ColourScheme = {
  ...OLD_TOWN,
  label: "Warm town, every city",
  city: {
    ...OLD_TOWN.city,
    honourColourTags: true,
    honourBarrierTags: false,
    tagSoftening: 0.5,
    // Streets (L* 84) and ground (L* 75) lie between a light tone and a
    // middle one, so every tone here is above both or below both.
    towerWalls: [
      // limestone, cream and pale concrete
      0xf4ecdb, 0xf0ece3, 0xf6eedc, 0xefebe4, 0xf3ead6,
      // sand
      0xb29a7c, 0xa8937a,
      // grey-blue glass
      0x8c9fab, 0x7f94a2,
    ],
    towerFromM: 40,
    honourMaterialTags: true,
    materialWalls: new Map([
      ["glass", 0x8a9eaa],
      ["mirror", 0x8a9eaa],
      ["brick", 0xb0775f],
      ["concrete", 0xefebe3],
      ["stone", 0xf2e9d8],
      ["limestone", 0xf5edda],
      ["marble", 0xf5f1e9],
      ["sandstone", 0xb59b7a],
      ["granite", 0xa39990],
      ["metal", 0x959fa4],
      ["steel", 0x959fa4],
      ["plaster", 0xf6ecd6],
      ["wood", 0x9e7c5d],
      ["timber_framing", 0xf3e8cf],
    ]),
    // Gravel, stone, membrane and tiled terraces. Darker than the streets
    // and the walls: a lighter list bleached a low flat-roofed city.
    flatTownRoofs: [
      0xb9ae9c, 0xa9a39a, 0xc6bca9, 0xb3a38c, 0x9fa2a3, 0xc3ab92, 0xb0a99e,
      0xcfc7b8,
    ],
  },
};
