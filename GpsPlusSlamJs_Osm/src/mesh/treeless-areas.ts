/**
 * The parks and cemeteries whose trees nobody mapped: large enough to have
 * some, with hardly a mapped tree and no wood in them. What the forest tiles
 * may scatter a few invented trees over.
 *
 * ASKED OF THE WHOLE AREA, not of one tile: a park reaches over several, and
 * each has to give the same answer or the trees would end at a tile's edge.
 *
 * @see treeless-areas.ts.md
 */

import {
  featureKey,
  type OsmFeature,
  type OsmFeatureKey,
  type OsmTags,
} from "../model/osm-feature.js";
import { isBelowSurface } from "../model/below-surface.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import { minMaxOf } from "../utils/min-max.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";
import { isCemetery } from "./graves.js";
import { enuPolygons, polygonAreaM2 } from "./ground-tint.js";
import { cosmeticTreeSource } from "./tree-grid.js";
import { isTree } from "./trees.js";

/** What kind of area gets trees. */
export type TreelessArea = "park" | "cemetery";

/** A smaller park can well be a lawn, square metres. */
export const TREELESS_MIN_AREA_M2 = 3000;
/** Fewer mapped trees than one in this many square metres is hardly any. */
export const TREELESS_M2_PER_TREE = 5000;

/** Whether an area is one that has trees in most places. */
function kindOf(tags: OsmTags): TreelessArea | undefined {
  if (isCemetery(tags)) return "cemetery";
  const leisure = tags["leisure"];
  return leisure === "park" || leisure === "garden" ? "park" : undefined;
}

/** A point of the feature, in or near it. */
function pointOf(feature: OsmFeature) {
  if (feature.type === "node") return feature.position;
  if (feature.type === "way") return feature.geometry[0];
  return feature.members.find(({ geometry }) => geometry?.[0])?.geometry?.[0];
}

/** The areas of `features` without trees, by key. */
export function treelessAreas(
  features: Iterable<OsmFeature>,
): ReadonlyMap<OsmFeatureKey, TreelessArea> {
  const areas: { readonly feature: OsmFeature; readonly kind: TreelessArea }[] =
    [];
  const trees: OsmFeature[] = [];
  const woods: OsmFeature[] = [];
  for (const feature of features) {
    if (isTree(feature)) trees.push(feature);
    else if (cosmeticTreeSource(feature) !== undefined) woods.push(feature);
    else if (feature.type !== "node" && !isBelowSurface(feature)) {
      const kind = kindOf(feature.tags);
      if (kind !== undefined) areas.push({ feature, kind });
    }
  }
  const out = new Map<OsmFeatureKey, TreelessArea>();
  const [first] = areas;
  const origin = first && pointOf(first.feature);
  if (origin === undefined) return out;
  const frame = enuFrameAt(origin);
  const places = (of: readonly OsmFeature[]): EnuPoint[] =>
    of.flatMap((feature) => {
      const p = pointOf(feature);
      return p === undefined ? [] : [frame.toEnu(p)];
    });
  const [treesAt, woodsAt] = [places(trees), places(woods)];
  for (const { feature, kind } of areas) {
    const polygons = enuPolygons(feature, frame);
    const areaM2 = polygons.reduce((sum, one) => sum + polygonAreaM2(one), 0);
    if (areaM2 < TREELESS_MIN_AREA_M2) continue;
    const count = countInside(polygons, treesAt);
    if (count * TREELESS_M2_PER_TREE > areaM2) continue;
    if (countInside(polygons, woodsAt) > 0) continue;
    out.set(featureKey(feature), kind);
  }
  return out;
}

function countInside(
  polygons: readonly (readonly (readonly EnuPoint[])[])[],
  points: readonly EnuPoint[],
): number {
  let count = 0;
  for (const [outer = []] of polygons) {
    if (outer.length < 3) continue;
    const [x0, x1] = minMaxOf(outer.map((p) => p.x));
    const [y0, y1] = minMaxOf(outer.map((p) => p.y));
    for (const p of points) {
      if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
      if (containsPoint(outer, p)) count += 1;
    }
  }
  return count;
}
