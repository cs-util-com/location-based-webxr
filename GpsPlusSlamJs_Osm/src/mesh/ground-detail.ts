/**
 * What the class of a painted texel does not say, in one byte beside it: how
 * the rows of a field run, which garden a house has, how worn the grass next
 * to a path is. A natural ground (`three/natural-ground`) is drawn from both.
 *
 * ONE BYTE, READ BY ITS CLASS. No class needs two of them, and a texel of the
 * city's whole window counts four million times.
 *
 * @see ground-detail.ts.md
 */
import { isBelowSurface } from "../model/below-surface.js";
import { featureKey } from "../model/osm-feature.js";
import { isBuilding } from "./building-heights.js";
import { paintBareGround } from "./bare-ground.js";
import type { EnuPoint } from "./enu.js";
import { longestEdgeIndex } from "./field-parcels.js";
import {
  enuPolygons,
  fillPolygon,
  GROUND_CLASS_NAMES,
  type GroundDetailInput,
} from "./ground-tint.js";
import { fillPolylineBand, type ByteRaster } from "./raster-band.js";
import { mixedUnit } from "./stable-jitter.js";

/** What the byte of a texel means. */
export type GroundDetailMeaning = "rows" | "garden" | "worn";

/** `GARDEN_PAVED` is the ground at a house's walls; 0 is no house near. */
export const GARDEN_PAVED = 255;

const value = (cls: (typeof GROUND_CLASS_NAMES)[number]): number =>
  GROUND_CLASS_NAMES.indexOf(cls) + 1;
const FARMLAND = value("farmland");
const GARDENS = [value("residential"), value("farmyard")] as const;
/** The raster's bytes of field parcels (`GroundTint.classes`). */
const PARCELS = [28, 37] as const;

/** How the detail of a texel with this class byte is read. */
export function groundDetailMeaning(cls: number): GroundDetailMeaning {
  if (cls === FARMLAND || (cls >= PARCELS[0] && cls <= PARCELS[1])) {
    return "rows";
  }
  return cls === GARDENS[0] || cls === GARDENS[1] ? "garden" : "worn";
}

/**
 * Ways whose edge is walked on, with half of their usual width, metres, and
 * how bare the ground beside them gets, 0..255. A laid path keeps people on it.
 */
const WORN_WAYS: ReadonlyMap<string, readonly [number, number]> = new Map([
  ["path", [0.7, 210]],
  ["track", [1.5, 200]],
  ["bridleway", [0.9, 210]],
  ["footway", [0.9, 120]],
  ["cycleway", [1.1, 80]],
]);
/** Surfaces of bare ground: nothing holds the walker on them. */
const SOFT = new Set(["ground", "dirt", "earth", "grass", "unpaved", "sand"]);
/** How far the wear reaches beside the way, metres, and its share there. */
const WORN_REACH = [
  [2.2, 0.4],
  [0.9, 1],
] as const;
/**
 * No wear this close to a building. Paths run round a large one on all its
 * sides, and the strip between them and the wall came out as a brown ring.
 */
const WORN_FREE_M = 5;

/** How far a garden reaches from its house, and the paving at the walls. */
const GARDEN_REACH_M = 13;
const PAVED_REACH_M = 1.7;
/** A larger building has no garden of its own. */
const GARDEN_HOUSE_MAX_M2 = 450;

/** The ring's box along its longest edge, `growM` larger on each side. */
function boxAround(ring: readonly EnuPoint[], growM: number): EnuPoint[] {
  const i = longestEdgeIndex(ring);
  const a = ring[i]!;
  const b = ring[(i + 1) % ring.length]!;
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const [ux, uy] = [(b.x - a.x) / length, (b.y - a.y) / length];
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const { x, y } of ring) {
    const u = x * ux + y * uy;
    const v = y * ux - x * uy;
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
  }
  const at = (u: number, v: number) => ({
    x: u * ux - v * uy,
    y: u * uy + v * ux,
  });
  return [
    at(u0 - growM, v0 - growM),
    at(u1 + growM, v0 - growM),
    at(u1 + growM, v1 + growM),
    at(u0 - growM, v1 + growM),
  ];
}

const areaOf = ([a, b, c]: readonly EnuPoint[]): number =>
  a === undefined || b === undefined || c === undefined
    ? 0
    : Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y);

/** 1..255 for the direction of the ring's longest edge, 0 to 180 degrees. */
function rowsAlong(ring: readonly EnuPoint[]): number {
  const i = longestEdgeIndex(ring);
  const a = ring[i];
  const b = ring[(i + 1) % ring.length];
  if (a === undefined || b === undefined) return 1;
  const half = Math.atan2(b.y - a.y, b.x - a.x) / Math.PI;
  return 1 + Math.round((half - Math.floor(half)) * 254);
}

/** The footprints that stand on the ground, each with its key. */
function footprintsOf({ features, frame }: GroundDetailInput) {
  return features.flatMap((feature) => {
    if (feature.type === "node" || isBelowSurface(feature)) return [];
    if (!isBuilding(feature)) return [];
    const rings = enuPolygons(feature, frame).flatMap((p) => p.slice(0, 1));
    return rings.map((ring) => ({ ring, key: featureKey(feature) }));
  });
}

/** The wear beside paths, 0 near buildings. */
function paintWear(
  raster: ByteRaster,
  { features, frame }: GroundDetailInput,
  footprints: readonly { readonly ring: readonly EnuPoint[] }[],
  fill: (ring: readonly EnuPoint[], byte: number) => void,
): void {
  const ways = features.flatMap((feature) => {
    if (feature.type !== "way" || isBelowSurface(feature)) return [];
    const { tags } = feature;
    const way = WORN_WAYS.get(tags["highway"] ?? "");
    if (way === undefined || tags["area"] === "yes") return [];
    if (tags["bridge"] !== undefined) return [];
    const [half, usual] = way;
    const worn = SOFT.has(tags["surface"] ?? "") ? Math.max(usual, 210) : usual;
    return [{ line: feature.geometry.map((p) => frame.toEnu(p)), half, worn }];
  });
  // THE WEAKEST FIRST, so the most worn ground is what stays at a crossing.
  ways.sort((a, b) => a.worn - b.worn);
  for (const [reachM, share] of WORN_REACH) {
    for (const { line, half, worn } of ways) {
      // A band under a texel's width would break into dashes.
      const halfM = Math.max(half + reachM, raster.texelM * 0.7);
      fillPolylineBand(raster, line, false, halfM, Math.round(worn * share));
    }
  }
  for (const { ring } of footprints) fill(boxAround(ring, WORN_FREE_M), 0);
}

/** One byte a texel, laid out as `classes`; see `groundDetailMeaning`. */
export function buildGroundDetail(input: GroundDetailInput): Uint8Array {
  const { plan, box, classes, areas } = input;
  const { width, height, texelM } = plan;
  const out = new Uint8Array(width * height);
  const fillWhere =
    (mayFill: (cls: number) => boolean) =>
    (polygon: readonly (readonly EnuPoint[])[], byte: number) => {
      fillPolygon(out, plan, box, polygon, (data, r, c0, c1) => {
        for (let i = r * width + c0; i <= r * width + c1; i++) {
          if (mayFill(classes[i]!)) data[i] = byte;
        }
      });
    };
  const meaning = Array.from({ length: 256 }, (_, v) => groundDetailMeaning(v));
  const fillAll = fillWhere(() => true);
  const fillRows = fillWhere((cls) => meaning[cls] === "rows");
  const fillGarden = fillWhere((cls) => meaning[cls] === "garden");
  const footprints = footprintsOf(input);

  // THE WEAR FIRST AND EVERYWHERE, then the other two over their own classes.
  paintWear(
    {
      data: out,
      width,
      height,
      texelM,
      originX: box.minX,
      originY: box.minY,
    },
    input,
    footprints,
    (ring, byte) => fillAll([ring], byte),
  );
  for (let i = 0; i < out.length; i++) {
    if (meaning[classes[i]!] !== "worn") out[i] = 0;
  }
  for (const { cls, polygons } of areas) {
    if (cls !== "farmland") continue;
    for (const polygon of polygons) {
      fillRows(polygon, rowsAlong(polygon[0] ?? []));
    }
  }
  // BY KEY: two gardens overlap, and the data's order must not say whose it is.
  const houses = footprints
    .filter(({ ring }) => areaOf(boxAround(ring, 0)) <= GARDEN_HOUSE_MAX_M2)
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const { ring, key } of houses) {
    const garden = 1 + Math.floor(mixedUnit(key, "garden") * 254);
    fillGarden([boxAround(ring, GARDEN_REACH_M)], garden);
  }
  for (const { ring } of houses) {
    fillGarden([boxAround(ring, PAVED_REACH_M)], GARDEN_PAVED);
  }
  return out;
}

/**
 * What a natural ground needs beside the painted classes: paints the bare
 * ground into them and gives back the detail byte of every texel.
 */
export function naturalGroundDetail(input: GroundDetailInput): Uint8Array {
  paintBareGround(input);
  return buildGroundDetail(input);
}
