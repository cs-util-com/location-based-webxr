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
    };

export interface SpotsOptions {
  /**
   * Look for a spot of every kind, not only of those the rules ask for. Then a
   * changed share or distance needs no new look at the ground.
   */
  readonly everyKind?: boolean;
}

/** So many kinds that want one field are looked at, the first by priority. */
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
  return setup.rules.kinds
    .filter(({ kind, share }) => drawOf(setup, kind, field) < share)
    .slice(0, MOST_WISHES);
}

/**
 * Looks at the ground of one field and finds the spots there. The ground can
 * be dropped afterwards.
 */
export function findSpots(
  setup: AllocationSetup,
  field: string,
  facts: GroundFacts,
  { everyKind = false }: SpotsOptions = {},
): SpotsAnswer {
  const wanted = new Set(everyKind ? [] : wantedKinds(setup, field));
  const kinds = setup.rules.kinds.filter(
    (kind) => everyKind || kind.promise !== undefined || wanted.has(kind),
  );
  if (kinds.length === 0) return { known: true, found: { field, spots: {} } };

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
    };
  }

  const spots = kinds.map((kind): [string, Spot | null] => {
    const row = rowOf(setup, kind.kind, field);
    row();
    const shape = shapeOf(setup, kind, field, row);
    return [kind.kind, spotIn(flat, kind, facts, shape, row)];
  });
  return { known: true, found: { field, spots: Object.fromEntries(spots) } };
}

function rowOf(setup: AllocationSetup, kind: string, field: string): Draw {
  return setup.rowFor?.(kind, field) ?? rowFor(setup.seed, kind, field);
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
