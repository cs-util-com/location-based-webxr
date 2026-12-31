/**
 * Which kinds want a field, and the spots they would take there.
 *
 * @see wishes.ts.md
 */

import type { Draw } from "./draws.js";
import { rowFor } from "./draws.js";
import type { AllocationGrid } from "./grid.js";
import {
  type GroundShape,
  type Outline,
  circleShape,
  outlineShape,
} from "./ground-shape.js";
import type { CheckedKind, CheckedRules } from "./rules.js";
import {
  type FlatField,
  type GroundFacts,
  type Spot,
  flatFieldOf,
  spotIn,
  unknownCells,
} from "./spot.js";

/** Everything that decides where places stand, besides the ground itself. */
export interface AllocationSetup {
  readonly rules: CheckedRules;
  /** Another seed gives other places. Any finite number. */
  readonly seed: number;
  readonly grid: AllocationGrid;
  /**
   * The row of random numbers of a kind in a field, instead of the library's
   * own. Each call has to start the same row anew.
   */
  readonly rowFor?: (kind: string, field: string) => Draw;
  /**
   * The ground of a kind in a field, instead of the circle from the rules: its
   * corners in metres around the point of the place, x to the east and y to
   * the north. It may take numbers from the row, after the one that decided
   * the share and before those that choose the spot. `undefined` means the
   * circle.
   */
  readonly outlineFor?: (
    kind: string,
    field: string,
    row: Draw,
  ) => Outline | undefined;
}

/** The spots of one field, `null` where a kind has none. Plain data. */
export interface FieldSpots {
  readonly field: string;
  readonly spots: Readonly<Record<string, Spot | null>>;
}

export type SpotsAnswer =
  | { readonly known: true; readonly found: FieldSpots }
  | {
      readonly known: false;
      /** Small cells without a rating, and those without a slope. */
      readonly unratedCells: readonly string[];
      readonly unslopedCells: readonly string[];
      /**
       * A house was asked for that is not known yet. The house map lists the
       * tiles it needs.
       */
      readonly unknownHouses: boolean;
    };

export interface SpotsOptions {
  /**
   * Look for a spot of every kind, not only of those the rules ask for. Then a
   * changed share or distance needs no new look at the ground.
   */
  readonly everyKind?: boolean;
}

/**
 * So many kinds without a promise that want one field are looked at, the first
 * by priority. Promised kinds are looked at in every field in any case.
 */
const MOST_WISHES = 16;

/** The draw of a kind in a field: whether it wants it, and who goes first. */
export function drawOf(
  setup: AllocationSetup,
  kind: string,
  field: string,
): number {
  return rowOf(setup, kind, field)();
}

/** The kinds whose draw wins a field, by priority. */
export function wantedKinds(
  setup: AllocationSetup,
  field: string,
): readonly CheckedKind[] {
  let ordinary = 0;
  return setup.rules.kinds.filter(({ kind, share, promise }) => {
    if (drawOf(setup, kind, field) >= share) return false;
    return promise !== undefined || ++ordinary <= MOST_WISHES;
  });
}

/** @throws RangeError for a seed that gives every field the same row. */
export function checkSeed({ seed }: AllocationSetup): void {
  if (Number.isFinite(seed)) return;
  throw new RangeError(`The seed is ${seed}; it has to be a number`);
}

/**
 * Looks at the ground of one field and finds the spots there. The ground can
 * be dropped afterwards.
 *
 * @throws RangeError for a seed, a rating, a slope or a number of a row that
 * cannot be one.
 */
export function findSpots(
  setup: AllocationSetup,
  field: string,
  given: GroundFacts,
  { everyKind = false }: SpotsOptions = {},
): SpotsAnswer {
  checkSeed(setup);
  const wanted = new Set(everyKind ? [] : wantedKinds(setup, field));
  const kinds = setup.rules.kinds.filter(
    (kind) => everyKind || kind.promise !== undefined || wanted.has(kind),
  );
  if (kinds.length === 0) return { known: true, found: { field, spots: {} } };

  const facts = checkedFacts(given);
  const flat = flatFieldOf(setup.grid, field);
  const unrated = new Set<string>();
  const unsloped = new Set<string>();
  for (const kind of kinds) {
    const { ratings, slopes } = unknownCells(flat, kind, facts);
    for (const cell of ratings) unrated.add(cell);
    for (const cell of slopes) unsloped.add(cell);
  }
  if (unrated.size + unsloped.size > 0) {
    return {
      known: false,
      unratedCells: [...unrated],
      unslopedCells: [...unsloped],
      unknownHouses: false,
    };
  }

  return spotsOf(setup, flat, kinds, facts);
}

function spotsOf(
  setup: AllocationSetup,
  flat: FlatField,
  kinds: readonly CheckedKind[],
  facts: GroundFacts,
): SpotsAnswer {
  const { field } = flat;
  const spots: [string, Spot | null][] = [];
  let unknownHouses = false;
  for (const kind of kinds) {
    const row = rowOf(setup, kind.kind, field);
    row();
    const shape = shapeOf(setup, kind, field, row);
    const spot = spotIn(flat, kind, facts, shape, row);
    // The others are looked at all the same, so that every tile they need is
    // named in one go.
    if (spot === undefined) unknownHouses = true;
    else spots.push([kind.kind, spot]);
  }
  if (unknownHouses) {
    return { known: false, unratedCells: [], unslopedCells: [], unknownHouses };
  }
  return { known: true, found: { field, spots: Object.fromEntries(spots) } };
}

function rowOf(setup: AllocationSetup, kind: string, field: string): Draw {
  const own = setup.rowFor?.(kind, field);
  if (own === undefined) return rowFor(setup.seed, kind, field);
  return () => {
    const number = own();
    if (number >= 0 && number < 1) return number;
    throw new RangeError(
      `The row of ${kind} in ${field} gives ${number}; it has to be a number from 0 to below 1`,
    );
  };
}

/**
 * What an app says about the ground, with every number looked at. A wrong one
 * is a mistake of the app and not "not known yet": nobody would bring a better
 * one, and the field would stay open for ever.
 */
function checkedFacts(facts: GroundFacts): GroundFacts {
  return {
    ratingOf(cell, column) {
      const rating = facts.ratingOf(cell, column);
      if (rating === undefined || Number.isFinite(rating)) return rating;
      throw new RangeError(
        `The rating "${column}" of ${cell} is ${rating}; it has to be a number`,
      );
    },
    slopePercentOf(cell) {
      const slope = facts.slopePercentOf?.(cell);
      if (slope === undefined || (Number.isFinite(slope) && slope >= 0)) {
        return slope;
      }
      throw new RangeError(
        `The slope of ${cell} is ${slope}; it has to be percent from 0`,
      );
    },
    isKeptFree: (cell) => facts.isKeptFree?.(cell) ?? false,
    ...(facts.houses === undefined ? {} : { houses: facts.houses }),
  };
}

function shapeOf(
  setup: AllocationSetup,
  kind: CheckedKind,
  field: string,
  row: Draw,
): GroundShape {
  const outline = setup.outlineFor?.(kind.kind, field, row);
  return outline === undefined
    ? circleShape(kind.groundRadiusM)
    : outlineShape(outline);
}
