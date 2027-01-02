/**
 * Where grass grows, a metre at a time, and how high the ground is there: what
 * a page needs to plant blades round its camera. Lawns, parks, meadows and
 * heaths of the map, without the houses, paths, tracks, walls, water and beds
 * on them.
 *
 * ONE GUESS: ground that nobody mapped has open grass where the climate is a
 * green one and no houses stand close. Everywhere else it stays bare.
 *
 * @see grass-cover.ts.md
 */

import { isBelowSurface } from "../model/below-surface.js";
import {
  featureKey,
  type LatLng,
  type OsmFeature,
  type OsmTags,
} from "../model/osm-feature.js";
import { climateAt, drynessAt } from "../region/climate.js";
import { barrierKind, resolveBarrier } from "./barriers.js";
import { isBridgeWay } from "./bridge-decks.js";
import { isBuilding, isBuildingPart } from "./building-heights.js";
import { BUILT_UP_MIN_SHARE, paintBuiltGround } from "./built-up-ground.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import {
  fillPolygon,
  footprintShares,
  groundClassOf,
  isPedestrianArea,
  paintedPolygons,
  paintOrder,
  polygonAreaM2,
  type EnuBox,
  type GroundTintEntry,
} from "./ground-tint.js";
import { isRailTrack } from "./rail-tracks.js";
import { fillPolylineBand, type ByteRaster } from "./raster-band.js";
import {
  PAVEMENT_GAP_M,
  PAVEMENT_WIDTH_M,
  pavementSides,
} from "./pavements.js";
import { isRoad, roadWidthM } from "./roads.js";
import { coastOf, seaMask } from "./sea.js";

/** What grows on a metre of ground; 0 is nothing. */
export const GRASS_KIND = Object.freeze({
  lawn: 1,
  park: 2,
  meadow: 3,
  rough: 4,
  open: 5,
});

/** Mapped, and not as grass. In the work only: the result says 0. */
const BARE = 255;

/** Unmapped ground is green up to this dryness, 0 to 1. */
const GREEN_DRYNESS = 0.35;
/** From this dryness on, a mapped grassland is tufts on bare soil. */
const TUFTS_DRYNESS = 0.6;

/** The side of a tile, metres, and its metres in all. */
export const GRASS_TILE_M = 32;
const TILE_CELLS = GRASS_TILE_M * GRASS_TILE_M;

/** Metres between two heights, and the heights along a tile's side. */
const HEIGHT_STEP_M = 4;
const HEIGHT_POSTS = GRASS_TILE_M / HEIGHT_STEP_M + 1;

/**
 * Free beside a path, a wall and a house, metres. A metre counts by its
 * middle, so half its diagonal (0.71) keeps all of it off.
 */
const CLEAR_M = 0.75;
/** Free beside the middle of a railway track, metres: its bed. */
const RAIL_CLEAR_M = 2.4;

/** The mesh of degrees the lattice is counted from: about 5 km. */
const ANCHOR_DEG = 0.05;

/** Plain buffers: this crosses a worker boundary. */
export interface GrassCover {
  /** ENU metres of the south-west corner of tile 0. */
  readonly originX: number;
  readonly originY: number;
  /**
   * That corner in whole metres of a lattice that is fixed to the Earth: who
   * seeds by it plants the same blade wherever the scene begins.
   */
  readonly latticeX: number;
  readonly latticeY: number;
  /** How dry the place is, 0 to 1 (`drynessAt`). */
  readonly dryness: number;
  readonly cols: number;
  readonly rows: number;
  /**
   * Per tile, row 0 the south: 0 for bare ground, minus a kind where all of it
   * is that kind, else 1 more than the number of its block in `cells`.
   */
  readonly tiles: Int32Array;
  /** Blocks of a kind per metre, row 0 the south. */
  readonly cells: Uint8Array;
  /** Per tile the number of its block in `heights`; -1 for bare ground. */
  readonly heightOf: Int32Array;
  /** Blocks of heights every 4 m, both edges included. */
  readonly heights: Float32Array;
}

export interface BuildGrassCoverOptions {
  readonly frame: EnuFrame;
  /** Ground elevation at a position, metres. Absent: flat at 0. */
  readonly groundHeightM?: (position: LatLng) => number;
  /** Grass is worked out for the tiles that touch it. */
  readonly box: EnuBox;
}

/** Whether the tags name a ground that is not grown soil. */
const isPavedOrRoof = (tags: OsmTags): boolean =>
  (tags["surface"] ?? "grass") !== "grass" ||
  tags["garden:type"] === "roof_garden";

/** The kind of grass an area's tags ask for, `BARE` for none. */
function grassKindOf(tags: OsmTags, dryness: number): number {
  if (isPavedOrRoof(tags)) return BARE;
  if (tags["natural"] === "heath") return GRASS_KIND.rough;
  return paintedKindOf(tags, dryness);
}

/** The kind that grows on the ground the map paints for these tags. */
function paintedKindOf(tags: OsmTags, dryness: number): number {
  const { landuse, leisure } = tags;
  switch (groundClassOf(tags)) {
    case "grass":
    case "cemetery":
      return GRASS_KIND.lawn;
    case "park":
      return leisure === "park" || leisure === "garden"
        ? GRASS_KIND.park
        : BARE;
    case "meadow":
      return dryness < TUFTS_DRYNESS ? GRASS_KIND.meadow : GRASS_KIND.rough;
    case "orchard":
      // A VINEYARD has the same paint, and bare soil under its rows.
      return landuse === "orchard" ? GRASS_KIND.meadow : BARE;
    default:
      return BARE;
  }
}

/** Ground without a paint of its own on which no grass grows. */
const isBareArea = (t: OsmTags): boolean =>
  t["landuse"] === "flowerbed" ||
  t["garden:type"] === "flowerbed" ||
  t["natural"] === "shrubbery" ||
  t["natural"] === "bare_rock" ||
  t["natural"] === "scree" ||
  t["natural"] === "shingle" ||
  t["golf"] === "bunker" ||
  t["amenity"] === "fountain" ||
  isPedestrianArea(t);

/** The work in hand: one byte a metre, and which tiles hold any grass. */
interface Field extends ByteRaster {
  readonly box: EnuBox;
  readonly dryness: number;
}

const boxOf = (points: readonly EnuPoint[], growM = 0): EnuBox => {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return {
    minX: minX - growM,
    minY: minY - growM,
    maxX: maxX + growM,
    maxY: maxY + growM,
  };
};

const meet = (a: EnuBox, b: EnuBox): boolean =>
  a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;

/** South, west, north and east, degrees. */
type Degrees = readonly [number, number, number, number];

/** The box of a way or a relation in degrees, the cheapest thing to ask. */
function degreesOf(feature: OsmFeature): Degrees {
  let [south, west, north, east] = [Infinity, Infinity, -Infinity, -Infinity];
  const take = (line: readonly LatLng[] | undefined): void => {
    for (const { lat, lng } of line ?? []) {
      if (lat < south) south = lat;
      if (lat > north) north = lat;
      if (lng < west) west = lng;
      if (lng > east) east = lng;
    }
  };
  if (feature.type === "way") take(feature.geometry);
  if (feature.type === "relation") {
    for (const { geometry } of feature.members) take(geometry);
  }
  return [south, west, north, east];
}

const overlap = (a: Degrees, b: Degrees): boolean =>
  a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/**
 * The features that reach into the field: most of a city does not, and turning
 * it into metres to see that is most of a build.
 */
function nearby(
  features: readonly OsmFeature[],
  frame: EnuFrame,
  box: EnuBox,
): OsmFeature[] {
  const sw = frame.toLatLng({ x: box.minX, y: box.minY });
  const ne = frame.toLatLng({ x: box.maxX, y: box.maxY });
  // ACROSS 180 DEGREES no order holds: such a field asks for every longitude.
  const field: Degrees =
    sw.lng > ne.lng
      ? [sw.lat, -180, ne.lat, 180]
      : [sw.lat, sw.lng, ne.lat, ne.lng];
  return features.filter(
    (f) =>
      f.type !== "node" && overlap(degreesOf(f), field) && !isBelowSurface(f),
  );
}

/** Which tiles hold any grass: most of a city does not, and is skipped. */
function greenTiles(field: Field): (of: EnuBox) => boolean {
  const cols = field.width / GRASS_TILE_M;
  const rows = field.height / GRASS_TILE_M;
  const isGreen = new Uint8Array(cols * rows);
  for (let y = 0; y < field.height; y += 1) {
    const row = Math.floor(y / GRASS_TILE_M) * cols;
    for (let col = 0; col < cols; col += 1) {
      if (isGreen[row + col] === 1) continue;
      const from = y * field.width + col * GRASS_TILE_M;
      for (let i = from; i < from + GRASS_TILE_M; i += 1) {
        if (field.data[i] !== 0) isGreen[row + col] = 1;
      }
    }
  }
  const tile = (v: number, last: number): number =>
    Math.min(last, Math.max(0, Math.floor(v / GRASS_TILE_M)));
  return (of) => {
    if (!meet(of, field.box)) return false;
    const c1 = tile(of.maxX - field.originX, cols - 1);
    const r1 = tile(of.maxY - field.originY, rows - 1);
    for (let r = tile(of.minY - field.originY, rows - 1); r <= r1; r += 1) {
      for (let c = tile(of.minX - field.originX, cols - 1); c <= c1; c += 1) {
        if (isGreen[r * cols + c] === 1) return true;
      }
    }
    return false;
  };
}

function fill(
  field: Field,
  rings: readonly (readonly EnuPoint[])[],
  kind: number,
): void {
  fillPolygon(field.data, field, field.box, rings, (data, r, c0, c1) => {
    data.fill(kind, r * field.width + c0, r * field.width + c1 + 1);
  });
}

/** The areas in the order of the ground's paint, each with its grass. */
function paintAreas(
  field: Field,
  features: readonly OsmFeature[],
  frame: EnuFrame,
): void {
  const kinds = new Map<string, number>();
  const entries: GroundTintEntry[] = [];
  for (const feature of features) {
    const cls = groundClassOf(feature.tags);
    if (cls === undefined) continue;
    const polygons = paintedPolygons(feature, frame).filter((rings) =>
      meet(boxOf(rings[0] ?? []), field.box),
    );
    if (polygons.length === 0) continue;
    const key = featureKey(feature);
    kinds.set(key, grassKindOf(feature.tags, field.dryness));
    const areaM2 = polygons.reduce((sum, p) => sum + polygonAreaM2(p), 0);
    entries.push({ key, cls, areaM2, polygons });
  }
  for (const { key, polygons } of paintOrder(entries)) {
    for (const rings of polygons) fill(field, rings, kinds.get(key) ?? BARE);
  }
}

/**
 * Keeps the guess off the pavements a street's tags ask for. BEFORE the areas:
 * where one is mapped beside the street, the drawn pavement gives way too.
 */
function pavePavements(
  field: Field,
  features: readonly OsmFeature[],
  frame: EnuFrame,
): void {
  for (const feature of features) {
    if (feature.type !== "way" || !isRoad(feature)) continue;
    if (!pavementSides(feature.tags).includes("yes")) continue;
    const isSeparate = ["", ":both", ":left", ":right"].some(
      (side) => feature.tags[`sidewalk${side}`] === "separate",
    );
    const widthM = isSeparate ? PAVEMENT_GAP_M : PAVEMENT_WIDTH_M;
    const line = feature.geometry.map((p) => frame.toEnu(p));
    const halfM = roadWidthM(feature.tags) / 2 + widthM + CLEAR_M;
    fillPolylineBand(field, line, false, halfM, BARE);
  }
}

/** Open grass on what is still unmapped, clear of the sea and of houses. */
function guessOpenGrass(
  field: Field,
  features: readonly OsmFeature[],
  frame: EnuFrame,
): void {
  const { data, width, height, originX, originY } = field;
  const isGreen =
    field.dryness <= GREEN_DRYNESS && climateAt(frame.origin) !== "polar";
  if (!isGreen || !data.includes(0)) return;
  const centres = (from: number, length: number) =>
    Float64Array.from({ length }, (_, i) => from + i + 0.5);
  const sea = seaMask(
    coastOf(features, frame),
    centres(originX, width),
    centres(originY, height),
  );
  sea?.forEach((isSea, i) => {
    if (isSea === 1) data[i] = BARE;
  });
  // BY THE PAINT'S OWN RULE: what it paints as homes is no meadow.
  const over = new Uint8Array(256);
  over[0] = 1;
  paintBuiltGround(data, field, footprintShares(field.box, features, frame), {
    value: BARE,
    minShare: BUILT_UP_MIN_SHARE,
    over,
  });
  for (let i = 0; i < data.length; i += 1) {
    if (data[i] === 0) data[i] = GRASS_KIND.open;
  }
}

/** Half the width a line keeps free of grass, metres; 0 for none. */
function clearHalfM(feature: OsmFeature): number {
  // A BRIDGE stands over its grass.
  if (isBridgeWay(feature)) return 0;
  if (isRoad(feature)) return roadWidthM(feature.tags) / 2 + CLEAR_M;
  if (isRailTrack(feature)) return RAIL_CLEAR_M + CLEAR_M;
  if (barrierKind(feature.tags) !== undefined) {
    return resolveBarrier(feature.tags).thicknessM / 2 + CLEAR_M;
  }
  return 0;
}

/** Takes the grass from under everything that stands or lies on it. */
function clearThings(
  field: Field,
  features: readonly OsmFeature[],
  frame: EnuFrame,
): void {
  const isGreen = greenTiles(field);
  for (const feature of features) {
    const isHouse = isBuilding(feature) || isBuildingPart(feature);
    if (isHouse || isBareArea(feature.tags)) {
      clearArea(field, paintedPolygons(feature, frame), isGreen);
    } else if (feature.type === "way") {
      clearLine(field, feature, frame, isGreen);
    }
  }
}

/** Clears each polygon and a strip along its edges. */
function clearArea(
  field: Field,
  polygons: ReturnType<typeof paintedPolygons>,
  isGreen: (box: EnuBox) => boolean,
): void {
  for (const rings of polygons) {
    if (!isGreen(boxOf(rings[0] ?? [], CLEAR_M))) continue;
    fill(field, rings, 0);
    for (const ring of rings) fillPolylineBand(field, ring, true, CLEAR_M, 0);
  }
}

/** Clears both sides of a line that keeps grass away. */
function clearLine(
  field: Field,
  way: OsmFeature & { readonly type: "way" },
  frame: EnuFrame,
  isGreen: (box: EnuBox) => boolean,
): void {
  const halfM = clearHalfM(way);
  if (halfM === 0) return;
  const line = way.geometry.map((p) => frame.toEnu(p));
  if (isGreen(boxOf(line, halfM))) {
    fillPolylineBand(field, line, false, halfM, 0);
  }
}

/** A tile's metres, or the one kind they all are. */
function tileOf(field: Field, col: number, row: number): Uint8Array | number {
  const first = (row * field.width + col) * GRASS_TILE_M;
  const kind = field.data[first]!;
  let isOne = true;
  for (let r = 0; r < GRASS_TILE_M && isOne; r += 1) {
    const from = first + r * field.width;
    for (let c = 0; c < GRASS_TILE_M && isOne; c += 1) {
      isOne = field.data[from + c] === kind;
    }
  }
  if (isOne) return kind;
  const cells = new Uint8Array(TILE_CELLS);
  for (let r = 0; r < GRASS_TILE_M; r += 1) {
    const from = first + r * field.width;
    cells.set(field.data.subarray(from, from + GRASS_TILE_M), r * GRASS_TILE_M);
  }
  return cells;
}

/** The blocks one after the other. */
function joined(blocks: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(blocks.length * TILE_CELLS);
  blocks.forEach((block, i) => all.set(block, i * TILE_CELLS));
  return all;
}

/** Works out the grass of `features` in the box, every feature once. */
export function buildGrassCover(
  features: readonly OsmFeature[],
  { frame, groundHeightM, box }: BuildGrassCoverOptions,
): GrassCover {
  const { lat, lng } = frame.origin;
  const anchor = frame.toEnu({
    lat: Math.round(lat / ANCHOR_DEG) * ANCHOR_DEG,
    lng: Math.round(lng / ANCHOR_DEG) * ANCHOR_DEG,
  });
  const before = (v: number): number =>
    Math.floor(v / GRASS_TILE_M) * GRASS_TILE_M;
  const latticeX = before(box.minX - anchor.x);
  const latticeY = before(box.minY - anchor.y);
  const originX = anchor.x + latticeX;
  const originY = anchor.y + latticeY;
  const cols = Math.ceil((box.maxX - originX) / GRASS_TILE_M);
  const rows = Math.ceil((box.maxY - originY) / GRASS_TILE_M);
  if (!(cols > 0 && rows > 0 && Number.isFinite(cols * rows))) {
    throw new RangeError("grass needs a finite box that is not empty");
  }
  const [width, height] = [cols * GRASS_TILE_M, rows * GRASS_TILE_M];
  const field: Field = {
    data: new Uint8Array(width * height),
    dryness: drynessAt(frame.origin),
    width,
    height,
    texelM: 1,
    originX,
    originY,
    box: {
      minX: originX,
      minY: originY,
      maxX: originX + width,
      maxY: originY + height,
    },
  };
  const near = nearby(features, frame, field.box);
  pavePavements(field, near, frame);
  paintAreas(field, near, frame);
  guessOpenGrass(field, near, frame);
  field.data.forEach((kind, i) => {
    if (kind === BARE) field.data[i] = 0;
  });
  clearThings(field, near, frame);

  const tiles = new Int32Array(cols * rows);
  const heightOf = new Int32Array(cols * rows).fill(-1);
  const blocks: Uint8Array[] = [];
  const heights: number[] = [];
  for (let t = 0; t < tiles.length; t += 1) {
    const [col, row] = [t % cols, Math.floor(t / cols)];
    const tile = tileOf(field, col, row);
    if (tile === 0) continue;
    tiles[t] = typeof tile === "number" ? -tile : blocks.push(tile);
    heightOf[t] = heights.length / HEIGHT_POSTS ** 2;
    for (let i = 0; i < HEIGHT_POSTS ** 2; i += 1) {
      const x =
        originX + col * GRASS_TILE_M + (i % HEIGHT_POSTS) * HEIGHT_STEP_M;
      const y =
        originY +
        row * GRASS_TILE_M +
        Math.floor(i / HEIGHT_POSTS) * HEIGHT_STEP_M;
      heights.push(groundHeightM?.(frame.toLatLng({ x, y })) ?? 0);
    }
  }
  return {
    originX,
    originY,
    latticeX,
    latticeY,
    dryness: field.dryness,
    cols,
    rows,
    tiles,
    cells: joined(blocks),
    heightOf,
    heights: Float32Array.from(heights),
  };
}

/** The tile of a place, or -1 outside of them all. */
function tileAt(cover: GrassCover, x: number, y: number): number {
  const col = Math.floor((x - cover.originX) / GRASS_TILE_M);
  const row = Math.floor((y - cover.originY) / GRASS_TILE_M);
  const isInside = col >= 0 && row >= 0 && col < cover.cols && row < cover.rows;
  return isInside ? row * cover.cols + col : -1;
}

/** What grows at a place, ENU metres; 0 for nothing and outside the cover. */
export function grassAt(cover: GrassCover, x: number, y: number): number {
  const tile = cover.tiles[tileAt(cover, x, y)] ?? 0;
  if (tile <= 0) return tile === 0 ? 0 : -tile;
  const col = Math.floor(x - cover.originX) % GRASS_TILE_M;
  const row = Math.floor(y - cover.originY) % GRASS_TILE_M;
  return cover.cells[(tile - 1) * TILE_CELLS + row * GRASS_TILE_M + col]!;
}

/**
 * The height of the ground at a place, metres, between the four samples round
 * it; 0 where no grass grows within its tile.
 */
export function grassHeightAt(cover: GrassCover, x: number, y: number): number {
  const block = cover.heightOf[tileAt(cover, x, y)] ?? -1;
  if (block < 0) return 0;
  const u = ((x - cover.originX) % GRASS_TILE_M) / HEIGHT_STEP_M;
  const v = ((y - cover.originY) % GRASS_TILE_M) / HEIGHT_STEP_M;
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const at = block * HEIGHT_POSTS ** 2 + j * HEIGHT_POSTS + i;
  const { heights } = cover;
  const south = heights[at]! * (i + 1 - u) + heights[at + 1]! * (u - i);
  const above = at + HEIGHT_POSTS;
  const north = heights[above]! * (i + 1 - u) + heights[above + 1]! * (u - i);
  return south * (j + 1 - v) + north * (v - j);
}
