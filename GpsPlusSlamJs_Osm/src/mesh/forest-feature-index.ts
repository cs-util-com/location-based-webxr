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

import {
  featureKey,
  type LatLng,
  type OsmFeature,
  type OsmFeatureKey,
} from "../model/osm-feature.js";
import { bboxesIntersect, type Bbox } from "../spatial/clip.js";
import { fetchCellsOver, forestTileReachBounds } from "./forest-tiles.js";
import { treelessAreas, type TreelessArea } from "./treeless-areas.js";

/** A park or cemetery without trees that reaches into a tile. */
export interface TreelessNearby {
  readonly key: OsmFeatureKey;
  readonly kind: TreelessArea;
  /**
   * The fetch cells its box overlaps. A mapped tree in one that is not loaded
   * yet can still make it an area with trees.
   */
  readonly cells: readonly string[];
}

export interface ForestFeatureIndex {
  /** Features held (those with at least one finite position). */
  readonly size: number;
  /** The features whose box touches tile `key`'s grown box, in input order. */
  near(key: string): OsmFeature[];
  /** The parks and cemeteries without trees; worked out when first asked. */
  treeless(): ReadonlyMap<OsmFeatureKey, TreelessArea>;
  /** Those of them whose box touches tile `key`'s grown box. */
  treelessNear(key: string): TreelessNearby[];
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
  const allTreeless = () =>
    (treeless ??= treelessAreas(held.map(({ feature }) => feature)));
  let nearby: (TreelessNearby & { readonly box: Bbox })[] | undefined;
  const withBoxes = () =>
    held.flatMap(({ feature, box }) => {
      const key = featureKey(feature);
      const kind = allTreeless().get(key);
      return kind === undefined
        ? []
        : [{ key, kind, box, cells: fetchCellsOver(box) }];
    });
  return {
    size: held.length,
    treeless: allTreeless,
    treelessNear(key) {
      const reach = forestTileReachBounds(key);
      nearby ??= withBoxes();
      return nearby
        .filter(({ box }) => bboxesIntersect(box, reach))
        .map(({ key: area, kind, cells }) => ({ key: area, kind, cells }));
    },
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
