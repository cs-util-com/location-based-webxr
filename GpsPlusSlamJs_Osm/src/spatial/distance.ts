/**
 * Great-circle distance between two points, in metres.
 *
 * @see distance.ts.md
 */

import { greatCircleDistance } from "h3-js";

import type { LatLng } from "../model/osm-feature.js";

/** Half the circumference on h3-js's sphere: twice an exact quarter. */
const HALF_CIRCUMFERENCE_M = 2 * greatCircleDistance([0, 0], [0, 90], "m");

/**
 * Great-circle metres from `from` to `to`: h3-js's `greatCircleDistance`
 * with `LatLng` objects in place of `[lat, lng]` pairs. At some exact
 * antipodes h3-js's haversine term rounds past 1 and it returns NaN; that
 * case is half the circumference, the only distance it can be.
 */
export function distanceMetres(from: LatLng, to: LatLng): number {
  const metres = greatCircleDistance(
    [from.lat, from.lng],
    [to.lat, to.lng],
    "m",
  );
  return Number.isNaN(metres) ? HALF_CIRCUMFERENCE_M : metres;
}
