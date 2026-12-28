/**
 * The ground one feature stands on: the terrain, unless something carries it.
 *
 * The builders of what a bridge can carry (roads, squares, plates, barriers,
 * street furniture, markers) read these heights, so what lies on a bridge is
 * lifted by one rule (`bridge-decks.ts`) and not once per builder.
 *
 * @see ground-for.ts.md
 */

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import type { EnuPoint } from "./enu.js";

/** Height at a position, metres. */
export type HeightAt = (position: LatLng) => number;

/** A corner of a bridge's surface, in ENU metres. */
export interface DeckCorner extends EnuPoint {
  readonly height: number;
}

/** The heights a builder is given. */
export interface GroundHeights {
  /** Ground elevation at a position, metres. Absent: flat at 0. */
  readonly groundHeightM?: HeightAt;
  /**
   * The height for one feature that something carries over the ground, or
   * undefined where it lies on it. Absent: everything lies on the ground.
   */
  readonly heightFor?: (feature: OsmFeature) => HeightAt | undefined;
  /**
   * The triangles of the closed surface under one way of a bridge and beside
   * it (`bridge-surfaces.ts`); none for every other feature.
   */
  readonly surfaceFor?: (feature: OsmFeature) => readonly DeckCorner[][];
  /**
   * The walls under a way on land that a bridge's end holds over the ground
   * (`bridge-ramps.ts`), each by its four corners; undefined for every other
   * feature.
   */
  readonly wallsFor?: (
    feature: OsmFeature,
  ) => readonly (readonly DeckCorner[])[] | undefined;
}

/** What `feature` stands on; undefined when that is flat at 0. */
export function groundFor(
  feature: OsmFeature,
  { groundHeightM, heightFor }: GroundHeights,
): HeightAt | undefined {
  return heightFor?.(feature) ?? groundHeightM;
}
