/**
 * Rows of small gravestones in the cemeteries of a map that names hardly any
 * grave: along the direction of the cemetery's own paths, close to them and
 * clear of paths, houses, trees and water. Every stone differs a little and is
 * the same at every visit.
 *
 * PLAIN FORMS ONLY. Where the map names a religion or a war cemetery the form
 * follows it, else it is the simplest upright stone. No writing, no symbol.
 *
 * @see graves.ts.md
 */

import {
  featureKey,
  type LatLng,
  type OsmFeature,
  type OsmTags,
} from "../model/osm-feature.js";
import { isBelowSurface } from "../model/below-surface.js";
import { metresPerDegreeAt } from "../spatial/metres-per-degree.js";
import { minMaxOf } from "../utils/min-max.js";
import { isBuilding, isBuildingPart } from "./building-heights.js";
import { enuFrameAt, type EnuFrame, type EnuPoint } from "./enu.js";
import {
  enuPolygons,
  paintedPolygons,
  fillPolygon,
  groundClassOf,
  type EnuBox,
  type GroundClass,
} from "./ground-tint.js";
import { isInBox } from "./near-details.js";
import { fillPolylineBand, type ByteRaster } from "./raster-band.js";
import { isRoad, roadWidthM } from "./roads.js";
import { fitRect } from "./sports-marks.js";
import { mixedBits, stableHash } from "./stable-jitter.js";
import { isTree } from "./trees.js";

/** Plain buffers: this crosses a worker boundary. */
export interface Graves {
  /** East, up, minus north and the turn about the vertical, per stone. */
  readonly places: Float32Array;
  /**
   * {@link GRAVE_LOOK_FIELDS} bytes per stone: its outline (an index of
   * {@link GRAVE_OUTLINES}), width, height and depth in centimetres, its tone
   * and its tilt, both around 128.
   */
  readonly looks: Uint8Array;
  /** {@link GRAVE_BLOCK_FIELDS} numbers per block: the middle and radius of a
   * sphere that holds it, its first stone and how many. */
  readonly blocks: Float32Array;
}

export const GRAVE_LOOK_FIELDS = 6;
export const GRAVE_BLOCK_FIELDS = 6;

/**
 * The upper outlines, each from the right shoulder to the left one: across in
 * widths, up in heights. The foot is two more points at 0.
 */
export const GRAVE_OUTLINES: readonly (readonly (readonly [
  number,
  number,
])[])[] = [
  // Straight with cut corners.
  [
    [0.5, 0.92],
    [0.42, 1],
    [-0.42, 1],
    [-0.5, 0.92],
  ],
  // Round.
  [
    [0.5, 0.7],
    [0.24, 1],
    [-0.24, 1],
    [-0.5, 0.7],
  ],
  // Pointed.
  [
    [0.5, 0.72],
    [0.03, 1],
    [-0.03, 1],
    [-0.5, 0.72],
  ],
];

/** The distance of two rows and of two stones in one, metres. */
const ROW_M = 3.4;
const STONE_M = 2.1;
/** How many places in the rows hold a stone: by a path, and farther off. */
const SHARE_BY_PATH = 0.92;
const SHARE_INSIDE = 0.62;
/** This near to a path's edge counts as by it, metres. */
const BY_PATH_M = 9;
/** Free of stones beside a path and a house, metres. */
const CLEAR_M = 1;
/** Free of stones round a mapped tree and a mapped grave, metres. */
const TREE_CLEAR_M = 1.3;
const GRAVE_CLEAR_M = 2.5;
/** Groups of this size are left as lawn now and then, metres. */
const LAWN_M = 22;
const LAWN_SHARE = 0.12;
/** The raster the clear ground is worked out on. */
const TEXEL_M = 0.75;
const MAX_SIDE = 4096;
/** The side of a block, metres. */
const BLOCK_M = 40;

const FREE = 1;

/** The ground of a cemetery that holds no graves. */
const NO_GRAVES: ReadonlySet<GroundClass> = new Set<GroundClass>([
  "water",
  "parking",
  "square",
  "wood",
  "scrub",
  "pitch",
  "court",
  "clay",
  "playground",
  "town",
]);

/** The range of a kind of stone, metres. */
interface StoneForm {
  readonly outlines: readonly number[];
  readonly width: readonly [number, number];
  readonly height: readonly [number, number];
  readonly depth: readonly [number, number];
  /** 0 for stones that all look alike. */
  readonly variety: number;
}

const SIMPLE: StoneForm = {
  outlines: [0, 0, 1],
  width: [0.5, 0.8],
  height: [0.6, 1.05],
  depth: [0.14, 0.24],
  variety: 1,
};
const FORMS: ReadonlyMap<string, StoneForm> = new Map([
  ["christian", { ...SIMPLE, outlines: [0, 1, 1, 2], height: [0.6, 1.3] }],
  [
    "jewish",
    { ...SIMPLE, outlines: [0, 1, 1], width: [0.55, 0.8], height: [0.8, 1.35] },
  ],
  [
    "muslim",
    {
      ...SIMPLE,
      outlines: [2, 1],
      width: [0.28, 0.45],
      height: [0.8, 1.4],
      depth: [0.1, 0.18],
    },
  ],
  // Square pillars on a plot, as in Japan.
  ...["buddhist", "shinto"].map((religion): [string, StoneForm] => [
    religion,
    {
      ...SIMPLE,
      outlines: [0],
      width: [0.3, 0.42],
      height: [0.9, 1.6],
      depth: [0.3, 0.42],
    },
  ]),
]);
const WAR_GRAVES: StoneForm = {
  outlines: [1],
  width: [0.4, 0.4],
  height: [0.8, 0.8],
  depth: [0.1, 0.1],
  variety: 0,
};

/** Whether the map calls an area a cemetery. */
export const isCemetery = (tags: OsmTags): boolean =>
  tags["landuse"] === "cemetery" || tags["amenity"] === "grave_yard";

const isWarCemetery = (tags: OsmTags): boolean =>
  tags["cemetery"] === "war_cemetery" || tags["war_cemetery"] === "yes";

function formOf(tags: OsmTags): StoneForm {
  if (isWarCemetery(tags)) return WAR_GRAVES;
  return FORMS.get(tags["religion"] ?? "") ?? SIMPLE;
}

/** A single mapped grave. */
const isGrave = (tags: OsmTags): boolean =>
  tags["cemetery"] === "grave" ||
  tags["historic"] === "tomb" ||
  tags["tomb"] !== undefined;

export interface BuildGravesOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: (position: LatLng) => number;
  /** Only stones inside it. */
  readonly box: EnuBox;
}

/** What is asked of everything near a cemetery, once for all of them. */
interface Around {
  readonly ways: readonly {
    readonly line: readonly EnuPoint[];
    readonly halfM: number;
    readonly box: EnuBox;
  }[];
  readonly areas: readonly {
    readonly rings: readonly (readonly EnuPoint[])[];
    readonly box: EnuBox;
  }[];
  readonly spots: readonly { readonly p: EnuPoint; readonly clearM: number }[];
}

/** How much room a mapped point keeps free around it, metres. */
function clearRoundM(node: OsmFeature): number {
  if (isTree(node)) return TREE_CLEAR_M;
  return isGrave(node.tags) ? GRAVE_CLEAR_M : 0;
}

/** Whether an area leaves no room for graves. */
function isTaken(feature: OsmFeature): boolean {
  if (isBuilding(feature) || isBuildingPart(feature)) return true;
  const cls = groundClassOf(feature.tags);
  return isGrave(feature.tags) || (cls !== undefined && NO_GRAVES.has(cls));
}

function aroundOf(features: readonly OsmFeature[], frame: EnuFrame): Around {
  const ways: Around["ways"][number][] = [];
  const areas: Around["areas"][number][] = [];
  const spots: Around["spots"][number][] = [];
  for (const feature of features) {
    const { tags } = feature;
    if (feature.type === "node") {
      const clearM = clearRoundM(feature);
      if (clearM > 0) spots.push({ p: frame.toEnu(feature.position), clearM });
      continue;
    }
    if (isBelowSurface(feature)) continue;
    if (feature.type === "way" && isRoad(feature)) {
      const line = feature.geometry.map((p) => frame.toEnu(p));
      const halfM = roadWidthM(tags) / 2;
      // AS FAR AS IT REACHES: a limit nearer than that would add or drop a
      // whole road for a hair's breadth, and the scene's metre has one.
      ways.push({ line, halfM, box: boxOf(line, halfM + BY_PATH_M) });
      continue;
    }
    if (!isTaken(feature)) continue;
    // THE BOX HERE, once: a dense city has tens of thousands of houses and
    // hundreds of cemeteries, and each of these asks for all of those.
    for (const rings of paintedPolygons(feature, frame)) {
      areas.push({ rings, box: boxOf(rings[0] ?? [], 1) });
    }
  }
  return { ways, areas, spots };
}

const boxOf = (points: readonly EnuPoint[], growM: number): EnuBox => {
  const [minX, maxX] = minMaxOf(points.map((p) => p.x));
  const [minY, maxY] = minMaxOf(points.map((p) => p.y));
  return {
    minX: minX - growM,
    minY: minY - growM,
    maxX: maxX + growM,
    maxY: maxY + growM,
  };
};

const meet = (a: EnuBox, b: EnuBox): boolean =>
  a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;

/**
 * The direction of the rows: along most of the paths, a right angle counting
 * as the same, or along the cemetery itself where it has none.
 */
export function rowDirection(
  lines: readonly (readonly EnuPoint[])[],
  outline: readonly EnuPoint[],
): EnuPoint {
  let [c, s] = [0, 0];
  for (const line of lines) {
    for (let i = 1; i < line.length; i += 1) {
      const [a, b] = [line[i - 1]!, line[i]!];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      // FOUR TIMES THE ANGLE makes the four directions of a grid one.
      const angle = 4 * Math.atan2(b.y - a.y, b.x - a.x);
      c += length * Math.cos(angle);
      s += length * Math.sin(angle);
    }
  }
  if (Math.hypot(c, s) < 1) return fitRect(outline)?.u ?? { x: 1, y: 0 };
  const angle = Math.atan2(s, c) / 4;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

/** Where stones may stand, as a raster over one cemetery. */
function freeGround(
  polygon: readonly (readonly EnuPoint[])[],
  box: EnuBox,
  { ways, areas, spots }: Around,
): { readonly free: ByteRaster; readonly byPath: ByteRaster } {
  const side = Math.max(box.maxX - box.minX, box.maxY - box.minY);
  const texelM = Math.max(TEXEL_M, side / MAX_SIDE);
  const width = Math.ceil((box.maxX - box.minX) / texelM);
  const height = Math.ceil((box.maxY - box.minY) / texelM);
  const raster = (): ByteRaster => ({
    data: new Uint8Array(width * height),
    width,
    height,
    texelM,
    originX: box.minX,
    originY: box.minY,
  });
  const [free, byPath] = [raster(), raster()];
  const fill = (area: readonly (readonly EnuPoint[])[], value: number): void =>
    fillPolygon(free.data, free, box, area, (data, r, c0, c1) => {
      data.fill(value, r * width + c0, r * width + c1 + 1);
    });
  fill(polygon, FREE);
  // THE OUTLINE TOO: a stone in a wall or a hedge looks like an error.
  for (const ring of polygon) fillPolylineBand(free, ring, true, CLEAR_M, 0);
  for (const { rings } of areas) {
    fill(rings, 0);
    for (const ring of rings) fillPolylineBand(free, ring, true, CLEAR_M, 0);
  }
  for (const { line, halfM } of ways) {
    fillPolylineBand(byPath, line, false, halfM + BY_PATH_M, 1);
    fillPolylineBand(free, line, false, halfM + CLEAR_M, 0);
  }
  for (const { p, clearM } of spots) {
    const [a, b] = [-0.1, 0.1].map((d) => ({ x: p.x + d, y: p.y }));
    fillPolylineBand(free, [a!, b!], false, clearM, 0);
  }
  return { free, byPath };
}

const valueAt = (raster: ByteRaster, p: EnuPoint): number => {
  const c = Math.floor((p.x - raster.originX) / raster.texelM);
  const r = Math.floor((p.y - raster.originY) / raster.texelM);
  if (c < 0 || r < 0 || c >= raster.width || r >= raster.height) return 0;
  return raster.data[r * raster.width + c]!;
};

/** Numbers in [0, 1) from one stone's place: cheap, and the same every time. */
function seeded(seed: number, i: number, j: number): () => number {
  const place = Math.imul(i, 0x9e3779b1) ^ Math.imul(j, 0x85ebca6b);
  let step = 0;
  return () => {
    step += 1;
    return mixedBits(seed ^ place ^ Math.imul(step, 0xcc9e2d51));
  };
}

interface Stone {
  readonly x: number;
  readonly y: number;
  readonly yaw: number;
  readonly look: readonly number[];
}

const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));

/** The stone of a form with the next numbers of `rand`. */
function lookOf(form: StoneForm, rand: () => number): number[] {
  const within = ([a, b]: readonly [number, number]): number =>
    byte((a + (b - a) * rand()) * 100);
  const outline = form.outlines[Math.floor(rand() * form.outlines.length)]!;
  const size = [within(form.width), within(form.height), within(form.depth)];
  const around = (): number =>
    byte(128 + 127 * form.variety * (2 * rand() - 1));
  return [outline, ...size, around(), around()];
}

/**
 * From where to where the places lie along the rows and across them: over the
 * outline, but only where the box is. A cemetery can reach far beyond it.
 */
function rowsOver(
  u: EnuPoint,
  outline: readonly EnuPoint[],
  within: EnuBox,
): readonly [number, number, number, number] {
  // A MARGIN for the loose stones, and for the place two cemeteries share.
  const [west, east] = [within.minX - 3, within.maxX + 3];
  const [south, north] = [within.minY - 3, within.maxY + 3];
  const corners = [
    { x: west, y: south },
    { x: east, y: south },
    { x: east, y: north },
    { x: west, y: north },
  ];
  const span = (at: (p: EnuPoint) => number): readonly [number, number] => {
    const [a, b] = [minMaxOf(outline.map(at)), minMaxOf(corners.map(at))];
    return [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
  };
  return [
    ...span((p) => p.x * u.x + p.y * u.y),
    ...span((p) => -p.x * u.y + p.y * u.x),
  ];
}

/** What of `around` can reach into a box. */
const nearTo = (box: EnuBox, around: Around): Around => ({
  ways: around.ways.filter((way) => meet(way.box, box)),
  areas: around.areas.filter((area) => meet(area.box, box)),
  spots: around.spots.filter(({ p }) => meet(boxOf([p], 3), box)),
});

/**
 * The rows of one cemetery, as far as the scene's box reaches.
 *
 * IN A FRAME OF ITS OWN, from its south-west corner: the scene's begins where
 * the page was opened, and rows counted from there would stand elsewhere at
 * every visit.
 */
function rowsOfCemetery(
  feature: OsmFeature,
  around: Around,
  { frame: scene, box }: BuildGravesOptions,
): Stone[] {
  const polygons = enuPolygons(feature, scene).filter(([ring]) => ring?.length);
  if (polygons.length === 0) return [];
  const whole = boxOf(
    polygons.flatMap(([ring]) => ring!),
    0,
  );
  const own = enuFrameAt(scene.toLatLng({ x: whole.minX, y: whole.minY }));
  const toOwn = (p: EnuPoint): EnuPoint => own.toEnu(scene.toLatLng(p));
  const lineToOwn = (line: readonly EnuPoint[]): EnuPoint[] => line.map(toOwn);
  const within = boxOf(
    [toOwn({ x: box.minX, y: box.minY }), toOwn({ x: box.maxX, y: box.maxY })],
    0,
  );
  const form = formOf(feature.tags);
  const seed = stableHash(featureKey(feature));
  return polygons
    .filter(([ring]) => meet(boxOf(ring!, 0), box))
    .flatMap((polygon) => {
      const near = nearTo(boxOf(polygon[0]!, 1), around);
      const nearOwn: Around = {
        ways: near.ways.map((way) => ({ ...way, line: lineToOwn(way.line) })),
        areas: near.areas.map((area) => ({
          ...area,
          rings: area.rings.map(lineToOwn),
        })),
        spots: near.spots.map(({ p, clearM }) => ({ p: toOwn(p), clearM })),
      };
      return stonesIn(polygon.map(lineToOwn), form, seed, nearOwn, within);
    })
    .map((stone) => ({ ...stone, ...scene.toEnu(own.toLatLng(stone)) }));
}

/** The rows of one polygon with what is `near` it, as far as `within` reaches. */
function stonesIn(
  polygon: readonly (readonly EnuPoint[])[],
  form: StoneForm,
  seed: number,
  near: Around,
  within: EnuBox,
): Stone[] {
  const outer = polygon[0] ?? [];
  const box = boxOf(outer, 1);
  const { free, byPath } = freeGround(polygon, box, near);
  const inside = near.ways.map(({ line }) =>
    line.filter((p) => valueAt(free, p) === FREE || valueAt(byPath, p) === 1),
  );
  const u = rowDirection(inside, outer);
  const [s0, s1, t0, t1] = rowsOver(u, outer, within);
  const yaw = Math.atan2(u.y, u.x);
  const stones: Stone[] = [];
  for (let j = Math.ceil(t0 / ROW_M); j * ROW_M <= t1; j += 1) {
    for (let i = Math.ceil(s0 / STONE_M); i * STONE_M <= s1; i += 1) {
      const rand = seeded(seed, i, j);
      const loose = form.variety * 0.3;
      const s = i * STONE_M + loose * (rand() - 0.5);
      const t = j * ROW_M + loose * (rand() - 0.5);
      const p = { x: u.x * s - u.y * t, y: u.y * s + u.x * t };
      if (valueAt(free, p) !== FREE) continue;
      const share =
        form.variety === 0
          ? 1
          : valueAt(byPath, p) === 1
            ? SHARE_BY_PATH
            : isLawn(seed, s, t)
              ? 0
              : SHARE_INSIDE;
      if (rand() >= share) continue;
      const turn = form.variety * 0.12 * (rand() - 0.5);
      stones.push({ ...p, yaw: yaw + turn, look: lookOf(form, rand) });
    }
  }
  return stones;
}

const isLawn = (seed: number, s: number, t: number): boolean =>
  seeded(seed ^ 0x5bd1e995, Math.floor(s / LAWN_M), Math.floor(t / LAWN_M))() <
  LAWN_SHARE;

/**
 * The stones of the cemeteries among `features`: invented rows, and one for
 * each mapped grave in them. A ground that is not a number reads as 0.
 */
export function buildGraves(
  features: readonly OsmFeature[],
  options: BuildGravesOptions,
): Graves {
  const { frame, box } = options;
  // IN THE ORDER OF THEIR KEYS: where two overlap the first one's stones stay,
  // and the order of `features` follows how the map was loaded.
  const cemeteries = features
    .filter(
      (f) => f.type !== "node" && isCemetery(f.tags) && !isBelowSurface(f),
    )
    .sort((a, b) => (featureKey(a) < featureKey(b) ? -1 : 1));
  if (cemeteries.length === 0) return packed([], options);
  const around = aroundOf(features, frame);
  const rows = cemeteries.flatMap((f) => rowsOfCemetery(f, around, options));
  const stones = [
    ...(cemeteries.length > 1 ? oneInAPlace(rows, frame) : rows),
    ...mappedGraves(features, frame),
  ];
  return packed(
    stones.filter((stone) => isInBox(box, stone)),
    options,
  );
}

/** Two stones nearer than this are in one place, metres. */
const ONE_PLACE_M = 1.6;

/**
 * ONE CEMETERY IN ANOTHER, or mapped twice: the first stone in a place stays.
 * By the distance of two stones on the ground: squares would be counted from
 * the scene's origin, and the length of the scene's metre depends on it too.
 */
function oneInAPlace(stones: readonly Stone[], frame: EnuFrame): Stone[] {
  const kept = new Map<string, Stone[]>();
  const scene = metresPerDegreeAt(frame.origin.lat);
  // A LITTLE LARGER, for the squares are in the scene's metres.
  const square = (v: number): number => Math.floor(v / (1.1 * ONE_PLACE_M));
  const around = [-1, 0, 1];
  return stones.filter((stone) => {
    const [c, r] = [square(stone.x), square(stone.y)];
    const ground = metresPerDegreeAt(frame.toLatLng(stone).lat);
    const [east, north] = [
      ground.east / scene.east,
      ground.north / scene.north,
    ];
    const taken = around.some((dc) =>
      around.some((dr) =>
        kept
          .get(`${c + dc},${r + dr}`)
          ?.some(
            ({ x, y }) =>
              Math.hypot((x - stone.x) * east, (y - stone.y) * north) <
              ONE_PLACE_M,
          ),
      ),
    );
    if (taken) return false;
    const key = `${c},${r}`;
    kept.set(key, [...(kept.get(key) ?? []), stone]);
    return true;
  });
}

/** One stone for each grave the map names as a point. */
function mappedGraves(
  features: readonly OsmFeature[],
  frame: EnuFrame,
): Stone[] {
  return features.flatMap((feature) => {
    if (feature.type !== "node" || feature.tags["cemetery"] !== "grave") {
      return [];
    }
    const rand = seeded(stableHash(featureKey(feature)), 0, 0);
    const p = frame.toEnu(feature.position);
    return [{ ...p, yaw: 0, look: lookOf(formOf(feature.tags), rand) }];
  });
}

/** The stones as buffers, sorted into blocks of ground. */
function packed(
  stones: readonly Stone[],
  { frame, groundHeightM }: BuildGravesOptions,
): Graves {
  const byBlock = new Map<string, Stone[]>();
  for (const stone of stones) {
    const key = `${Math.floor(stone.x / BLOCK_M)},${Math.floor(stone.y / BLOCK_M)}`;
    const list = byBlock.get(key);
    if (list === undefined) byBlock.set(key, [stone]);
    else list.push(stone);
  }
  const places = new Float32Array(stones.length * 4);
  const looks = new Uint8Array(stones.length * GRAVE_LOOK_FIELDS);
  const blocks = new Float32Array(byBlock.size * GRAVE_BLOCK_FIELDS);
  let at = 0;
  [...byBlock.values()].forEach((list, b) => {
    const first = at;
    for (const { x, y, yaw, look } of list) {
      const ground = groundHeightM?.(frame.toLatLng({ x, y }));
      const h = ground !== undefined && Number.isFinite(ground) ? ground : 0;
      places.set([x, h, -y, yaw], at * 4);
      looks.set(look, at * GRAVE_LOOK_FIELDS);
      at += 1;
    }
    const axis = (k: number) =>
      minMaxOf(list.map((_, i) => places[(first + i) * 4 + k]!));
    const spans = [axis(0), axis(1), axis(2)];
    const middle = spans.map(([low, high]) => (low + high) / 2);
    const radius =
      Math.hypot(...spans.map(([low, high]) => (high - low) / 2)) + 2;
    blocks.set([...middle, radius, first, list.length], b * GRAVE_BLOCK_FIELDS);
  });
  return { places, looks, blocks };
}
