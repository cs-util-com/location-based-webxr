/**
 * The seeded palette every building without a colour tag takes (the V2
 * city look).
 *
 * Walls in six warm plaster and sandstone tones, pitched roofs in five clay
 * tones and two slate greys, flat roofs in four bitumen and gravel greys. Each
 * building picks one of each from its own key, so the same house is the same
 * colour on every device and every reload; a `building:part` passes its
 * outline's key, so a cathedral stays one building.
 *
 * Colour tags win: `building:colour` (the part's, then its outline's) for the
 * walls, `roof:colour` (the same order) for the roof. `building:material` is
 * not read under the default palette.
 *
 * A colour scheme may add three wall rules (city look exploration
 * 2026-11-15, direction B), all off in the default: a material tag picks a
 * tone from `materialWalls`, a building at or above `towerFromM` draws from
 * `towerWalls`, and `wallJitterL` shifts the picked wall's CIE L* by a
 * seeded amount per building. The order is colour tag, material, tower list,
 * walls; the jitter is applied last, to whichever tone won.
 *
 * And two rules about what the tags and the place say, off in the default
 * too: `tagSoftening` pulls a tagged colour toward the scheme's own tones, and
 * `flatTownRoofs` replaces both roof lists where the town reads as
 * flat-roofed or tall (`roofscape-rules.ts`).
 *
 * Every tone is muted: the loudest, the first clay, has a chroma of 58 (max
 * minus min channel, 0-255), under the heat ramp's floor of 80, so the ramp
 * stays the loudest thing on screen.
 *
 * @see building-palette.ts.md
 */

import type { OsmTags } from "../model/osm-feature.js";
import { labToRgb, rgbToLab, type Lab } from "./cielab.js";
import { parseOsmColour, type Rgb } from "./feature-colours.js";
import { houseColour, roofMaterialTones } from "./house-colours.js";
import { mixedUnit } from "./stable-jitter.js";

/** Wall tones: sandstone and plaster. */
export const WALL_TONES: readonly Rgb[] = [
  0xdccfba, 0xd6c8b2, 0xd0c5b3, 0xddcdb2, 0xcbbfae, 0xd8c5a8,
];

/** Pitched roof tones: five clay, then two slate greys. */
export const PITCHED_ROOF_TONES: readonly Rgb[] = [
  0x8c6152, 0x7c5a4e, 0x96705f, 0x86604f, 0x7f6a60, 0x6b625e, 0x5c5a5c,
];

/** Flat roof tones: bitumen and gravel greys, not clay. */
export const FLAT_ROOF_TONES: readonly Rgb[] = [
  0x8a8782, 0x7a7772, 0x97938c, 0x6f6d6a,
];

/**
 * The colours `seededBuildingColours` reads (a colour scheme's building
 * part, `colour-scheme.ts`). `honourColourTags` false paints every building
 * from the tone lists, whatever its `building:colour` / `roof:colour` say.
 */
export interface PaletteColours {
  readonly honourColourTags: boolean;
  /**
   * Read the mapped colours as a house wears them (`house-colours.ts`): colour
   * words as house tones, loud numbers calmed, `roof:material` where a roof has
   * no colour. False takes colours as written and reads no material.
   */
  readonly houseColours: boolean;
  readonly walls: readonly Rgb[];
  readonly pitchedRoofs: readonly Rgb[];
  readonly flatRoofs: readonly Rgb[];
  /**
   * The tones of every roof, pitched ones too, in a town that reads as
   * flat-roofed or tall, the only kind of town whose tall buildings are then
   * towers (`towerWalls`); empty: the two lists above, and the tower rule,
   * everywhere.
   */
  readonly flatTownRoofs: readonly Rgb[];
  /**
   * How far a tagged colour is pulled toward the list the building would
   * draw from without its tag, 0 (as mapped) to 1. See `softenTagged`.
   */
  readonly tagSoftening: number;
  /** Wall tones of a building at or above `towerFromM`. */
  readonly towerWalls: readonly Rgb[];
  /**
   * The height in metres (the tallest volume of the building) from which
   * its walls come from `towerWalls`; infinite turns the rule off.
   */
  readonly towerFromM: number;
  /** Read `building:material` (the part's, then its outline's). */
  readonly honourMaterialTags: boolean;
  /**
   * A wall tone per `building:material` value, keyed lower case; a value
   * the map does not name falls through to the tower list and the walls.
   */
  readonly materialWalls: ReadonlyMap<string, Rgb>;
  /**
   * The largest seeded shift of a wall's CIE L*, either way, per building;
   * 0 leaves every tone byte for byte as picked.
   */
  readonly wallJitterL: number;
}

/** Today's palette, the default scheme's. */
export const DEFAULT_PALETTE_COLOURS: PaletteColours = {
  honourColourTags: true,
  houseColours: false,
  walls: WALL_TONES,
  pitchedRoofs: PITCHED_ROOF_TONES,
  flatRoofs: FLAT_ROOF_TONES,
  flatTownRoofs: [],
  tagSoftening: 0,
  towerWalls: WALL_TONES,
  towerFromM: Number.POSITIVE_INFINITY,
  honourMaterialTags: false,
  materialWalls: new Map(),
  wallJitterL: 0,
};

/** The wall and roof colour of one building volume. */
export interface BuildingColours {
  readonly wall: Rgb;
  readonly roof: Rgb;
}

/** One entry of `list`, picked by `key` and `salt`. */
function pick(list: readonly Rgb[], key: string, salt: string): Rgb {
  const i = Math.min(
    list.length - 1,
    Math.floor(mixedUnit(key, salt) * list.length),
  );
  return list[i] ?? (list[0] as Rgb);
}

/** A `building:material` value as a `materialWalls` key: the first of a
 * `;` list, trimmed, lower case; undefined when absent or empty. */
function materialKey(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const first = (value.split(";")[0] ?? "").trim().toLowerCase();
  return first === "" ? undefined : first;
}

/** The material tag's wall tone, the part's tag before its outline's. */
function materialWall(
  tags: OsmTags,
  outline: OsmTags | undefined,
  colours: PaletteColours,
): Rgb | undefined {
  for (const value of [
    tags["building:material"],
    outline?.["building:material"],
  ]) {
    const k = materialKey(value);
    const tone = k === undefined ? undefined : colours.materialWalls.get(k);
    if (tone !== undefined) return tone;
  }
  return undefined;
}

/**
 * `tone` with its CIE L* shifted by up to `jitterL` either way, seeded by
 * `key`. A jitter of 0 (or anything not above 0) returns `tone` itself, so
 * the default never takes the Lab round trip.
 */
function jitterLightness(tone: Rgb, key: string, jitterL: number): Rgb {
  if (!(jitterL > 0)) return tone;
  const lab = rgbToLab(tone);
  const shift = (2 * mixedUnit(key, "wallL") - 1) * jitterL;
  return labToRgb({ ...lab, l: Math.min(100, Math.max(0, lab.l + shift)) });
}

/**
 * The mean CIE L* and the mean chroma of each tone list, once per list: a
 * scheme's lists never change after it is made.
 */
const listMeans = new WeakMap<
  readonly Rgb[],
  { readonly l: number; readonly c: number }
>();

function meansOf(list: readonly Rgb[]): {
  readonly l: number;
  readonly c: number;
} {
  let means = listMeans.get(list);
  if (means === undefined) {
    const labs = list.map(rgbToLab);
    const mean = (of: (lab: Lab) => number): number =>
      labs.reduce((sum, lab) => sum + of(lab), 0) / labs.length;
    means = {
      l: mean((lab) => lab.l),
      c: mean((lab) => Math.hypot(lab.a, lab.b)),
    };
    listMeans.set(list, means);
  }
  return means;
}

/**
 * A tagged colour pulled toward `list` by `strength`: its CIE L* moves that
 * share of the way to the list's mean L*, and a chroma above the list's mean
 * that share of the way down to it. The hue stays, and so does a chroma below
 * the mean: raising it would invent a hue for a grey. Strength 0 returns
 * `tone` itself, without the Lab round trip; 1 gives the list's lightness.
 */
export function softenTagged(
  tone: Rgb,
  list: readonly Rgb[],
  strength: number,
): Rgb {
  if (!(strength > 0)) return tone;
  const s = Math.min(1, strength);
  const lab = rgbToLab(tone);
  const means = meansOf(list);
  const chroma = Math.hypot(lab.a, lab.b);
  const scale =
    chroma > means.c ? (chroma + (means.c - chroma) * s) / chroma : 1;
  return labToRgb({
    l: lab.l + (means.l - lab.l) * s,
    a: lab.a * scale,
    b: lab.b * scale,
  });
}

/**
 * The wall of a building no colour tag paints: its material's tone when the
 * scheme reads materials and names it, else a pick from the tower list (at or
 * above `towerFromM`; a height that is absent or not finite is no tower) or
 * from the walls.
 */
function untaggedWall(
  tags: OsmTags,
  outline: OsmTags | undefined,
  seed: string,
  colours: PaletteColours,
  heightM: number | undefined,
  flatTown: boolean,
): Rgb {
  const material = colours.honourMaterialTags
    ? materialWall(tags, outline, colours)
    : undefined;
  return (
    material ??
    pick(wallList(tags, outline, colours, heightM, flatTown), seed, "wall")
  );
}

/** `building=*` values that are places of worship without an `amenity`. */
const WORSHIP = new Set([
  "basilica",
  "cathedral",
  "chapel",
  "church",
  "monastery",
  "mosque",
  "pagoda",
  "shrine",
  "synagogue",
  "temple",
]);

const isWorship = (tags: OsmTags | undefined): boolean =>
  tags?.["amenity"] === "place_of_worship" ||
  WORSHIP.has(tags?.["building"] ?? "");

/**
 * The wall list of a building this high. A scheme that asks what town it is
 * in (`flatTownRoofs`) knows towers only in a flat or tall one: what stands
 * that high among pitched roofs is a steeple or a palace. A place of worship
 * (the part's tags or its outline's) is no tower there either.
 */
function wallList(
  tags: OsmTags,
  outline: OsmTags | undefined,
  colours: PaletteColours,
  heightM: number | undefined,
  flatTown: boolean,
): readonly Rgb[] {
  const tower =
    (colours.flatTownRoofs.length === 0 ||
      (flatTown && !isWorship(tags) && !isWorship(outline))) &&
    heightM !== undefined &&
    Number.isFinite(heightM) &&
    heightM >= colours.towerFromM;
  return tower ? colours.towerWalls : colours.walls;
}

/** A colour tag as the scheme reads it, the part's before its outline's. */
function taggedColour(
  key: "building:colour" | "roof:colour",
  tags: OsmTags,
  outline: OsmTags | undefined,
  colours: PaletteColours,
): Rgb | undefined {
  if (!colours.honourColourTags) return undefined;
  const read = colours.houseColours ? houseColour : parseOsmColour;
  return read(tags[key]) ?? read(outline?.[key]);
}

/** The roof list: pitched, flat, or flat among flat roofs and towers. */
function roofList(
  colours: PaletteColours,
  pitched: boolean,
  flatTown: boolean,
): readonly Rgb[] {
  if (flatTown && colours.flatTownRoofs.length > 0)
    return colours.flatTownRoofs;
  return pitched ? colours.pitchedRoofs : colours.flatRoofs;
}

/**
 * The seeded colours of a building: `key` is the building's own key, or its
 * outline's for a part; `pitched` picks the clay and slate roofs over the flat
 * greys; `heightM` is the building's height for the tower rule (absent or not
 * finite: not a tower); `flatTown` says that the town reads as
 * flat-roofed or tall; `nearbyRoofs` replaces every roof list where the mapped
 * roofs around say what is usual (`roof-colours-nearby.ts`). Tags first, as above. Never throws: a non-string key
 * reads as "".
 */
export function seededBuildingColours(
  tags: OsmTags,
  outline: OsmTags | undefined,
  key: string,
  pitched: boolean,
  colours: PaletteColours = DEFAULT_PALETTE_COLOURS,
  heightM?: number,
  flatTown = false,
  nearbyRoofs?: readonly Rgb[],
): BuildingColours {
  const seed = typeof key === "string" ? key : "";
  const taggedWall = taggedColour("building:colour", tags, outline, colours);
  const soften = (tone: Rgb, list: readonly Rgb[]): Rgb =>
    softenTagged(tone, list, colours.tagSoftening);
  const picked =
    taggedWall === undefined
      ? untaggedWall(tags, outline, seed, colours, heightM, flatTown)
      : soften(taggedWall, wallList(tags, outline, colours, heightM, flatTown));
  const wall = jitterLightness(picked, seed, colours.wallJitterL);
  const roofs = nearbyRoofs ?? roofList(colours, pitched, flatTown);
  const mapped = (own: OsmTags | undefined): Rgb | undefined =>
    own === undefined ? undefined : mappedRoof(own, seed, wall, colours);
  const taggedRoof = mapped(tags) ?? mapped(outline);
  const roof =
    taggedRoof === undefined
      ? pick(roofs, seed, pitched ? "roof" : "lid")
      : soften(taggedRoof, roofs);
  return { wall, roof };
}

/** What `own` alone says about the roof: its colour, else its material's tone. */
function mappedRoof(
  own: OsmTags,
  seed: string,
  wall: Rgb,
  colours: PaletteColours,
): Rgb | undefined {
  const colour = taggedColour("roof:colour", own, undefined, colours);
  if (colour !== undefined || !colours.houseColours) return colour;
  const tones = roofMaterialTones(own["roof:material"], wall);
  return tones === undefined ? undefined : pick(tones, seed, "roof");
}

/**
 * Every tone the palette can pick, for the chroma check: walls, tower walls,
 * material walls and the three roof lists, before any lightness jitter.
 */
export function allPaletteColours(
  colours: PaletteColours = DEFAULT_PALETTE_COLOURS,
): Rgb[] {
  return [
    ...colours.walls,
    ...colours.towerWalls,
    ...colours.materialWalls.values(),
    ...colours.pitchedRoofs,
    ...colours.flatRoofs,
    ...colours.flatTownRoofs,
  ];
}
