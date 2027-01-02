/**
 * Which habit of making windows belongs to a place: the building regions of
 * the Earth (`region/building-region.ts`), gathered into the few that a front
 * shows.
 *
 * @see front-regions.ts.md
 */

import type { LatLng } from "../model/osm-feature.js";
import {
  buildingRegionSharesAt,
  type BuildingRegion,
} from "../region/building-region.js";
import { pickShare, type Share } from "../region/shares.js";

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

const REGION_OF: Readonly<Record<BuildingRegion, FrontRegion>> = {
  "north-america": "america",
  "central-america": "south",
  "south-america": "south",
  "british-isles": "britain",
  nordic: "europe",
  "western-europe": "europe",
  "central-europe": "europe",
  mediterranean: "south",
  "eastern-europe": "europe",
  "north-africa": "south",
  "sub-saharan-africa": "tropic",
  "southern-africa": "britain",
  "middle-east": "south",
  "central-asia": "europe",
  "south-asia": "tropic",
  china: "eastasia",
  korea: "eastasia",
  japan: "eastasia",
  "southeast-asia": "tropic",
  australasia: "britain",
  "pacific-islands": "tropic",
};

/** Places this close, in degrees, have the same shares: about 5 km. */
const SAME_DEG = 0.05;

/**
 * Asks for the region of a building by its place and a roll in 0..1 of its
 * own, which decides near a border. The shares of a place are asked once.
 */
export function frontRegions(): (at: LatLng, roll: number) => FrontRegion {
  const known = new Map<string, readonly Share<BuildingRegion>[]>();
  return ({ lat, lng }, roll) => {
    const [a, b] = [Math.round(lat / SAME_DEG), Math.round(lng / SAME_DEG)];
    const key = `${a},${b}`;
    let shares = known.get(key);
    if (shares === undefined) {
      shares = buildingRegionSharesAt({ lat: a * SAME_DEG, lng: b * SAME_DEG });
      known.set(key, shares);
    }
    return REGION_OF[pickShare(shares, roll)];
  };
}
