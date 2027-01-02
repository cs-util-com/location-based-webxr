/**
 * Roads in the tones of what they are made of: dark asphalt, pale concrete,
 * warm setts, and streets that differ a little from one another.
 *
 * ONE TONE FOR A WHOLE STREET, by its name: the map cuts a street into many
 * pieces, and a step between two of them would be a seam nobody laid.
 *
 * @see road-tones.ts.md
 */

import type { OsmTags } from "../model/osm-feature.js";
import { labToRgb, rgbToLab } from "./cielab.js";
import type { Rgb } from "./feature-colours.js";
import { LANE_BLUE, LANE_GREEN, LANE_RED } from "./road-habits.js";
import { mixedUnit } from "./stable-jitter.js";

const ASPHALT: Rgb = 0x56575b;
const GRAVEL: Rgb = 0xa89a80;
const EARTH: Rgb = 0xa58b68;
const SETTS: Rgb = 0x67625b;

/**
 * Car roads by class, for asphalt and for roads whose surface is not mapped.
 * The busier a road, the darker: it is laid anew more often. CLOSE TOGETHER,
 * because the rounded end of a side street shows on the road it joins.
 */
const CLASS_TONES: Readonly<Record<string, Rgb>> = {
  motorway: 0x4f5054,
  motorway_link: 0x4f5054,
  trunk: 0x4f5054,
  trunk_link: 0x4f5054,
  primary: 0x505155,
  primary_link: 0x505155,
  secondary: 0x525357,
  secondary_link: 0x525357,
  tertiary: 0x535458,
  tertiary_link: 0x535458,
  unclassified: ASPHALT,
  residential: ASPHALT,
  living_street: ASPHALT,
  service: 0x5b5c60,
  busway: 0x525357,
  track: EARTH,
  bridleway: EARTH,
};

const SURFACE_TONES: Readonly<Record<string, Rgb>> = {
  asphalt: ASPHALT,
  concrete: 0x88867f,
  paving_stones: 0x867a6f,
  sett: SETTS,
  cobblestone: SETTS,
  paved: 0x5b5c60,
  gravel: GRAVEL,
  fine_gravel: GRAVEL,
  compacted: GRAVEL,
  dirt: EARTH,
  ground: EARTH,
  earth: EARTH,
  unpaved: EARTH,
  grass: 0x878868,
  sand: 0xbda87c,
  wood: 0x97795a,
  metal: 0x8b8f93,
};

const retoned = (
  map: ReadonlyMap<string, Rgb>,
  tones: Readonly<Record<string, Rgb>>,
): ReadonlyMap<string, Rgb> =>
  new Map([...map].map(([key, rgb]) => [key, tones[key] ?? rgb]));

/** The part of a colour scheme this look replaces. */
export interface RoadTonesBase {
  readonly roads: ReadonlyMap<string, Rgb>;
  readonly roadSurfaces: ReadonlyMap<string, Rgb>;
}

/** `base` with its car roads in real tones; its paths stay as they are. */
export const withRoadTones = ({ roads, roadSurfaces }: RoadTonesBase) =>
  ({
    roads: retoned(roads, CLASS_TONES),
    roadSurfaces: retoned(roadSurfaces, SURFACE_TONES),
    defaultRoad: ASPHALT,
    roadsBySurface: true,
    variedRoads: true,
  }) as const;

/**
 * How far two streets differ in lightness at most, either way (L*). SMALL: on
 * a slope two roads of one class lie through one another where they cross, and
 * with more than this the patches show.
 */
const STREET_L = 1.2;
/** What `smoothness` adds: fresh asphalt is dark, a worn one has gone pale. */
const WORN_L: ReadonlyMap<string, number> = new Map([
  ["excellent", -1.5],
  ["good", -0.5],
  ["bad", 2],
  ["very_bad", 3],
  ["horrible", 3],
  ["very_horrible", 3],
]);

/** The tone of one street: `tone` moved by its name and its wear. */
export function streetTone(tone: Rgb, tags: OsmTags): Rgb {
  const name = tags["name"] ?? tags["ref"];
  const own =
    name === undefined ? 0 : (2 * mixedUnit(name, "street") - 1) * STREET_L;
  const shift = own + (WORN_L.get(tags["smoothness"] ?? "") ?? 0);
  if (shift === 0) return tone;
  const lab = rgbToLab(tone);
  return labToRgb({ ...lab, l: lab.l + shift });
}

/** Coloured asphalt by the words mappers use, as it looks after some years. */
const MAPPED: readonly (readonly [RegExp, Rgb])[] = [
  [/red|brown|maroon|orange/, LANE_RED],
  [/green/, LANE_GREEN],
  [/blue/, LANE_BLUE],
];

/**
 * What a mapped `surface:colour` comes to: a colour of its own, `plain` for a
 * word that means none (grey, black, none), undefined where nothing is mapped.
 */
export function mappedSurfaceColour(
  raw: string | undefined,
): Rgb | "plain" | undefined {
  if (raw === undefined) return undefined;
  return MAPPED.find(([word]) => word.test(raw))?.[1] ?? "plain";
}
