/**
 * Cosmetic trees: the trees a mapped wood, orchard or tree row implies but
 * does not map one by one.
 *
 * WHY INVENTED TREES ARE KEPT APART. `trees.ts` places a tree where a mapper
 * put a `natural=tree` node; everything here is a guess at where trees stand
 * inside a `landuse=forest` / `natural=wood` area, on an orchard's grid, or
 * along a `natural=tree_row` line. A guess must never be mistaken for data:
 * every placement says `cosmetic: true`, `buildCity` returns them in their own
 * field, never in `City.trees`, and they are never `OsmFeature`s, so
 * navigation and scoring cannot see them.
 *
 * WHERE A TREE STANDS is decided in `tree-grid.ts` (the global wood grid, the
 * orchard and row spacing, the leaf rules, the exclusions), shared with
 * `forest-tiles.ts`: OsmDemo re-anchors its frame as the user walks and the
 * globe gives every city its own frame, so a wood gives the same trees in
 * every frame, on every device and on every reload (the determinism contract
 * of `trees.ts`).
 *
 * ORDER IS PART OF THE CONTRACT: placements come back sorted by a seeded rank
 * (`cosmeticRank`), so a cap, or a phone governor that draws only the first n
 * instances, thins a wood evenly rather than stopping at an edge.
 *
 * @see cosmetic-trees.ts.md
 */

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { featureKey } from "../model/osm-feature.js";
import { toGeometry, type OsmGeometry } from "../model/osm-geometry.js";
import { clipToBbox, type Bbox } from "../spatial/clip.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { stableRotationY, unit } from "./stable-jitter.js";
import {
  cosmeticTreeSource,
  insideByParity,
  orchardGridSpots,
  planarRings,
  polygonsOf,
  resolvedLeafClass,
  ROW_MAPPED_TREE_CLEAR_M,
  treeExclusion,
  treeRowSpots,
  woodGridSpots,
  type CosmeticTreeSource,
} from "./tree-grid.js";
import {
  DEFAULT_CROWN_RATIO,
  DEFAULT_TREE_HEIGHT_M,
  TREE_COLOUR_JITTER,
  isTree,
  treeClass,
  treeColour,
  treeLookColours,
  type TreeClass,
  type TreePlacement,
  type TreeVariant,
} from "./trees.js";

/** Trees per m2 in a wood (O1's value; at 0.01 a wood read as a park). */
export const COSMETIC_WOOD_DENSITY_PER_M2 = 0.02;
/**
 * The most cosmetic trees one build keeps, by seeded rank. A safety net, not
 * the phone answer (that is a governor drawing fewer instances); O1's 3,000
 * would bind at an ordinary forest edge.
 */
export const COSMETIC_TREE_CAP = 20_000;
/** Clearance a wood or orchard tree keeps beyond a road's half width, metres. */
export const COSMETIC_ROAD_MARGIN_M = 1;
/** A wood tree's default height, as a multiple of a lone tree's. */
const WOOD_HEIGHT_FACTOR = 1.5;
/** Orchard grid spacing, metres. */
const ORCHARD_SPACING_M = 6;
/** An orchard tree's default height, metres. */
export const ORCHARD_HEIGHT_M = 4.5;
/** Spacing of the trees along a `natural=tree_row`, metres. */
export const TREE_ROW_SPACING_M = 8;

export { cosmeticTreeSource, type CosmeticTreeSource };

/**
 * One invented tree. A `TreePlacement` (so it packs and draws exactly as a
 * mapped one) whose `feature` is the wood, orchard or row it was invented
 * for, plus its own stable `key`, its `source` and `cosmetic: true`.
 */
export interface CosmeticTreePlacement extends TreePlacement {
  /** Stable per tree: the source feature's key plus its grid cell or index. */
  readonly key: string;
  readonly source: CosmeticTreeSource;
  readonly cosmetic: true;
}

export interface BuildCosmeticTreesOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: (position: LatLng) => number;
  /**
   * The bounding box of the data the caller fetched. Required: a wood
   * relation reaches far outside any fetch, and no tree is placed outside
   * this box.
   */
  readonly window: Bbox;
  /**
   * Rings in the frame's ENU metres no wood or orchard tree stands inside
   * (the building footprints `buildBuildings` returns).
   */
  readonly excludeRings?: readonly (readonly EnuPoint[])[];
  /** Default `COSMETIC_WOOD_DENSITY_PER_M2`. Must be above zero. */
  readonly densityPerM2?: number;
  /** Default `COSMETIC_TREE_CAP`. A whole number above zero, or Infinity. */
  readonly cap?: number;
  /** Default `COSMETIC_ROAD_MARGIN_M`. Zero or more. */
  readonly roadMarginM?: number;
  /** The crown palette (a colour scheme's `trees`). Default `TREE_PALETTE`. */
  readonly treePalette?: ReadonlyMap<string, number>;
  /** One crown palette per look, as `BuildTreesOptions.lookPalettes`. */
  readonly lookPalettes?: readonly ReadonlyMap<string, number>[];
}

/** A cosmetic tree's rank in [0, 1): lower ranks are kept and drawn first. */
export function cosmeticRank(key: string): number {
  return unit(key, "rank");
}

/** A candidate before the cap: where it stands and how it looks. */
interface Candidate {
  readonly key: string;
  readonly feature: string;
  readonly source: CosmeticTreeSource;
  readonly position: LatLng;
  readonly cls: Pick<TreeClass, "leafType" | "leafCycle">;
  readonly defaultHeightM: number;
}

/**
 * The cosmetic trees of `features`, within `options.window`, in rank order.
 * RangeError for a missing or empty window and for options out of range;
 * a feature whose geometry cannot be built places nothing.
 */
export function buildCosmeticTrees(
  features: Iterable<OsmFeature>,
  options: BuildCosmeticTreesOptions,
): CosmeticTreePlacement[] {
  const { window, density, cap, margin } = checkedOptions(options);
  const all = [...features];
  const sources = sortedSources(all);
  if (sources.length === 0) return [];

  const { frame } = options;
  const blocked = treeExclusion(all, frame, window, options.excludeRings, {
    roadMarginM: margin,
  });
  const mapped = all
    .filter(isTree)
    .flatMap((f) => (f.type === "node" ? [frame.toEnu(f.position)] : []));

  // APPENDED ONE BY ONE, never `push(...list)`: a spread passes one
  // argument per element and throws `RangeError: Maximum call stack size
  // exceeded` above roughly 100-125 k, which one large forest reaches.
  const candidates: Candidate[] = [];
  const taken = new Set<string>();
  for (const source of sources) {
    const geometry = toGeometry(source.feature);
    if (!geometry.ok) continue;
    const found =
      source.source === "tree_row"
        ? rowCandidates(source, geometry.geometry, window, (at) =>
            mapped.some(
              (t) => distance(t, frame.toEnu(at)) <= ROW_MAPPED_TREE_CLEAR_M,
            ),
          )
        : areaCandidates(source, geometry.geometry, {
            window,
            density,
            taken,
            blocked,
          });
    for (const candidate of found) candidates.push(candidate);
  }
  return ranked(candidates, cap).map((c) => placementOf(c, options));
}

interface Source {
  readonly feature: OsmFeature;
  readonly source: CosmeticTreeSource;
  readonly key: string;
}

function checkedOptions(options: BuildCosmeticTreesOptions): {
  window: Bbox;
  density: number;
  cap: number;
  margin: number;
} {
  return {
    window: checkedWindow(options.window),
    density: checkedDensity(
      options.densityPerM2 ?? COSMETIC_WOOD_DENSITY_PER_M2,
    ),
    cap: checkedCap(options.cap ?? COSMETIC_TREE_CAP),
    margin: checkedMargin(options.roadMarginM ?? COSMETIC_ROAD_MARGIN_M),
  };
}

function checkedDensity(density: number): number {
  if (!(density > 0) || !Number.isFinite(density)) {
    throw new RangeError(`densityPerM2 must be above zero, got ${density}`);
  }
  return density;
}

/** A whole number of at least one, or `Infinity` for no cap. */
function checkedCap(cap: number): number {
  if (!(cap >= 1) || (Number.isFinite(cap) && !Number.isInteger(cap))) {
    throw new RangeError(`cap must be a whole number above zero, got ${cap}`);
  }
  return cap;
}

function checkedMargin(margin: number): number {
  if (!(margin >= 0) || !Number.isFinite(margin)) {
    throw new RangeError(`roadMarginM must be zero or more, got ${margin}`);
  }
  return margin;
}

/**
 * The woods, orchards and rows of `all`, in KEY ORDER, so two woods sharing a
 * cell give it to the same wood whatever order the features arrived in.
 */
function sortedSources(all: readonly OsmFeature[]): Source[] {
  const sources: Source[] = [];
  for (const feature of all) {
    const source = cosmeticTreeSource(feature);
    if (source !== undefined) {
      sources.push({ feature, source, key: featureKey(feature) });
    }
  }
  return sources.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** A tree row's trees, none within the clearance of a mapped tree. */
function rowCandidates(
  { feature, key }: Source,
  geometry: OsmGeometry,
  window: Bbox,
  nearMappedTree: (at: LatLng) => boolean,
): Candidate[] {
  const cls = treeClass(feature.tags);
  const out: Candidate[] = [];
  for (const position of treeRowSpots(geometry, key, TREE_ROW_SPACING_M)) {
    if (!inWindow(window, position.at)) continue;
    if (nearMappedTree(position.at)) continue;
    out.push({
      key: position.key,
      feature: key,
      source: "tree_row",
      position: position.at,
      cls,
      defaultHeightM: DEFAULT_TREE_HEIGHT_M,
    });
  }
  return out;
}

/** A wood's or an orchard's trees, inside its rings and the window. */
function areaCandidates(
  { feature, source, key }: Source,
  geometry: OsmGeometry,
  context: {
    window: Bbox;
    density: number;
    taken: Set<string>;
    blocked: (at: LatLng) => boolean;
  },
): Candidate[] {
  const { window, density, taken, blocked } = context;
  const cls = treeClass(feature.tags);
  const defaultHeightM =
    source === "wood"
      ? DEFAULT_TREE_HEIGHT_M * WOOD_HEIGHT_FACTOR
      : ORCHARD_HEIGHT_M;
  const out: Candidate[] = [];
  for (const rings of polygonsOf(geometry)) {
    const clipped = clipToBbox({ kind: "polygon", rings }, window);
    if (clipped === undefined || clipped.kind !== "polygon") continue;
    const inside = planarRings(clipped.rings);
    const spots =
      source === "wood"
        ? woodGridSpots(clipped.rings, key, density, taken)
        : orchardGridSpots(rings, clipped.rings, key, ORCHARD_SPACING_M);
    const free = (at: LatLng): boolean =>
      // The window test is a guard: clipping already confines the spots.
      inWindow(window, at) &&
      insideByParity({ x: at.lng, y: at.lat }, inside) &&
      !blocked(at);
    for (const spot of spots) {
      if (!free(spot.at)) continue;
      if (source === "wood") taken.add(spot.cell);
      out.push({
        key: spot.key,
        feature: key,
        source,
        position: spot.at,
        cls: resolvedLeafClass(source, cls, spot.key),
        defaultHeightM,
      });
    }
  }
  return out;
}

/** Sorted by seeded rank (ties by key), the first `cap` kept. */
function ranked(candidates: readonly Candidate[], cap: number): Candidate[] {
  return candidates
    .map((c) => ({ c, rank: cosmeticRank(c.key) }))
    .sort((a, b) =>
      a.rank !== b.rank ? a.rank - b.rank : a.c.key < b.c.key ? -1 : 1,
    )
    .slice(0, Number.isFinite(cap) ? cap : candidates.length)
    .map(({ c }) => c);
}

function checkedWindow(window: Bbox | undefined): Bbox {
  if (
    window === undefined ||
    window === null ||
    ![window.south, window.west, window.north, window.east].every((v) =>
      Number.isFinite(v),
    ) ||
    !(window.south < window.north) ||
    !(window.west < window.east)
  ) {
    throw new RangeError(
      `window must be a bbox with south < north and west < east, got ${JSON.stringify(window)}`,
    );
  }
  return window;
}

function inWindow(window: Bbox, p: LatLng): boolean {
  return (
    p.lat >= window.south &&
    p.lat <= window.north &&
    p.lng >= window.west &&
    p.lng <= window.east
  );
}

function distance(a: EnuPoint, b: EnuPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function variantOf(cls: Pick<TreeClass, "leafType">): TreeVariant {
  return cls.leafType === "broadleaved" || cls.leafType === "needleleaved"
    ? cls.leafType
    : "unknown";
}

function placementOf(
  c: Candidate,
  options: BuildCosmeticTreesOptions,
): CosmeticTreePlacement {
  const heightM = c.defaultHeightM * (0.75 + unit(c.key, "h") * 0.5);
  return {
    feature: c.feature as TreePlacement["feature"],
    key: c.key,
    source: c.source,
    cosmetic: true,
    position: options.frame.toEnu(c.position),
    groundHeightM: options.groundHeightM?.(c.position) ?? 0,
    heightM,
    crownDiameterM: heightM * DEFAULT_CROWN_RATIO,
    rotationY: stableRotationY(c.key),
    variant: variantOf(c.cls),
    colour: treeColour(c.cls, c.key, TREE_COLOUR_JITTER, options.treePalette),
    ...treeLookColours(c.cls, c.key, options.lookPalettes),
  };
}
