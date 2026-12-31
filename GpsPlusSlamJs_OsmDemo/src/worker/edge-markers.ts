/**
 * Which map cell knows a marker at the edge of another cell best.
 *
 * What stands around a bench decides which way it faces, and a cell's data ends
 * at its box. The cell that draws a marker there can lack the fountain in front
 * of it, and which cell draws it hangs on where the user stands. So the cell that
 * reaches furthest beyond the marker says how it stands, whichever came first.
 *
 * @see edge-markers.ts.md
 */

import { LAYOUT_REACH_M, metresPerDegreeAt, type LatLng } from "osm-h3";

import type { Bounds } from "../fetch-extent.js";

/**
 * How far the box reaches beyond the place on its nearest side, metres; no more
 * than what decides about an object, for beyond that nothing is missing.
 */
function marginM(box: Bounds, { lat, lng }: LatLng): number {
  const perDegree = metresPerDegreeAt(lat);
  return Math.min(
    LAYOUT_REACH_M,
    (lat - box.south) * perDegree.north,
    (box.north - lat) * perDegree.north,
    (lng - box.west) * perDegree.east,
    (box.east - lng) * perDegree.east,
  );
}

/**
 * Whether the cell with `box` knows the surroundings of `place` better than each
 * cell in `earlier`, the boxes of those before it that have the object too.
 */
export function knowsBetter(
  box: Bounds,
  earlier: readonly Bounds[],
  place: LatLng,
): boolean {
  const own = marginM(box, place);
  return earlier.every((other) => marginM(other, place) < own);
}
