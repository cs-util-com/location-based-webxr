/**
 * What colour a road is, and how a mapped colour value is read.
 *
 * THE AXIS. **Semantic class as the base, appearance tags as an override.**
 * `highway=*` is present by definition, so every road gets a colour everywhere
 * on earth; `surface` is what it looks like, sparse, and wins where a mapper
 * has said, but for the ways of people on foot. Colouring by AFFORDANCE was
 * rejected: the cells and areas own the heat ramp, and a second meaning
 * in the same hues would be two colour languages.
 *
 * THE PALETTE IS MUTED, and that is a constraint rather than taste: **the heat
 * ramp stays the loudest thing on screen.** These are desaturated material
 * tones, not category codes.
 *
 * ROADS KEEP THEIR MEASURED CONTRAST. The road material is `0x8b909c` because
 * measuring showed that a darker asphalt grey landed within a few levels of the
 * ground and moved 77 pixels out of 460 800. Every road colour here is checked
 * against the ground in `feature-colours.test.ts` rather than trusted.
 *
 * EVERY TABLE IN THIS FILE IS A MAP, not a plain object. Tag values are free
 * text, and on an object `constructor` or `toString` finds an inherited
 * function: `building:colour=constructor` drew a building in NaN. A map holds
 * only what is written here.
 *
 * @see feature-colours.ts.md
 */

import type { OsmTags } from "../model/osm-feature.js";
import { mappedSurfaceColour, streetTone } from "./road-tones.js";

/** Packed `0xrrggbb`. */
export type Rgb = number;

/**
 * The ground's rendered tone, as the demo draws it.
 *
 * Stated here so the road palette can be checked against it. It is a COPY of a
 * value the demo owns, which is exactly the duplication this project distrusts —
 * so the test asserts a relationship (contrast) rather than equality, and a
 * change to the demo's ground colour makes the test wrong rather than silently
 * stale.
 */
export const REFERENCE_GROUND_RGB: Rgb = 0x3a4356;

/** Fallback for a road class nothing recognises. */
export const DEFAULT_ROAD_RGB: Rgb = 0x8b909c;

/**
 * Colour by `highway=*`.
 *
 * A road class ladder rather than a rainbow: bigger roads are lighter and
 * warmer, paths and tracks browner, so the hierarchy reads without a legend.
 * Every one of these is contrast-checked against the ground.
 */
const ROAD_CLASS_RGB: ReadonlyMap<string, Rgb> = new Map(
  Object.entries({
    // CAR CLASSES ARE NEAR-ACHROMATIC. They used to be warm beiges, which put
    // them in the same hue family as the paths and left the two separated only by
    // ~2 levels of lightness. Grey has no hue to confuse, which is what makes the
    // asymmetry work: the paths carry all the colour.
    motorway: 0xc2c4c6,
    motorway_link: 0xc2c4c6,
    trunk: 0xbcbec1,
    trunk_link: 0xbcbec1,
    primary: 0xb6b8bc,
    primary_link: 0xb6b8bc,
    secondary: 0xaeb0b4,
    secondary_link: 0xaeb0b4,
    tertiary: 0xa8aaae,
    tertiary_link: 0xa8aaae,
    unclassified: 0xa4a6a8,
    residential: 0xa0a3a8,
    living_street: 0x9fa1a6,
    // Five hex digits here (0x969aa) parsed as a dark blue and the lightness
    // band caught it — a service road would have rendered near-black against the
    // ground, which is precisely the failure measured before.
    service: 0x9699a4,
    busway: 0x9aa4b0,

    // PEDESTRIAN CLASSES ARE WARM AND SATURATED. The heat ramp is Viridis —
    // purple through yellow, entirely cool — so a brown path cannot compete with
    // the loudest thing on screen, which is what the muted-palette rule protects.
    // Every one stays inside the 120–215 lightness band the buildings share; the
    // hue does the separating, so none of them has to go dark to be legible.
    pedestrian: 0xbfa079,
    footway: 0xb5926a,
    path: 0xa9855c,
    steps: 0xc09b6e,
    cycleway: 0xb08d5f,
    // A bus or tram platform mapped as a way: a paved pedestrian surface, so
    // the pedestrian zone's tone (it had no entry and fell to `surface`
    // first, then the car-road default).
    platform: 0xbfa079,

    // NOT pedestrian classes, and left alone. A track is an unpaved rural way and
    // a bridleway is for horses; both already sit in this brown and neither was
    // the problem, so folding them in would change them for no reason.
    track: 0x9d8f78,
    bridleway: 0x9d8f78,
  }),
);

/**
 * Colour by `surface`, when a mapper has said what the road is made of.
 *
 * OSM2World's `DefaultMaterials` is the reference for these: it colours by
 * surface rather than by class, and the values here are its palette moved into
 * this scene's lightness band.
 */
const SURFACE_RGB: ReadonlyMap<string, Rgb> = new Map(
  Object.entries({
    asphalt: 0x9a9ea4,
    concrete: 0xb0b0ac,
    paving_stones: 0xb4aea6,
    sett: 0xa8a29a,
    cobblestone: 0xa8a29a,
    paved: 0xa4a6aa,
    gravel: 0xa89e8c,
    fine_gravel: 0xb4ab99,
    compacted: 0xac9f88,
    dirt: 0x9c8262,
    ground: 0x9c8f76,
    earth: 0x9c8262,
    unpaved: 0xa2947c,
    grass: 0x8ba173,
    sand: 0xc4b48a,
    wood: 0xb08b5f,
    metal: 0xa9aeb4,
  }),
);

/**
 * The colour names mappers actually type, with their CSS values.
 *
 * WHY A SHORT TABLE AND NOT THE CSS LIST. The OSM wiki (Key:building:colour,
 * read 2026-11-07) prefers `#rrggbb` and allows "basic" names, and says
 * renderers interpret those differently. The corpus of 3 108 colour values on
 * building and roof tags has 2 597 in hex; every name it uses, from `grey`
 * (377 times) down to `blue` (twice), is here. A name outside the table still
 * falls through to the seeded palette: a wrong colour looks like a decision,
 * so only names that were seen in use are resolved. `darkbrown` and
 * `multiple` occur too and are not colours CSS defines, so they are not read.
 *
 * The values are the CSS ones, unmuted; `house-colours.ts` reads the words as
 * house tones for a scheme that asks for it.
 */
const NAMED_COLOUR_RGB: ReadonlyMap<string, Rgb> = new Map(
  Object.entries({
    grey: 0x808080,
    gray: 0x808080,
    white: 0xffffff,
    lightgrey: 0xd3d3d3,
    lightgray: 0xd3d3d3,
    darkgrey: 0xa9a9a9,
    darkgray: 0xa9a9a9,
    red: 0xff0000,
    gold: 0xffd700,
    lightgreen: 0x90ee90,
    black: 0x000000,
    green: 0x008000,
    burlywood: 0xdeb887,
    lightblue: 0xadd8e6,
    skyblue: 0x87ceeb,
    firebrick: 0xb22222,
    brown: 0xa52a2a,
    blue: 0x0000ff,
  }),
);

/**
 * Parses an OSM colour value (`building:colour`, `roof:colour`): `#rrggbb`,
 * `#rgb`, or one of the names in `NAMED_COLOUR_RGB`.
 *
 * Returns `undefined` for anything malformed rather than black: a building that
 * renders black reads as a rendering failure, and `#gggggg` is a real thing
 * people type.
 */
export function parseOsmColour(raw: string | undefined): Rgb | undefined {
  if (raw === undefined) return undefined;
  const text = raw.trim().toLowerCase();
  const long = /^#([0-9a-f]{6})$/.exec(text);
  if (long?.[1] !== undefined) return Number.parseInt(long[1], 16);
  const short = /^#([0-9a-f]{3})$/.exec(text);
  if (short?.[1] === undefined) return NAMED_COLOUR_RGB.get(text);
  // `#abc` is `#aabbcc`, not `#0a0b0c`.
  const [r, g, b] = [...short[1]] as [string, string, string];
  return Number.parseInt(`${r}${r}${g}${g}${b}${b}`, 16);
}

/**
 * The `highway` values that are for people on foot rather than in cars.
 *
 * `bridleway` is NOT here, deliberately. It is a horse way, the session that
 * asked for this was about pedestrians, and it already sits at the `track`
 * brown — well clear of the car greys. If it belongs anywhere it belongs with
 * `track` as a separate "unpaved rural" question, and folding it in silently
 * would answer that question without anyone asking it.
 */
export const PEDESTRIAN_CLASSES = [
  "footway",
  "path",
  "steps",
  "pedestrian",
  "cycleway",
  "platform",
] as const;

const PEDESTRIAN = new Set<string>(PEDESTRIAN_CLASSES);

/**
 * The colour of one road.
 *
 * Precedence: `surface`, then `highway=*`, then the default — EXCEPT for the
 * pedestrian classes, where the class wins.
 *
 * WHY THE EXCEPTION. A surface is what a road is made of and is the stronger
 * claim about its appearance; a class is what it is FOR. Those agree for car
 * roads and disagree for paths: `highway=footway, surface=asphalt` and
 * `highway=residential, surface=asphalt` rendered byte-identical, so in a
 * well-mapped city centre — where `surface` is tagged often — a footpath was
 * simply a narrow road.
 *
 * **The trade is explicit**: a gravel path and a paved path now look the same.
 * Being able to see which ways you can walk on was judged worth more than the
 * material of the ones you can.
 */
export function roadColour(
  tags: OsmTags,
  colours: RoadColours = DEFAULT_ROAD_COLOURS,
): Rgb {
  const highway = tags["highway"] ?? "";
  const painted = paintedColour(tags, colours);
  if (painted !== undefined) return painted;
  if (highway === "footway" && tags["footway"] === "sidewalk") {
    return colours.sidewalk;
  }
  const byClass = colours.roads.get(highway) ?? colours.defaultRoad;
  if (PEDESTRIAN.has(highway)) return byClass;
  const tone = surfaceColour(tags, colours) ?? byClass;
  return colours.variedRoads ? streetTone(tone, tags) : tone;
}

/** The colour the map names for a road's surface, where streets differ. */
function paintedColour(tags: OsmTags, colours: RoadColours): Rgb | undefined {
  if (!colours.variedRoads || tags["highway"] === "footway") return undefined;
  const mapped = mappedSurfaceColour(tags["surface:colour"]);
  return mapped === "plain" ? undefined : mapped;
}

/** A car road's surface colour, when the colours rank surface first. */
function surfaceColour(tags: OsmTags, colours: RoadColours): Rgb | undefined {
  const surface = tags["surface"] ?? "";
  if (!colours.roadsBySurface) return undefined;
  if (!colours.variedRoads) return colours.roadSurfaces.get(surface);
  if (surface === "asphalt") return undefined;
  // BY ITS KIND: `concrete:plates`, `unhewn_cobblestone`.
  return colours.roadSurfaces.get(surface.replace(/:.*|^unhewn_/, ""));
}

/**
 * The colours `roadColour` reads (a colour scheme's road part,
 * `colour-scheme.ts`). `roadsBySurface` false colours car roads by their
 * class alone; pedestrian classes take their class first either way.
 */
export interface RoadColours {
  readonly roadsBySurface: boolean;
  /**
   * Streets differ: by name, by `smoothness`, by a mapped `surface:colour`, and
   * asphalt has the tone of its class (`road-tones.ts`).
   */
  readonly variedRoads: boolean;
  readonly roads: ReadonlyMap<string, Rgb>;
  readonly roadSurfaces: ReadonlyMap<string, Rgb>;
  readonly sidewalk: Rgb;
  readonly defaultRoad: Rgb;
  /**
   * Paint on the road: zebra stripes (`road-markings.ts`). Required in every
   * scheme, because no one fixed white reads on every scheme's streets.
   */
  readonly markings: Rgb;
  /** A railway track's ballast, and the rails on it or in a street. */
  readonly trackBed: Rgb;
  readonly trackRail: Rgb;
}

/**
 * A separately mapped sidewalk (`highway=footway` + `footway=sidewalk`):
 * paved concrete, so lighter than the footway tan, still warm, inside the
 * pedestrian family (the class wins). O3's tone. Nothing is invented from
 * `sidewalk=*` on a carriageway.
 */
const SIDEWALK_RGB: Rgb = 0xc6b49c;

/**
 * Zebra paint: a worn off-white, not pure white, so it sits in the muted
 * city rather than glowing. Lighter than the O3 lab's 0xd6d3ca, which lay on
 * O3's dark asphalt: today's light motorway and trunk greys put that tone
 * 5.5 L* from the street, and OsmDemo's scheme test holds 15.
 */
const MARKINGS_RGB: Rgb = 0xf4f2ec;

/** Weathered ballast, and rails dark enough for it and for a grey street. */
const TRACK_BED_RGB: Rgb = 0x756b5f;
const TRACK_RAIL_RGB: Rgb = 0x2b2826;

/** Today's road colours, the default scheme's (built from the tables above). */
export const DEFAULT_ROAD_COLOURS: RoadColours = {
  roadsBySurface: true,
  variedRoads: false,
  roads: ROAD_CLASS_RGB,
  roadSurfaces: SURFACE_RGB,
  sidewalk: SIDEWALK_RGB,
  defaultRoad: DEFAULT_ROAD_RGB,
  markings: MARKINGS_RGB,
  trackBed: TRACK_BED_RGB,
  trackRail: TRACK_RAIL_RGB,
};

/** Every colour a road can take, for the contrast check. */
export function allRoadColours(): Rgb[] {
  return [
    SIDEWALK_RGB,
    ...ROAD_CLASS_RGB.values(),
    ...SURFACE_RGB.values(),
    DEFAULT_ROAD_RGB,
  ];
}

/** Perceived brightness of a packed colour, 0–255. */
export function luma(colour: Rgb): number {
  const r = (colour >> 16) & 0xff;
  const g = (colour >> 8) & 0xff;
  const b = colour & 0xff;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * How much colour a value has, 0 (grey) to 1 (fully saturated) — HSL's S.
 *
 * THE AXIS THE ROAD PALETTE SEPARATES ON. Lightness was already spent:
 * `allRoadColours` must stay inside a 120–215 band so nothing competes with the
 * buildings, and the car greys occupy most of it. Hue angle is meaningless on a
 * near-grey. What actually distinguishes a path from a lane is that one HAS
 * colour and the other does not, and that is this number.
 */
export function saturation(colour: Rgb): number {
  const r = ((colour >> 16) & 0xff) / 255;
  const g = ((colour >> 8) & 0xff) / 255;
  const b = (colour & 0xff) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta === 0) return 0;
  const lightness = (max + min) / 2;
  return delta / (1 - Math.abs(2 * lightness - 1));
}

/** Chebyshev distance between two colours, per channel. */
export function channelDistance(a: Rgb, b: Rgb): number {
  return Math.max(
    Math.abs(((a >> 16) & 0xff) - ((b >> 16) & 0xff)),
    Math.abs(((a >> 8) & 0xff) - ((b >> 8) & 0xff)),
    Math.abs((a & 0xff) - (b & 0xff)),
  );
}
