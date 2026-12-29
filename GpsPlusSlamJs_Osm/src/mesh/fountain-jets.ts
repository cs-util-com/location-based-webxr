/**
 * Where a jet of water rises, and how high: over the middle of each fountain's
 * basin, and over the model of a fountain that is mapped as a point.
 *
 * @see fountain-jets.ts.md
 */

import { isBelowSurface } from "../model/below-surface.js";
import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { featureKey } from "../model/osm-feature.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import { isFountain, isFountainArea, resolveBarrier } from "./barriers.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { basinWaterLevelM } from "./fountain-basin.js";
import { enuPolygons, polygonAreaM2 } from "./ground-tint.js";
import { poiModelFor } from "./poi-models.js";
import { stablePoiScale } from "./stable-jitter.js";
import { isPoiNode, poiKind } from "./poi.js";

export interface FountainJet {
  /** East and north in the frame, metres. */
  readonly x: number;
  readonly y: number;
  /** The height of the water it rises from. */
  readonly baseM: number;
  /** How far it rises over that. */
  readonly heightM: number;
  /** Whether it rises from the model of a fountain mapped as a point. */
  readonly onModel: boolean;
}

export interface FountainJetOptions {
  readonly frame: EnuFrame;
  /** The ground at a position, finite metres. */
  readonly groundHeightM: (position: LatLng) => number;
}

/** A jet's height: `LOW_M` and this share of the basin's radius, up to `HIGH_M`. */
const PER_RADIUS = 0.45;
const LOW_M = 0.6;
const HIGH_M = 5;

/** The jet on the small model, metres. */
const MODEL_JET_M = 0.7;

const FOUNTAIN = "amenity=fountain";

/** The centroid of a ring; undefined for one that encloses nothing. */
function middleOf(ring: readonly EnuPoint[]): EnuPoint | undefined {
  const [first] = ring;
  if (first === undefined) return undefined;
  let [twice, x, y] = [0, 0, 0];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    // From the first corner: far from the origin the products lose digits.
    const [px, py] = [p.x - first.x, p.y - first.y];
    const [qx, qy] = [q.x - first.x, q.y - first.y];
    const cross = px * qy - qx * py;
    twice += cross;
    x += (px + qx) * cross;
    y += (py + qy) * cross;
  });
  if (twice === 0) return undefined;
  return { x: first.x + x / (3 * twice), y: first.y + y / (3 * twice) };
}

const lengthOf = (ring: readonly EnuPoint[]): number =>
  ring.reduce((sum, p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return sum + Math.hypot(q.x - p.x, q.y - p.y);
  }, 0);

/** The jets of all fountains among `features`, each at most one. */
export function fountainJets(
  features: Iterable<OsmFeature>,
  { frame, groundHeightM }: FountainJetOptions,
): FountainJet[] {
  const fountains = [...features].filter(({ tags }) => isFountain(tags));
  const points = fountains.flatMap((feature) => {
    if (feature.type !== "node" || !isPoiNode(feature)) return [];
    // Another model stands there, a statue say, and no water with it.
    if (poiKind(feature.tags) !== FOUNTAIN) return [];
    const scale = stablePoiScale(featureKey(feature));
    const topM = (poiModelFor(FOUNTAIN)?.heightM ?? 0) * scale;
    return {
      ...frame.toEnu(feature.position),
      baseM: groundHeightM(feature.position) + topM,
      heightM: MODEL_JET_M * scale,
      onModel: true,
    };
  });
  const basins = fountains.flatMap((feature) => {
    if (!isFountainArea(feature) || isBelowSurface(feature)) return [];
    const { heightM } = resolveBarrier(feature.tags);
    return enuPolygons(feature, frame).flatMap((polygon) => {
      const ring = polygon[0]!;
      const middle = middleOf(ring);
      if (middle === undefined || !polygonHolds(polygon, middle)) return [];
      if (points.some((point) => containsPoint(ring, point))) return [];
      const radiusM = (2 * polygonAreaM2(polygon)) / lengthOf(ring);
      return {
        ...middle,
        baseM: basinWaterLevelM(ring, heightM, (p) =>
          groundHeightM(frame.toLatLng(p)),
        ),
        heightM: Math.min(HIGH_M, LOW_M + PER_RADIUS * radiusM),
        onModel: false,
      };
    });
  });
  return [...points, ...basins];
}

/** Whether a point lies in a polygon and in none of its holes. */
const polygonHolds = (
  [outer, ...holes]: readonly (readonly EnuPoint[])[],
  point: EnuPoint,
): boolean =>
  containsPoint(outer!, point) &&
  !holes.some((hole) => containsPoint(hole, point));
