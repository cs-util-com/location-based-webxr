/**
 * Great-circle distance between two points, in metres.
 *
 * @see distance.ts.md
 */

import type { LatLng } from "../model/osm-feature.js";

const EARTH_RADIUS_M = 6_371_000;
const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * Great-circle metres from `from` to `to` (haversine on a sphere of
 * 6 371 000 m). Exact enough to show a person and to rank tiles a few
 * metres apart; the clamp keeps rounding at antipodes out of `asin`.
 */
export function distanceMetres(from: LatLng, to: LatLng): number {
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(from.lat)) *
      Math.cos(toRadians(to.lat)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}
