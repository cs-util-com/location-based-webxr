/**
 * Which way of building windows belongs to a place: six coarse regions of the
 * Earth, by latitude and longitude alone.
 *
 * COARSE ON PURPOSE. A border here only makes one kind of window likelier
 * than another, so a few hundred kilometres more or less show in no street,
 * and no city or country is named in code.
 *
 * @see front-regions.ts.md
 */

import type { LatLng } from "../model/osm-feature.js";

/**
 * - `europe`: two leaves with a light over them.
 * - `britain`: sashes that slide up; also Australia and New Zealand.
 * - `america`: sashes in brick, piers on towers.
 * - `south`: tall narrow windows in thick walls, the Mediterranean and Latin
 *   America.
 * - `eastasia`: wide sliding panes in aluminium.
 * - `tropic`: small or sliding windows, many gaps.
 */
export type FrontRegion =
  "europe" | "britain" | "america" | "south" | "eastasia" | "tropic";

type Box = readonly [
  region: FrontRegion,
  south: number,
  north: number,
  west: number,
  east: number,
];

/** The first box that holds the place wins. */
const BOXES: readonly Box[] = [
  ["britain", 49.8, 61, -11, 1.8],
  ["britain", -48, -10, 112, 180],
  ["america", 25, 72, -170, -52],
  ["south", -60, 25, -120, -30],
  ["south", 29, 44.5, -32, 60],
  ["europe", 44.5, 82, -25, 180],
  ["eastasia", 21, 46, 100, 150],
];

/** The region of a place; `tropic` for one that no box holds. */
export function frontRegionAt({ lat, lng }: LatLng): FrontRegion {
  const found = BOXES.find(
    ([, south, north, west, east]) =>
      lat >= south && lat < north && lng >= west && lng < east,
  );
  return found?.[0] ?? "tropic";
}
