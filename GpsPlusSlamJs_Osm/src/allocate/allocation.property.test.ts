import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { enuFrameAt } from "../mesh/enu.js";
import {
  fieldAt,
  fieldsUpTo,
  squareFields,
} from "../test-utils/square-fields.js";
import {
  type Settled,
  inventedSpots,
  settle,
  settledPromise,
} from "../test-utils/settle.js";
import { type Placed, createAllocation } from "./allocation.js";
import { rowFor } from "./draws.js";
import { flatFrameAt } from "./flat-frame.js";
import { groundDistance, moved } from "./ground-shape.js";
import {
  type AllocationRules,
  type KindRule,
  type PairRule,
  checkRules,
} from "./rules.js";
import type { AllocationSetup, FieldSpots } from "./wishes.js";

const grid = squareFields();
const NAMES = ["kiosk", "stage", "bench", "garden"];
/** Two flat planes disagree by some centimetres over a few hundred metres. */
const PLANES_M = 0.1;

const setupOf = (
  rules: AllocationRules,
  seed: number,
  more: Partial<AllocationSetup> = {},
): AllocationSetup => {
  const check = checkRules(rules);
  if (!check.ok) throw new Error(JSON.stringify(check.mistakes));
  return { rules: check.rules, seed, grid, ...more };
};

const kindRule = (kind: string, priority: number) =>
  fc.record(
    {
      kind: fc.constant(kind),
      priority: fc.constant(priority),
      groundSizeM: fc.integer({ min: 6, max: 40 }),
      oneFieldIn: fc.constantFrom(1, 1.5, 3, 6),
      distanceToSameM: fc.constantFrom(0, 25, 90, 150, 260),
      atLeastOnePerKm: fc.constantFrom(0.35, 0.9),
    },
    {
      requiredKeys: ["kind", "priority", "groundSizeM", "oneFieldIn"],
    },
  );

const rulesArb: fc.Arbitrary<AllocationRules> = fc
  .integer({ min: 1, max: NAMES.length })
  .chain((count) => {
    const names = NAMES.slice(0, count);
    const pairs = names.flatMap((a, i) =>
      names.slice(i + 1).map((b): fc.Arbitrary<PairRule> =>
        fc.record({
          kinds: fc.constant<[string, string]>([a, b]),
          rule: fc.constantFrom<"apart" | number>("apart", 40, 130),
        }),
      ),
    );
    return fc.record({
      kinds: fc.tuple(...names.map((name, i) => kindRule(name, i + 1))),
      pairs: fc.tuple(...pairs),
    });
  })
  .chain((rules) =>
    fc
      .array(fc.integer({ min: 1, max: 3 }), {
        minLength: NAMES.length,
        maxLength: NAMES.length,
      })
      .map((counts) => ({
        ...rules,
        kinds: rules.kinds.map((kind, i): KindRule =>
          kind.atLeastOnePerKm === undefined
            ? kind
            : { ...kind, atLeast: counts[i] ?? 1 },
        ),
      })),
  );

const worldArb = fc.record({
  rules: rulesArb,
  seed: fc.nat(1000),
  ground: fc.record({
    seed: fc.nat(1000),
    forbidden: fc.constantFrom(0, 0.3, 0.7),
  }),
});

const placesOf = (answers: ReadonlyMap<string, Settled>): Placed[] =>
  [...answers.values()].filter((answer) => answer.state === "placed");

/** The way between the edges of two round grounds, in one plane for all. */
const frame = enuFrameAt(grid.middleOf(fieldAt(3, 3)));
function wayBetween(a: Placed, b: Placed): number {
  const [from, to] = [a, b].map(({ position, ground }) => ({
    corners: moved(ground.corners, frame.toEnu(position)),
    roundM: ground.roundM,
  })) as [Placed["ground"], Placed["ground"]];
  return groundDistance(from, to);
}

function* pairsOf<T>(list: readonly T[]): Generator<[T, T]> {
  for (const [i, a] of list.entries()) {
    for (const b of list.slice(i + 1)) yield [a, b];
  }
}

describe("createAllocation", () => {
  // Why this test matters: two people stand at the same corner. One came from
  // the north, the other from the south, and their phones loaded the map in
  // another order. They have to see the same places.
  it("answers the same in any order, and never takes an answer back", () => {
    let early = 0;
    fc.assert(
      fc.property(
        worldArb,
        fc.integer(),
        fc.nat(9),
        ({ rules, seed, ground }, shuffle, row) => {
          const setup = setupOf(rules, seed);
          const view = [0, 1].map((column) => fieldAt(column, row));
          const { answers, learned } = settle(
            createAllocation(setup),
            inventedSpots(setup, ground),
            view,
          );

          const other = createAllocation(setup);
          const hand = [
            ...learned.values(),
            // Ground nobody asked for changes nothing either.
            ...fieldsUpTo(3)
              .filter((field) => !learned.has(field))
              .map((field) => inventedSpots(setup, ground)(field)),
          ]
            .map((spots, i) => ({ spots, key: rowFor(shuffle, "", `${i}`)() }))
            .sort((a, b) => a.key - b.key);
          const step = Math.ceil(hand.length / 6);
          for (const [i, { spots }] of hand.entries()) {
            other.learn(spots);
            if (i % step !== 0) continue;
            for (const field of view) {
              const answer = other.decide(field);
              if (answer.state === "undecided") continue;
              expect(answer).toEqual(answers.get(field));
              if (i < hand.length - 1) early++;
            }
          }
          for (const field of view) {
            expect(other.decide(field)).toEqual(answers.get(field));
          }
        },
      ),
      { numRuns: 20 },
    );
    // Otherwise only whole maps were compared.
    expect(early).toBeGreaterThan(0);
  });

  // Why this test matters: these are the promises of the rules to a designer.
  // A place that cannot keep its distance has to say so.
  it("keeps every distance, except between promises that say by how much", () => {
    let shortened = 0;
    fc.assert(
      fc.property(worldArb, ({ rules, seed, ground }) => {
        const setup = setupOf(rules, seed);
        const { answers } = settle(
          createAllocation(setup),
          inventedSpots(setup, ground),
          fieldsUpTo(7),
        );
        for (const [a, b] of pairsOf(placesOf(answers))) {
          const way = wayBetween(a, b);
          // Each keeps 6 m from the border of its field.
          expect(way).toBeGreaterThan(12 - PLANES_M);
          const missing = setup.rules.distanceM(a.kind, b.kind) - way;
          if (missing <= PLANES_M) continue;
          expect([a.promised, b.promised]).toEqual([true, true]);
          expect(a.missingM + b.missingM).toBeGreaterThan(missing - PLANES_M);
          shortened++;
        }
      }),
      { numRuns: 40 },
    );
    // Otherwise the last lines above were never reached.
    expect(shortened).toBeGreaterThan(0);
  });

  // Why this test matters: "one per region" is what a game is built on. Where
  // it cannot be kept, the app has to hear it and choose something else.
  it("keeps every promise or says how many it could keep", () => {
    let short = 0;
    fc.assert(
      fc.property(worldArb, ({ rules, seed, ground }) => {
        const setup = setupOf(rules, seed);
        const allocation = createAllocation(setup);
        for (const { kind, promise } of setup.rules.kinds) {
          if (promise === undefined) continue;
          const answer = settledPromise(
            allocation,
            inventedSpots(setup, ground),
            fieldAt(0, 0),
            kind,
          );
          expect(answer).toMatchObject({ kind, asked: promise.count });
          const { places, region } = answer;
          for (const place of places) {
            expect(grid.regionOf(place.field, promise.size)).toBe(region);
          }
          const all = settle(
            allocation,
            inventedSpots(setup, ground),
            grid.fieldsOf(region),
          ).answers;
          const mine = placesOf(all).filter(
            (one) => one.promised && one.kind === kind,
          );
          expect(new Set(mine)).toEqual(new Set(places));
          if (places.length === promise.count) continue;
          short++;
          expect(places.length).toBeLessThan(promise.count);
          // No field is left that has room and no other promise.
          for (const [field, answered] of all) {
            const { spots } = inventedSpots(setup, ground)(field);
            if (!spots[kind]) continue;
            expect(answered).toMatchObject({ promised: true });
          }
        }
      }),
      { numRuns: 60 },
    );
    expect(short).toBeGreaterThan(0);
  });

  // Why this test matters: a designer who writes "more often" must not see
  // places of that kind disappear.
  it("keeps every place of a kind when the kind comes more often", () => {
    fc.assert(
      fc.property(
        worldArb,
        fc.nat(3),
        fc.constantFrom(1.2, 2, 5),
        ({ rules, seed, ground }, which, factor) => {
          const chosen = rules.kinds[which % rules.kinds.length];
          const more = {
            ...rules,
            kinds: rules.kinds.map((kind) =>
              kind === chosen
                ? { ...kind, oneFieldIn: Math.max(1, kind.oneFieldIn / factor) }
                : kind,
            ),
          };
          const [before, after] = [rules, more].map((one) => {
            const setup = setupOf(one, seed);
            const allocation = createAllocation(setup);
            const view = fieldsUpTo(4);
            const { answers } = settle(
              allocation,
              inventedSpots(setup, ground),
              view,
            );
            return placesOf(answers).filter(
              ({ kind }) => kind === chosen?.kind,
            );
          }) as [Placed[], Placed[]];
          expect(after).toEqual(expect.arrayContaining(before));
        },
      ),
      { numRuns: 25 },
    );
  });

  // Why this test matters: a kind is called something else in the next
  // version of an app. The places people know stay where they are.
  it("does not look at the names of the kinds", () => {
    fc.assert(
      fc.property(worldArb, ({ rules, seed, ground }) => {
        // The order of the new names is not the order of the old ones.
        const renamed = (kind: string) => `${9 - NAMES.indexOf(kind)} new`;
        const old = setupOf(rules, seed);
        const now = setupOf(
          {
            kinds: rules.kinds.map((kind) => ({
              ...kind,
              kind: renamed(kind.kind),
              ratingColumn: kind.kind,
            })),
            pairs: (rules.pairs ?? []).map(({ kinds: [a, b], rule }) => ({
              kinds: [renamed(a), renamed(b)],
              rule,
            })),
          },
          seed,
          {
            rowFor: (kind, field) =>
              rowFor(
                seed,
                NAMES.find((name) => renamed(name) === kind) ?? "",
                field,
              ),
          },
        );
        const [before, after] = [old, now].map((setup) =>
          placesOf(
            settle(
              createAllocation(setup),
              inventedSpots(setup, ground),
              fieldsUpTo(5),
            ).answers,
          ),
        ) as [Placed[], Placed[]];
        expect(after).toEqual(
          before.map((place) => ({ ...place, kind: renamed(place.kind) })),
        );
      }),
      { numRuns: 30 },
    );
  });
});

/** Distances up to here only reach from a field to the next one. */
const NEAR_M = 100;

/**
 * The whole map at once, straight from the rules: kind after kind, first all
 * promises, then all chances. Right only far enough from the rim.
 */
function solveWhole(
  setup: AllocationSetup,
  spotsIn: (field: string) => FieldSpots,
  fields: readonly string[],
): Map<string, string> {
  const { kinds, distanceM } = setup.rules;
  const spots = new Map(fields.map((field) => [field, spotsIn(field).spots]));
  const draw = (kind: string, field: string) =>
    rowFor(setup.seed, kind, field)();
  const taken = new Map<
    string,
    { kind: string; promised: boolean; cm: number }
  >();
  const missing = (kind: string, field: string, other: string): number => {
    const kindThere = taken.get(other)?.kind ?? kind;
    const wanted = distanceM(kind, kindThere);
    const [first = field] = [field, other].sort();
    const plane = flatFrameAt(grid.middleOf(first));
    const [a, b] = [
      spots.get(field)?.[kind],
      spots.get(other)?.[kindThere],
    ].map(
      (spot) =>
        spot && {
          corners: moved(spot.ground.corners, plane.toEnu(spot.position)),
          roundM: spot.ground.roundM,
        },
    );
    if (!a || !b || wanted === 0) return 0;
    const way = groundDistance(a, b);
    return Math.max(0, Math.ceil((wanted - way) * 100 - 0.001));
  };
  const near = (field: string) =>
    grid.fieldsWithin(field, NEAR_M).filter((one) => spots.has(one));

  const promised = kinds.filter(({ promise }) => promise !== undefined);
  for (const { kind, promise } of promised) {
    if (promise === undefined) continue;
    const half = Math.max(...promised.map((o) => distanceM(kind, o.kind))) / 2;
    const toBorder = (field: string): number => {
      const plane = flatFrameAt(grid.middleOf(field));
      const spot = spots.get(field)?.[kind];
      if (!spot || half === 0) return 0;
      const mine = {
        corners: moved(spot.ground.corners, plane.toEnu(spot.position)),
        roundM: spot.ground.roundM,
      };
      const region = grid.regionOf(field, promise.size);
      const ways = grid
        .fieldsWithin(field, NEAR_M)
        .filter((one) => grid.regionOf(one, promise.size) !== region)
        .map((one) => {
          const corners = grid.borderOf(one).map((c) => plane.toEnu(c));
          return groundDistance(mine, { corners, roundM: 0 });
        });
      const least = Math.min(Infinity, ...ways);
      return Math.max(0, Math.ceil((half - least) * 100 - 0.001));
    };
    const regions = new Set(fields.map((f) => grid.regionOf(f, promise.size)));
    for (const region of regions) {
      const inside = grid.fieldsOf(region);
      for (let n = 0; n < promise.count; n++) {
        const [best] = inside
          .filter((field) => spots.get(field)?.[kind] && !taken.has(field))
          .map((field) => {
            const cm = near(field)
              .filter(
                (one) =>
                  taken.has(one) &&
                  shareRegion(field, one, kind, taken.get(one)?.kind),
              )
              .map((one) => missing(kind, field, one));
            return {
              field,
              cm: Math.max(toBorder(field), ...cm),
              draw: draw(kind, field),
            };
          })
          .sort((a, b) => a.cm - b.cm || a.draw - b.draw);
        if (best) taken.set(best.field, { kind, promised: true, cm: best.cm });
      }
    }
  }

  function shareRegion(a: string, b: string, kind: string, other = kind) {
    // The larger of the two regions decides whether they look at each other.
    return promised
      .filter((one) => one.kind === kind || one.kind === other)
      .some(({ promise }) => {
        const size = promise?.size ?? "small";
        return grid.regionOf(a, size) === grid.regionOf(b, size);
      });
  }

  for (const { kind, share } of kinds) {
    const could = fields.filter(
      (field) =>
        draw(kind, field) < share &&
        spots.get(field)?.[kind] &&
        !taken.has(field) &&
        near(field).every(
          (one) => !taken.has(one) || missing(kind, field, one) === 0,
        ),
    );
    const all = new Set(could);
    const winners = could.filter((field) =>
      near(field).every(
        (one) =>
          !all.has(one) ||
          draw(kind, one) > draw(kind, field) ||
          missing(kind, field, one) === 0,
      ),
    );
    for (const field of winners) {
      taken.set(field, { kind, promised: false, cm: 0 });
    }
  }
  return new Map(
    [...taken].map(([field, { kind, promised: byPromise, cm }]) => [
      field,
      `${kind} ${byPromise ? "promised" : "by chance"}, ${cm} cm missing`,
    ]),
  );
}

describe("createAllocation, against the whole map solved at once", () => {
  // Why this test matters: the allocation only looks as far as it has to. If
  // it stopped too early, all its answers would agree with each other and
  // still break the rules.
  it("finds what a look at everything finds", () => {
    // Three kinds that look one field far, and each looks twice: six fields
    // around the view are enough, and eight end where regions end.
    const wide = Array.from({ length: 24 }, (_, i) => i - 8);
    const fields = wide.flatMap((c) => wide.map((r) => fieldAt(c, r)));
    const nearRules = rulesArb.map(({ kinds, pairs = [] }) => {
      const three = kinds.slice(0, 3).map((kind) => ({
        ...kind,
        distanceToSameM: Math.min(NEAR_M, kind.distanceToSameM ?? NEAR_M),
      }));
      const names = new Set(three.map(({ kind }) => kind));
      return {
        kinds: three,
        pairs: pairs
          .filter((pair) => pair.kinds.every((kind) => names.has(kind)))
          .map((pair) => ({
            ...pair,
            rule:
              pair.rule === "apart" ? pair.rule : Math.min(NEAR_M, pair.rule),
          })),
      };
    });
    let short = 0;
    fc.assert(
      fc.property(worldArb, nearRules, ({ seed, ground }, rules) => {
        const setup = setupOf(rules, seed);
        const spotsIn = inventedSpots(setup, ground);
        const view = fieldsUpTo(8);
        const whole = solveWhole(setup, spotsIn, fields);
        const { answers } = settle(createAllocation(setup), spotsIn, view);
        for (const [field, answer] of answers) {
          const mine =
            answer.state === "empty"
              ? undefined
              : `${answer.kind} ${answer.promised ? "promised" : "by chance"}, ` +
                `${Math.round(answer.missingM * 100)} cm missing`;
          if (mine !== undefined && !mine.includes(" 0 cm")) short++;
          expect(mine).toBe(whole.get(field));
        }
      }),
      { numRuns: 20 },
    );
    // Otherwise no missing metres were compared.
    expect(short).toBeGreaterThan(0);
  });
});
