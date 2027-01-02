/**
 * Where tufts of grass and flowers stand round the middle of a city: few and
 * large, close together along paths, fences and tree trunks, loose in the open.
 * The worker places them; the page draws the blocks near its camera
 * (`three/meadow-tufts.ts`).
 *
 * THE SAME TUFTS AT EVERY VISIT: each comes from its own cell of a grid on the
 * Earth, never from the frame of the scene or from the order of the data.
 *
 * @see meadow-tufts.ts.md
 */

import {
  featureKey,
  type LatLng,
  type OsmFeature,
} from "../model/osm-feature.js";
import { isBelowSurface } from "../model/below-surface.js";
import { climateAt, type Climate } from "../region/climate.js";
import { metresPerDegreeAt } from "../spatial/metres-per-degree.js";
import { barrierKind } from "./barriers.js";
import { isBuilding, isBuildingPart } from "./building-heights.js";
import { BUILT_UP_MIN_SHARE, paintBuiltGround } from "./built-up-ground.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { meadowTone } from "./field-parcels.js";
import {
  fillPolygon,
  footprintShares,
  groundClassOf,
  groundTintValue,
  isUnderPaint,
  meadowTintValue,
  paintedPolygons,
  paintOrder,
  polygonAreaM2,
  type EnuBox,
  type GroundClass,
  type GroundTintEntry,
} from "./ground-tint.js";
import { fillPolylineBand, type ByteRaster } from "./raster-band.js";
import { isRoad, roadWidthM } from "./roads.js";
import { coastOf, seaMask } from "./sea.js";
import { clamp01 } from "./srgb.js";
import { mixedBits } from "./stable-jitter.js";
import { isTree } from "./trees.js";

/** Plain buffers: this crosses a worker boundary. */
export interface MeadowTufts {
  /**
   * {@link TUFT_FIELDS} bytes per tuft, block after block: east and north in
   * its block (256ths of its side), the height over the block's lowest tuft
   * in {@link TUFT_HEIGHT_UNIT_M} (low byte first), the kind with the colour of
   * its flowers (`kind + 8 * bloom`), its size, a seed, and the value of its
   * ground in the tint's palette.
   */
  readonly tufts: Uint8Array;
  /**
   * {@link TUFT_BLOCK_FIELDS} numbers per block: the east, height and minus
   * north of its south-west corner at its lowest tuft, how far its tufts go up
   * from there, its first tuft and how many.
   */
  readonly blocks: Float32Array;
}

export const TUFT_FIELDS = 8;
export const TUFT_BLOCK_FIELDS = 6;
/** The side of a block, metres. */
export const TUFT_BLOCK_M = 32;
export const TUFT_HEIGHT_UNIT_M = 0.02;

/** What a tuft is. The page's table of shapes has this order. */
export const TUFT_KIND = {
  /** A short fan of blades. */
  turf: 0,
  /** Long blades that hang over. */
  tall: 1,
  /** Stalks with ears. */
  ears: 2,
  /** Low flowers, as in a lawn. */
  daisy: 3,
  /** Flowers on stalks, as in a meadow. */
  bloom: 4,
  /** Broad leaves. */
  leaf: 5,
} as const;

/**
 * How far from the middle tufts are placed, metres, thinning out from the
 * first number on: a camera far from the user must not see the circle end.
 * The page plants anew when the user moves, and draws no tuft farther than 90 m.
 */
const THIN_M = 200;
const REACH_M = 300;
/** The raster that says what ground is where, metres a texel. */
const TEXEL_M = 0.8;
/** One tuft at most per cell of this side, metres: two texels. */
const CELL_M = 2 * TEXEL_M;
/** The grid's ruler is the one of a band of latitude this high, degrees. */
const BAND_DEG = 0.1;
/** No grid beyond: its columns run together at a pole. */
const MAX_LAT = 85;

/** Free of tufts beside a road, a wall, a rail and water, metres. */
const ROAD_CLEAR_M = 0.3;
const WALL_CLEAR_M = 0.5;
const RAIL_CLEAR_M = 2.2;
const HEDGE_CLEAR_M = 0.7;
/** A texel's centre can be this far from a tuft in it, metres. */
const TEXEL_SLACK_M = TEXEL_M / 2;
/** How far beside a path grass grows thicker, metres: a lot, and a little. */
const EDGE_M = 2.8;
const NEAR_EDGE_M = 6;
const TREE_EDGE_M = 2.1;
const BARRIER_EDGE_M = 1;

/** How thick the grass stands at a place. */
const PULL = { none: 0, near: 1, edge: 2, tree: 3 } as const;

/** What grows on a kind of ground. Shares are per cell. */
interface Growth {
  /** Cells with a tuft in the open. */
  readonly open: number;
  /** Cells with a tuft right beside a path, a fence or a trunk. */
  readonly edge: number;
  /** How much of it is high grass. */
  readonly tall: number;
  /** How much of it flowers where flowers are. */
  readonly bloom: number;
}

const GROWTH: ReadonlyMap<GroundClass, Growth> = new Map<GroundClass, Growth>([
  ["grass", { open: 0.23, edge: 1, tall: 0.15, bloom: 0.5 }],
  ["park", { open: 0.27, edge: 1, tall: 0.25, bloom: 0.55 }],
  ["cemetery", { open: 0.12, edge: 0.6, tall: 0.1, bloom: 0.3 }],
  ["meadow", { open: 0.5, edge: 0.8, tall: 0.75, bloom: 0.65 }],
  ["orchard", { open: 0.3, edge: 0.5, tall: 0.5, bloom: 0.4 }],
  ["scrub", { open: 0.34, edge: 0.5, tall: 0.9, bloom: 0.2 }],
  ["wetland", { open: 0.45, edge: 0.6, tall: 1, bloom: 0.15 }],
]);

/** What a climate does to the grass. */
interface Weather {
  /** What grows where the map names nothing; absent where that is bare. */
  readonly wild?: Growth;
  /** How much of the high grass has gone to seed. */
  readonly ears: number;
  /** Which flowers there are, as places in the page's list of colours. */
  readonly blooms: readonly number[];
}

const WILD: Growth = { open: 0.42, edge: 0.6, tall: 0.55, bloom: 0.5 };
const DRY_WILD: Growth = { open: 0.22, edge: 0.4, tall: 0.9, bloom: 0.2 };
const WHITE = 0;
const YELLOW = 1;
const RED = 2;
const BLUE = 3;
const VIOLET = 4;
const PINK = 5;
const CREAM = 6;
const ORANGE = 7;

const WEATHER: Readonly<Record<Climate, Weather>> = {
  "tropical-wet": { wild: WILD, ears: 0.2, blooms: [WHITE, PINK, ORANGE, RED] },
  "tropical-dry": {
    wild: DRY_WILD,
    ears: 0.8,
    blooms: [YELLOW, ORANGE, PINK, CREAM],
  },
  // NOTHING WILD in a desert and in the ice: what is watered there is mapped.
  desert: { ears: 0.5, blooms: [WHITE, PINK] },
  steppe: { wild: DRY_WILD, ears: 0.8, blooms: [YELLOW, VIOLET, CREAM] },
  mediterranean: {
    wild: DRY_WILD,
    ears: 0.65,
    blooms: [RED, YELLOW, WHITE, VIOLET],
  },
  temperate: {
    wild: WILD,
    ears: 0.45,
    blooms: [WHITE, YELLOW, WHITE, RED, BLUE, VIOLET, YELLOW, PINK],
  },
  continental: {
    wild: WILD,
    ears: 0.5,
    blooms: [WHITE, YELLOW, BLUE, VIOLET, WHITE, ORANGE],
  },
  boreal: { wild: WILD, ears: 0.35, blooms: [WHITE, VIOLET, PINK, CREAM] },
  polar: { ears: 0.3, blooms: [WHITE, CREAM] },
};

export interface BuildMeadowTuftsOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: (position: LatLng) => number;
  /** Nothing is placed outside it. */
  readonly box: EnuBox;
  /** The middle of what is planted, ENU metres: where the user is. */
  readonly centre: EnuPoint;
}

/** Ground the map says nothing of, in the raster: 0 there is bare ground. */
const UNMAPPED = 255;

/** The two rasters: the tint value of soft ground (0: none), and the pull. */
interface Ground {
  readonly soft: ByteRaster;
  readonly pull: ByteRaster;
  readonly box: EnuBox;
}

/** The grid of a band of latitude: how many cells a degree has. */
interface Grid {
  readonly rowsPerDeg: number;
  readonly colsPerDeg: number;
}

function gridAt(band: number): Grid {
  const { north, east } = metresPerDegreeAt((band + 0.5) * BAND_DEG);
  return { rowsPerDeg: north / CELL_M, colsPerDeg: east / CELL_M };
}

const bandOf = (lat: number): number => Math.floor(lat / BAND_DEG);

/** The square that is planted, its corner on a line of the grid. */
function plantedBox(
  { frame, box, centre }: BuildMeadowTuftsOptions,
  grid: Grid,
): EnuBox | undefined {
  const wanted = {
    minX: Math.max(box.minX, centre.x - REACH_M),
    minY: Math.max(box.minY, centre.y - REACH_M),
    maxX: Math.min(box.maxX, centre.x + REACH_M),
    maxY: Math.min(box.maxY, centre.y + REACH_M),
  };
  // ALSO FALSE FOR A NUMBER THAT IS NONE.
  if (!(wanted.maxX > wanted.minX && wanted.maxY > wanted.minY)) {
    return undefined;
  }
  // ON THE GRID, so that the texels lie on the Earth as the cells do: a border
  // between lawn and path falls the same way in every scene.
  const corner = frame.toLatLng({ x: wanted.minX, y: wanted.minY });
  const { x, y } = frame.toEnu({
    lat: Math.floor(corner.lat * grid.rowsPerDeg) / grid.rowsPerDeg,
    lng: Math.floor(corner.lng * grid.colsPerDeg) / grid.colsPerDeg,
  });
  return { ...wanted, minX: x, minY: y };
}

/** Whether any part of a line can lie in the box, `growM` wide. */
function touches(
  line: readonly EnuPoint[],
  box: EnuBox,
  growM: number,
): boolean {
  let [west, east, south, north] = [true, true, true, true];
  for (const { x, y } of line) {
    west &&= x < box.minX - growM;
    east &&= x > box.maxX + growM;
    south &&= y < box.minY - growM;
    north &&= y > box.maxY + growM;
  }
  return !(west || east || south || north);
}

/**
 * The features with a part in the box. IN DEGREES, before anything is put into
 * the scene's metres: a dense city has fifty thousand, and most are far away.
 */
function featuresNear(
  features: readonly OsmFeature[],
  frame: EnuFrame,
  box: EnuBox,
): OsmFeature[] {
  // The widest band round a line, and what the round Earth bends on the way.
  const growM = 20;
  const sw = frame.toLatLng({ x: box.minX - growM, y: box.minY - growM });
  const ne = frame.toLatLng({ x: box.maxX + growM, y: box.maxY + growM });
  const isNear = (line: readonly LatLng[]): boolean => {
    let [west, east, south, north] = [true, true, true, true];
    for (const { lat, lng } of line) {
      west &&= lng < sw.lng;
      east &&= lng > ne.lng;
      south &&= lat < sw.lat;
      north &&= lat > ne.lat;
      if (!(west || east || south || north)) return true;
    }
    return false;
  };
  return features.filter((feature) => {
    if (feature.type === "node") return isNear([feature.position]);
    if (feature.type === "way") return isNear(feature.geometry);
    // ALL ITS LINES TOGETHER: a lake round the box has no line in it.
    return isNear(feature.members.flatMap(({ geometry }) => geometry ?? []));
  });
}

/** The value of each ground that grows something, and what it grows. */
function growthByValue({ wild }: Weather): (Growth | undefined)[] {
  const byValue: (Growth | undefined)[] = [];
  byValue[UNMAPPED] = wild;
  for (const [cls, growth] of GROWTH) byValue[groundTintValue(cls)] = growth;
  const meadow = GROWTH.get("meadow")!;
  for (let tone = 0; tone < 4; tone += 1) {
    byValue[meadowTintValue(tone)] = meadow;
  }
  return byValue;
}

/** How wide a line is kept free, and how far beside that grass grows thick. */
function lineRule(
  feature: OsmFeature,
): { readonly clearM: number; readonly edgeM: number } | undefined {
  if (isRoad(feature)) {
    return {
      clearM: roadWidthM(feature.tags) / 2 + ROAD_CLEAR_M,
      edgeM: EDGE_M,
    };
  }
  if (feature.tags["railway"] !== undefined) {
    return { clearM: RAIL_CLEAR_M, edgeM: 0 };
  }
  const barrier = barrierKind(feature.tags);
  if (barrier === undefined) return undefined;
  return barrier === "hedge"
    ? { clearM: HEDGE_CLEAR_M, edgeM: 0 }
    : { clearM: 0, edgeM: BARRIER_EDGE_M };
}

/** Sorts the features by what they do to the grass. */
function sortedFeatures(
  features: readonly OsmFeature[],
  frame: EnuFrame,
  box: EnuBox,
) {
  const areas: GroundTintEntry[] = [];
  const walls: (readonly (readonly EnuPoint[])[])[] = [];
  const lines: { line: EnuPoint[]; clearM: number; edgeM: number }[] = [];
  const polygonsOf = (feature: OsmFeature) =>
    paintedPolygons(feature, frame).filter(
      (rings) => rings[0] !== undefined && touches(rings[0], box, 0),
    );
  const addArea = (feature: OsmFeature) => {
    const cls = groundClassOf(feature.tags);
    if (cls === undefined || isUnderPaint(feature, cls)) return;
    const polygons = polygonsOf(feature);
    const areaM2 = polygons.reduce((sum, p) => sum + polygonAreaM2(p), 0);
    areas.push({ key: featureKey(feature), cls, areaM2, polygons });
  };
  const addLine = (feature: OsmFeature) => {
    const rule = feature.type === "way" ? lineRule(feature) : undefined;
    if (feature.type !== "way" || rule === undefined) return;
    const line = feature.geometry.map((p) => frame.toEnu(p));
    if (touches(line, box, rule.clearM + NEAR_EDGE_M)) {
      lines.push({ line, ...rule });
    }
  };
  for (const feature of features) {
    if (feature.type === "node") continue;
    addArea(feature);
    if (isBelowSurface(feature)) continue;
    if (isBuilding(feature) || isBuildingPart(feature)) {
      walls.push(...polygonsOf(feature));
    } else {
      addLine(feature);
    }
  }
  const trees = features.flatMap((feature) =>
    feature.type === "node" && isTree(feature)
      ? [frame.toEnu(feature.position)]
      : [],
  );
  return { areas: paintOrder(areas), walls, lines, trees };
}

/** Takes the open sea and the yards between houses off the unmapped ground. */
function clearUnmapped(
  soft: ByteRaster,
  box: EnuBox,
  coast: ReturnType<typeof coastOf>,
  features: readonly OsmFeature[],
  frame: EnuFrame,
): void {
  const { data, width, height } = soft;
  const middles = (from: number, length: number) =>
    Float64Array.from({ length }, (_, i) => from + (i + 0.5) * TEXEL_M);
  const sea = seaMask(
    coast,
    middles(box.minX, width),
    middles(box.minY, height),
  );
  sea?.forEach((isSea, i) => {
    if (isSea === 1 && data[i] === UNMAPPED) data[i] = 0;
  });
  const over = new Uint8Array(256);
  over[UNMAPPED] = 1;
  paintBuiltGround(data, soft, footprintShares(box, features, frame), {
    value: 0,
    minShare: BUILT_UP_MIN_SHARE,
    over,
  });
}

function groundOf(
  features: readonly OsmFeature[],
  frame: EnuFrame,
  box: EnuBox,
): Ground {
  const width = Math.ceil((box.maxX - box.minX) / TEXEL_M);
  const height = Math.ceil((box.maxY - box.minY) / TEXEL_M);
  const raster = (): ByteRaster => ({
    data: new Uint8Array(width * height),
    width,
    height,
    texelM: TEXEL_M,
    originX: box.minX,
    originY: box.minY,
  });
  const [soft, pull] = [raster(), raster()];
  soft.data.fill(UNMAPPED);
  const fill = (rings: readonly (readonly EnuPoint[])[], value: number) => {
    fillPolygon(soft.data, soft, box, rings, (data, r, c0, c1) => {
      data.fill(value, r * width + c0, r * width + c1 + 1);
    });
  };
  const near = featuresNear(features, frame, box);
  const { areas, walls, lines, trees } = sortedFeatures(near, frame, box);
  for (const { key, cls, polygons } of areas) {
    polygons.forEach((rings, i) => {
      // THE TONE OF THE PAINT UNDER IT: a tuft wears the colour of its meadow.
      fill(
        rings,
        cls === "meadow"
          ? meadowTintValue(meadowTone(key, i))
          : groundTintValue(cls),
      );
      // A tuft leans over the edge of its own texel, and not into a pond.
      if (cls !== "water") return;
      for (const ring of rings) {
        fillPolylineBand(soft, ring, true, WALL_CLEAR_M + TEXEL_SLACK_M, 0);
      }
    });
  }
  // ALL OF THEM: the coast says on which side the sea is from far away.
  const coast = coastOf(features, frame);
  clearUnmapped(soft, box, coast, near, frame);
  // THE WIDE BANDS FIRST, so that the strong pull beside one path stays where
  // the weak one of the next crosses it.
  for (const { line, clearM, edgeM } of lines) {
    if (edgeM !== EDGE_M) continue;
    fillPolylineBand(pull, line, false, clearM + NEAR_EDGE_M, PULL.near);
  }
  for (const { line, clearM, edgeM } of lines) {
    fillPolylineBand(pull, line, false, clearM + edgeM, PULL.edge);
  }
  for (const { x, y } of trees) {
    const ends = [
      { x: x - 0.01, y },
      { x: x + 0.01, y },
    ];
    fillPolylineBand(pull, ends, false, TREE_EDGE_M, PULL.tree);
  }
  for (const rings of walls) {
    fill(rings, 0);
    for (const ring of rings) {
      fillPolylineBand(soft, ring, true, WALL_CLEAR_M + TEXEL_SLACK_M, 0);
    }
  }
  for (const { line, clearM } of lines) {
    if (clearM === 0) continue;
    fillPolylineBand(soft, line, false, clearM + TEXEL_SLACK_M, 0);
  }
  return { soft, pull, box };
}

/** A number in [0, 1) of a cell: the same everywhere and every time. */
const cellRandom = (row: number, col: number, salt: number): number =>
  mixedBits(
    Math.imul(row, 0x9e3779b1) ^
      Math.imul(col, 0x85ebca6b) ^
      Math.imul(salt, 0xcc9e2d51),
  );

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Soft noise in [0, 1) over the grid, `cells` of it from one value to the next. */
function patches(
  row: number,
  col: number,
  cells: number,
  salt: number,
): number {
  const [r, c] = [row / cells, col / cells];
  const [r0, c0] = [Math.floor(r), Math.floor(c)];
  const [u, v] = [smooth(r - r0), smooth(c - c0)];
  const south =
    cellRandom(r0, c0, salt) * (1 - v) + cellRandom(r0, c0 + 1, salt) * v;
  const north =
    cellRandom(r0 + 1, c0, salt) * (1 - v) +
    cellRandom(r0 + 1, c0 + 1, salt) * v;
  return south * (1 - u) + north * u;
}

const isBeside = (pull: number): boolean =>
  pull === PULL.edge || pull === PULL.tree;

/** The share of cells with a tuft where the noise of the clumps is `clump`. */
function shareOf(growth: Growth, pull: number, clump: number): number {
  if (isBeside(pull)) return growth.edge * (0.6 + 0.4 * clump);
  const open = growth.open * (pull === PULL.near ? 1.7 : 1);
  return Math.min(growth.edge, open) * (0.25 + 2.4 * clump * clump);
}

/** The flowers of a cell: ONE OR TWO COLOURS in a patch, others in the next. */
function bloomOf(blooms: readonly number[], row: number, col: number): number {
  const patch = [Math.floor(row / 23), Math.floor(col / 23)] as const;
  const second = cellRandom(row, col, 6) < 0.3 ? 8 : 7;
  return blooms[Math.floor(cellRandom(...patch, second) * blooms.length)]!;
}

/** What grows in a cell, with the colour of its flowers. */
function kindOf(
  growth: Growth,
  { ears, blooms }: Weather,
  pull: number,
  row: number,
  col: number,
): number {
  const tall = growth.tall + (pull === PULL.tree ? 0.45 : 0);
  const isHigh = cellRandom(row, col, 4) < tall;
  const pick = cellRandom(row, col, 3);
  const flowers = clamp01((patches(row, col, 9, 5) - 0.45) / 0.25);
  if (pick < growth.bloom * flowers) {
    const kind = isHigh ? TUFT_KIND.bloom : TUFT_KIND.daisy;
    return kind + 8 * bloomOf(blooms, row, col);
  }
  if (isBeside(pull) && pick > 0.84) return TUFT_KIND.leaf;
  if (!isHigh) return TUFT_KIND.turf;
  const isRipe = 0.3 + 0.4 * patches(row, col, 11, 10) < ears;
  return isRipe && pick < 0.75 ? TUFT_KIND.ears : TUFT_KIND.tall;
}

/** The kind and size of the tuft of a cell, or undefined for a bare one. */
function tuftOf(
  growth: Growth,
  weather: Weather,
  pull: number,
  row: number,
  col: number,
  thin: number,
): { readonly kind: number; readonly size: number } | undefined {
  // CLUMPS AND GAPS: even spread over a lawn reads as a pattern at once.
  const clump = clamp01((patches(row, col, 6, 1) - 0.3) / 0.45);
  const share = shareOf(growth, pull, clump) * thin;
  if (cellRandom(row, col, 2) >= share) return undefined;
  return {
    kind: kindOf(growth, weather, pull, row, col),
    size: 0.25 + 0.5 * cellRandom(row, col, 9) + 0.25 * clump,
  };
}

/** A tuft before it is packed. */
interface Placed {
  readonly x: number;
  readonly y: number;
  readonly h: number;
  readonly kind: number;
  readonly size: number;
  readonly seed: number;
  readonly value: number;
}

/** What `plantCell` needs of the whole planting. */
interface Planting {
  readonly ground: Ground;
  readonly options: BuildMeadowTuftsOptions;
  readonly weather: Weather;
  readonly growths: readonly (Growth | undefined)[];
}

/** Where a place lies in a raster's data; undefined outside it. */
function texelAt(
  { width, height, originX, originY }: ByteRaster,
  x: number,
  y: number,
): number | undefined {
  const c = Math.floor((x - originX) / TEXEL_M);
  const r = Math.floor((y - originY) / TEXEL_M);
  const isInside = c >= 0 && r >= 0 && c < width && r < height;
  return isInside ? r * width + c : undefined;
}

/** The tuft that stands at `at`, in the cell of this row and column. */
function plantCell(
  { ground, options, weather, growths }: Planting,
  at: LatLng,
  row: number,
  col: number,
): Placed | undefined {
  const { soft, pull } = ground;
  const { frame, centre, groundHeightM } = options;
  const { x, y } = frame.toEnu(at);
  const away = Math.hypot(x - centre.x, y - centre.y);
  const texel = texelAt(soft, x, y);
  if (texel === undefined || away >= REACH_M) return undefined;
  const value = soft.data[texel]!;
  const growth = growths[value];
  if (growth === undefined) return undefined;
  const thin = Math.min(1, (REACH_M - away) / (REACH_M - THIN_M));
  const tuft = tuftOf(growth, weather, pull.data[texel]!, row, col, thin);
  if (tuft === undefined) return undefined;
  const h = groundHeightM?.(at) ?? 0;
  // ONE BAD NUMBER would spoil the whole block.
  if (!Number.isFinite(h)) return undefined;
  const seed = Math.floor(cellRandom(row, col, 13) * 256);
  // The paint's own value of ground no area names is 0.
  return { x, y, h, ...tuft, seed, value: value === UNMAPPED ? 0 : value };
}

/** Calls `put` for each tuft of one band of latitude. */
function plantBand(
  band: number,
  planting: Planting,
  put: (tuft: Placed) => void,
): void {
  const { box } = planting.ground;
  const { frame } = planting.options;
  const { rowsPerDeg, colsPerDeg } = gridAt(band);
  const sw = frame.toLatLng({ x: box.minX, y: box.minY });
  const ne = frame.toLatLng({ x: box.maxX, y: box.maxY });
  const south = Math.max(sw.lat, band * BAND_DEG);
  const north = Math.min(ne.lat, (band + 1) * BAND_DEG);
  const [r0, r1] = [
    Math.floor(south * rowsPerDeg),
    Math.ceil(north * rowsPerDeg),
  ];
  const [c0, c1] = [
    Math.floor(sw.lng * colsPerDeg),
    Math.ceil(ne.lng * colsPerDeg),
  ];
  for (let row = r0; row <= r1; row += 1) {
    for (let col = c0; col <= c1; col += 1) {
      const at = {
        lat: (row + 0.1 + 0.8 * cellRandom(row, col, 11)) / rowsPerDeg,
        lng: (col + 0.1 + 0.8 * cellRandom(row, col, 12)) / colsPerDeg,
      };
      if (bandOf(at.lat) !== band) continue;
      const tuft = plantCell(planting, at, row, col);
      if (tuft !== undefined) put(tuft);
    }
  }
}

function pack(blocks: ReadonlyMap<string, readonly Placed[]>): MeadowTufts {
  const all = [...blocks.values()];
  const count = all.reduce((sum, { length }) => sum + length, 0);
  const tufts = new Uint8Array(count * TUFT_FIELDS);
  const heads = new Float32Array(all.length * TUFT_BLOCK_FIELDS);
  let first = 0;
  all.forEach((placed, i) => {
    const corner = (v: number): number =>
      Math.floor(v / TUFT_BLOCK_M) * TUFT_BLOCK_M;
    const [west, south] = [corner(placed[0]!.x), corner(placed[0]!.y)];
    let [low, high] = [Infinity, -Infinity];
    for (const { h } of placed) {
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
    heads.set(
      [west, low, -south, high - low, first, placed.length],
      i * TUFT_BLOCK_FIELDS,
    );
    placed.forEach(({ x, y, h, kind, size, seed, value }, k) => {
      const up = Math.min(65535, Math.round((h - low) / TUFT_HEIGHT_UNIT_M));
      tufts.set(
        [
          Math.floor(((x - west) / TUFT_BLOCK_M) * 256),
          Math.floor(((y - south) / TUFT_BLOCK_M) * 256),
          up & 0xff,
          up >> 8,
          kind,
          Math.round(size * 255),
          seed,
          value,
        ],
        (first + k) * TUFT_FIELDS,
      );
    });
    first += placed.length;
  });
  return { tufts, blocks: heads };
}

/** Plants the soft ground of `features` round `options.centre`. */
export function buildMeadowTufts(
  features: readonly OsmFeature[],
  options: BuildMeadowTuftsOptions,
): MeadowTufts {
  const { frame } = options;
  const blocks = new Map<string, Placed[]>();
  const middle = frame.toLatLng(options.centre);
  const box =
    Math.abs(middle.lat) < MAX_LAT
      ? plantedBox(options, gridAt(bandOf(middle.lat)))
      : undefined;
  if (box === undefined) return pack(blocks);
  const weather = WEATHER[climateAt(middle)];
  const planting = {
    ground: groundOf(features, frame, box),
    options,
    weather,
    growths: growthByValue(weather),
  };
  const [from, to] = [box.minY, box.maxY].map((y) =>
    bandOf(frame.toLatLng({ x: 0, y }).lat),
  );
  for (let band = from!; band <= to!; band += 1) {
    plantBand(band, planting, (tuft) => {
      const cell = (v: number): number => Math.floor(v / TUFT_BLOCK_M);
      const key = `${cell(tuft.x)},${cell(tuft.y)}`;
      const block = blocks.get(key);
      if (block === undefined) blocks.set(key, [tuft]);
      else block.push(tuft);
    });
  }
  return pack(blocks);
}
