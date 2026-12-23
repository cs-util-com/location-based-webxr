/**
 * Hands an allocation the spots it asks for, as an app would.
 *
 * @see settle.ts.md
 */

import type {
  Allocation,
  FieldAnswer,
  PromiseAnswer,
} from "../allocate/allocation.js";
import { rowFor, rowOfText } from "../allocate/draws.js";
import type { GroundFacts, Spot } from "../allocate/spot.js";
import {
  type AllocationSetup,
  type FieldSpots,
  findSpots,
  wantedKinds,
} from "../allocate/wishes.js";
import { enuFrameAt } from "../mesh/enu.js";
import { FIELD_M } from "./square-fields.js";

export type SpotsGiver = (field: string) => FieldSpots;
export type Settled = Exclude<FieldAnswer, { state: "undecided" }>;
export type SettledPromise = Exclude<PromiseAnswer, { state: "undecided" }>;

/** Spots found on ground that is known everywhere. */
export const spotsOn =
  (setup: AllocationSetup, ground: GroundFacts): SpotsGiver =>
  (field) => {
    const answer = findSpots(setup, field, ground);
    if (!answer.known) throw new Error(`The ground of ${field} is not known`);
    return answer.found;
  };

/**
 * Invented spots in square fields, without a look at any ground. A share of
 * the fields has no room for anything.
 */
export function inventedSpots(
  setup: AllocationSetup,
  world: { readonly seed: number; readonly forbidden: number },
): SpotsGiver {
  const spotOf = (kind: string, radiusM: number, field: string): Spot => {
    const row = (setup.rowFor ?? ((k, f) => rowFor(setup.seed, k, f)))(
      kind,
      field,
    );
    row();
    const free = FIELD_M - 2 * (radiusM + 6);
    const frame = enuFrameAt(setup.grid.middleOf(field));
    const position = frame.toLatLng({
      x: (row() - 0.5) * free,
      y: (row() - 0.5) * free,
    });
    const half = radiusM * Math.SQRT1_2;
    const ground =
      row() < 0.5
        ? { corners: [{ x: 0, y: 0 }], roundM: radiusM }
        : {
            corners: [
              { x: -half, y: -half },
              { x: half, y: -half },
              { x: half, y: half },
              { x: -half, y: half },
            ],
            roundM: 0,
          };
    return { position, directionDeg: 0, ground, ratingHundredths: 100 };
  };
  return (field) => {
    const full = rowOfText(`${world.seed}/${field}`)() < world.forbidden;
    const wanted = new Set(wantedKinds(setup, field));
    const kinds = setup.rules.kinds.filter(
      (kind) => kind.promise !== undefined || wanted.has(kind),
    );
    return {
      field,
      spots: Object.fromEntries(
        kinds.map(({ kind, groundRadiusM }) => [
          kind,
          full ? null : spotOf(kind, groundRadiusM, field),
        ]),
      ),
    };
  };
}

/** Asks for each field, brings what is missing once, and asks again. */
export function settle(
  allocation: Allocation,
  spotsIn: SpotsGiver,
  fields: readonly string[],
): {
  readonly answers: Map<string, Settled>;
  readonly learned: Map<string, FieldSpots>;
} {
  const learned = new Map<string, FieldSpots>();
  const answers = new Map<string, Settled>();
  for (const field of fields) {
    const ask = () => allocation.decide(field);
    let answer = ask();
    if (answer.state === "undecided") {
      bring(allocation, spotsIn, answer.fields, learned);
      answer = ask();
    }
    if (answer.state === "undecided") throw new Error(NOT_ENOUGH);
    answers.set(field, answer);
  }
  return { answers, learned };
}

/** The promise of a kind around a field, with the spots it needs. */
export function settledPromise(
  allocation: Allocation,
  spotsIn: SpotsGiver,
  field: string,
  kind: string,
): SettledPromise {
  const ask = () => allocation.promiseAround(field, kind);
  let answer = ask();
  if (answer?.state === "undecided") {
    bring(allocation, spotsIn, answer.fields, new Map());
    answer = ask();
  }
  if (answer === undefined) throw new Error(`${kind} is not promised`);
  if (answer.state === "undecided") throw new Error(NOT_ENOUGH);
  return answer;
}

const NOT_ENOUGH = "One round was not enough";

function bring(
  allocation: Allocation,
  spotsIn: SpotsGiver,
  fields: readonly string[],
  learned: Map<string, FieldSpots>,
): void {
  for (const field of fields) {
    // A field that is asked for twice would be asked for without end.
    if (learned.has(field)) throw new Error(`${field} was brought already`);
    const spots = spotsIn(field);
    learned.set(field, spots);
    allocation.learn(spots);
  }
}
