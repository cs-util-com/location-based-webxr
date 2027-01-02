/**
 * A city colour scheme: every colour `buildCity` paints, in one value. A consumer passes
 * one as `CityOptions.colours`; without one the city is drawn in
 * `DEFAULT_CITY_COLOUR_SCHEME`, which is built FROM the existing colour
 * tables (not a copy of them), so a city without a scheme is byte-identical
 * to one built before schemes existed (`colour-identity.test.ts`).
 *
 * COLOUR SPACE, the trap a scheme author meets: every colour here is written as sRGB hex, but
 * the layers land in their buffers by two different rules. Building chunks
 * (walls, roofs, barriers) are converted to linear light; ROAD chunks stay
 * raw bytes / 255, so a road hex renders lighter than the same hex on a wall,
 * exactly as today's road colours do. Trees go through three's colour
 * management (converted). `colour-scheme.test.ts` pins both rules.
 *
 * @see colour-scheme.ts.md
 */

import type { BarrierKind } from "./barriers.js";
import {
  DEFAULT_BARRIER_COLOURS,
  type BarrierColours,
} from "./barrier-colours.js";
import {
  DEFAULT_PALETTE_COLOURS,
  type PaletteColours,
} from "./building-palette.js";
import {
  DEFAULT_ROAD_COLOURS,
  type RoadColours,
  type Rgb,
} from "./feature-colours.js";
import { FIELD_TONE_COUNT, MEADOW_TONE_COUNT } from "./field-parcels.js";
import {
  DEFAULT_FIELD_BOUNDARY_RGB,
  DEFAULT_FIELD_TONES_RGB,
  DEFAULT_GROUND_RGB,
  DEFAULT_LAND_USE_RGB,
  DEFAULT_MEADOW_TONES_RGB,
  type GroundClass,
  type GroundTintLook,
} from "./ground-tint.js";
import { TREE_PALETTE, type TreeKey } from "./trees.js";

/**
 * The most looks (colour schemes) one city build bakes. A renderer mixes
 * them by one vec4 of weights and one vertex colour attribute per look;
 * WebGL 2 guarantees only 16 vertex attributes, of which a building chunk
 * already uses several, and four keeps a tree instance at four colours.
 */
export const MAX_CITY_LOOKS = 4;

/**
 * The most tones in one forest tone list: the forest renderer holds each
 * list in a 16-entry uniform array per look.
 */
export const FOREST_MAX_TONES = 16;

/**
 * Every colour of a city. No field is optional: a scheme lists every colour,
 * so a missing entry is a validation error rather than a silent fallback to
 * the default (which would leave a scheme half switched). Write one by
 * spreading the default and overriding.
 */
export interface CityColourScheme
  extends PaletteColours, RoadColours, BarrierColours {
  /**
   * Keep `building:colour` / `roof:colour` tags, and mix a barrier's
   * `colour` tag in. False paints over them.
   */
  readonly honourColourTags: boolean;
  /** Read the mapped colours as house colours (the default: false). */
  readonly houseColours: boolean;
  /** False keeps barriers out of `honourColourTags` (the default: true). */
  readonly honourBarrierTags: boolean;
  /** Car roads take a `surface` colour before their class colour. */
  readonly roadsBySurface: boolean;
  /**
   * The neutral ground: the texels of the land-use tint no class paints,
   * the blend target of every class, and the ground material with the tint
   * off (one owner for both states).
   */
  readonly ground: Rgb;
  /** Seeded wall tones (`WALL_TONES` in the default). */
  readonly walls: readonly Rgb[];
  /** Seeded pitched roof tones (`PITCHED_ROOF_TONES`). */
  readonly pitchedRoofs: readonly Rgb[];
  /** Seeded flat roof tones (`FLAT_ROOF_TONES`). */
  readonly flatRoofs: readonly Rgb[];
  /** Roof tones in a flat-roofed or tall town (the default: none). */
  readonly flatTownRoofs: readonly Rgb[];
  /** How far a tagged building colour is softened, 0..1 (the default: 0). */
  readonly tagSoftening: number;
  /** Wall tones at or above `towerFromM` (the default: `walls`). */
  readonly towerWalls: readonly Rgb[];
  /** The tower rule's height in metres, above 0 (the default: infinite, off). */
  readonly towerFromM: number;
  /** Read `building:material` into `materialWalls` (the default: false). */
  readonly honourMaterialTags: boolean;
  /** Wall tone per lower-case `building:material` (the default: none). */
  readonly materialWalls: ReadonlyMap<string, Rgb>;
  /** Seeded per-building wall L* shift, 0..`MAX_WALL_JITTER_L` (default 0). */
  readonly wallJitterL: number;
  /** Per `highway` class. */
  readonly roads: ReadonlyMap<string, Rgb>;
  /** Per `surface` value. */
  readonly roadSurfaces: ReadonlyMap<string, Rgb>;
  readonly sidewalk: Rgb;
  /** A road class nothing names. */
  readonly defaultRoad: Rgb;
  readonly barriers: ReadonlyMap<BarrierKind, Rgb>;
  readonly barrierMaterials: ReadonlyMap<string, Rgb>;
  /** Tree crowns, keyed `leafType/leafCycle` plus `unknown`. */
  readonly trees: ReadonlyMap<TreeKey, Rgb>;
  /** The land-use tint's class colours. */
  readonly landUse: ReadonlyMap<GroundClass, Rgb>;
  /**
   * Forest tile crowns (`three/forest-renderer.ts`), broadleaf: a tree takes
   * the tone its colour seed picks, 1..`FOREST_MAX_TONES` tones. `buildCity`
   * never reads it.
   */
  readonly forestBroadleafTones: readonly Rgb[];
  /** Forest tile crowns, conifers: as `forestBroadleafTones`. */
  readonly forestNeedleTones: readonly Rgb[];
  /**
   * The land-use tint's farmland parcels: each parcel takes one of these,
   * exactly `FIELD_TONE_COUNT` (every look shares one raster, so the count
   * is fixed).
   */
  readonly fieldTones: readonly Rgb[];
  /** The tint's meadows, one tone each: exactly `MEADOW_TONE_COUNT`. */
  readonly meadowTones: readonly Rgb[];
  /** The tint's parcel edges and farmland and meadow outlines. */
  readonly fieldBoundary: Rgb;
}

/** The forest look's crown greens: varied broadleaf, darker conifers. */
const FOREST_BROADLEAF_TONES: readonly Rgb[] = Object.freeze([
  0x3f6b2a, 0x4a7530, 0x36602a, 0x557d33, 0x2f5a26, 0x5e8236,
]);
const FOREST_NEEDLE_TONES: readonly Rgb[] = Object.freeze([
  0x24452a, 0x2a4d2d, 0x1f3f27, 0x30552f,
]);

/** Today's colours, built from the tables that own them. */
export const DEFAULT_CITY_COLOUR_SCHEME: CityColourScheme = Object.freeze({
  ...DEFAULT_PALETTE_COLOURS,
  ...DEFAULT_ROAD_COLOURS,
  ...DEFAULT_BARRIER_COLOURS,
  honourColourTags: true,
  ground: DEFAULT_GROUND_RGB,
  trees: TREE_PALETTE,
  landUse: DEFAULT_LAND_USE_RGB,
  forestBroadleafTones: FOREST_BROADLEAF_TONES,
  forestNeedleTones: FOREST_NEEDLE_TONES,
  fieldTones: DEFAULT_FIELD_TONES_RGB,
  meadowTones: DEFAULT_MEADOW_TONES_RGB,
  fieldBoundary: DEFAULT_FIELD_BOUNDARY_RGB,
});

/**
 * The painted land cover's tones, from the painted-ground prototype: a
 * green-olive base under warm, saturated class tones.
 */
export const PAINTED_TONES = Object.freeze({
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
} as const);

/**
 * Each land-use class's painted tone: the prototype tone of its nearest kind
 * (homes and farmyards the village tone, open grass the meadow green, sports
 * grounds the pitch green, wet and scrubby land the scrub green, sand the
 * palest field tone). A class not listed (zoning, hard surfaces) is built.
 */
const PAINTED_KIND_OF: Readonly<Partial<Record<GroundClass, Rgb>>> = {
  residential: PAINTED_TONES.village,
  farmyard: PAINTED_TONES.village,
  farmland: PAINTED_TONES.field,
  meadow: PAINTED_TONES.meadow,
  grass: PAINTED_TONES.meadow,
  park: PAINTED_TONES.meadow,
  cemetery: PAINTED_TONES.meadow,
  orchard: PAINTED_TONES.orchard,
  allotments: PAINTED_TONES.orchard,
  wood: PAINTED_TONES.forest,
  scrub: PAINTED_TONES.scrub,
  wetland: PAINTED_TONES.scrub,
  sand: PAINTED_TONES.paleField,
  sport: PAINTED_TONES.pitch,
  pitch: PAINTED_TONES.pitch,
  playground: PAINTED_TONES.pitch,
  water: PAINTED_TONES.water,
  town: PAINTED_TONES.town,
  clay: PAINTED_TONES.clay,
  court: PAINTED_TONES.court,
};

/**
 * The painted city palette: the ground-facing colours of a city on the
 * painted ground (the base, every land-use class, the prototype's ten parcel
 * tones and four meadow tones in its order, and its field stroke,
 * rgba(70, 75, 35, 0.42) laid over the first field tone and taken opaque).
 * Spread it over a scheme: `{ ...DEFAULT_CITY_COLOUR_SCHEME,
 * ...PAINTED_CITY_PALETTE }` keeps today's buildings, roads and trees.
 */
export const PAINTED_CITY_PALETTE: GroundTintLook = Object.freeze({
  ground: PAINTED_TONES.base,
  landUse: new Map(
    [...DEFAULT_LAND_USE_RGB.keys()].map((cls) => [
      cls,
      PAINTED_KIND_OF[cls] ?? PAINTED_TONES.built,
    ]),
  ),
  fieldTones: Object.freeze([
    0xc9b45a, 0xd6c470, 0xa8b64e, 0x8fae4a, 0xbba36a, 0x9a7d54, 0x7fa449,
    0xc4c96b, 0xb4c05c, 0xd9c983,
  ]),
  meadowTones: Object.freeze([0x9cbc5c, 0xa4c262, 0x8fb457, 0xb0c46a]),
  fieldBoundary: 0x928843,
});

/**
 * The largest `wallJitterL`: 20 L* either way already moves a mid grey across
 * a third of the ladder, so anything above it is a typo, not a look.
 */
const MAX_WALL_JITTER_L = 20;

const BOOLEAN_FIELDS = [
  "honourColourTags",
  "houseColours",
  "honourBarrierTags",
  "roadsBySurface",
  "variedRoads",
  "honourMaterialTags",
] as const;
const COLOUR_FIELDS = [
  "ground",
  "sidewalk",
  "defaultRoad",
  "markings",
  "trackBed",
  "trackRail",
  "fieldBoundary",
] as const;
const LIST_FIELDS = [
  "walls",
  "pitchedRoofs",
  "flatRoofs",
  "towerWalls",
  "forestBroadleafTones",
  "forestNeedleTones",
  "fieldTones",
  "meadowTones",
] as const;
/** The tone lists of the tint, each of a fixed length. */
const FIXED_LENGTH_FIELDS = [
  ["fieldTones", FIELD_TONE_COUNT],
  ["meadowTones", MEADOW_TONE_COUNT],
] as const;
const FOREST_FIELDS = ["forestBroadleafTones", "forestNeedleTones"] as const;
const MAP_FIELDS = [
  "roads",
  "roadSurfaces",
  "barriers",
  "barrierMaterials",
  "trees",
  "landUse",
] as const;

function isRgb(value: unknown): value is Rgb {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 0xffffff
  );
}

function rgbText(value: unknown): string {
  return typeof value === "number" ? String(value) : typeof value;
}

/**
 * The scheme, checked: an object with every field of
 * `DEFAULT_CITY_COLOUR_SCHEME`, booleans as booleans, every colour an
 * integer in 0..0xffffff, every tone list non-empty (a forest list at most
 * `FOREST_MAX_TONES` long, `fieldTones` exactly `FIELD_TONE_COUNT` and
 * `meadowTones` exactly `MEADOW_TONE_COUNT`), and every map a `Map`
 * holding exactly the default's keys (a missing key is a colour the scheme
 * forgot; an extra one is a typo that would never be read). `flatTownRoofs`
 * may be empty, `tagSoftening` is a number in 0..1, `towerFromM` is
 * a number above 0 (infinite allowed), `wallJitterL` a finite number in
 * 0..`MAX_WALL_JITTER_L`, and `materialWalls` a `Map` of free keys, each a
 * non-empty trimmed lower-case string (the form the palette looks up, so any
 * other key would never be read) with a colour value. Throws
 * `RangeError` naming the first problem; returns the value unchanged.
 */
export function validateCityColourScheme(scheme: unknown): CityColourScheme {
  if (typeof scheme !== "object" || scheme === null) {
    throw new RangeError("colour scheme must be an object");
  }
  const s = scheme as Record<string, unknown>;
  for (const field of BOOLEAN_FIELDS) {
    if (typeof s[field] !== "boolean") {
      throw new RangeError(`colour scheme ${field} must be a boolean`);
    }
  }
  for (const field of COLOUR_FIELDS) {
    if (!isRgb(s[field])) {
      throw new RangeError(
        `colour scheme ${field} must be a colour 0..0xffffff, got ${rgbText(s[field])}`,
      );
    }
  }
  for (const field of LIST_FIELDS) validateList(field, s[field]);
  validateTownRules(s);
  validateForestLists(s);
  validateFixedLengths(s);
  for (const field of MAP_FIELDS) validateMap(field, s[field]);
  validateWallRules(s);
  return scheme as CityColourScheme;
}

/** Each fixed-length tone list (already a valid list) at its exact count. */
function validateFixedLengths(s: Record<string, unknown>): void {
  for (const [field, count] of FIXED_LENGTH_FIELDS) {
    if ((s[field] as unknown[]).length !== count) {
      throw new RangeError(
        `colour scheme ${field} holds exactly ${count} tones`,
      );
    }
  }
}

/** Each forest tone list (already a valid list) within `FOREST_MAX_TONES`. */
function validateForestLists(s: Record<string, unknown>): void {
  for (const field of FOREST_FIELDS) {
    if ((s[field] as unknown[]).length > FOREST_MAX_TONES) {
      throw new RangeError(
        `colour scheme ${field} holds at most ${FOREST_MAX_TONES} tones`,
      );
    }
  }
}

/** `flatTownRoofs` and `tagSoftening`, as documented above. */
function validateTownRules(s: Record<string, unknown>): void {
  const roofs = s["flatTownRoofs"];
  if (!Array.isArray(roofs)) {
    throw new RangeError("colour scheme flatTownRoofs must be a list");
  }
  if (roofs.length > 0) validateList("flatTownRoofs", roofs);
  const softening = s["tagSoftening"];
  if (typeof softening !== "number" || !(softening >= 0 && softening <= 1)) {
    throw new RangeError(
      `colour scheme tagSoftening must be 0..1, got ${rgbText(softening)}`,
    );
  }
}

/** `towerFromM`, `wallJitterL` and `materialWalls`, as documented above. */
function validateWallRules(s: Record<string, unknown>): void {
  const towerFromM = s["towerFromM"];
  if (typeof towerFromM !== "number" || !(towerFromM > 0)) {
    throw new RangeError(
      `colour scheme towerFromM must be a number above 0, got ${rgbText(towerFromM)}`,
    );
  }
  const jitter = s["wallJitterL"];
  if (
    typeof jitter !== "number" ||
    !Number.isFinite(jitter) ||
    jitter < 0 ||
    jitter > MAX_WALL_JITTER_L
  ) {
    throw new RangeError(
      `colour scheme wallJitterL must be 0..${MAX_WALL_JITTER_L}, got ${rgbText(jitter)}`,
    );
  }
  validateMaterialWalls(s["materialWalls"]);
}

function validateMaterialWalls(map: unknown): void {
  if (!(map instanceof Map)) {
    throw new RangeError("colour scheme materialWalls must be a Map");
  }
  for (const [key, value] of map as Map<unknown, unknown>) {
    // The palette reads only the first entry of a `;` list, so a key holding
    // one could never match.
    if (
      typeof key !== "string" ||
      key === "" ||
      key !== key.trim().toLowerCase() ||
      key.includes(";")
    ) {
      throw new RangeError(
        `colour scheme materialWalls key "${String(key)}" must be non-empty, trimmed, lower case and one value (no ";")`,
      );
    }
    if (!isRgb(value)) {
      throw new RangeError(
        `colour scheme materialWalls "${key}" must be a colour, got ${rgbText(value)}`,
      );
    }
  }
}

function validateList(field: string, list: unknown): void {
  if (!Array.isArray(list) || list.length === 0) {
    throw new RangeError(`colour scheme ${field} must be a non-empty list`);
  }
  // Indexed, not forEach: forEach skips the holes of a sparse list.
  for (let i = 0; i < list.length; i++) {
    const value: unknown = list[i];
    if (!isRgb(value)) {
      throw new RangeError(
        `colour scheme ${field}[${i}] must be a colour, got ${rgbText(value)}`,
      );
    }
  }
}

function validateMap(field: (typeof MAP_FIELDS)[number], map: unknown): void {
  if (!(map instanceof Map)) {
    throw new RangeError(`colour scheme ${field} must be a Map`);
  }
  const expected = DEFAULT_CITY_COLOUR_SCHEME[field] as ReadonlyMap<
    string,
    Rgb
  >;
  for (const key of expected.keys()) {
    if (!map.has(key)) {
      throw new RangeError(`colour scheme ${field} lacks "${key}"`);
    }
  }
  for (const [key, value] of map as Map<unknown, unknown>) {
    if (typeof key !== "string" || !expected.has(key)) {
      throw new RangeError(
        `colour scheme ${field} has an unknown key "${String(key)}"`,
      );
    }
    if (!isRgb(value)) {
      throw new RangeError(
        `colour scheme ${field} "${key}" must be a colour, got ${rgbText(value)}`,
      );
    }
  }
}
