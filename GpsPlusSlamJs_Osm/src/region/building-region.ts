/**
 * How houses are built at any place on Earth, coarse: about twenty regions
 * that share their roofs, windows and what hangs on a wall.
 *
 * @see building-region.ts.md
 */

import type { LatLng } from "../model/osm-feature.js";
import { metresPerDegreeAt } from "../spatial/metres-per-degree.js";
import { containsPoint, type PlanarPoint } from "../spatial/point-in-ring.js";
import { pointToSegment } from "../spatial/segment-distance.js";
import { minMaxOf } from "../utils/min-max.js";
import { BUILDING_OUTLINES } from "./building-outlines.js";
import { pickShare, rollOfPlace, sharesOf, type Share } from "./shares.js";

/** A region whose houses look alike. */
export type BuildingRegion = keyof typeof BUILDING_OUTLINES;

/** All regions, in a fixed order. */
export const BUILDING_REGIONS = Object.keys(
  BUILDING_OUTLINES,
) as readonly BuildingRegion[];

/** This far on either side of a border the neighbour's houses still occur. */
const BORDER_BLUR_M = 25_000;

interface Ring {
  readonly region: BuildingRegion;
  readonly corners: readonly (readonly [lng: number, lat: number])[];
  readonly west: number;
  readonly east: number;
  readonly south: number;
  readonly north: number;
}

const RINGS: readonly Ring[] = BUILDING_REGIONS.flatMap((region) =>
  BUILDING_OUTLINES[region].map((corners) => {
    const [west, east] = minMaxOf(corners.map(([lng]) => lng));
    const [south, north] = minMaxOf(corners.map(([, lat]) => lat));
    return { region, corners, west, east, south, north };
  }),
);

/** A ring as seen from a place, which lies at 0, 0; lengths in metres. */
interface SeenRing {
  readonly ring: Ring;
  /** The place's longitude, in the ring's turn of the Earth. */
  readonly lng: number;
  /** No corner of the ring is nearer than this. */
  readonly atLeast: number;
}

function seenFrom({ lat, lng }: LatLng, perDegree: PerDegree): SeenRing[] {
  return RINGS.map((ring) => {
    const middle = (ring.west + ring.east) / 2;
    // The whole ring turns, never a single corner: that would tear it.
    const turned = lng + 360 * Math.round((middle - lng) / 360);
    const atLeast = Math.hypot(
      Math.max(0, ring.west - turned, turned - ring.east) * perDegree.east,
      Math.max(0, ring.south - lat, lat - ring.north) * perDegree.north,
    );
    return { ring, lng: turned, atLeast };
  }).sort((a, b) => a.atLeast - b.atLeast);
}

type PerDegree = ReturnType<typeof metresPerDegreeAt>;

const HERE: PlanarPoint = { x: 0, y: 0 };

/** Metres from a place to a ring, below 0 inside; true near the place only. */
function metresOutside(
  lat: number,
  { ring, lng }: SeenRing,
  perDegree: PerDegree,
): number {
  const planar = ring.corners.map(([cornerLng, cornerLat]) => ({
    x: (cornerLng - lng) * perDegree.east,
    y: (cornerLat - lat) * perDegree.north,
  }));
  let nearest = Infinity;
  let from = planar.at(-1) as PlanarPoint;
  for (const to of planar) {
    nearest = Math.min(nearest, pointToSegment(HERE, from, to));
    from = to;
  }
  return containsPoint(planar, HERE) ? -nearest : nearest;
}

/**
 * The building regions of a place with the share of each: one in most places,
 * two or more within 25 km of a border, changing smoothly with the place. At
 * sea and far from any outline it is the nearest region.
 *
 * @throws RangeError for a latitude or longitude that is no finite number
 */
export function buildingRegionSharesAt(
  place: LatLng,
): readonly Share<BuildingRegion>[] {
  if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) {
    throw new RangeError(`No place on Earth: ${place.lat}, ${place.lng}`);
  }
  const perDegree = metresPerDegreeAt(place.lat);
  const nearest = new Map<BuildingRegion, number>();
  let least = Infinity;
  for (const seen of seenFrom(place, perDegree)) {
    // No ring from here on is near enough for a share.
    if (seen.atLeast > least + 2 * BORDER_BLUR_M) break;
    const outside = metresOutside(place.lat, seen, perDegree);
    least = Math.min(least, outside);
    const { region } = seen.ring;
    nearest.set(region, Math.min(outside, nearest.get(region) ?? Infinity));
  }
  return sharesOf(
    BUILDING_REGIONS.map((region) => [
      region,
      Math.max(
        0,
        1 - ((nearest.get(region) ?? Infinity) - least) / (2 * BORDER_BLUR_M),
      ),
    ]),
  );
}

/**
 * The building region of a place. Near a border neighbours differ, each region
 * as often as its share; the same place has the same answer at every visit.
 */
export function buildingRegionAt(place: LatLng): BuildingRegion {
  return pickShare(
    buildingRegionSharesAt(place),
    rollOfPlace(place, "building-region"),
  );
}
