/**
 * Great-circle distance between two points, in metres.
 *
 * @see distance.ts.md
 */

import { greatCircleDistance } from "h3-js";

import type { LatLng } from "../model/osm-feature.js";

/**
 * Great-circle metres from `from` to `to`: h3-js's `greatCircleDistance`
 * with `LatLng` objects in place of `[lat, lng]` pairs.
 */
export function distanceMetres(from: LatLng, to: LatLng): number {
  return greatCircleDistance([from.lat, from.lng], [to.lat, to.lng], "m");
}
