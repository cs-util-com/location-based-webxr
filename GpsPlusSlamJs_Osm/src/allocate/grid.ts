/**
 * What the allocation needs to know of the map, without knowing which grid
 * cuts it.
 *
 * @see grid.ts.md
 */

import type { LatLng } from "../model/osm-feature.js";
import type { RegionSize } from "./rules.js";

/** One small cell: the smallest piece of ground that has a rating. */
export interface SmallCell {
  readonly cell: string;
  readonly middle: LatLng;
}

/** The small cells of a field. */
export interface FieldCells {
  /** At least every small cell whose middle lies in the field. */
  readonly cells: readonly SmallCell[];
  /** The corners of one of them. All cells of a field count as this shape. */
  readonly outline: readonly LatLng[];
  /** The middle that `outline` lies around. */
  readonly middle: LatLng;
}

/** A map cut into fields, each of which holds at most one place. */
export interface AllocationGrid {
  middleOf(field: string): LatLng;
  /** The corners of a field. A field has no dents. */
  borderOf(field: string): readonly LatLng[];
  cellsOf(field: string): FieldCells;
  /** The region of a size that a field belongs to. */
  regionOf(field: string, size: RegionSize): string;
  /** Every field of a region. Regions of one size share no field. */
  fieldsOf(region: string): readonly string[];
  /**
   * Every other field whose border lies within so many metres of this one's.
   * More than that is allowed: it asks for more map, but changes no answer.
   */
  fieldsWithin(field: string, metres: number): readonly string[];
}
