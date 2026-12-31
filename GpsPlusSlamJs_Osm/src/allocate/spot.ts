/**
 * Where a kind would stand in a field, from the field alone.
 *
 * @see spot.ts.md
 */

import type { EnuFrame } from "../mesh/enu.js";
import { flatFrameAt } from "./flat-frame.js";
import type { LatLng } from "../model/osm-feature.js";
import type { PlanarPoint } from "../spatial/point-in-ring.js";
import { compareText } from "../utils/compare-text.js";
import type { Draw } from "./draws.js";
import type { AllocationGrid } from "./grid.js";
import {
  type CellShape,
  type Ground,
  type GroundShape,
  type Sides,
  type TurnedGround,
  cellShapeOf,
  covers,
  depthIn,
  marginIn,
  moved,
  reachesTo,
  sidesOf,
} from "./ground-shape.js";
import type { CheckedKind } from "./rules.js";

/** What an app knows about the ground. `undefined` always means "not yet". */
export interface GroundFacts {
  /** The rating of a small cell: 1 is average, 0 forbids. */
  ratingOf(cell: string, column: string): number | undefined;
  /** Only asked for kinds with a `maxSlopePercent`. */
  slopePercentOf?(cell: string): number | undefined;
  /** Ground the app keeps for something else. */
  isKeptFree?(cell: string): boolean;
  /** Where houses stand. Left out, nobody looks at houses. */
  readonly houses?: HouseFacts;
}

/**
 * What a small cell is by its middle: outside of every house, in a house, or
 * in a house whose area may be used when nothing fits outside.
 */
export type GroundAnswer = "outside" | "house" | "usableHouse";

/** What an app knows about houses; `createHouseMap` of `osm-h3/houses`. */
export interface HouseFacts {
  /** Without a purpose, which is a rating column, no house is usable. */
  groundAt(cell: string, purpose?: string): GroundAnswer | undefined;
  /**
   * The same for a point: a cell can lie half in a house. With a purpose a house
   * that is usable for it does not count.
   */
  isInHouse(position: LatLng, purpose?: string): boolean | undefined;
}

/** Where a place of a kind would stand. Plain data. */
export interface Spot {
  readonly position: LatLng;
  readonly directionDeg: number;
  /** In metres around `position`, x to the east and y to the north. */
  readonly ground: Ground;
  /** The mean rating under the ground in whole hundredths. */
  readonly ratingHundredths: number;
}

/** A field in metres around its middle, ready for every kind. */
export interface FlatField {
  readonly field: string;
  readonly frame: EnuFrame;
  readonly sides: Sides;
  readonly marginM: number;
  readonly cell: CellShape;
  /** The small cells whose middle lies in the field, by id. */
  readonly cells: readonly FlatCell[];
}

interface FlatCell {
  readonly cell: string;
  readonly at: PlanarPoint;
}

/** What a small cell is worth to a kind; `undefined` where it is no ground. */
type Worth = number | undefined;

const TRIES = 80;
/** Half of what two places in different fields always keep. */
const FIELD_MARGIN_M = 6;

export function flatFieldOf(grid: AllocationGrid, field: string): FlatField {
  const frame = flatFrameAt(grid.middleOf(field));
  const sides = sidesOf(
    grid.borderOf(field).map((corner) => frame.toEnu(corner)),
  );
  const { cells, outline, middle } = grid.cellsOf(field);
  const around = flatFrameAt(middle);
  const cell = cellShapeOf(outline.map((corner) => around.toEnu(corner)));
  return {
    field,
    frame,
    sides,
    marginM: Math.max(FIELD_MARGIN_M, cell.radiusM),
    cell,
    // A ground keeps the radius of a small cell from the border, so it never
    // reaches a cell whose middle lies outside.
    cells: cells
      .map((one) => ({ cell: one.cell, at: frame.toEnu(one.middle) }))
      .filter(({ at }) => depthIn(sides, at) >= 0)
      .sort((a, b) => compareText(a.cell, b.cell)),
  };
}

/**
 * Whole hundredths of a rating.
 *
 * A rating is a product, and its last bit depends on the order of the factors.
 * 1.155 can come out just above or just below, so the last bits go first. That
 * moves the limit to values nobody writes, it does not remove it: ratings also
 * have to be multiplied in one order, as `settledRatings` does.
 */
export function hundredthsOf(rating: number): number {
  return Math.round(Math.round(rating * 1e8) / 1e6);
}

/** The small cells of a field that nothing is known about yet, for a kind. */
export function unknownCells(
  field: FlatField,
  kind: CheckedKind,
  facts: GroundFacts,
): { readonly ratings: readonly string[]; readonly slopes: readonly string[] } {
  const ids = field.cells.map(({ cell }) => cell);
  return {
    ratings: ids.filter(
      (cell) => facts.ratingOf(cell, kind.ratingColumn) === undefined,
    ),
    slopes:
      kind.maxSlopePercent === undefined
        ? []
        : ids.filter((cell) => facts.slopePercentOf?.(cell) === undefined),
  };
}

/**
 * The spot of a kind in a field, `null` when none fits, or `undefined` when a
 * house had to be asked for that is not known yet. Every small cell of the
 * field has to be known.
 */
export function spotIn(
  field: FlatField,
  kind: CheckedKind,
  facts: GroundFacts,
  shape: GroundShape,
  row: Draw,
): Spot | null | undefined {
  const worths = field.cells.map(({ cell }) => worthOf(cell, kind, facts));
  const { houses } = facts;
  if (houses === undefined) {
    return bestOf(field, kind, searchIn(field, { worths, shape }), row);
  }

  let isUnknown = false;
  const known = <T>(answer: T | undefined): T | undefined => {
    if (answer === undefined) isUnknown = true;
    return answer;
  };
  const lands = (purpose?: string) =>
    field.cells.map(({ cell }, i) =>
      worths[i] === undefined
        ? undefined
        : known(houses.groundAt(cell, purpose)),
    );

  const outside = lands();
  if (isUnknown) return undefined;
  const search = searchIn(field, {
    worths,
    shape,
    startsAt: (i) => outside[i] === "outside",
    // Whatever comes after an unknown one would hang on it.
    fits: (point) => known(houses.isInHouse(point)) !== true,
  });
  const spot = bestOf(field, kind, search, row);
  if (isUnknown) return undefined;
  if (spot !== null) return spot;

  // Nothing fits outside. Only now does it matter which houses are usable.
  if (!outside.includes("house")) return null;
  const inside = lands(kind.ratingColumn);
  if (isUnknown) return undefined;
  const searchInside = searchIn(field, {
    worths,
    shape,
    startsAt: (i) => inside[i] === "usableHouse",
    fits: (point) => known(houses.isInHouse(point, kind.ratingColumn)) !== true,
  });
  const spotInside = bestOf(field, kind, searchInside, row);
  return isUnknown ? undefined : spotInside;
}

/** The first of the tries that fits, or the best one when a kind asks for it. */
function bestOf(
  field: FlatField,
  kind: CheckedKind,
  search: Search | undefined,
  row: Draw,
): Spot | null {
  if (search === undefined) return null;
  let best: Spot | undefined;
  for (let i = 0; i < TRIES; i++) {
    const found = search(row);
    if (found === undefined) continue;
    if (!kind.bestGroundFirst) return found;
    if (best === undefined || found.ratingHundredths > best.ratingHundredths) {
      best = found;
    }
  }
  return best ?? null;
}

interface Found {
  readonly at: PlanarPoint;
  readonly turned: TurnedGround;
  readonly hundredths: number;
}

function worthOf(cell: string, kind: CheckedKind, facts: GroundFacts): Worth {
  const hundredths = hundredthsOf(facts.ratingOf(cell, kind.ratingColumn) ?? 0);
  if (!(hundredths >= hundredthsOf(kind.minRating))) return undefined;
  if (facts.isKeptFree?.(cell)) return undefined;
  const steepest = kind.maxSlopePercent;
  if (steepest === undefined) return hundredths;
  const slope = Math.round(facts.slopePercentOf?.(cell) ?? Infinity);
  return slope <= steepest ? hundredths : undefined;
}

type Search = (row: Draw) => Spot | undefined;

interface Rules {
  readonly worths: readonly Worth[];
  readonly shape: GroundShape;
  /** Which of the good cells a try may start from; left out, all of them. */
  readonly startsAt?: (index: number) => boolean;
  /** The last word on the middle of a ground and on the point of its place. */
  readonly fits?: (point: LatLng) => boolean;
}

/**
 * The lots of a cell: the root of its rating, in tenths. A better cell comes
 * up more often, but not so often that everything stands on the best one. A
 * root of a whole number, rounded down, is the same on every device.
 */
const lotsOf = (hundredths: number): number =>
  Math.floor(Math.sqrt(Math.max(1, hundredths)));

/** One try: a drawn point, and the first direction from a drawn one that fits. */
function searchIn(
  field: FlatField,
  { worths, shape, startsAt, fits }: Rules,
): Search | undefined {
  const { sides, marginM, cell } = field;
  let lots = 0;
  const from = field.cells.flatMap(({ at }, i) => {
    const worth = worths[i];
    if (worth === undefined || depthIn(sides, at) < marginM) return [];
    if (startsAt?.(i) === false) return [];
    lots += lotsOf(worth);
    return [{ at, upTo: lots }];
  });
  if (from.length === 0) return undefined;
  const reaches = shape.turned.map((turned) => reachesTo(sides, turned));
  const nearM = shape.radiusM + cell.radiusM;
  const count = shape.turned.length;
  const isFree = (point: LatLng) => fits?.(point) !== false;

  return (row) => {
    // Four numbers per try, whatever becomes of it: the row of an app that
    // changes its ground stays in step.
    const lot = Math.floor(row() * lots);
    const start = from.find(({ upTo }) => lot < upTo)?.at ?? { x: 0, y: 0 };
    const at = {
      x: start.x + (row() - 0.5) * cell.sideM,
      y: start.y + (row() - 0.5) * cell.sideM,
    };
    const first = Math.floor(row() * count);
    const near = field.cells.flatMap(({ at: { x, y } }, i) => {
      const away = { x: x - at.x, y: y - at.y };
      return Math.hypot(away.x, away.y) < nearM
        ? [{ away, worth: worths[i] }]
        : [];
    });
    for (let i = 0; i < count; i++) {
      const index = (first + i) % count;
      const turned = shape.turned[index];
      if (turned === undefined) continue;
      if (marginIn(sides, reaches[index] ?? [], at) < marginM) continue;
      const hundredths = meanUnder(turned, cell, near);
      if (hundredths === undefined) continue;
      // It is the same for every direction.
      if (!isFree(field.frame.toLatLng(at))) return undefined;
      const spot = spotOf(field, { at, turned, hundredths });
      // The outline of an app can lie to one side of its point.
      if (isFree(spot.position)) return spot;
    }
    return undefined;
  };
}

/** The mean worth under a ground; `undefined` where it cannot lie. */
function meanUnder(
  ground: Ground,
  cell: CellShape,
  near: readonly { readonly away: PlanarPoint; readonly worth: Worth }[],
): number | undefined {
  let sum = 0;
  let count = 0;
  for (const { away, worth } of near) {
    if (!covers(ground, cell, away)) continue;
    if (worth === undefined) return undefined;
    sum += worth;
    count++;
  }
  // A ground smaller than the touching rule can lie on no cell at all, on the
  // line between two. Then nobody knows what is there.
  return count === 0 ? undefined : Math.round(sum / count);
}

function spotOf(field: FlatField, { at, turned, hundredths }: Found): Spot {
  const { corners, roundM, offset, directionDeg } = turned;
  return {
    position: field.frame.toLatLng({ x: at.x - offset.x, y: at.y - offset.y }),
    directionDeg,
    ground: { corners: moved(corners, offset), roundM },
    ratingHundredths: hundredths,
  };
}
