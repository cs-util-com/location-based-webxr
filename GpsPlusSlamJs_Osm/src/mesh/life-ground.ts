/**
 * What covers the ground round the middle of a city, as a raster that answers
 * the questions of everything that moves: is this water, is there room, how
 * high are the roofs.
 *
 * @see life-ground.ts.md
 */

import { isBelowSurface } from "../model/below-surface.js";
import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { isBridgeOutline, isBridgeWay } from "./bridge-decks.js";
import {
  isBuilding,
  isBuildingPart,
  resolveHeights,
} from "./building-heights.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import {
  enuPolygons,
  fillPolygon,
  groundTintPlan,
  isPedestrianArea,
  type EnuBox,
  type GroundTintPlan,
} from "./ground-tint.js";
import { openWaterAmong } from "./level-water.js";
import { isRailTrack } from "./rail-tracks.js";
import { dedupe, isPedestrianPath, isRoad, roadWidthM } from "./roads.js";
import { coastOf, seaMask } from "./sea.js";

/** What lies at a place; several may be set. */
export const LIFE_COVER = Object.freeze({
  house: 1,
  water: 2,
  /** A street for cars. */
  road: 4,
  rail: 8,
  path: 16,
  /** A bridge, over whatever else is set. */
  bridge: 32,
  /** A paved square. */
  paved: 64,
  /** The water here is the sea; `water` is set as well. */
  sea: 128,
});

/** The side of a texel, metres; it grows where the box is very large. */
const TEXEL_M = 2;

/** How high a bridge is taken to reach over the ground, metres. */
const BRIDGE_TOP_M = 14;

/** The tallest top that is kept, metres. */
const HIGHEST_M = 255;

export interface LifeGroundOptions {
  readonly frame: EnuFrame;
  readonly box: EnuBox;
  /** Ground elevation at a position, metres. Absent: flat at 0. */
  readonly groundHeightM?: (position: LatLng) => number;
}

export interface LifeGround {
  readonly frame: EnuFrame;
  readonly box: EnuBox;
  /** The bits of {@link LIFE_COVER} at a place; 0 outside the box. */
  at(place: EnuPoint): number;
  has(place: EnuPoint): boolean;
  /** Metres of the ground itself; 0 where nobody knows. */
  heightAt(place: EnuPoint): number;
  /** The tallest roof or bridge within `radiusM`, metres over the ground. */
  topWithin(place: EnuPoint, radiusM: number): number;
  /** The share of the ground within `radiusM` that has one of `cover`. */
  share(place: EnuPoint, radiusM: number, cover: number): number;
  /**
   * Whether all ground within `radiusM` has one of `wanted` (0: anything) and
   * none of `unwanted`. False as soon as it reaches over the box.
   */
  isAll(
    place: EnuPoint,
    radiusM: number,
    wanted: number,
    unwanted: number,
  ): boolean;
}

export function buildLifeGround(
  features: readonly OsmFeature[],
  { frame, box, groundHeightM }: LifeGroundOptions,
): LifeGround {
  const plan = groundTintPlan(box, TEXEL_M);
  const { width, height, texelM } = plan;
  const cover = new Uint8Array(width * height);
  const tops = new Uint8Array(width * height);
  paint(features, frame, box, plan, cover, tops);

  const column = (x: number): number => Math.floor((x - box.minX) / texelM);
  const row = (y: number): number => Math.floor((y - box.minY) / texelM);
  const indexOf = ({ x, y }: EnuPoint): number => {
    const [c, r] = [column(x), row(y)];
    return c >= 0 && r >= 0 && c < width && r < height ? r * width + c : -1;
  };
  /** Calls back for every texel in reach; -1 for each outside the box. */
  const within = (
    { x, y }: EnuPoint,
    radiusM: number,
    each: (at: number) => boolean,
  ): boolean => {
    const reach = Math.ceil(radiusM / texelM);
    const [c, r] = [column(x), row(y)];
    const limit = (radiusM / texelM) ** 2;
    for (let dr = -reach; dr <= reach; dr += 1) {
      for (let dc = -reach; dc <= reach; dc += 1) {
        if (dr * dr + dc * dc > limit) continue;
        const [cc, rr] = [c + dc, r + dr];
        const isIn = cc >= 0 && rr >= 0 && cc < width && rr < height;
        if (!each(isIn ? rr * width + cc : -1)) return false;
      }
    }
    return true;
  };
  return {
    frame,
    box,
    at: (place) => cover[indexOf(place)] ?? 0,
    has: (place) => indexOf(place) >= 0,
    heightAt: (place) => {
      const up = groundHeightM?.(frame.toLatLng(place)) ?? 0;
      return Number.isFinite(up) ? up : 0;
    },
    topWithin(place, radiusM) {
      let top = 0;
      within(place, radiusM, (at) => {
        top = Math.max(top, tops[at] ?? 0);
        return true;
      });
      return top;
    },
    share(place, radiusM, wanted) {
      let all = 0;
      let hits = 0;
      within(place, radiusM, (at) => {
        all += 1;
        if (((cover[at] ?? 0) & wanted) !== 0) hits += 1;
        return true;
      });
      return hits / all;
    },
    isAll: (place, radiusM, wanted, unwanted) =>
      within(place, radiusM, (at) => {
        const has = cover[at];
        if (has === undefined || (has & unwanted) !== 0) return false;
        return wanted === 0 || (has & wanted) !== 0;
      }),
  };
}

function paint(
  features: readonly OsmFeature[],
  frame: EnuFrame,
  box: EnuBox,
  plan: GroundTintPlan,
  cover: Uint8Array,
  tops: Uint8Array,
): void {
  const fill = (
    polygon: readonly (readonly EnuPoint[])[],
    bit: number,
    topM = 0,
  ): void => {
    fillPolygon(cover, plan, box, polygon, (_, r, from, to) => {
      const end = r * plan.width + to;
      for (let at = r * plan.width + from; at <= end; at += 1) {
        cover[at]! |= bit;
        if (topM > tops[at]!) tops[at] = Math.min(HIGHEST_M, Math.ceil(topM));
      }
    });
  };
  const stroke = (
    line: readonly EnuPoint[],
    halfM: number,
    bit: number,
    topM = 0,
  ): void => {
    // A stroke thinner than a texel would fall between the texels' middles.
    const half = Math.max(halfM, plan.texelM * 0.75);
    for (let k = 1; k < line.length; k += 1) {
      const [a, b] = [line[k - 1]!, line[k]!];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length === 0) continue;
      const [ux, uy] = [
        ((b.x - a.x) / length) * half,
        ((b.y - a.y) / length) * half,
      ];
      fill(
        [
          [
            { x: a.x - ux - uy, y: a.y - uy + ux },
            { x: b.x + ux - uy, y: b.y + uy + ux },
            { x: b.x + ux + uy, y: b.y + uy - ux },
            { x: a.x - ux + uy, y: a.y - uy - ux },
          ],
        ],
        bit,
        topM,
      );
    }
  };

  const open = openWaterAmong(features);
  for (const feature of open) {
    if (feature.tags["natural"] === "coastline") continue;
    for (const polygon of enuPolygons(feature, frame)) {
      fill(polygon, LIFE_COVER.water);
    }
  }
  const middles = (from: number, count: number): Float64Array =>
    Float64Array.from(
      { length: count },
      (_, i) => from + (i + 0.5) * plan.texelM,
    );
  seaMask(
    coastOf(open, frame),
    middles(box.minX, plan.width),
    middles(box.minY, plan.height),
  )?.forEach((isSea, at) => {
    if (isSea === 1) cover[at]! |= LIFE_COVER.water | LIFE_COVER.sea;
  });

  for (const feature of features) {
    if (feature.type === "node" || isBelowSurface(feature)) continue;
    const { tags } = feature;
    if (isBuilding(feature) || isBuildingPart(feature)) {
      const { totalHeightM } = resolveHeights(tags);
      for (const polygon of enuPolygons(feature, frame)) {
        fill(polygon, LIFE_COVER.house, totalHeightM);
      }
      continue;
    }
    if (isPedestrianArea(tags) || isBridgeOutline(feature)) {
      const isBridge = isBridgeOutline(feature);
      for (const polygon of enuPolygons(feature, frame)) {
        fill(
          polygon,
          isBridge ? LIFE_COVER.bridge : LIFE_COVER.paved,
          isBridge ? BRIDGE_TOP_M : 0,
        );
      }
      continue;
    }
    if (feature.type !== "way") continue;
    const isTrack = isRailTrack(feature);
    if (!isTrack && !isRoad(feature)) continue;
    const line = dedupe(feature.geometry.map((place) => frame.toEnu(place)));
    const isBridge = isBridgeWay(feature);
    stroke(
      line,
      isTrack ? 1.5 : roadWidthM(tags) / 2,
      (isTrack
        ? LIFE_COVER.rail
        : isPedestrianPath(feature)
          ? LIFE_COVER.path
          : LIFE_COVER.road) | (isBridge ? LIFE_COVER.bridge : 0),
      isBridge ? BRIDGE_TOP_M : 0,
    );
  }
}
