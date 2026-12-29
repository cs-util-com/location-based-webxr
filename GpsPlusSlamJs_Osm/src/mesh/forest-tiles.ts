/**
 * Forest tiles: the invented trees of woods, orchards and tree rows,
 * generated one Web Mercator zoom-16 tile at a time and packed for drawing
 * without matrices (`forest-tile-pack.ts`).
 *
 * WHY TILES. The window-wide generator these replaced rebuilt every tree of
 * a 4.8 km window on every pass, kept a cap that cut a large forest short,
 * and carried each tree as an object with a scene position.
 * A tile is generated once, alone, in a worker, cached by its key, and
 * reused across passes and re-anchors: its trees are stored in its own
 * frame, and the page places it in any scene frame by `forestTileTransform`.
 *
 * A TREE BELONGS TO THE TILE THAT CONTAINS ITS POINT. Positions come from
 * the shared rules of `tree-grid.ts` (the global wood grid, the orchard grid
 * anchored at the orchard's first vertex, the spacing along a row from the
 * row's first vertex), which no tile or window moves. Every tile that a
 * wood touches walks the same grid and keeps the spots inside its own
 * bounds, so neighbouring tiles meet without a gap or a doubled tree.
 *
 * A TILE WAITS FOR ITS DATA. A road in the next fetch cell can clear trees
 * up to `FOREST_EXCLUSION_REACH_M` inside this tile, so a tile is built only
 * when every fetch cell overlapping its box grown by that reach is loaded,
 * and only when the box lies wholly inside the consumer's terrain window
 * (outside it there is no ground height to stand on). The cache key names
 * every generation option and the load generation of each such cell.
 *
 * NOTHING HERE DEPENDS ON A SCENE FRAME. Inputs are lat/lng features (the
 * building rings too), every distance is measured in a frame anchored at the
 * tile or at the tree, and the output is in the tile's own frame.
 *
 * The antimeridian is not handled: an edge tile waits for the fetch cells
 * across it, but generation treats longitude linearly, so features over the
 * line do not reach its trees.
 *
 * @see forest-tiles.ts.md
 */

import type { OsmFeatureKey } from "../model/osm-feature.js";
import { pointToSegment } from "../spatial/segment-distance.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import {
  isUnderPaint,
  paintedPolygons,
  groundClassOf,
  type GroundClass,
} from "./ground-tint.js";
import type { TreelessArea } from "./treeless-areas.js";
import { POLYGON_TO_CELLS_FLAGS, polygonToCellsExperimental } from "h3-js";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { featureKey, sameFeatureContent } from "../model/osm-feature.js";
import { toGeometry, type OsmGeometry } from "../model/osm-geometry.js";
import { clipToBbox, type Bbox } from "../spatial/clip.js";
import { metresPerDegreeAt } from "../spatial/metres-per-degree.js";
import { FETCH_RES } from "../spatial/resolutions.js";
import { isBelowSurface } from "../model/below-surface.js";
import { isBuilding, isBuildingPart } from "./building-heights.js";
import { isTallStructure, tallStructureHeightM } from "./tall-structures.js";
import { enuFrameAt, type EnuFrame, type EnuPoint } from "./enu.js";
import {
  forestTreeCount,
  decodeForestTree,
  packForestTrees,
  setForestTreeGround,
  type ForestLeaf,
  type ForestSource,
  type ForestTreeFields,
} from "./forest-tile-pack.js";
import { stableRotationY, unit } from "./stable-jitter.js";
import {
  nearMappedTree,
  cosmeticTreeSource,
  insideByParity,
  orchardGridSpots,
  planarRings,
  polygonsOf,
  resolvedLeafClass,
  treeExclusion,
  treeRowSpots,
  woodGridSpots,
  type CosmeticTreeSource,
} from "./tree-grid.js";
import {
  DEFAULT_CROWN_RATIO,
  isTree,
  treeClass,
  type TreeClass,
} from "./trees.js";

/** The Web Mercator zoom of a forest tile (about 393 m across at 50 deg N). */
export const FOREST_TILE_ZOOM = 16;
/** An orchard tree's default height, metres. */
export const ORCHARD_HEIGHT_M = 4.5;
/** No forest is drawn on tiles whose centre lies poleward of this, degrees. */
export const FOREST_MAX_LAT = 85;
/**
 * How far an exclusion reaches into a tile from outside it, metres: the most
 * a road clears around its centre line (half width plus margin) is capped
 * here, and a tile waits for every fetch cell within this distance.
 */
export const FOREST_EXCLUSION_REACH_M = 20;

/** Generation options; each source has its own density. */
export interface ForestTileOptions {
  /** Trees per hectare in a wood. Above zero, at most 2,000. Default 60. */
  readonly woodDensityPerHa?: number;
  /** An orchard's grid spacing, metres, 2-100. Default 6. */
  readonly orchardSpacingM?: number;
  /** The spacing along a tree row, metres, 2-100. Default 8. */
  readonly rowSpacingM?: number;
  /** Clearance beyond a road's half width, metres, 0-10. Default 1. */
  readonly roadMarginM?: number;
  /** A few trees in parks without any (`treeless-areas.ts`). Default false. */
  readonly parkTrees?: boolean;
  /** A few dark ones in cemeteries without any. Default false. */
  readonly cemeteryTrees?: boolean;
}

export const DEFAULT_FOREST_TILE_OPTIONS: Required<ForestTileOptions> = {
  woodDensityPerHa: 60,
  orchardSpacingM: 6,
  rowSpacingM: 8,
  roadMarginM: 1,
  parkTrees: false,
  cemeteryTrees: false,
};

/** What a tile is generated from. */
export interface ForestTileInput {
  /**
   * The features touching the tile's box grown by the exclusion reach:
   * woods, orchards, rows, mapped trees, roads, buildings, building parts
   * and tall structures with a height (a mast, a chimney), in lat/lng. Order
   * does not matter; of two copies of one element the highest `version`
   * wins, a tie by content, so the arrival order never shows.
   */
  readonly features: Iterable<OsmFeature>;
  /** Ground height under a point, the consumer's datum, metres. */
  readonly heightAt: (lat: number, lng: number) => number;
  /** The fetch cells (H3 res 7) whose data `features` holds. */
  readonly loadedCells: { has(cell: string): boolean };
  /** The consumer's terrain window; a tile not wholly inside it is refused. */
  readonly window?: Bbox;
  /** The parks and cemeteries without trees (`ForestFeatureIndex.treeless`). */
  readonly treeless?: TreelessAreas;
}

/** One generated tile, structured-cloneable. */
export interface ForestTile {
  readonly key: string;
  /** The origin of the tile's frame (`enuFrameAt(centre)`). */
  readonly centre: LatLng;
  /** Records `[0, broadleafCount)` are broadleaf, the rest conifers. */
  readonly broadleafCount: number;
  readonly needleCount: number;
  /** `FOREST_TREE_WORDS` per tree; each run sorted by rank. */
  readonly words: Uint32Array;
  readonly counts: {
    readonly wood: number;
    readonly orchard: number;
    readonly row: number;
    /** Trees whose height or width the record clamped. */
    readonly clamped: number;
  };
}

export type ForestTileResult =
  | { readonly status: "ok"; readonly tile: ForestTile }
  | { readonly status: "not-ready"; readonly missingCells: readonly string[] }
  | { readonly status: "outside-window" };

/** One invented tree before packing. */
export interface InventedForestTree {
  readonly at: LatLng;
  /** Stable per tree: the source feature's key plus its grid cell or index. */
  readonly key: string;
  readonly source: ForestSource;
  readonly leaf: ForestLeaf;
  readonly heightM: number;
  readonly widthM: number;
  readonly colourSeed: number;
  readonly yawRad: number;
  /** 0-255, the seeded rank's byte. */
  readonly rank: number;
  readonly dither: number;
}

/** Where `inventForestTrees` plants: a box that bounds the area, and who owns a point. */
export interface ForestArea {
  readonly box: Bbox;
  readonly owns: (at: LatLng) => boolean;
}

const TILES = 2 ** FOREST_TILE_ZOOM;
/**
 * A tree's seeded rank in [0, 1): a run thins evenly by drawing the lowest
 * ranks first. The salt `"rank"` is part of the tile bytes, so it stays.
 */
const treeRank = (key: string): number => unit(key, "rank");
/** Web Mercator's latitude limit, degrees. */
const MERCATOR_MAX_LAT = 85.0511287798066;
/** `forestTilesAround` refuses a radius above this, metres. */
const MAX_AROUND_RADIUS_M = 50_000;
// The sizes below are chosen to read as mature temperate trees at a walker's
// distance: conifers tall and narrow, broadleaves about as tall as wide.
/** A broadleaf crown's diameter range, metres. */
const BROAD_WIDTH_M = [6.5, 10.5] as const;
/** A broadleaf's height as a multiple of its crown's diameter. */
const BROAD_HEIGHT_RATIO = [0.85, 1.2] as const;
/** A conifer's width and height ranges, metres. */
const NEEDLE_WIDTH_M = [4.5, 7] as const;
const NEEDLE_HEIGHT_M = [13, 22] as const;
/** A row tree's size as a share of a wood tree's. */
const ROW_SCALE = 0.9;
/** The share of conifers in a wood of unknown leaf type (chosen). */
const UNTYPED_NEEDLE_SHARE = 0.25;
/** How far woods and orchards are clipped beyond the owned box, metres. */
const CLIP_SLACK_M = 2;

// ---------------------------------------------------------------- tile keys

/** The key `16/x/y` of the zoom-16 tile holding a point. */
export function forestTileKey(lat: number, lng: number): string {
  const { x, y } = tileIndex(lat, lng);
  return `${FOREST_TILE_ZOOM}/${x}/${y}`;
}

function tileIndex(lat: number, lng: number): { x: number; y: number } {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new RangeError(`position must be finite, got ${lat}, ${lng}`);
  }
  if (Math.abs(lat) > MERCATOR_MAX_LAT) {
    throw new RangeError(`latitude ${lat} is outside Web Mercator`);
  }
  const wrapped = ((((lng + 180) % 360) + 360) % 360) / 360;
  const phi = (lat * Math.PI) / 180;
  const v = (1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2;
  return {
    x: Math.min(TILES - 1, Math.floor(wrapped * TILES)),
    y: Math.min(TILES - 1, Math.max(0, Math.floor(v * TILES))),
  };
}

function parseKey(key: string): { x: number; y: number } {
  // One spelling per tile: no leading zeros, so "16/01/2" is not a second
  // cache key for "16/1/2".
  const match = /^(0|[1-9]\d*)\/(0|[1-9]\d*)\/(0|[1-9]\d*)$/.exec(key);
  const x = Number(match?.[2]);
  const y = Number(match?.[3]);
  if (
    match === null ||
    Number(match[1]) !== FOREST_TILE_ZOOM ||
    !(x < TILES) ||
    !(y < TILES)
  ) {
    throw new RangeError(`not a zoom-${FOREST_TILE_ZOOM} tile key: "${key}"`);
  }
  return { x, y };
}

function rowLat(y: number): number {
  return (
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / TILES))) * 180) / Math.PI
  );
}

function boundsOf({ x, y }: { x: number; y: number }): Bbox {
  return {
    south: rowLat(y + 1),
    north: rowLat(y),
    west: (x / TILES) * 360 - 180,
    east: ((x + 1) / TILES) * 360 - 180,
  };
}

/** A tile's lat/lng box; its west and north edges belong to it. */
export function forestTileBounds(key: string): Bbox {
  return boundsOf(parseKey(key));
}

/** The middle of a tile's lat/lng box: the origin of its frame. */
export function forestTileCentre(key: string): LatLng {
  return centreOf(forestTileBounds(key));
}

function centreOf(b: Bbox): LatLng {
  return { lat: (b.south + b.north) / 2, lng: (b.west + b.east) / 2 };
}

/**
 * The tiles whose box comes within `radiusM` of `centre`, nearest first
 * (ties by key). Tiles poleward of `FOREST_MAX_LAT` are left out; columns
 * wrap at the antimeridian.
 */
export function forestTilesAround(centre: LatLng, radiusM: number): string[] {
  if (!(radiusM >= 0) || radiusM > MAX_AROUND_RADIUS_M) {
    throw new RangeError(
      `radiusM must be 0-${MAX_AROUND_RADIUS_M}, got ${radiusM}`,
    );
  }
  const own = tileIndex(centre.lat, centre.lng);
  const frame = enuFrameAt(centre);
  // By the frame's own ruler, or a row at the very edge of the radius is missed.
  const dLat = radiusM / metresPerDegreeAt(centre.lat).north;
  const north = tileIndex(Math.min(centre.lat + dLat, MERCATOR_MAX_LAT), 0).y;
  const south = tileIndex(Math.max(centre.lat - dLat, -MERCATOR_MAX_LAT), 0).y;
  // Where a degree of longitude is shortest within the radius.
  const eastMin = metresPerDegreeAt(
    Math.min(89, Math.abs(centre.lat) + dLat),
  ).east;
  const spanX = Math.min(
    TILES / 2,
    Math.ceil((radiusM / eastMin / 360) * TILES) + 1,
  );
  const found: { key: string; d: number }[] = [];
  for (let y = north; y <= south; y++) {
    // The polar cut depends on the row alone, so it is tested once per row.
    if (Math.abs((rowLat(y) + rowLat(y + 1)) / 2) > FOREST_MAX_LAT) continue;
    for (let dx = -spanX; dx <= spanX; dx++) {
      const x = (((own.x + dx) % TILES) + TILES) % TILES;
      const b = boundsOf({ x, y });
      const d = distanceToBox(frame, centre, b);
      if (d <= radiusM) found.push({ key: `${FOREST_TILE_ZOOM}/${x}/${y}`, d });
    }
  }
  const unique = new Map(found.map((f) => [f.key, f]));
  return [...unique.values()]
    .sort((a, b) => a.d - b.d || (a.key < b.key ? -1 : 1))
    .map((f) => f.key);
}

/** The distance from `centre` to the nearest point of a box, metres. */
function distanceToBox(frame: EnuFrame, centre: LatLng, b: Bbox): number {
  // Shift the box by whole turns so it lies nearest the centre's longitude.
  const shift = Math.round((centre.lng - (b.west + b.east) / 2) / 360) * 360;
  const lat = Math.min(Math.max(centre.lat, b.south), b.north);
  const lng = Math.min(Math.max(centre.lng, b.west + shift), b.east + shift);
  const p = frame.toEnu({ lat, lng });
  return Math.hypot(p.x, p.y);
}

/** A longitude wrapped into [-180, 180). */
function wrapLng(lng: number): number {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

/** A tile's box grown by `growM` metres in the tile's frame, as corners. */
function grownCorners(key: string, growM: number): { sw: LatLng; ne: LatLng } {
  const b = forestTileBounds(key);
  const frame = enuFrameAt(centreOf(b));
  const sw = frame.toEnu({ lat: b.south, lng: b.west });
  const ne = frame.toEnu({ lat: b.north, lng: b.east });
  return {
    sw: frame.toLatLng({ x: sw.x - growM, y: sw.y - growM }),
    ne: frame.toLatLng({ x: ne.x + growM, y: ne.y + growM }),
  };
}

/**
 * The tile's box grown by `FOREST_EXCLUSION_REACH_M`, as a lat/lng box: every
 * feature that can change the tile touches it. Longitudes are not wrapped.
 */
export function forestTileReachBounds(key: string): Bbox {
  const { sw, ne } = grownCorners(key, FOREST_EXCLUSION_REACH_M);
  return { south: sw.lat, west: sw.lng, north: ne.lat, east: ne.lng };
}

/**
 * The fetch cells (H3 res 7) overlapping the tile's box grown by
 * `FOREST_EXCLUSION_REACH_M`, sorted: the cells a tile waits for, and whose
 * load generations its cache key names.
 */
export function forestTileFetchCells(key: string): string[] {
  return fetchCellsOver(forestTileReachBounds(key)).sort();
}

/** The fetch cells (H3 res 7) that overlap a lat/lng box. */
export function fetchCellsOver(box: Bbox): string[] {
  // H3 is called directly, not through spatial/cell-coverage.ts `coverCells`:
  // the box below is wrapped at the antimeridian for the edge tiles, and the
  // rectangle is all that is needed, at one resolution.
  // The edge tiles grow past +-180 deg, where H3 finds no cell; wrapped into
  // range, a box whose east edge lies west of its west edge reads to H3 as
  // one that crosses the antimeridian.
  const west = wrapLng(box.west);
  const east = wrapLng(box.east);
  const polygon = [
    [box.south, west],
    [box.south, east],
    [box.north, east],
    [box.north, west],
    [box.south, west],
  ];
  return polygonToCellsExperimental(
    polygon,
    FETCH_RES,
    POLYGON_TO_CELLS_FLAGS.containmentOverlapping,
  );
}

/**
 * Where a tile's frame lies in `frame`: a tree stored at (x, y) stands at
 * `(x * xScale + offsetX, y * yScale + offsetY)`. Exact for `enuFrameAt` frames,
 * whose scales are fixed at the origin's latitude; without `xScale` a frame 5 km
 * north of a tile at 50 deg N would misplace its edge trees by about 18 cm.
 * Without `yScale` it is about 2 mm, so the renderer leaves that one out.
 */
export function forestTileTransform(
  key: string,
  frame: EnuFrame,
): { offsetX: number; offsetY: number; xScale: number; yScale: number } {
  const centre = forestTileCentre(key);
  // Shifted by whole turns to the side nearest the frame, as the columns of
  // `forestTilesAround` wrap: a tile across the antimeridian is next door.
  const shift = Math.round((frame.origin.lng - centre.lng) / 360) * 360;
  const offset = frame.toEnu({ lat: centre.lat, lng: centre.lng + shift });
  const here = metresPerDegreeAt(centre.lat);
  const there = metresPerDegreeAt(frame.origin.lat);
  return {
    offsetX: offset.x,
    offsetY: offset.y,
    xScale: there.east / here.east,
    yScale: there.north / here.north,
  };
}

/**
 * The cache key of a tile: the tile key, every generation option (defaults
 * spelt out), the load generation of each covering fetch cell (`-` for a
 * cell not loaded) and the `treeless` areas it plants trees in, so a changed
 * option, a reloaded cell or an area that turned out to have trees misses the
 * cache.
 *
 * ONLY AN `ok` TILE MAY BE CACHED UNDER IT. The terrain window and the
 * ground sampler are not in the key: an `outside-window` answer must be asked
 * again when the window moves (it would otherwise pin the tile empty for
 * good), and a newer terrain is applied with `reheightForestTile`, not by a
 * cache miss. A `not-ready` answer is never cached either; its missing cell
 * changes the key when it loads.
 */
export function forestTileCacheKey(
  key: string,
  options: ForestTileOptions,
  generations: ReadonlyMap<string, number>,
  treeless: readonly string[] = [],
): string {
  const o = checkedOptions(options);
  const cells = forestTileFetchCells(key)
    .map((c) => `${c}:${generations.get(c) ?? "-"}`)
    .join(",");
  return `${key}|w${o.woodDensityPerHa}|o${o.orchardSpacingM}|r${o.rowSpacingM}|m${o.roadMarginM}${o.parkTrees ? "|p" : ""}${o.cemeteryTrees ? "|c" : ""}|${cells}${treeless.length > 0 ? `|t${[...treeless].sort().join(",")}` : ""}`;
}

// ------------------------------------------------------------- generation

/**
 * Generates one tile: `outside-window` when its box is not wholly inside
 * `input.window`, `not-ready` while a covering fetch cell is missing, and an
 * empty tile poleward of `FOREST_MAX_LAT`. RangeError for a bad key, bad
 * options or input, and a non-finite ground height.
 */
export function buildForestTile(
  key: string,
  input: ForestTileInput,
  options: ForestTileOptions = {},
): ForestTileResult {
  const index = parseKey(key);
  const opts = checkedOptions(options);
  checkInput(input);
  const bounds = boundsOf(index);
  const centre = centreOf(bounds);
  if (Math.abs(centre.lat) > FOREST_MAX_LAT) {
    return { status: "ok", tile: packTile(key, centre, [], input.heightAt) };
  }
  if (
    input.window !== undefined &&
    forestTileOutsideWindow(key, input.window)
  ) {
    return { status: "outside-window" };
  }
  const missingCells = forestTileFetchCells(key).filter(
    (cell) => !input.loadedCells.has(cell),
  );
  if (missingCells.length > 0) return { status: "not-ready", missingCells };
  const trees = inventForestTrees(
    input.features,
    {
      box: bounds,
      owns: (at) => {
        const own = tileIndex(at.lat, at.lng);
        return own.x === index.x && own.y === index.y;
      },
    },
    opts,
    input.treeless,
  );
  return { status: "ok", tile: packTile(key, centre, trees, input.heightAt) };
}

/**
 * Whether `buildForestTile` answers `outside-window` for `key` in `window`:
 * the tile's box is not wholly inside it. A tile poleward of
 * `FOREST_MAX_LAT` (always empty) never is. For a consumer that holds a tile
 * built under an earlier window and must refuse it as a new build would.
 */
export function forestTileOutsideWindow(key: string, window: Bbox): boolean {
  const bounds = boundsOf(parseKey(key));
  if (Math.abs(centreOf(bounds).lat) > FOREST_MAX_LAT) return false;
  return !boxInside(bounds, window);
}

function checkInput(input: ForestTileInput): void {
  if (typeof input?.heightAt !== "function") {
    throw new RangeError("input.heightAt must be a function");
  }
  if (typeof input.loadedCells?.has !== "function") {
    throw new RangeError("input.loadedCells must have a has(cell) method");
  }
}

function boxInside(inner: Bbox, outer: Bbox): boolean {
  return (
    inner.south >= outer.south &&
    inner.north <= outer.north &&
    inner.west >= outer.west &&
    inner.east <= outer.east
  );
}

function checkedOptions(
  options: ForestTileOptions,
): Required<ForestTileOptions> {
  const o = { ...DEFAULT_FOREST_TILE_OPTIONS };
  for (const [name, min, max, aboveMin] of [
    ["woodDensityPerHa", 0, 2000, true],
    ["orchardSpacingM", 2, 100, false],
    ["rowSpacingM", 2, 100, false],
    ["roadMarginM", 0, 10, false],
  ] as const) {
    const value = options[name] ?? DEFAULT_FOREST_TILE_OPTIONS[name];
    const low = aboveMin ? value > min : value >= min;
    if (!low || !(value <= max)) {
      throw new RangeError(
        `${name} must be ${aboveMin ? "above" : "at least"} ${min} and at most ${max}, got ${value}`,
      );
    }
    o[name] = value;
  }
  o.parkTrees = options.parkTrees === true;
  o.cemeteryTrees = options.cemeteryTrees === true;
  return o;
}

type TreelessAreas = ReadonlyMap<OsmFeatureKey, TreelessArea>;

/** What implies a tree: mapped trees of some kind, or an area without any. */
type TreeSource = CosmeticTreeSource | TreelessArea;

const isScattered = (source: TreeSource): source is TreelessArea =>
  source === "park" || source === "cemetery";

/** Square metres per place for a scattered tree, before places are left out. */
const SCATTER_M2 = { park: 260, cemetery: 520 } as const;
/** The share of the places that keep their tree away from the edge. */
const SCATTER_INSIDE = 0.5;
/** This near to its outline is the edge of an area, metres. */
const SCATTER_EDGE_M = 14;

/** Ground in a park that is used: no tree is scattered on it. */
const OPEN_GROUND: ReadonlySet<GroundClass> = new Set<GroundClass>([
  "water",
  "pitch",
  "court",
  "clay",
  "sand",
  "playground",
  "parking",
  "square",
  "sport",
]);

interface Source {
  readonly feature: OsmFeature;
  readonly source: TreeSource;
  readonly key: string;
  /** The feature's own tree class, read once per feature. */
  readonly cls: TreeClass;
}

/**
 * The invented trees `area` owns, broadleaf first, then conifers, each by
 * seeded rank (ties by key). `features` must hold everything within the
 * exclusion reach of the area; their order and repeats do not matter.
 */
export function inventForestTrees(
  features: Iterable<OsmFeature>,
  area: ForestArea,
  options: ForestTileOptions = {},
  treeless: TreelessAreas = new Map(),
): InventedForestTree[] {
  const opts = checkedOptions(options);
  const all = uniqueByKey(features);
  const sources = sortedSources(all, treeless, opts);
  if (sources.length === 0) return [];
  const frame = enuFrameAt(centreOf(area.box));
  const reachBox = grownBox(frame, area.box, FOREST_EXCLUSION_REACH_M);
  const clipBox = grownBox(frame, area.box, CLIP_SLACK_M);
  const blocked = treeExclusion(
    all,
    frame,
    reachBox,
    buildingRings(all, frame),
    {
      roadMarginM: opts.roadMarginM,
      maxReachM: FOREST_EXCLUSION_REACH_M,
    },
  );
  const used = sources.some(({ source }) => isScattered(source))
    ? openGround(all, frame)
    : [];
  const mapped = all.flatMap((f) =>
    f.type === "node" && isTree(f) ? [f.position] : [],
  );
  const trees: { tree: InventedForestTree; order: number }[] = [];
  const taken: Planting["taken"] = {
    wood: new Set(),
    park: new Set(),
    cemetery: new Set(),
  };
  for (const source of sources) {
    const geometry = toGeometry(source.feature);
    if (!geometry.ok) continue;
    const spots =
      source.source === "tree_row"
        ? rowSpots(source, geometry.geometry, area, mapped, opts)
        : areaSpots(source, geometry.geometry, {
            area,
            clipBox,
            taken,
            blocked: isScattered(source.source)
              ? (at) => blocked(at) || isUsed(used, frame.toEnu(at))
              : blocked,
            opts,
          });
    for (const spot of spots) trees.push(treeAt(source, spot.at, spot.key));
  }
  return trees
    .sort(
      (a, b) =>
        Number(a.tree.leaf === "needle") - Number(b.tree.leaf === "needle") ||
        a.order - b.order ||
        (a.tree.key < b.tree.key ? -1 : a.tree.key > b.tree.key ? 1 : 0),
    )
    .map(({ tree }) => tree);
}

/**
 * One copy of each feature key, in key order. Two cells can deliver one
 * element in two versions (an edit between the fetches), so the pick must not
 * depend on arrival order: the highest `version` wins (none counts as 0), and
 * a tie goes to the smaller canonical content, so any input order gives the
 * same tile. Plain `out geom` payloads carry no version, so there the content
 * decides. `mergeTiles` answers a different question (which fetch of a tile
 * is newest) and keeps `fetchedAt`.
 */
function uniqueByKey(features: Iterable<OsmFeature>): OsmFeature[] {
  const byKey = new Map<string, OsmFeature>();
  for (const f of features) {
    const key = featureKey(f);
    const held = byKey.get(key);
    if (held === undefined || preferred(f, held)) byKey.set(key, f);
  }
  return [...byKey.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, f]) => f);
}

/** Should `incoming` replace `held`, a copy of the same element? */
function preferred(incoming: OsmFeature, held: OsmFeature): boolean {
  const a = incoming.version ?? 0;
  const b = held.version ?? 0;
  if (a !== b) return a > b;
  if (sameFeatureContent(incoming, held)) return false;
  return canonicalContent(incoming) < canonicalContent(held);
}

/** Tags in key order plus the geometry, as one comparable string. */
function canonicalContent(f: OsmFeature): string {
  const tags = Object.entries(f.tags).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const shape =
    f.type === "node"
      ? [f.position.lat, f.position.lng]
      : f.type === "way"
        ? f.geometry.map((p) => [p.lat, p.lng])
        : f.members.map((m) => [
            m.type,
            m.ref,
            m.role,
            m.position === undefined ? null : [m.position.lat, m.position.lng],
            m.geometry?.map((p) => [p.lat, p.lng]) ?? null,
          ]);
  return JSON.stringify([tags, shape]);
}

/** The used ground as polygons, each its outline and then its holes. */
function openGround(all: readonly OsmFeature[], frame: EnuFrame) {
  return all.flatMap((feature) => {
    const cls = groundClassOf(feature.tags);
    if (cls === undefined || !OPEN_GROUND.has(cls)) return [];
    return isUnderPaint(feature, cls) ? [] : paintedPolygons(feature, frame);
  });
}

const isUsed = (
  polygons: ReturnType<typeof openGround>,
  p: EnuPoint,
): boolean =>
  polygons.some(
    ([outer = [], ...holes]) =>
      containsPoint(outer, p) && !holes.some((hole) => containsPoint(hole, p)),
  );

/** A few more at the edge than in the middle, where people lie in the sun. */
function keepsScattered(
  at: LatLng,
  key: string,
  outline: readonly LatLng[],
): boolean {
  if (unit(key, "scatter") < SCATTER_INSIDE) return true;
  const local = enuFrameAt(at);
  const ring = outline.map((p) => local.toEnu(p));
  const origin = { x: 0, y: 0 };
  return ring.some(
    (a, i) =>
      pointToSegment(origin, a, ring[(i + 1) % ring.length]!) < SCATTER_EDGE_M,
  );
}

/** The kind of a feature's trees; an area without any only when asked. */
function treeSourceOf(
  feature: OsmFeature,
  treeless: TreelessAreas,
  { parkTrees, cemeteryTrees }: Required<ForestTileOptions>,
): TreeSource | undefined {
  const mapped = cosmeticTreeSource(feature);
  if (mapped !== undefined || !(parkTrees || cemeteryTrees)) return mapped;
  const kind = treeless.get(featureKey(feature));
  return (kind === "park" && parkTrees) ||
    (kind === "cemetery" && cemeteryTrees)
    ? kind
    : undefined;
}

function sortedSources(
  all: readonly OsmFeature[],
  treeless: TreelessAreas,
  opts: Required<ForestTileOptions>,
): Source[] {
  const sources: Source[] = [];
  for (const feature of all) {
    const source = treeSourceOf(feature, treeless, opts);
    if (source !== undefined) {
      sources.push({
        feature,
        source,
        key: featureKey(feature),
        cls: treeClass(feature.tags),
      });
    }
  }
  return sources;
}

/** A lat/lng box grown by `growM` metres in `frame`. */
function grownBox(frame: EnuFrame, box: Bbox, growM: number): Bbox {
  const sw = frame.toEnu({ lat: box.south, lng: box.west });
  const ne = frame.toEnu({ lat: box.north, lng: box.east });
  const a = frame.toLatLng({ x: sw.x - growM, y: sw.y - growM });
  const b = frame.toLatLng({ x: ne.x + growM, y: ne.y + growM });
  return { south: a.lat, west: a.lng, north: b.lat, east: b.lng };
}

/**
 * The outer rings of every building, building part and tall structure with a
 * height (a mast, a chimney) above ground, in `frame`: the solids the city
 * extrudes. Unlike the window builder's volumes, an outline its parts fill is
 * kept whole (the parts cover most of it anyway).
 */
function buildingRings(all: readonly OsmFeature[], frame: EnuFrame) {
  const above = (f: OsmFeature) =>
    (isBuilding(f) ||
      isBuildingPart(f) ||
      (isTallStructure(f) && tallStructureHeightM(f) !== undefined)) &&
    !isBelowSurface(f);
  return all.filter(above).flatMap((f) => {
    const geometry = toGeometry(f);
    if (!geometry.ok) return [];
    return polygonsOf(geometry.geometry).flatMap((rings) =>
      rings[0] === undefined ? [] : [rings[0].map((p) => frame.toEnu(p))],
    );
  });
}

/** A row's spots the area owns, none within the clearance of a mapped tree. */
function rowSpots(
  { key }: Source,
  geometry: OsmGeometry,
  area: ForestArea,
  mapped: readonly LatLng[],
  opts: Required<ForestTileOptions>,
): { at: LatLng; key: string }[] {
  const out: { at: LatLng; key: string }[] = [];
  for (const spot of treeRowSpots(geometry, key, opts.rowSpacingM)) {
    if (area.owns(spot.at) && !nearMappedTree(mapped, spot.at)) out.push(spot);
  }
  return out;
}

/** What the trees of one area are planted with. */
interface Planting {
  readonly area: ForestArea;
  readonly clipBox: Bbox;
  /** The grid cells that have a tree. PER KIND: each has a grid of its own. */
  readonly taken: Readonly<Record<"wood" | TreelessArea, Set<string>>>;
  readonly blocked: (at: LatLng) => boolean;
  readonly opts: Required<ForestTileOptions>;
}

/** The grid an area's trees stand in, as dense as its kind asks for. */
function gridSpots(
  { source, key }: Pick<Source, "source" | "key">,
  rings: readonly (readonly LatLng[])[],
  clipped: readonly (readonly LatLng[])[],
  { taken, opts }: Planting,
) {
  if (source === "orchard") {
    return orchardGridSpots(rings, clipped, key, opts.orchardSpacingM);
  }
  const perM2 = isScattered(source)
    ? 1 / SCATTER_M2[source]
    : opts.woodDensityPerHa / 10_000;
  return woodGridSpots(
    clipped,
    key,
    perM2,
    taken[isScattered(source) ? source : "wood"],
  );
}

/** Whether a place keeps its tree: all do but some of the scattered ones. */
const keepsSpot = (
  source: TreeSource,
  spot: { readonly at: LatLng; readonly key: string },
  outline: readonly LatLng[] = [],
): boolean =>
  !isScattered(source) || keepsScattered(spot.at, spot.key, outline);

/** A wood's or an orchard's spots the area owns, inside its rings, not blocked. */
function areaSpots(
  { source, key }: Source,
  geometry: OsmGeometry,
  context: Planting,
): { at: LatLng; key: string }[] {
  const { area, clipBox, taken, blocked } = context;
  const out: { at: LatLng; key: string }[] = [];
  for (const rings of polygonsOf(geometry)) {
    const clipped = clipToBbox({ kind: "polygon", rings }, clipBox);
    if (clipped === undefined || clipped.kind !== "polygon") continue;
    const inside = planarRings(clipped.rings);
    const isFree = ({ at }: { readonly at: LatLng }): boolean =>
      area.owns(at) &&
      insideByParity({ x: at.lng, y: at.lat }, inside) &&
      !blocked(at);
    const spots = gridSpots({ source, key }, rings, clipped.rings, context);
    for (const spot of spots) {
      if (!isFree(spot) || !keepsSpot(source, spot, rings[0])) continue;
      if (source === "wood" || isScattered(source)) {
        taken[source].add(spot.cell);
      }
      out.push(spot);
    }
  }
  return out;
}

/** A tree's form and size from its source and key, in the chosen sizes. */
function treeAt(
  { source, cls: sourceClass }: Source,
  at: LatLng,
  key: string,
): { tree: InventedForestTree; order: number } {
  const cls = isScattered(source)
    ? sourceClass
    : resolvedLeafClass(source, sourceClass, key);
  const order = treeRank(key);
  // DARK TREES between graves: yews and cypresses, narrow and evergreen.
  const leaf: ForestLeaf =
    cls.leafType === "needleleaved" || source === "cemetery"
      ? "needle"
      : cls.leafType === "broadleaved" || source !== "wood"
        ? "broad"
        : unit(key, "needle") < UNTYPED_NEEDLE_SHARE
          ? "needle"
          : "broad";
  const { heightM, widthM } = sizeOf(source, leaf, key);
  const tree: InventedForestTree = {
    at,
    key,
    source:
      source === "tree_row" ? "row" : isScattered(source) ? "wood" : source,
    leaf,
    heightM,
    widthM,
    colourSeed: byteOf(unit(key, "colour")),
    yawRad: stableRotationY(key),
    rank: byteOf(order),
    dither: byteOf(unit(key, "dither")),
  };
  return { tree, order };
}

function sizeOf(
  source: TreeSource,
  leaf: ForestLeaf,
  key: string,
): { heightM: number; widthM: number } {
  const w = unit(key, "w");
  const h = unit(key, "h");
  if (source === "orchard") {
    const heightM = ORCHARD_HEIGHT_M * (0.75 + 0.5 * h);
    return { heightM, widthM: heightM * DEFAULT_CROWN_RATIO };
  }
  const scale =
    source === "tree_row" ? ROW_SCALE : source === "cemetery" ? 0.7 : 1;
  if (leaf === "needle") {
    return {
      widthM: scale * lerp(NEEDLE_WIDTH_M, w),
      heightM: scale * lerp(NEEDLE_HEIGHT_M, h),
    };
  }
  const widthM = scale * lerp(BROAD_WIDTH_M, w);
  return { widthM, heightM: widthM * lerp(BROAD_HEIGHT_RATIO, h) };
}

function lerp(range: readonly [number, number], t: number): number {
  return range[0] + (range[1] - range[0]) * t;
}

function byteOf(u: number): number {
  return Math.min(255, Math.floor(u * 256));
}

/** Packs trees in the tile's frame, sampling the ground at each stored position. */
function packTile(
  key: string,
  centre: LatLng,
  trees: readonly InventedForestTree[],
  heightAt: ForestTileInput["heightAt"],
): ForestTile {
  const frame = enuFrameAt(centre);
  const counts = { wood: 0, orchard: 0, row: 0, clamped: 0 };
  let broadleafCount = 0;
  const fields: ForestTreeFields[] = trees.map((t) => {
    const p = frame.toEnu(t.at);
    // The ground is sampled where the record puts the tree, to the centimetre,
    // so a re-height (which reads the record) gives the same value.
    const x = Math.round(p.x * 100) / 100;
    const y = Math.round(p.y * 100) / 100;
    const stored = frame.toLatLng({ x, y });
    if (t.source !== "hedge") counts[t.source]++;
    if (t.leaf === "broad") broadleafCount++;
    return {
      x,
      y,
      groundM: groundAt(heightAt, stored),
      heightM: t.heightM,
      widthM: t.widthM,
      leaf: t.leaf,
      source: t.source,
      colourSeed: t.colourSeed,
      yawRad: t.yawRad,
      rank: t.rank,
      dither: t.dither,
      slot: 0,
    };
  });
  const packed = packForestTrees(fields);
  counts.clamped = packed.clamped;
  return {
    key,
    centre,
    broadleafCount,
    needleCount: trees.length - broadleafCount,
    words: packed.words,
    counts,
  };
}

function groundAt(heightAt: ForestTileInput["heightAt"], at: LatLng): number {
  const g = heightAt(at.lat, at.lng);
  if (!Number.isFinite(g)) {
    throw new RangeError(
      `heightAt(${at.lat}, ${at.lng}) must be finite, got ${g}`,
    );
  }
  return g;
}

/** Where tree `index` of a tile stands, from its stored position. */
export function forestTreeLatLng(tile: ForestTile, index: number): LatLng {
  const t = decodeForestTree(tile.words, index);
  return enuFrameAt(tile.centre).toLatLng({ x: t.x, y: t.y });
}

/**
 * A copy of `tile` with each tree's ground sampled again (a newer terrain);
 * nothing else changes, and the tile given is untouched.
 */
export function reheightForestTile(
  tile: ForestTile,
  heightAt: ForestTileInput["heightAt"],
): ForestTile {
  if (typeof heightAt !== "function") {
    throw new RangeError("heightAt must be a function");
  }
  const words = tile.words.slice();
  const frame = enuFrameAt(tile.centre);
  const n = forestTreeCount(words);
  for (let k = 0; k < n; k++) {
    const t = decodeForestTree(words, k);
    setForestTreeGround(words, k, groundAt(heightAt, frame.toLatLng(t)));
  }
  return { ...tile, words };
}
