/**
 * What grows where round the middle of a city, for the plant trials: one byte
 * of ground class a metre, the area each metre belongs to, and the heights.
 * Nothing is placed here: the page plants the metres near its camera.
 * A trial: no sidecar and no test yet.
 */
import {
  featureKey,
  type LatLng,
  type OsmFeature,
  type OsmTags,
} from "../model/osm-feature.js";
import { isBelowSurface } from "../model/below-surface.js";
import { resolveBarrier } from "./barriers.js";
import { isBuilding, isBuildingPart } from "./building-heights.js";
import type { CityColourScheme } from "./colour-scheme.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import {
  buildGroundTint,
  enuPolygons,
  fillPolygon,
  GROUND_CLASS_NAMES,
  GROUND_TINT_PALETTE_LENGTH,
  groundClassOf,
  paintedPolygons,
  type EnuBox,
} from "./ground-tint.js";
import { fillPolylineBand, type ByteRaster } from "./raster-band.js";
import { isRoad, roadWidthM } from "./roads.js";
import { mixedBits, stableHash } from "./stable-jitter.js";
import { isTree, treeClass } from "./trees.js";
import { buildTrialTrees } from "./trial-trees.js";

/** Half the side of the square that is worked out, metres. */
export const TRIAL_HALF_M = 700;
/** Metres between two heights. */
export const TRIAL_HEIGHT_STEP_M = 4;
/** Numbers per area: its direction (x, y), its kind, its seed. */
export const TRIAL_AREA_FIELDS = 4;
/** Numbers per point: kind, x, height, y, the turn, three sizes, a seed. */
export const TRIAL_POINT_FIELDS = 9;

/** Ground values over the tint's palette: what no paint names. */
export const TRIAL_COVER = {
  flowerbed: 100,
  shrubbery: 101,
  rock: 102,
  scree: 103,
  reeds: 104,
  bank: 105,
  yard: 106,
  bunker: 107,
  taken: 255,
} as const;

export const TRIAL_AREA_KIND = {
  plain: 0,
  vineyard: 1,
  orchard: 2,
  field: 3,
  maize: 4,
  cereal: 5,
  rice: 6,
  flowers: 7,
  meadow: 8,
  lawn: 9,
  park: 10,
  wood: 11,
  needleWood: 12,
  garden: 13,
} as const;

export const TRIAL_POINT = {
  hedge: 0,
  shrub: 1,
  tree: 2,
  stone: 3,
  wall: 4,
} as const;

export interface TrialGround {
  readonly side: number;
  readonly originX: number;
  readonly originY: number;
  readonly cover: Uint8Array;
  /** Per metre the area it lies in, 0 for none. */
  readonly area: Uint16Array;
  readonly areas: Float32Array;
  readonly points: Float32Array;
  readonly heights: Float32Array;
  /** `TRIAL_TREE_FIELDS` numbers per mapped tree. */
  readonly trees: Float32Array;
  /** The colour of each cover value under `GROUND_TINT_PALETTE_LENGTH`. */
  readonly palette: readonly number[];
  readonly classNames: readonly string[];
  readonly latDeg: number;
  readonly lngDeg: number;
}

export interface TrialGroundOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: (position: LatLng) => number;
  readonly box: EnuBox;
  /** The middle of what is worked out: where the user is. */
  readonly centre: EnuPoint;
  readonly colours: CityColourScheme;
}

const AREA_KIND_OF_CROP: ReadonlyMap<string, number> = new Map([
  ["maize", TRIAL_AREA_KIND.maize],
  ["corn", TRIAL_AREA_KIND.maize],
  ["rice", TRIAL_AREA_KIND.rice],
  ["grape", TRIAL_AREA_KIND.vineyard],
  ["wheat", TRIAL_AREA_KIND.cereal],
  ["barley", TRIAL_AREA_KIND.cereal],
  ["rye", TRIAL_AREA_KIND.cereal],
  ["cereal", TRIAL_AREA_KIND.cereal],
]);

function areaKindOf(tags: OsmTags): number {
  const crop = AREA_KIND_OF_CROP.get(tags["crop"] ?? "");
  if (crop !== undefined) return crop;
  const { landuse, leisure, natural } = tags;
  if (landuse === "vineyard") return TRIAL_AREA_KIND.vineyard;
  if (landuse === "orchard") return TRIAL_AREA_KIND.orchard;
  if (landuse === "farmland") return TRIAL_AREA_KIND.field;
  if (landuse === "flowerbed") return TRIAL_AREA_KIND.flowers;
  if (landuse === "meadow" || natural === "grassland") {
    return TRIAL_AREA_KIND.meadow;
  }
  if (landuse === "forest" || natural === "wood") {
    return treeClass(tags).leafType === "needleleaved"
      ? TRIAL_AREA_KIND.needleWood
      : TRIAL_AREA_KIND.wood;
  }
  if (leisure === "park") return TRIAL_AREA_KIND.park;
  if (leisure === "garden") return TRIAL_AREA_KIND.garden;
  if (landuse === "grass" || landuse === "village_green") {
    return TRIAL_AREA_KIND.lawn;
  }
  return TRIAL_AREA_KIND.plain;
}

function extraCover(tags: OsmTags): number | undefined {
  const { landuse, natural, golf } = tags;
  if (landuse === "flowerbed" || tags["garden:type"] === "flowerbed") {
    return TRIAL_COVER.flowerbed;
  }
  if (natural === "shrubbery") return TRIAL_COVER.shrubbery;
  if (natural === "bare_rock" || natural === "rock") return TRIAL_COVER.rock;
  if (natural === "scree" || natural === "shingle") return TRIAL_COVER.scree;
  if (tags["wetland"] === "reedbed") return TRIAL_COVER.reeds;
  if (golf === "bunker") return TRIAL_COVER.bunker;
  return undefined;
}

/** The direction of the longest side of a ring. */
function longSide(ring: readonly EnuPoint[]): EnuPoint {
  let best = { x: 1, y: 0 };
  let longest = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length <= longest * 1.001) return;
    longest = length;
    best = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  });
  return best;
}

const ringSize = (ring: readonly EnuPoint[]): number =>
  Math.abs(
    ring.reduce((sum, a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      return sum + a.x * b.y - b.x * a.y;
    }, 0) / 2,
  );

export function buildTrialGround(
  features: readonly OsmFeature[],
  options: TrialGroundOptions,
): TrialGround {
  const { frame, box, colours } = options;
  const side = TRIAL_HALF_M * 2;
  // WHOLE METRES OF THE EARTH, so that a move of the scene moves no plant.
  const snap = (v: number) => Math.round(v);
  const originX = snap(options.centre.x) - TRIAL_HALF_M;
  const originY = snap(options.centre.y) - TRIAL_HALF_M;
  const near: EnuBox = {
    minX: originX,
    minY: originY,
    maxX: originX + side,
    maxY: originY + side,
  };
  const sw = frame.toLatLng({ x: near.minX, y: near.minY });
  const ne = frame.toLatLng({ x: near.maxX, y: near.maxY });
  const look = {
    ground: colours.ground,
    landUse: colours.landUse,
    fieldTones: colours.fieldTones,
    meadowTones: colours.meadowTones,
    fieldBoundary: colours.fieldBoundary,
  };
  const tint = buildGroundTint(features, {
    ...look,
    frame,
    window: { south: sw.lat, west: sw.lng, north: ne.lat, east: ne.lng },
    texelM: 1.0001,
    builtUpGround: true,
    denseTown: true,
  } as Parameters<typeof buildGroundTint>[1]);
  const cover = new Uint8Array(side * side);
  for (let r = 0; r < side; r += 1) {
    const from = Math.min(r, tint.height - 1) * tint.width;
    for (let c = 0; c < side; c += 1) {
      cover[r * side + c] = tint.classes[from + Math.min(c, tint.width - 1)]!;
    }
  }
  const raster: ByteRaster = {
    data: cover,
    width: side,
    height: side,
    texelM: 1,
    originX,
    originY,
  };
  const area = new Uint16Array(side * side);
  const areas: number[] = [0, 0, 0, 0];
  const plan = { width: side, height: side, texelM: 1 };
  const touches = (ring: readonly EnuPoint[]): boolean => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of ring) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
    return x0 < near.maxX && x1 > near.minX && y0 < near.maxY && y1 > near.minY;
  };
  // Larger areas first, so that a bed in a park is the bed's.
  const mapped = features
    .filter((f) => f.type !== "node" && !isBelowSurface(f))
    .filter(
      (f) =>
        groundClassOf(f.tags) !== undefined || extraCover(f.tags) !== undefined,
    )
    .flatMap((f) =>
      paintedPolygons(f, frame)
        .filter((rings) => rings[0] !== undefined && touches(rings[0]))
        .map((rings) => ({ f, rings, size: ringSize(rings[0]!) })),
    )
    .sort((a, b) => b.size - a.size);
  for (const { f, rings } of mapped) {
    const kind = areaKindOf(f.tags);
    const extra = extraCover(f.tags);
    if (kind === TRIAL_AREA_KIND.plain && extra === undefined) continue;
    const id = areas.length / TRIAL_AREA_FIELDS;
    if (id > 65535) break;
    const { x, y } = longSide(rings[0]!);
    areas.push(x, y, kind, (stableHash(featureKey(f)) >>> 0) / 2 ** 32);
    fillPolygon(cover, plan, near, rings, (_, r, c0, c1) => {
      area.fill(id, r * side + c0, r * side + c1 + 1);
      if (extra !== undefined) {
        cover.fill(extra, r * side + c0, r * side + c1 + 1);
      }
    });
  }
  const heightSide = Math.floor(side / TRIAL_HEIGHT_STEP_M) + 1;
  const heights = new Float32Array(heightSide * heightSide);
  if (options.groundHeightM !== undefined) {
    for (let r = 0; r < heightSide; r += 1) {
      for (let c = 0; c < heightSide; c += 1) {
        heights[r * heightSide + c] = options.groundHeightM(
          frame.toLatLng({
            x: originX + c * TRIAL_HEIGHT_STEP_M,
            y: originY + r * TRIAL_HEIGHT_STEP_M,
          }),
        );
      }
    }
  }
  const heightAt = (x: number, y: number): number =>
    options.groundHeightM?.(frame.toLatLng({ x, y })) ?? 0;
  const inside = (p: EnuPoint): boolean =>
    p.x > near.minX && p.x < near.maxX && p.y > near.minY && p.y < near.maxY;
  const points: number[] = [];
  const buildings: (readonly EnuPoint[])[] = [];
  // THE SHORE BEFORE THE HOLES: a metre of land beside water is its bank.
  // NOT ROUND A BASIN: its rim is stone, and no reed grows there.
  const formal: number[] = [];
  for (const f of features) {
    if (f.type === "node" || !isBuiltWater(f.tags)) continue;
    for (const rings of enuPolygons(f, frame)) {
      if (!touches(rings[0]!)) continue;
      fillPolygon(cover, plan, near, rings, (_, r, c0, c1) => {
        for (let c = c0; c <= c1; c += 1) {
          const at = r * side + c;
          if (cover[at] !== WATER) continue;
          cover[at] = TRIAL_COVER.taken;
          formal.push(at);
        }
      });
    }
  }
  markBank(cover, side);
  for (const at of formal) cover[at] = WATER;
  for (const f of features) {
    if (f.type === "node") {
      if (!isTree(f) && f.tags["natural"] !== "shrub") continue;
      const p = frame.toEnu(f.position);
      if (!inside(p)) continue;
      const seed = (stableHash(featureKey(f)) >>> 0) / 2 ** 32;
      points.push(
        isTree(f) ? TRIAL_POINT.tree : TRIAL_POINT.shrub,
        p.x,
        heightAt(p.x, p.y),
        p.y,
        seed * 6.283,
        1,
        1,
        1,
        seed,
      );
      continue;
    }
    if (isBelowSurface(f)) continue;
    if (isBuilding(f) || isBuildingPart(f)) {
      for (const rings of enuPolygons(f, frame)) {
        if (!touches(rings[0]!)) continue;
        fillPolygon(cover, plan, near, rings, (_, r, c0, c1) => {
          cover.fill(
            TRIAL_COVER.taken,
            r * side + Math.max(0, c0 - 0),
            r * side + c1 + 1,
          );
        });
        if (isBuilding(f)) buildings.push(rings[0]!);
      }
      continue;
    }
    if (f.tags["highway"] !== undefined && f.tags["area"] === "yes") {
      for (const rings of enuPolygons(f, frame)) {
        if (!touches(rings[0]!)) continue;
        fillPolygon(cover, plan, near, rings, (_, r, c0, c1) => {
          cover.fill(TRIAL_COVER.taken, r * side + c0, r * side + c1 + 1);
        });
      }
      continue;
    }
    if (f.type !== "way") continue;
    const line = f.geometry.map((p) => frame.toEnu(p));
    if (!touches(line)) continue;
    if (isRoad(f)) {
      if (f.tags["bridge"] !== undefined && f.tags["bridge"] !== "no") continue;
      fillPolylineBand(
        raster,
        line,
        false,
        roadWidthM(f.tags) / 2 + 0.45,
        TRIAL_COVER.taken,
      );
    } else if (f.tags["barrier"] === "hedge") {
      const seed = stableHash(featureKey(f));
      hedgeAlong(points, line, inside, heightAt, seed, resolveBarrier(f.tags));
      fillPolylineBand(raster, line, false, 0.6, TRIAL_COVER.taken);
    } else if (f.tags["railway"] !== undefined) {
      fillPolylineBand(raster, line, false, 2.2, TRIAL_COVER.taken);
    }
  }
  markYards(cover, side, frame);
  for (const ring of buildings) wallPlaces(points, ring, inside, heightAt);
  return {
    side,
    originX,
    originY,
    cover,
    area,
    areas: Float32Array.from(areas),
    points: Float32Array.from(points),
    heights,
    trees: buildTrialTrees(
      features,
      frame,
      options.groundHeightM,
      (p) =>
        p.x > box.minX && p.x < box.maxX && p.y > box.minY && p.y < box.maxY,
    ),
    palette: tint.palette,
    classNames: GROUND_CLASS_NAMES,
    latDeg: frame.origin.lat,
    lngDeg: frame.origin.lng,
  };
}

const isBuiltWater = (t: OsmTags): boolean =>
  t["amenity"] === "fountain" ||
  t["leisure"] === "swimming_pool" ||
  t["landuse"] === "basin" ||
  ["basin", "fountain", "reflecting_pool", "pool", "canal", "moat"].includes(
    t["water"] ?? "",
  );

const WATER = GROUND_CLASS_NAMES.indexOf("water") + 1;
/** Ground that can have a green bank: open land, by its paint. */
const SOFT = new Set(
  (
    ["farmland", "meadow", "grass", "park", "wood", "scrub", "wetland"] as const
  ).map((cls) => GROUND_CLASS_NAMES.indexOf(cls) + 1),
);

function markBank(cover: Uint8Array, side: number): void {
  const isSoft = (v: number): boolean =>
    v === 0 || SOFT.has(v) || (v > 27 && v < GROUND_TINT_PALETTE_LENGTH);
  for (let r = 2; r < side - 2; r += 1) {
    for (let c = 2; c < side - 2; c += 1) {
      const at = r * side + c;
      if (!isSoft(cover[at]!)) continue;
      if (
        cover[at - 1] === WATER ||
        cover[at + 1] === WATER ||
        cover[at - side] === WATER ||
        cover[at + side] === WATER ||
        cover[at - 2] === WATER ||
        cover[at + 2] === WATER ||
        cover[at - 2 * side] === WATER ||
        cover[at + 2 * side] === WATER
      ) {
        cover[at] = TRIAL_COVER.bank;
      }
    }
  }
}

const HOMES = GROUND_CLASS_NAMES.indexOf("residential") + 1;

/** Smooth patches, 0 to 1. */
function patches(x: number, y: number, sizeM: number): number {
  const [u, v] = [x / sizeM, y / sizeM];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const s = (t: number) => t * t * (3 - 2 * t);
  const [a, b] = [s(u - i), s(v - j)];
  const at = (p: number, q: number) =>
    mixedBits(Math.imul(i + p, 73856093) ^ Math.imul(j + q, 19349663));
  return (
    (at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) +
    (at(0, 1) * (1 - a) + at(1, 1) * a) * b
  );
}

/**
 * THE GARDENS NOBODY MAPS: the ground of homes is lawn but for a strip along
 * the houses and streets and for some worn or paved corners.
 */
function markYards(cover: Uint8Array, side: number, frame: EnuFrame): void {
  const { lat, lng } = frame.origin;
  const [ox, oy] = [
    Math.round(lng * 111320 * Math.cos((lat * Math.PI) / 180)),
    Math.round(lat * 111200),
  ];
  const isHard = (at: number): boolean => cover[at] === TRIAL_COVER.taken;
  const yard: number[] = [];
  for (let r = 2; r < side - 2; r += 1) {
    for (let c = 2; c < side - 2; c += 1) {
      const at = r * side + c;
      if (cover[at] !== HOMES) continue;
      if (
        isHard(at - 1) ||
        isHard(at + 1) ||
        isHard(at - side) ||
        isHard(at + side)
      ) {
        continue;
      }
      if (patches(c + ox, r + oy, 11) * 0.7 + patches(c, r, 4) * 0.3 > 0.34) {
        yard.push(at);
      }
    }
  }
  for (const at of yard) cover[at] = TRIAL_COVER.yard;
}

function hedgeAlong(
  out: number[],
  line: readonly EnuPoint[],
  inside: (p: EnuPoint) => boolean,
  heightAt: (x: number, y: number) => number,
  seed: number,
  { heightM, thicknessM }: { heightM: number; thicknessM: number },
): void {
  const tall = heightM > 0.3 && heightM < 8 ? heightM * 1.04 : 2;
  for (let i = 1; i < line.length; i += 1) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const count = Math.max(1, Math.round(length / 1.1));
    for (let k = 0; k < count; k += 1) {
      const t = (k + 0.5) / count;
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      if (!inside(p)) continue;
      out.push(
        TRIAL_POINT.hedge,
        p.x,
        heightAt(p.x, p.y),
        p.y,
        Math.atan2(b.y - a.y, b.x - a.x),
        length / count,
        heightM,
        thicknessM,
        mixedBits(seed + i * 977 + k),
      );
    }
  }
}

/** Places along the outside of a house: the page decides which one is green. */
function wallPlaces(
  out: number[],
  ring: readonly EnuPoint[],
  inside: (p: EnuPoint) => boolean,
  heightAt: (x: number, y: number) => number,
): void {
  const turn = ring.reduce((sum, a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return sum + a.x * b.y - b.x * a.y;
  }, 0);
  const sign = turn > 0 ? 1 : -1;
  const size = Math.abs(turn) / 2;
  if (size < 40 || size > 900) return;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 2.5) return;
    const [ux, uy] = [(b.x - a.x) / length, (b.y - a.y) / length];
    const count = Math.floor(length / 1.6);
    for (let k = 0; k < count; k += 1) {
      const t = ((k + 0.5) / count) * length;
      const p = {
        x: a.x + ux * t + uy * sign * 0.8,
        y: a.y + uy * t - ux * sign * 0.8,
      };
      if (!inside(p)) continue;
      const seed = mixedBits(
        (Math.round(p.x * 10) * 73856093) ^ (Math.round(p.y * 10) * 19349663),
      );
      out.push(
        TRIAL_POINT.wall,
        p.x,
        heightAt(p.x, p.y),
        p.y,
        Math.atan2(uy, ux),
        1,
        size,
        1,
        seed,
      );
    }
  });
}
