/**
 * The allocation's grid on H3 cells.
 *
 * @see h3-allocation-grid.ts.md
 */

import {
  cellToBoundary,
  cellToCenterChild,
  cellToChildren,
  cellToParent,
  gridDisk,
} from "h3-js";

import type { AllocationGrid, FieldCells } from "../allocate/grid.js";
import type { RegionSize } from "../allocate/rules.js";
import type { LatLng } from "../model/osm-feature.js";
import { cellCentre } from "./cell-coverage.js";
import { distanceMetres } from "./distance.js";
import { AFFORDANCE_RES } from "./resolutions.js";

/** A field is about 130 m wide and has 343 small cells. */
export const FIELD_RES = 10;

const REGION_RES: Readonly<Record<RegionSize, number>> = {
  small: 9,
  medium: 8,
  large: 7,
};

/** So many rings of small cells around the middle one cover a field. */
const RINGS_OF_A_FIELD = 13;

/** The fields and regions of the whole earth. */
export function createH3AllocationGrid(): AllocationGrid {
  return {
    middleOf: cellCentre,
    borderOf,
    cellsOf,
    regionOf: (field, size) => cellToParent(field, REGION_RES[size]),
    fieldsOf: (region) => cellToChildren(region, FIELD_RES),
    fieldsWithin,
  };
}

function borderOf(cell: string): LatLng[] {
  return cellToBoundary(cell).map(([lat, lng]) => ({ lat, lng }));
}

function cellsOf(field: string): FieldCells {
  const centre = cellToCenterChild(field, AFFORDANCE_RES);
  return {
    // Not `cellToChildren`: some children of a field lie outside of it, and
    // some small cells inside of it are children of the next one.
    cells: gridDisk(centre, RINGS_OF_A_FIELD).map((cell) => ({
      cell,
      middle: cellCentre(cell),
    })),
    outline: borderOf(centre),
    middle: cellCentre(centre),
  };
}

function fieldsWithin(field: string, metres: number): string[] {
  const middle = cellCentre(field);
  const corners = borderOf(field).map((corner) =>
    distanceMetres(middle, corner),
  );
  const outer = Math.max(...corners);
  // Middles of next cells lie at least 1.7 of the shortest radius apart, and
  // the ring n at least n times 0.86 of that.
  const ringM = Math.min(...corners) * 1.7 * 0.86;
  const rings = Math.ceil((metres + 2.2 * outer) / ringM);
  // The next fields are a little larger or smaller, never by a tenth.
  const farthest = metres + 2.1 * outer;
  return gridDisk(field, rings).filter(
    (other) =>
      other !== field && distanceMetres(middle, cellCentre(other)) <= farthest,
  );
}
