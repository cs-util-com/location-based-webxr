/**
 * The land-use ground tint: which mapped area paints which class into the
 * ground, in which muted colour, in which order, rasterised into a class
 * index over the build window (a port
 * of the O2 painted-ground prototype).
 *
 * A PURE RASTERISER, not `OffscreenCanvas`: it runs in both workers and in
 * node tests, and it is deterministic (the same features paint the same
 * texels on every device). Even-odd scanline fill per polygon, holes
 * included, sampled at texel centres.
 *
 * Renders nothing itself: `three/ground-tint.ts` turns the result into a
 * texture and patches a ground material with it.
 *
 * @see ground-tint.ts.md
 */

import { crossingX } from "../spatial/point-in-ring.js";
import type { Bbox } from "../spatial/clip.js";
import {
  featureKey,
  type OsmFeature,
  type OsmTags,
} from "../model/osm-feature.js";
import { isBelowSurface } from "../model/below-surface.js";
import { toGeometry } from "../model/osm-geometry.js";
import { isBuilding, isBuildingPart } from "./building-heights.js";
import { mappedWidthM } from "./mapped-width.js";
import {
  BUILT_UP_CELL_M,
  BUILT_UP_MIN_SHARE,
  builtShares,
  DENSE_TOWN_MIN_SHARE,
  paintBuiltGround,
  type BuiltShares,
} from "./built-up-ground.js";
import { enuFrameAt, ringToEnu, type EnuFrame, type EnuPoint } from "./enu.js";
import type { Rgb } from "./feature-colours.js";
import {
  deriveFieldBoundary,
  deriveFieldTones,
  deriveMeadowTones,
  FIELD_TONE_COUNT,
  longestEdgeIndex,
  MEADOW_TONE_COUNT,
  meadowTone,
  paintParcelSpan,
  parcelLayout,
} from "./field-parcels.js";
import { fillPolylineBand, type ByteRaster } from "./raster-band.js";
import { coastOf, seaMask, type CoastPiece } from "./sea.js";

/** The land-use classes the tint paints. */
export const GROUND_CLASS_NAMES = [
  "residential",
  "commercial",
  "industrial",
  "railway",
  "institutional",
  "construction",
  "farmyard",
  "farmland",
  "meadow",
  "grass",
  "park",
  "orchard",
  "allotments",
  "cemetery",
  "wood",
  "scrub",
  "wetland",
  "sand",
  "sport",
  "water",
  "pitch",
  "court",
  "playground",
  "parking",
  "square",
  "town",
  "clay",
] as const;

export type GroundClass = (typeof GROUND_CLASS_NAMES)[number];

/**
 * The neutral ground: OsmDemo's ground colour (`surface-colours.ts`
 * `GROUND_COLOUR`), the colour of every texel no class paints and the blend
 * target of every class. sRGB.
 */
export const DEFAULT_GROUND_RGB: Rgb = 0x6b7280;

/**
 * O2's muted class colours, sRGB. All sit near the neutral ground in
 * lightness with a chroma (max minus min channel) under 45, so the heat ramp
 * stays the loudest colour.
 */
export const DEFAULT_LAND_USE_RGB: ReadonlyMap<GroundClass, Rgb> = new Map<
  GroundClass,
  Rgb
>([
  ["residential", 0x74757a],
  ["commercial", 0x7c7579],
  ["industrial", 0x787570],
  ["railway", 0x6f6c6b],
  ["institutional", 0x77757f],
  ["construction", 0x7f786d],
  ["farmyard", 0x847c6d],
  ["farmland", 0x948e74],
  ["meadow", 0x878f70],
  ["grass", 0x7e8a6e],
  ["park", 0x7a866c],
  ["orchard", 0x858a69],
  ["allotments", 0x828867],
  ["cemetery", 0x737c6c],
  ["wood", 0x5f6e58],
  ["scrub", 0x6e765f],
  ["wetland", 0x6b7a72],
  ["sand", 0x9f9984],
  ["sport", 0x787e76],
  ["water", 0x6b8194],
  ["pitch", 0x7a8e74],
  ["court", 0x8b837e],
  ["playground", 0x928875],
  ["parking", 0x898b90],
  ["square", 0x8a8884],
  ["town", 0x7b7b7d],
  ["clay", 0x8d766c],
]);

/**
 * The default field tones: the default farmland colour, lightness varied
 * only, so every tone keeps the farmland's own chroma.
 */
export const DEFAULT_FIELD_TONES_RGB: readonly Rgb[] = Object.freeze(
  deriveFieldTones(DEFAULT_LAND_USE_RGB.get("farmland") as Rgb),
);

/** The default meadow tones, from the default meadow colour likewise. */
export const DEFAULT_MEADOW_TONES_RGB: readonly Rgb[] = Object.freeze(
  deriveMeadowTones(DEFAULT_LAND_USE_RGB.get("meadow") as Rgb),
);

/** The default field boundary: the default farmland, darker. */
export const DEFAULT_FIELD_BOUNDARY_RGB: Rgb = deriveFieldBoundary(
  DEFAULT_LAND_USE_RGB.get("farmland") as Rgb,
);

/**
 * THE PALETTE'S LAYOUT, one byte per texel: 0 the neutral ground, `i + 1`
 * class i, then the field tones, the meadow tones, and two boundary entries
 * (one drawn by farmland, one by meadows, both in `fieldBoundary`) so that
 * every byte belongs to exactly one class when the shares are counted.
 */
const FIELD_TONE_BASE = GROUND_CLASS_NAMES.length + 1;
const MEADOW_TONE_BASE = FIELD_TONE_BASE + FIELD_TONE_COUNT;
const FIELD_BOUNDARY_VALUE = MEADOW_TONE_BASE + MEADOW_TONE_COUNT;
const MEADOW_BOUNDARY_VALUE = FIELD_BOUNDARY_VALUE + 1;

/** The palette length of every tint (44: well under a byte's 256). */
export const GROUND_TINT_PALETTE_LENGTH = MEADOW_BOUNDARY_VALUE + 1;

/**
 * With `shore`, a water texel that touches land holds this plus the land's
 * value: water and the land beside it in one byte. Over every palette entry.
 */
export const GROUND_SHORE_BASE = 128;

/**
 * The width of a field boundary, in texels of the raster (a band narrower
 * than a texel would miss texel centres and break into dashes).
 */
const FIELD_BOUNDARY_TEXELS = 1;

/** The class each palette entry belongs to (none for the neutral 0). */
const CLASS_OF_VALUE: readonly (GroundClass | undefined)[] = [
  undefined,
  ...GROUND_CLASS_NAMES,
  ...new Array<GroundClass>(FIELD_TONE_COUNT).fill("farmland"),
  ...new Array<GroundClass>(MEADOW_TONE_COUNT).fill("meadow"),
  "farmland",
  "meadow",
];

/**
 * The tier of each class. A higher tier paints later and wins where uses
 * overlap: 0 zoning (the broad use of a district), 1 open land, 2 water
 * (above the land it lies in), 3 surfaces (a pitch, a car park, a square, a
 * pier: laid over the others).
 */
export const GROUND_CLASS_TIERS: ReadonlyMap<GroundClass, 0 | 1 | 2 | 3> =
  new Map<GroundClass, 0 | 1 | 2 | 3>([
    ["residential", 0],
    ["commercial", 0],
    ["industrial", 0],
    ["railway", 0],
    ["institutional", 0],
    ["construction", 0],
    ["farmyard", 0],
    ["farmland", 1],
    ["meadow", 1],
    ["grass", 1],
    ["park", 1],
    ["orchard", 1],
    ["allotments", 1],
    ["cemetery", 1],
    ["wood", 1],
    ["scrub", 1],
    ["wetland", 1],
    ["sand", 1],
    ["sport", 1],
    ["water", 2],
    ["pitch", 3],
    ["court", 3],
    ["playground", 3],
    ["parking", 3],
    ["square", 3],
    ["town", 0],
    ["clay", 3],
  ]);

/**
 * Value tables per key; the first key of `KEY_ORDER` a feature carries with
 * a known value decides. Maps, not objects: tag values are free text, and on
 * an object `landuse=constructor` finds an inherited function.
 */
const BY_KEY: ReadonlyMap<string, ReadonlyMap<string, GroundClass>> = new Map(
  Object.entries({
    waterway: { riverbank: "water", dock: "water" },
    leisure: {
      swimming_pool: "water",
      park: "park",
      garden: "park",
      common: "grass",
      golf_course: "grass",
      dog_park: "grass",
      pitch: "pitch",
      track: "court",
      playground: "playground",
      sports_centre: "sport",
      stadium: "sport",
    },
    amenity: {
      parking: "parking",
      grave_yard: "cemetery",
      school: "institutional",
      college: "institutional",
      university: "institutional",
      kindergarten: "institutional",
      hospital: "institutional",
    },
    natural: {
      water: "water",
      wood: "wood",
      grassland: "meadow",
      scrub: "scrub",
      heath: "scrub",
      wetland: "wetland",
      sand: "sand",
      beach: "sand",
    },
    landuse: {
      basin: "water",
      reservoir: "water",
      residential: "residential",
      commercial: "commercial",
      retail: "commercial",
      industrial: "industrial",
      railway: "railway",
      education: "institutional",
      institutional: "institutional",
      religious: "institutional",
      construction: "construction",
      brownfield: "construction",
      farmyard: "farmyard",
      farmland: "farmland",
      meadow: "meadow",
      grass: "grass",
      village_green: "grass",
      recreation_ground: "grass",
      orchard: "orchard",
      vineyard: "orchard",
      allotments: "allotments",
      cemetery: "cemetery",
      forest: "wood",
    },
    man_made: { pier: "square" },
    place: { square: "square" },
  }).map(([key, table]) => [
    key,
    new Map(Object.entries(table)) as ReadonlyMap<string, GroundClass>,
  ]),
);

/** Water first, so a reservoir tagged both ways reads as water. */
const KEY_ORDER = [
  "water",
  "waterway",
  "natural",
  "leisure",
  "amenity",
  "landuse",
  "man_made",
  "place",
] as const;

/** What a sports ground's `surface` looks like; any other one says nothing. */
const SPORT_SURFACES: ReadonlyMap<string, GroundClass> = new Map([
  ...["grass", "artificial_turf"].map((v) => [v, "pitch"] as const),
  ...["tartan", "clay", "rubber"].map((v) => [v, "clay"] as const),
  ...[
    "asphalt",
    "concrete",
    "paved",
    "paving_stones",
    "acrylic",
    "hard",
    "metal",
    "wood",
  ].map((v) => [v, "court"] as const),
  ...[
    "sand",
    "compacted",
    "fine_gravel",
    "gravel",
    "dirt",
    "earth",
    "ground",
  ].map((v) => [v, "sand"] as const),
]);

/** Sports played on a hard court nearly everywhere, where no surface is named. */
const COURT_SPORTS: ReadonlySet<string> = new Set([
  "basketball",
  "tennis",
  "badminton",
  "netball",
  "handball",
  "futsal",
  "padel",
  "volleyball",
  "four_square",
  "table_tennis",
  "skateboard",
]);

/** Sports whose track is red all over the world, where no surface is named. */
const RUNNING: ReadonlySet<string> = new Set(["running", "athletics"]);

/** The values of `sport`, which can be a list. */
export const sportsOf = (tags: OsmTags): string[] =>
  (tags["sport"] ?? "").split(";").map((sport) => sport.trim());

/** What a mapped pitch or track is covered with: its surface, else its sport. */
function sportsGroundClass(tags: OsmTags): GroundClass {
  const surface = SPORT_SURFACES.get(tags["surface"] ?? "");
  const sports = sportsOf(tags);
  if (tags["leisure"] === "track") {
    // A RUNNING TRACK AND NOT ITS LAWN: "grass" there is a grass track.
    if (surface !== undefined) return surface;
    return sports.some((sport) => RUNNING.has(sport)) ? "clay" : "court";
  }
  if (surface !== undefined) return surface;
  // THE FIRST OF A LIST is what the ground was built for.
  return COURT_SPORTS.has(sports[0] ?? "") ? "court" : "pitch";
}

/**
 * A pedestrian area, any `highway=*` with `area=yes` (a square, a paved
 * plaza mapped as a footway area): a surface, never a street (`roads.ts`
 * `isRoad` leaves exactly these to the area builders). ONE predicate for the
 * tint and the area mesh (`pedestrian-areas.ts`), so a square is never
 * classified two ways. The set the chosen O3 prototype drew; it was
 * `highway=pedestrian` alone before the area mesh.
 */
export function isPedestrianArea(tags: OsmTags): boolean {
  return tags["highway"] !== undefined && tags["area"] === "yes";
}

/**
 * The class a feature's tags paint, or undefined for none. A building never
 * paints (its footprint is covered); any `water=*` value on a non-building
 * is water; a pitch or track is what covers it (`sportsGroundClass`); a
 * pedestrian area is a square. Never throws: anything that is not a tag object paints nothing.
 */
export function groundClassOf(tags: unknown): GroundClass | undefined {
  if (typeof tags !== "object" || tags === null) return undefined;
  const t = tags as OsmTags;
  const building = t["building"];
  if (building !== undefined && building !== "no") return undefined;
  const cls = classByKeys(t);
  if (cls === "pitch" || (cls === "court" && t["leisure"] === "track")) {
    return sportsGroundClass(t);
  }
  return cls ?? (isPedestrianArea(t) ? "square" : undefined);
}

/** The first key of `KEY_ORDER` the tags carry with a known value. */
function classByKeys(t: OsmTags): GroundClass | undefined {
  for (const key of KEY_ORDER) {
    const value = t[key];
    if (typeof value !== "string") continue;
    const cls = key === "water" ? "water" : BY_KEY.get(key)?.get(value);
    if (cls !== undefined) return cls;
  }
  return undefined;
}

/** One area to paint: its class, key, area and polygons in ENU metres. */
export interface GroundTintEntry {
  readonly key: string;
  readonly cls: GroundClass;
  readonly areaM2: number;
  /** Polygons, each a ring list: the outer ring first, then its holes. */
  readonly polygons: readonly (readonly (readonly EnuPoint[])[])[];
  /** A thing mapped as its centre line, painted as a band this wide. */
  readonly band?: {
    readonly line: readonly EnuPoint[];
    readonly widthM: number;
  };
}

/** A running track mapped as a line, without a width or lanes, metres. */
const TRACK_WIDTH_M = 6;
/** The width of one running lane, metres. */
const RUNNING_LANE_M = 1.22;

/** How wide a track mapped as its line is: as mapped, by its lanes, or usual. */
function trackWidthM(tags: OsmFeature["tags"]): number {
  const mappedM = mappedWidthM(tags, "running-track");
  if (mappedM !== undefined) return mappedM;
  const lanes = Number(tags["lanes"]);
  return lanes >= 1 && lanes <= 12 ? lanes * RUNNING_LANE_M : TRACK_WIDTH_M;
}

/**
 * The band of a track mapped as its line. ALSO WHERE IT CLOSES: only
 * `area=yes` says that a ring is an outline, and filling the loop would put
 * the lawn inside it under the track.
 */
function trackBand(
  feature: OsmFeature,
  frame: EnuFrame,
): GroundTintEntry["band"] | undefined {
  const { tags } = feature;
  if (feature.type !== "way" || tags["leisure"] !== "track") return undefined;
  if (tags["area"] === "yes") return undefined;
  const line = feature.geometry.map((p) => frame.toEnu(p));
  if (line.length < 2) return undefined;
  return { line, widthM: trackWidthM(tags) };
}

/** How far a piece of a band goes on past its ends, in half widths. */
const BAND_OVERLAP = 0.4;

/**
 * The ground a feature takes up as the paint draws it, as polygons: its areas, or
 * for a running track the band along its line, one piece per segment. WHOEVER
 * ASKS WHAT LIES SOMEWHERE asks this: read as a filled area, a track took the
 * pond, the streets and the trees inside its loop with it.
 */
export function paintedPolygons(
  feature: OsmFeature,
  frame: EnuFrame,
): readonly (readonly (readonly EnuPoint[])[])[] {
  const band = trackBand(feature, frame);
  if (band === undefined) return enuPolygons(feature, frame);
  const half = band.widthM / 2;
  return band.line.slice(1).flatMap((b, i) => {
    const a = band.line[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(length > 0)) return [];
    // PAST BOTH ENDS, so that no wedge stays open where the line turns.
    const [dx, dy] = [
      ((b.x - a.x) / length) * half,
      ((b.y - a.y) / length) * half,
    ];
    const [ex, ey] = [dx * BAND_OVERLAP, dy * BAND_OVERLAP];
    return [
      [
        [
          { x: a.x - ex + dy, y: a.y - ey - dx },
          { x: b.x + ex + dy, y: b.y + ey - dx },
          { x: b.x + ex - dy, y: b.y + ey + dx },
          { x: a.x - ex - dy, y: a.y - ey + dx },
        ],
      ],
    ];
  });
}

/** The length of a line, metres. */
const lineLengthM = (line: readonly EnuPoint[]): number =>
  line
    .slice(1)
    .reduce(
      (sum, p, i) => sum + Math.hypot(p.x - line[i]!.x, p.y - line[i]!.y),
      0,
    );

/**
 * The order to paint in, last on top: tier ascending, then area descending
 * (a smaller use nested in a larger one of its tier wins), then the key, so
 * the result never depends on the data's order.
 */
export function paintOrder(
  entries: readonly GroundTintEntry[],
): GroundTintEntry[] {
  const tier = (cls: GroundClass): number => GROUND_CLASS_TIERS.get(cls) ?? 0;
  return [...entries].sort((a, b) => {
    const byTier = tier(a.cls) - tier(b.cls);
    if (byTier !== 0) return byTier;
    if (a.areaM2 !== b.areaM2) return b.areaM2 - a.areaM2;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}

function ringAreaM2(ring: readonly EnuPoint[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i] as EnuPoint;
    const q = ring[(i + 1) % ring.length] as EnuPoint;
    sum += p.x * q.y - q.x * p.y;
  }
  return Math.abs(sum) / 2;
}

/** Shoelace area of a polygon in m2: the outer ring minus its holes. */
export function polygonAreaM2(rings: readonly (readonly EnuPoint[])[]): number {
  const [outer, ...holes] = rings;
  if (outer === undefined) return 0;
  return holes.reduce(
    (area, hole) => area - ringAreaM2(hole),
    ringAreaM2(outer),
  );
}

/** The largest texture side asked for (WebGL2 phones take 4096). */
export const MAX_GROUND_TINT_SIDE = 2048;

/** The default texel, metres; it grows when the window would exceed the cap. */
export const DEFAULT_GROUND_TINT_TEXEL_M = 2;

/** A local box in ENU metres. */
export interface EnuBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** The raster over a box: size, texel, and RGBA8 bytes without mipmaps. */
export interface GroundTintPlan {
  readonly width: number;
  readonly height: number;
  readonly texelM: number;
}

/**
 * The raster over `box` at `texelM` metres a texel, capped at
 * `MAX_GROUND_TINT_SIDE` a side (the texel grows then). RangeError for a
 * texel that is not a positive number or an empty or non-finite box.
 */
export function groundTintPlan(box: EnuBox, texelM: number): GroundTintPlan {
  if (!(texelM > 0) || !Number.isFinite(texelM)) {
    throw new RangeError(`texelM must be a positive number, got ${texelM}`);
  }
  const sizeX = box.maxX - box.minX;
  const sizeY = box.maxY - box.minY;
  if (!(sizeX > 0) || !(sizeY > 0) || !Number.isFinite(sizeX + sizeY)) {
    throw new RangeError("the ground tint needs a non-empty finite window");
  }
  const texel = Math.max(texelM, Math.max(sizeX, sizeY) / MAX_GROUND_TINT_SIDE);
  const width = Math.min(
    MAX_GROUND_TINT_SIDE,
    Math.max(1, Math.ceil(sizeX / texel - 1e-9)),
  );
  const height = Math.min(
    MAX_GROUND_TINT_SIDE,
    Math.max(1, Math.ceil(sizeY / texel - 1e-9)),
  );
  return { width, height, texelM: texel };
}

/**
 * Fills `polygon` (outer ring plus holes, even-odd) into `classes` with
 * `value`, at texel centres. Row 0 is the SOUTH edge of the box. Crossings
 * are bucketed per row, so a ring of many thousand points costs its edges
 * plus its crossings, not edges times rows.
 */
export function fillPolygon(
  classes: Uint8Array,
  plan: GroundTintPlan,
  box: EnuBox,
  polygon: readonly (readonly EnuPoint[])[],
  paint: SpanPainter,
): void {
  const { width, texelM } = plan;
  const rows: number[][] = [];
  for (const ring of polygon) {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      addCrossings(
        rows,
        plan,
        box,
        ring[i] as EnuPoint,
        ring[(i + 1) % n] as EnuPoint,
      );
    }
  }
  // ONLY THE ROWS WITH A CROSSING (the keys of an array come in order): walking
  // up to a garden at the raster's north end is thousands of empty ones.
  for (const key of Object.keys(rows)) {
    const r = Number(key);
    const xs = rows[r] as number[];
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      // Columns whose centre x = minX + (c + 0.5) * texel lies in [x0, x1).
      const x0 = xs[k] as number;
      const x1 = xs[k + 1] as number;
      const c0 = Math.max(0, Math.ceil((x0 - box.minX) / texelM - 0.5));
      const c1 = Math.min(
        width - 1,
        Math.ceil((x1 - box.minX) / texelM - 0.5) - 1,
      );
      if (c1 >= c0) paint(classes, r, c0, c1);
    }
  }
}

/** Paints columns c0..c1 (inclusive, c0 <= c1) of row r. */
type SpanPainter = (
  classes: Uint8Array,
  r: number,
  c0: number,
  c1: number,
) => void;

/**
 * Adds where edge a-b crosses each row's centre line to `rows`. Half-open
 * in y ([lo, hi)), so a vertex shared by two edges counts once.
 */
function addCrossings(
  rows: number[][],
  plan: GroundTintPlan,
  box: EnuBox,
  a: EnuPoint,
  b: EnuPoint,
): void {
  if (a.y === b.y) return;
  const { height, texelM } = plan;
  const lo = Math.min(a.y, b.y);
  const hi = Math.max(a.y, b.y);
  // Rows whose centre y = minY + (r + 0.5) * texel lies in [lo, hi).
  const r0 = Math.max(0, Math.ceil((lo - box.minY) / texelM - 0.5));
  const r1 = Math.min(
    height - 1,
    Math.ceil((hi - box.minY) / texelM - 0.5) - 1,
  );
  for (let r = r0; r <= r1; r++) {
    const yc = box.minY + (r + 0.5) * texelM;
    if (!(yc >= lo && yc < hi)) continue;
    (rows[r] ??= []).push(crossingX(a, b, yc));
  }
}

/** Options of `buildGroundTint`: the window and look 0's colours. */
export interface BuildGroundTintOptions extends GroundTintLook {
  readonly frame: EnuFrame;
  /** The build window (lat/lng): the raster covers it and nothing else. */
  readonly window: Bbox;
  /** Metres a texel; default `DEFAULT_GROUND_TINT_TEXEL_M`. */
  readonly texelM?: number;
  /**
   * Cut farmland into toned parcels, tone each meadow, and draw field
   * boundaries; default true. False paints the class raster without them,
   * byte for byte the raster from before parcels existed.
   */
  readonly parcels?: boolean;
  /**
   * Paint the ground no land use covers as `residential` where buildings
   * stand close (`built-up-ground.ts`); default false. For a look whose
   * neutral is open country, in which an unmapped city block would read as a
   * lawn. Unmapped ground away from buildings stays neutral.
   */
  readonly builtUpGround?: boolean;
  /**
   * Paint the ground between the closed blocks of a city as `town`
   * (`DENSE_TOWN_MIN_SHARE`), also where a residential or commercial district
   * is mapped: those name a use, not what lies on the ground. Default false.
   */
  readonly denseTown?: boolean;
  /**
   * Mark the water's outermost texels with the land beside them
   * (`GROUND_SHORE_BASE`), for a page that draws the exact water over the
   * paint near the camera; default false.
   */
  readonly shore?: boolean;
  /**
   * Reads, or paints, what lies beside the classes before the shore is marked,
   * and gives one byte a texel for `GroundTint.detail` (`ground-detail.ts`,
   * which a natural ground is drawn from). Absent: no detail.
   */
  readonly detail?: (input: GroundDetailInput) => Uint8Array;
  /**
   * The colours per look (`GroundTint.lookPalettes`); the caller passes
   * the options' own colours as entry 0. Absent: no look palettes. The
   * raster does not depend on the colours, so it is painted once whatever
   * the count.
   */
  readonly looks?: readonly GroundTintLook[];
}

/** What `BuildGroundTintOptions.detail` is given. */
export interface GroundDetailInput {
  readonly features: readonly OsmFeature[];
  readonly frame: EnuFrame;
  readonly plan: GroundTintPlan;
  readonly box: EnuBox;
  /** The painted classes, without a shore mark; the detail may add to them. */
  readonly classes: Uint8Array;
  /** The painted areas in paint order. */
  readonly areas: readonly GroundTintEntry[];
}

/** The colours of one look of the tint. */
export interface GroundTintLook {
  /** The neutral ground (palette index 0). */
  readonly ground: Rgb;
  /** The class colours. */
  readonly landUse: ReadonlyMap<GroundClass, Rgb>;
  /** The parcel tones, exactly `FIELD_TONE_COUNT`. */
  readonly fieldTones: readonly Rgb[];
  /** The meadow tones, exactly `MEADOW_TONE_COUNT`. */
  readonly meadowTones: readonly Rgb[];
  /** Parcel edges and farmland and meadow outlines. */
  readonly fieldBoundary: Rgb;
}

/**
 * The painted ground over the build window, as a class index per texel and
 * the palette it indexes. Bytes cross the worker boundary as `classes`
 * (one byte a texel); the renderer expands it.
 */
export interface GroundTint {
  readonly width: number;
  readonly height: number;
  readonly texelM: number;
  /** ENU metres of the window's south-west corner (texel 0's corner). */
  readonly originX: number;
  readonly originY: number;
  /**
   * Row-major, row 0 the SOUTH edge: 0 for unpainted ground, `i + 1` for
   * `GROUND_CLASS_NAMES[i]`, then (with parcels) 28..37 a field tone,
   * 38..41 a meadow tone, 42 a farmland boundary and 43 a meadow boundary.
   * With `hasShore`, from `GROUND_SHORE_BASE` on: water that touches land,
   * which is the value above the base.
   */
  readonly classes: Uint8Array;
  /** One byte a texel beside `classes` (`BuildGroundTintOptions.detail`). */
  readonly detail?: Uint8Array;
  /** Present and true when `classes` holds shore marks. */
  readonly hasShore?: true;
  /**
   * sRGB, `GROUND_TINT_PALETTE_LENGTH` entries in the layout of `classes`:
   * the neutral ground, the classes, the field and meadow tones, and the
   * boundary colour twice.
   */
  readonly palette: readonly Rgb[];
  /**
   * One palette per look, laid out as `palette` (entry 0 is `palette`'s
   * colours), present only when built with `looks`: `classes` indexed
   * through `lookPalettes[k]` is the tint a fixed build of look k paints.
   */
  readonly lookPalettes?: readonly (readonly Rgb[])[];
  /**
   * Share of the window painted by each present class, 0..1; a parcel, a
   * meadow tone and a boundary count to the class that painted them.
   */
  readonly shares: Readonly<Partial<Record<GroundClass, number>>>;
  /** Areas with a class whose geometry gave no polygon (unclosed lines...). */
  readonly skipped: number;
}

/** A window as a box in the frame, as the raster covers it. */
export function groundTintBox(window: Bbox, frame: EnuFrame): EnuBox {
  const sw = frame.toEnu({ lat: window.south, lng: window.west });
  const ne = frame.toEnu({ lat: window.north, lng: window.east });
  return { minX: sw.x, minY: sw.y, maxX: ne.x, maxY: ne.y };
}

/** A feature's polygons in `frame`, ring lists; none for a line or a node. */
export function enuPolygons(
  feature: OsmFeature,
  frame: EnuFrame,
): EnuPoint[][][] {
  const result = toGeometry(feature);
  const raw = !result.ok
    ? undefined
    : result.geometry.kind === "polygon"
      ? [result.geometry.rings]
      : result.geometry.kind === "multipolygon"
        ? result.geometry.polygons
        : undefined;
  return (raw ?? [])
    .map((rings) =>
      rings.map((ring) => ringToEnu(ring, frame)).filter((r) => r.length >= 3),
    )
    .filter((rings) => rings.length > 0);
}

/** How much of the ground around each place the footprints cover. */
export function footprintShares(
  box: EnuBox,
  features: Iterable<OsmFeature>,
  frame: EnuFrame,
): BuiltShares {
  const cells = groundTintPlan(box, BUILT_UP_CELL_M);
  const covered = new Uint8Array(cells.width * cells.height);
  for (const feature of features) {
    // The footprints the building mesh reads. An outline it hides under its
    // parts counts too: they fill 90 % of it, so the share barely moves.
    if (feature.type === "node" || isBelowSurface(feature)) continue;
    if (!isBuilding(feature) && !isBuildingPart(feature)) continue;
    for (const polygon of enuPolygons(feature, frame)) {
      fillPolygon(covered, cells, box, polygon, (data, r, c0, c1) => {
        data.fill(1, r * cells.width + c0, r * cells.width + c1 + 1);
      });
    }
  }
  return builtShares(covered, cells);
}

/** The classes that say only "houses" or "shops", never what the ground is. */
const DENSE_TOWN_OVER: readonly GroundClass[] = ["residential", "commercial"];

/** 1 for each byte of `classes` in the list; 0 is the unpainted ground. */
function bytesOf(classes: readonly GroundClass[], neutral: boolean) {
  const bytes = new Uint8Array(256);
  for (const cls of classes) bytes[classValue(cls)] = 1;
  if (neutral) bytes[0] = 1;
  return bytes;
}

/**
 * Paints the ground between buildings by how close they stand: dense town
 * first, also over mapped districts, then what is left unpainted as homes.
 */
function paintTowns(
  classes: Uint8Array,
  plan: GroundTintPlan,
  shares: BuiltShares,
  options: BuildGroundTintOptions,
): void {
  if (options.denseTown === true) {
    paintBuiltGround(classes, plan, shares, {
      value: classValue("town"),
      minShare: DENSE_TOWN_MIN_SHARE,
      over: bytesOf(DENSE_TOWN_OVER, true),
    });
  }
  if (options.builtUpGround === true) {
    paintBuiltGround(classes, plan, shares, {
      value: classValue("residential"),
      minShare: BUILT_UP_MIN_SHARE,
      over: bytesOf([], true),
    });
  }
}

/** Paints the open sea, which no area maps (`sea.ts`). */
function paintSea(
  classes: Uint8Array,
  { width, height, texelM }: GroundTintPlan,
  { minX, minY }: EnuBox,
  coast: readonly CoastPiece[],
): void {
  const centres = (from: number, length: number) =>
    Float64Array.from({ length }, (_, i) => from + (i + 0.5) * texelM);
  const water = classValue("water");
  const sea = seaMask(coast, centres(minX, width), centres(minY, height));
  if (sea === undefined) return;
  for (let i = 0; i < sea.length; i += 1) {
    if (sea[i] === 1) classes[i] = water;
  }
}

/** `parking` values under the open sky: a lot, and bays along a street. */
const OPEN_PARKING = new Set(["surface", "street_side", "lane"]);

/**
 * Marks each water texel beside land with that land. ALL EIGHT NEIGHBOURS: a
 * filtered sample past the water's edge reads the texel across a corner too.
 */
function markShore(
  classes: Uint8Array,
  { width, height }: GroundTintPlan,
): void {
  const water = classValue("water");
  // Straight neighbours first: they are the nearer land.
  const steps = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const;
  const landBeside = (row: number, col: number): number | undefined => {
    for (const [north, east] of steps) {
      const [r, c] = [row + north, col + east];
      if (r < 0 || c < 0 || r >= height || c >= width) continue;
      const value = classes[r * width + c]!;
      // A marked texel is water too.
      if (value !== water && value < GROUND_SHORE_BASE) return value;
    }
    return undefined;
  };
  for (let i = classes.indexOf(water); i >= 0;) {
    const land = landBeside(Math.floor(i / width), i % width);
    if (land !== undefined) classes[i] = GROUND_SHORE_BASE + land;
    i = classes.indexOf(water, i + 1);
  }
}

/**
 * Whether an area lies under the ground that is painted. ITS `layer` DOES NOT
 * SAY SO: that is a drawing order, and an open square or lawn carries `-1` only
 * because a bridge crosses it. But a car park with one is a garage, unless it
 * is mapped as an open one.
 */
export function isUnderPaint(feature: OsmFeature, cls: GroundClass): boolean {
  const { layer: _drawingOrder, ...tags } = feature.tags;
  const { parking } = tags;
  if (cls === "parking") {
    if (parking === "underground") return true;
    if (!OPEN_PARKING.has(parking ?? "")) return isBelowSurface(feature);
  }
  return isBelowSurface({ ...feature, tags });
}

/** Every land-use area of `features` with its class and polygons. */
function groundTintEntries(
  features: Iterable<OsmFeature>,
  frame: EnuFrame,
): { entries: GroundTintEntry[]; skipped: number } {
  const entries: GroundTintEntry[] = [];
  let skipped = 0;
  for (const feature of features) {
    if (feature.type === "node") continue;
    const cls = groundClassOf(feature.tags);
    if (cls === undefined || isUnderPaint(feature, cls)) continue;
    const band = trackBand(feature, frame);
    if (band !== undefined) {
      const areaM2 = lineLengthM(band.line) * band.widthM;
      const key = featureKey(feature);
      entries.push({ key, cls, areaM2, polygons: [], band });
      continue;
    }
    const polygons = enuPolygons(feature, frame);
    if (polygons.length === 0) {
      skipped++;
      continue;
    }
    const areaM2 = polygons.reduce((sum, p) => sum + polygonAreaM2(p), 0);
    entries.push({ key: featureKey(feature), cls, areaM2, polygons });
  }
  return { entries, skipped };
}

/**
 * Paints the land use of `features` over `options.window`. RangeError for a
 * bad texel, an empty window, or a colour map missing a class.
 */
export function buildGroundTint(
  input: Iterable<OsmFeature>,
  options: BuildGroundTintOptions,
): GroundTint {
  // Read more than once: for the areas, the coast and the towns.
  const features = [...input];
  const box = groundTintBox(options.window, options.frame);
  const plan = groundTintPlan(
    box,
    options.texelM ?? DEFAULT_GROUND_TINT_TEXEL_M,
  );
  const palette = groundTintPalette(options);
  const lookPalettes =
    options.looks === undefined
      ? {}
      : { lookPalettes: options.looks.map(groundTintPalette) };
  const { entries, skipped } = groundTintEntries(features, options.frame);
  const classes = new Uint8Array(plan.width * plan.height);
  const parcelFrame = options.parcels === false ? undefined : options.frame;
  const raster: ByteRaster = {
    data: classes,
    width: plan.width,
    height: plan.height,
    texelM: plan.texelM,
    originX: box.minX,
    originY: box.minY,
  };
  const paint = (entry: GroundTintEntry): void => {
    if (entry.band !== undefined) {
      const { line, widthM } = entry.band;
      const halfM = Math.max(widthM, plan.texelM) / 2;
      fillPolylineBand(raster, line, false, halfM, classValue(entry.cls));
    }
    entry.polygons.forEach((polygon, index) => {
      paintPolygon(classes, plan, box, entry, polygon, index, parcelFrame);
    });
  };
  const ordered = paintOrder(entries);
  const isDistrict = ({ cls }: GroundTintEntry): boolean =>
    GROUND_CLASS_TIERS.get(cls) === 0;
  ordered.filter(isDistrict).forEach(paint);
  // THE SEA OVER THE DISTRICTS, which often run out into the harbour, and
  // under all else: a beach and a pier are mapped where they are.
  paintSea(classes, plan, box, coastOf(features, options.frame));
  ordered.filter((entry) => !isDistrict(entry)).forEach(paint);
  if (options.builtUpGround === true || options.denseTown === true) {
    const shares = footprintShares(box, features, options.frame);
    paintTowns(classes, plan, shares, options);
  }
  const counts = new Array<number>(GROUND_TINT_PALETTE_LENGTH).fill(0);
  for (const v of classes) counts[v] = (counts[v] ?? 0) + 1;
  const shares: Partial<Record<GroundClass, number>> = {};
  counts.forEach((n, v) => {
    const cls = CLASS_OF_VALUE[v];
    if (cls !== undefined && n > 0) {
      shares[cls] = (shares[cls] ?? 0) + n / classes.length;
    }
  });
  const detail = detailOf(options, {
    features,
    frame: options.frame,
    plan,
    box,
    classes,
    areas: ordered,
  });
  if (options.shore === true) markShore(classes, plan);
  return {
    ...detail,
    width: plan.width,
    height: plan.height,
    texelM: plan.texelM,
    ...(options.shore === true ? { hasShore: true as const } : {}),
    originX: box.minX,
    originY: box.minY,
    classes,
    palette,
    ...lookPalettes,
    shares,
    skipped,
  };
}

/** The detail of a tint that asks for one, as the field it goes into. */
function detailOf(
  { detail }: BuildGroundTintOptions,
  input: GroundDetailInput,
): Pick<GroundTint, "detail"> {
  return detail === undefined ? {} : { detail: detail(input) };
}

/**
 * Paints one polygon of `entry`: with parcels on (`parcelFrame`, the build
 * frame, given), a farmland polygon in its parcel tones and edges, a meadow
 * polygon in its one tone, either then outlined; any other in its class.
 */
function paintPolygon(
  classes: Uint8Array,
  plan: GroundTintPlan,
  box: EnuBox,
  entry: GroundTintEntry,
  polygon: readonly (readonly EnuPoint[])[],
  index: number,
  parcelFrame: EnuFrame | undefined,
): void {
  const fill =
    (value: number): SpanPainter =>
    (data, r, c0, c1) => {
      data.fill(value, r * plan.width + c0, r * plan.width + c1 + 1);
    };
  const field = parcelFrame !== undefined && entry.cls === "farmland";
  const meadow = parcelFrame !== undefined && entry.cls === "meadow";
  if (!field && !meadow) {
    fillPolygon(classes, plan, box, polygon, fill(classValue(entry.cls)));
    return;
  }
  const halfWidthM = (FIELD_BOUNDARY_TEXELS * plan.texelM) / 2;
  const boundary = field ? FIELD_BOUNDARY_VALUE : MEADOW_BOUNDARY_VALUE;
  if (meadow) {
    const tone = MEADOW_TONE_BASE + meadowTone(entry.key, index);
    fillPolygon(classes, plan, box, polygon, fill(tone));
  } else {
    const outer = polygon[0] ?? [];
    const layout = parcelLayout(
      entry.key,
      index,
      outer,
      [
        { x: box.minX, y: box.minY },
        { x: box.maxX, y: box.maxY },
        { x: box.minX, y: box.maxY },
        { x: box.maxX, y: box.minY },
      ],
      fieldAxisEdge(outer, parcelFrame),
    );
    // A field outside the window can still paint its outline inside it.
    if (layout !== undefined) {
      fillPolygon(classes, plan, box, polygon, (data, r, c0, c1) => {
        paintParcelSpan(
          data,
          r * plan.width,
          c0,
          c1,
          box.minX,
          box.minY + (r + 0.5) * plan.texelM,
          plan.texelM,
          layout,
          FIELD_TONE_BASE,
          boundary,
          halfWidthM,
        );
      });
    }
  }
  const raster: ByteRaster = {
    data: classes,
    width: plan.width,
    height: plan.height,
    texelM: plan.texelM,
    originX: box.minX,
    originY: box.minY,
  };
  for (const ring of polygon) {
    fillPolylineBand(raster, ring, true, halfWidthM, boundary);
  }
}

/**
 * The index of the longest edge of `outer` (ENU in `frame`), measured in a
 * frame anchored at its own first vertex: the longitude scale of `frame`
 * depends on the frame's latitude, and could turn a near-square field's axis
 * 90 degrees between two builds; in the field's own frame every build
 * measures the same lengths, to rounding.
 */
function fieldAxisEdge(outer: readonly EnuPoint[], frame: EnuFrame): number {
  const first = outer[0];
  if (first === undefined) return 0;
  const local = enuFrameAt(frame.toLatLng(first));
  return longestEdgeIndex(outer.map((p) => local.toEnu(frame.toLatLng(p))));
}

/** The byte of a class: `GROUND_CLASS_NAMES` index plus one. */
function classValue(cls: GroundClass): number {
  return GROUND_CLASS_NAMES.indexOf(cls) + 1;
}

/**
 * The palette of one look in the layout of `GroundTint.classes`.
 * RangeError for a map missing a class or a tone list of the wrong length.
 */
function groundTintPalette(look: GroundTintLook): Rgb[] {
  const palette: Rgb[] = [look.ground];
  for (const cls of GROUND_CLASS_NAMES) {
    const colour = look.landUse.get(cls);
    if (colour === undefined) {
      throw new RangeError(`the ground tint has no colour for "${cls}"`);
    }
    palette.push(colour);
  }
  for (const [name, tones, count] of [
    ["field", look.fieldTones, FIELD_TONE_COUNT],
    ["meadow", look.meadowTones, MEADOW_TONE_COUNT],
  ] as const) {
    if (tones.length !== count) {
      throw new RangeError(
        `the ground tint needs ${count} ${name} tones, got ${tones.length}`,
      );
    }
    palette.push(...tones);
  }
  palette.push(look.fieldBoundary, look.fieldBoundary);
  return palette;
}
