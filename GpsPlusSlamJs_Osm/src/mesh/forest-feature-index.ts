/**
 * Picks, for one forest tile, the features that can change it: those whose
 * box touches the tile's box grown by the exclusion reach
 * (`forestTileReachBounds`).
 *
 * WHY THIS EXISTS. `buildForestTile` reads every feature it is given (it
 * sorts them by key and rings every building), so a consumer that hands it
 * the whole loaded city pays for the city once per tile. A city holds tens
 * of thousands of features and a view about 150 tiles. The boxes are
 * computed once per feature set; a tile then costs one box test per feature.
 *
 * A PICK NEVER CHANGES A TILE: every feature the generator can use for a
 * tile (a wood, orchard or row reaching into it, a road or building within
 * the reach) has a position inside the grown box or a box that crosses it,
 * so it is kept. `forest-feature-index.property.test.ts` pins that.
 *
 * @see forest-feature-index.ts.md
 */

import type {
  LatLng,
  OsmFeature,
  OsmFeatureKey,
} from "../model/osm-feature.js";
import { bboxesIntersect, type Bbox } from "../spatial/clip.js";
import { forestTileReachBounds } from "./forest-tiles.js";
import { treelessAreas, type TreelessArea } from "./treeless-areas.js";

export interface ForestFeatureIndex {
  /** Features held (those with at least one finite position). */
  readonly size: number;
  /** The features whose box touches tile `key`'s grown box, in input order. */
  near(key: string): OsmFeature[];
  /** The parks and cemeteries without trees; worked out when first asked. */
  treeless(): ReadonlyMap<OsmFeatureKey, TreelessArea>;
}

/** An index over `features`; it keeps them, so build a new one when they change. */
export function createForestFeatureIndex(
  features: Iterable<OsmFeature>,
): ForestFeatureIndex {
  const held: { feature: OsmFeature; box: Bbox }[] = [];
  for (const feature of features) {
    const box = featureBox(feature);
    if (box !== undefined) held.push({ feature, box });
  }
  let treeless: ReadonlyMap<OsmFeatureKey, TreelessArea> | undefined;
  return {
    size: held.length,
    treeless: () =>
      (treeless ??= treelessAreas(held.map(({ feature }) => feature))),
    near(key) {
      const reach = forestTileReachBounds(key);
      const out: OsmFeature[] = [];
      for (const { feature, box } of held) {
        if (bboxesIntersect(box, reach)) out.push(feature);
      }
      return out;
    },
  };
}

/** The box of every position a feature carries, or undefined without one. */
function featureBox(feature: OsmFeature): Bbox | undefined {
  const box = {
    south: Infinity,
    west: Infinity,
    north: -Infinity,
    east: -Infinity,
  };
  const grow = (p: LatLng | undefined): void => {
    if (p === undefined || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) {
      return;
    }
    box.south = Math.min(box.south, p.lat);
    box.north = Math.max(box.north, p.lat);
    box.west = Math.min(box.west, p.lng);
    box.east = Math.max(box.east, p.lng);
  };
  if (feature.type === "node") grow(feature.position);
  else if (feature.type === "way") feature.geometry.forEach(grow);
  else {
    for (const member of feature.members) {
      grow(member.position);
      member.geometry?.forEach(grow);
    }
  }
  return box.south <= box.north ? box : undefined;
}
