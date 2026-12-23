/**
 * An invented map of square fields for tests of the allocation.
 *
 * @see square-fields.ts.md
 */

import type { AllocationGrid } from "../allocate/grid.js";
import type { RegionSize } from "../allocate/rules.js";
import type { GroundFacts } from "../allocate/spot.js";
import { rowOfText } from "../allocate/draws.js";
import { enuFrameAt } from "../mesh/enu.js";

/** The side of a field in metres. */
export const FIELD_M = 120;
const FRAME = enuFrameAt({ lat: 50, lng: 8 });

/** How many fields a region is wide. */
const REGION_FIELDS_WIDE: Readonly<Record<RegionSize, number>> = {
  small: 2,
  medium: 4,
  large: 8,
};

export const fieldAt = (column: number, row: number): string =>
  `field:${column}:${row}`;

/** Every field of a square around the first one, row by row. */
export function fieldsUpTo(wide: number): string[] {
  return Array.from({ length: wide * wide }, (_, i) =>
    fieldAt(i % wide, Math.floor(i / wide)),
  );
}

const numbersOf = (id: string): [number, number] => {
  const [, column, row] = id.split(":");
  return [Number(column), Number(row)];
};

const boxAround = (x: number, y: number, side: number) =>
  [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([dx = 0, dy = 0]) =>
    FRAME.toLatLng({ x: x + (dx * side) / 2, y: y + (dy * side) / 2 }),
  );

/** A map without end, with `cellM` wide small cells. */
export function squareFields(cellM = 12): AllocationGrid {
  const wide = FIELD_M / cellM;
  const middle = (field: string): [number, number] => {
    const [column, row] = numbersOf(field);
    return [column * FIELD_M, row * FIELD_M];
  };
  return {
    middleOf(field) {
      const [x, y] = middle(field);
      return FRAME.toLatLng({ x, y });
    },
    borderOf: (field) => boxAround(...middle(field), FIELD_M),
    cellsOf(field) {
      const [x, y] = middle(field);
      const cells = Array.from({ length: wide * wide }, (_, i) => ({
        cell: `${field}:${i}`,
        middle: FRAME.toLatLng({
          x: x + ((i % wide) + 0.5) * cellM - FIELD_M / 2,
          y: y + (Math.floor(i / wide) + 0.5) * cellM - FIELD_M / 2,
        }),
      }));
      return {
        cells,
        outline: boxAround(x, y, cellM),
        middle: FRAME.toLatLng({ x, y }),
      };
    },
    regionOf(field, size) {
      const [column, row] = numbersOf(field);
      const side = REGION_FIELDS_WIDE[size];
      return `${size}:${Math.floor(column / side)}:${Math.floor(row / side)}`;
    },
    fieldsOf(region) {
      const side = REGION_FIELDS_WIDE[region.split(":")[0] as RegionSize];
      const [column, row] = numbersOf(region);
      return Array.from({ length: side * side }, (_, i) =>
        fieldAt(column * side + (i % side), row * side + Math.floor(i / side)),
      );
    },
    fieldsWithin(field, metres) {
      const [column, row] = numbersOf(field);
      const reach = Math.floor(metres / FIELD_M) + 1;
      const near: string[] = [];
      for (let c = column - reach; c <= column + reach; c++) {
        for (let r = row - reach; r <= row + reach; r++) {
          if (c !== column || r !== row) near.push(fieldAt(c, r));
        }
      }
      return near;
    },
  };
}

/** The same rating everywhere. */
export const evenGround = (rating = 1): GroundFacts => ({
  ratingOf: () => rating,
});

/**
 * Invented ground: a share of the fields is forbidden whole, the rest has
 * cells of rating 0.8 to 1.7 and a forbidden one here and there.
 */
export function patchyGround(seed: number, forbidden: number): GroundFacts {
  return {
    ratingOf(cell, column) {
      const field = cell.slice(0, cell.lastIndexOf(":"));
      if (rowOfText(`${seed}/${field}`)() < forbidden) return 0;
      const row = rowOfText(`${seed}/${cell}/${column}`);
      return row() < 0.02 ? 0 : Math.max(1, 0.8 + row() * 0.9);
    },
  };
}
