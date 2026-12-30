/**
 * What lies under each class of the painted ground, one RGBA texel beside the
 * tint's own: the class value, the direction of the rows on it, how worn it is
 * and a seed. A page draws field rows, mown stripes, worn path edges and the
 * yards around houses from it.
 *
 * @see ground-surface.ts.md
 */
import type { OsmFeature } from "../model/osm-feature.js";
import { featureKey } from "../model/osm-feature.js";
import { isBelowSurface } from "../model/below-surface.js";
import { isBuilding } from "./building-heights.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { longestEdgeIndex } from "./field-parcels.js";
import {
  enuPolygons,
  fillPolygon,
  type EnuBox,
  type GroundTintEntry,
  type GroundTintPlan,
} from "./ground-tint.js";
import { fillPolylineBand, type ByteRaster } from "./raster-band.js";
import { stableHash } from "./stable-jitter.js";

/** Ways people walk or drive on beside grass, with half of their usual width. */
const WORN_WAYS: ReadonlyMap<string, number> = new Map([
  ["footway", 0.9],
  ["path", 0.7],
  ["track", 1.5],
  ["bridleway", 0.9],
  ["cycleway", 1.1],
  ["steps", 0.9],
]);
/** How far the ground beside a way is worn, metres, and how much (0..255). */
const WORN_BANDS = [
  [2.6, 90],
  [1.2, 215],
] as const;
/** How far a yard reaches from its house, and the paving at its walls. */
const YARD_M = 11;
const PAVED_M = 1.6;
/** A larger building has no garden. */
const YARD_HOUSE_MAX_M2 = 500;

export interface GroundSurfaceInput {
  readonly features: readonly OsmFeature[];
  readonly frame: EnuFrame;
  readonly plan: GroundTintPlan;
  readonly box: EnuBox;
  readonly classes: Uint8Array;
  /** The painted areas in paint order. */
  readonly areas: readonly GroundTintEntry[];
}

/** 1..255 for a direction of 0..180 degrees; 0 stands for none. */
function angleByte(ring: readonly EnuPoint[]): number {
  const i = longestEdgeIndex(ring);
  const a = ring[i];
  const b = ring[(i + 1) % ring.length];
  if (a === undefined || b === undefined) return 0;
  const turn = Math.atan2(b.y - a.y, b.x - a.x) / Math.PI;
  return 1 + Math.round((((turn % 1) + 1) % 1) * 254);
}

/** The box of `ring` along its longest edge, `growM` larger on each side. */
function grownBox(ring: readonly EnuPoint[], growM: number): EnuPoint[] {
  const i = longestEdgeIndex(ring);
  const a = ring[i]!;
  const b = ring[(i + 1) % ring.length]!;
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const [ux, uy] = [(b.x - a.x) / length, (b.y - a.y) / length];
  const us = ring.map((p) => p.x * ux + p.y * uy);
  const vs = ring.map((p) => p.y * ux - p.x * uy);
  const [u0, u1] = [Math.min(...us) - growM, Math.max(...us) + growM];
  const [v0, v1] = [Math.min(...vs) - growM, Math.max(...vs) + growM];
  const at = (u: number, v: number) => ({
    x: u * ux - v * uy,
    y: u * uy + v * ux,
  });
  return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
}

/** RGBA bytes: class value, direction, worn share, seed. Row 0 is the south. */
export function groundSurfaceRaster(input: GroundSurfaceInput): Uint8Array {
  const { features, frame, plan, box, classes, areas } = input;
  const { width, height, texelM } = plan;
  const angle = new Uint8Array(width * height);
  const worn = new Uint8Array(width * height);
  const seeds = new Uint8Array(width * height);
  const fill = (
    ring: readonly (readonly EnuPoint[])[],
    paint: (from: number, to: number) => void,
  ) => {
    fillPolygon(classes, plan, box, ring, (_, r, c0, c1) => {
      paint(r * width + c0, r * width + c1 + 1);
    });
  };
  for (const { key, cls, polygons } of areas) {
    // A district is no yard: 0 says that no house is near.
    const isDistrict = cls === "residential" || cls === "farmyard";
    polygons.forEach((polygon, i) => {
      const turn = angleByte(polygon[0] ?? []);
      const seed = isDistrict
        ? 0
        : stableHash(`${key}#${String(i)}`) & 0xff;
      fill(polygon, (from, to) => {
        angle.fill(turn, from, to);
        seeds.fill(seed, from, to);
      });
    });
  }
  const homes = classes.map((value) => (value === 1 || value === 7 ? 1 : 0));
  const houses = features.flatMap((feature) => {
    if (feature.type === "node" || !isBuilding(feature)) return [];
    if (isBelowSurface(feature)) return [];
    const ring = enuPolygons(feature, frame)[0]?.[0];
    if (ring === undefined) return [];
    const own = grownBox(ring, 0);
    const side = (a: EnuPoint, b: EnuPoint) => Math.hypot(b.x - a.x, b.y - a.y);
    const areaM2 = side(own[0]!, own[1]!) * side(own[1]!, own[2]!);
    if (areaM2 > YARD_HOUSE_MAX_M2) return [];
    return [{ ring, seed: (stableHash(featureKey(feature)) & 0xff) || 1 }];
  });
  for (const { ring, seed } of houses) {
    const turn = angleByte(ring);
    fill([grownBox(ring, YARD_M)], (from, to) => {
      for (let i = from; i < to; i++) {
        if (homes[i] === 0) continue;
        angle[i] = turn;
        seeds[i] = seed;
      }
    });
  }
  for (const { ring } of houses) {
    fill([grownBox(ring, PAVED_M)], (from, to) => {
      for (let i = from; i < to; i++) if (homes[i] === 1) worn[i] = 255;
    });
  }
  const raster: ByteRaster = {
    data: worn,
    width,
    height,
    texelM,
    originX: box.minX,
    originY: box.minY,
  };
  for (const [beside, value] of WORN_BANDS) {
    for (const feature of features) {
      if (feature.type !== "way" || isBelowSurface(feature)) continue;
      const half = WORN_WAYS.get(feature.tags["highway"] ?? "");
      if (half === undefined || feature.tags["area"] === "yes") continue;
      if (feature.tags["bridge"] !== undefined) continue;
      const line = feature.geometry.map((p) => frame.toEnu(p));
      fillPolylineBand(
        raster,
        line,
        false,
        Math.max(half + beside, texelM * 0.7),
        value,
      );
    }
  }
  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < classes.length; i++) {
    out[i * 4] = classes[i]!;
    out[i * 4 + 1] = angle[i]!;
    out[i * 4 + 2] = worn[i]!;
    out[i * 4 + 3] = seeds[i]!;
  }
  return out;
}
