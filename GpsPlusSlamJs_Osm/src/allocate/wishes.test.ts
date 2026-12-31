import { describe, expect, it } from "vitest";

import {
  evenGround,
  fieldAt,
  fieldsUpTo,
  patchyGround,
  squareFields,
} from "../test-utils/square-fields.js";
import { settle, spotsOn } from "../test-utils/settle.js";
import { createAllocation } from "./allocation.js";
import { rowFor, rowOfText } from "./draws.js";
import { type KindRule, checkRules } from "./rules.js";
import {
  type AllocationSetup,
  type FieldSpots,
  type SpotsAnswer,
  findSpots,
  wantedKinds,
} from "./wishes.js";

const kiosk: KindRule = {
  kind: "kiosk",
  priority: 1,
  groundSizeM: 20,
  oneFieldIn: 3,
  ratingColumn: "trade",
};
const stage: KindRule = {
  kind: "stage",
  priority: 2,
  groundSizeM: 30,
  oneFieldIn: 2,
  ratingColumn: "music",
};
const grid = squareFields();

function setupOf(
  kinds: readonly KindRule[],
  more: Partial<AllocationSetup> = {},
): AllocationSetup {
  const check = checkRules({ kinds });
  if (!check.ok) throw new Error(JSON.stringify(check.mistakes));
  return { rules: check.rules, seed: 7, grid, ...more };
}

function foundIn(answer: SpotsAnswer): FieldSpots {
  if (!answer.known) throw new Error("the ground is not known");
  return answer.found;
}

const evenOutline = [
  { x: -8, y: -8 },
  { x: 8, y: -8 },
  { x: 8, y: 8 },
  { x: -8, y: 8 },
];

describe("findSpots", () => {
  // Why this test matters: looking at the ground is the slow part, and it
  // asks for map data. A field nobody wants must cost neither.
  it("does not look at the ground for a kind that does not want the field", () => {
    const setup = setupOf([kiosk, stage]);
    const seen = new Set<string>();
    for (const field of fieldsUpTo(8)) {
      const asked = new Set<string>();
      const { spots } = foundIn(
        findSpots(setup, field, {
          ratingOf: (_, column) => {
            asked.add(column);
            return 1;
          },
        }),
      );
      const wanted = wantedKinds(setup, field);
      expect(Object.keys(spots)).toEqual(wanted.map(({ kind }) => kind));
      expect([...asked]).toEqual(wanted.map((kind) => kind.ratingColumn));
      seen.add(Object.keys(spots).join());
    }
    expect([...seen].sort()).toEqual(["", "kiosk", "kiosk,stage", "stage"]);
  });

  // Why this test matters: any field of a region can be the one that keeps its
  // promise. A field that was not looked at could never be it.
  it("looks everywhere for a kind that is promised", () => {
    const setup = setupOf([{ ...kiosk, atLeastOnePerKm: 1 }, stage]);
    for (const field of fieldsUpTo(4)) {
      const { spots } = foundIn(findSpots(setup, field, evenGround()));
      expect(spots["kiosk"]).toBeTruthy();
    }
  });

  // Why this test matters: a designer changes a share and waits for the
  // result. The spots are kept, so they must not depend on the share.
  it("finds the same spots for every kind as for those that want the field", () => {
    const setup = setupOf([kiosk, stage]);
    const ground = patchyGround(3, 0.2);
    for (const field of fieldsUpTo(6)) {
      const every = foundIn(
        findSpots(setup, field, ground, { everyKind: true }),
      );
      expect(Object.keys(every.spots)).toEqual(["kiosk", "stage"]);
      expect(every.spots).toMatchObject(
        foundIn(findSpots(setup, field, ground)).spots,
      );
    }
  });

  // Why this test matters: the README says when stored spots may be used again.
  // Said too widely, places stand where the new rules forbid them; said too
  // narrowly, every change of a share costs a new look at all the ground.
  it("keeps the spots for other shares, distances, priorities and promises", () => {
    const ground = {
      ...patchyGround(3, 0.2),
      slopePercentOf: (cell: string) => 20 * rowOfText(cell)(),
    };
    const spotsWith = (
      more: Partial<KindRule>,
      setup: Partial<AllocationSetup> = {},
      facts = {},
    ) =>
      fieldsUpTo(5).map((field) => {
        const kinds = [{ ...kiosk, ...more }, stage];
        const known = { ...ground, ...facts };
        const answer = findSpots(setupOf(kinds, setup), field, known, {
          everyKind: true,
        });
        return foundIn(answer).spots["kiosk"];
      });
    const stored = spotsWith({});
    for (const same of [
      { oneFieldIn: 9 },
      { distanceToSameM: 300 },
      { priority: 5 },
      { atLeastOnePerKm: 0.35, atLeast: 2 },
    ]) {
      expect(spotsWith(same)).toEqual(stored);
    }
    for (const other of [
      spotsWith({ groundSizeM: 24 }),
      spotsWith({ ratingColumn: "music" }),
      spotsWith({ minRating: 1.2 }),
      spotsWith({ maxSlopePercent: 19 }),
      spotsWith({ bestGroundFirst: true }),
      spotsWith({}, { seed: 8 }),
      spotsWith({}, { rowFor: (kind, field) => rowOfText(kind + field) }),
      spotsWith({}, { outlineFor: () => evenOutline }),
      spotsWith({}, {}, patchyGround(4, 0.2)),
      spotsWith({}, {}, { isKeptFree: (cell: string) => cell.endsWith("5") }),
    ]) {
      expect(other).not.toEqual(stored);
    }
  });

  // Why this test matters: "not known yet" must never pass as "no room". The
  // place would appear later, and somebody else saw it from the start.
  it("names the small cells nobody has looked at yet", () => {
    const field = fieldAt(0, 0);
    const steep = { ...stage, oneFieldIn: 1, maxSlopePercent: 10 };
    const setup = setupOf([{ ...kiosk, oneFieldIn: 1 }, steep]);
    const answer = findSpots(setup, field, {
      ratingOf: (cell, column) =>
        cell.endsWith(":17") && column === "trade" ? undefined : 1,
      slopePercentOf: (cell) => (cell.endsWith(":4") ? undefined : 3),
    });
    expect(answer).toEqual({
      known: false,
      unratedCells: [`${field}:17`],
      unslopedCells: [`${field}:4`],
      unknownHouses: false,
    });
  });

  // Why this test matters: a field that is answered without its houses would be
  // answered differently once the next map tile is here.
  it("has no answer while a house is not known", () => {
    const setup = setupOf([{ ...kiosk, oneFieldIn: 1 }]);
    const answer = findSpots(setup, fieldAt(0, 0), {
      ratingOf: () => 1,
      houses: {
        groundAt: () => "outside",
        isInHouse: () => undefined,
      },
    });
    expect(answer).toEqual({
      known: false,
      unratedCells: [],
      unslopedCells: [],
      unknownHouses: true,
    });
  });

  // Why this test matters: heights are one more download. A kind that stands on
  // any slope must not wait for them.
  it("does not ask for a slope that no rule limits", () => {
    const setup = setupOf([{ ...kiosk, oneFieldIn: 1 }]);
    const answer = findSpots(setup, fieldAt(0, 0), {
      ratingOf: () => 1,
      slopePercentOf: () => undefined,
    });
    expect(answer.known).toBe(true);
  });

  // Why this test matters: the ground is rated in a worker, and a page keeps
  // the results after it has dropped the ratings.
  it("gives plain data", () => {
    const setup = setupOf([kiosk, stage]);
    const found = foundIn(
      findSpots(setup, fieldAt(1, 1), evenGround(), { everyKind: true }),
    );
    expect(structuredClone(found)).toEqual(found);
    expect(JSON.parse(JSON.stringify(found))).toEqual(found);
  });

  // Why this test matters: an app that placed things before it used this
  // library keeps its places by bringing its own rows and its own grounds.
  it("takes the rows and the grounds of the app", () => {
    const asked: string[] = [];
    const setup = setupOf([{ ...kiosk, oneFieldIn: 1 }], {
      rowFor: (kind, field) => rowOfText(`mine/${kind}/${field}`),
      outlineFor: (kind, field, row) => {
        asked.push(`${kind} in ${field}`);
        // One number for the choice of the outline, as the app always did.
        const half = 4 + 2 * row();
        return [
          { x: -half, y: -3 },
          { x: half, y: -3 },
          { x: half, y: 3 },
          { x: -half, y: 3 },
        ];
      },
    });
    const field = fieldAt(2, 3);
    const spot = foundIn(findSpots(setup, field, evenGround())).spots["kiosk"];
    expect(asked).toEqual([`kiosk in ${field}`]);

    const row = rowOfText(`mine/kiosk/${field}`);
    row();
    const half = 4 + 2 * row();
    const { corners, roundM } = spot?.ground ?? { corners: [], roundM: -1 };
    const lengths = corners.map(({ x, y }) => Math.hypot(x, y));
    expect(roundM).toBe(0);
    expect(lengths).toHaveLength(4);
    for (const length of lengths) {
      expect(length).toBeCloseTo(Math.hypot(half, 3), 6);
    }
  });

  // Why this test matters: a new name for a kind is no reason to move it.
  it("does not look at the names when the app keys the rows itself", () => {
    const rowOf = (key: Record<string, string>) => ({
      rowFor: (kind: string, field: string) =>
        rowFor(7, key[kind] ?? "none", field),
    });
    const before = setupOf([kiosk, stage], rowOf({ kiosk: "a", stage: "b" }));
    const after = setupOf(
      [
        { ...kiosk, kind: "stall" },
        { ...stage, kind: "band" },
      ],
      rowOf({ stall: "a", band: "b" }),
    );
    const ground = patchyGround(5, 0.2);
    for (const field of fieldsUpTo(5)) {
      const old = foundIn(findSpots(before, field, ground)).spots;
      const now = foundIn(findSpots(after, field, ground)).spots;
      expect(Object.values(now)).toEqual(Object.values(old));
    }
  });
});

describe("findSpots, on what an app hands over", () => {
  const steep = { ...kiosk, oneFieldIn: 1, maxSlopePercent: 10 };
  const field = fieldAt(0, 0);

  // Why this test matters: an app that divides by 0 somewhere gets such a
  // number. Infinity is above every lowest rating and NaN above none, so the
  // field would be all good ground or none, without a word.
  it.each([Number.NaN, Infinity, -Infinity, null, "1"])(
    "refuses the rating %s",
    (rating) => {
      const ground = { ratingOf: () => rating as number };
      expect(() => findSpots(setupOf([steep]), field, ground)).toThrow(
        RangeError,
      );
    },
  );

  // Why this test matters: a slope below 0 is under every limit, so a cliff with
  // a wrong sign would count as flat ground. Taken for "not known yet", a wrong
  // number would keep the field open for ever.
  it.each([Number.NaN, Infinity, -Infinity, -0.1, -20, null, "1"])(
    "refuses the slope %s",
    (slope) => {
      const ground = { ...evenGround(), slopePercentOf: () => slope as number };
      expect(() => findSpots(setupOf([steep]), field, ground)).toThrow(
        RangeError,
      );
    },
  );

  // Why this test matters: a rule table may hold numbers below 0. They forbid
  // ground as 0 does, and are no mistake of the app.
  it.each([0, -1])("takes the rating %d for forbidden ground", (rating) => {
    const setup = setupOf([{ ...kiosk, oneFieldIn: 1 }]);
    const answer = findSpots(setup, field, { ratingOf: () => rating });
    expect(foundIn(answer).spots).toEqual({ kiosk: null });
  });

  // Why this test matters: a row of the app that gives 1 picks past the end of
  // every list. The search would begin in the middle of the field each time, and
  // nobody would be told.
  it.each([1, 1.5, -0.01, Number.NaN, Infinity])(
    "refuses a row that gives %s",
    (number) => {
      const late = [0.5, number];
      const rows = [() => number, () => late.shift() ?? 0.5];
      for (const row of rows) {
        const setup = setupOf([{ ...kiosk, oneFieldIn: 1 }], {
          rowFor: () => row,
        });
        expect(() =>
          findSpots(setup, field, evenGround(), { everyKind: true }),
        ).toThrow(RangeError);
      }
    },
  );

  // Why this test matters: such a seed gives every kind and field one and the
  // same row. The spots are found before any allocation could refuse it.
  it.each([Number.NaN, Infinity, -Infinity])("refuses the seed %s", (seed) => {
    const setup = setupOf([kiosk], { seed });
    expect(() => findSpots(setup, field, evenGround())).toThrow(RangeError);
  });
});

describe("wantedKinds", () => {
  // Why this test matters: every kind that wants a field is searched for on
  // every small cell. A long list must not make a phone stand still.
  it("takes the first 16 by priority", () => {
    const kinds = Array.from({ length: 20 }, (_, i) => ({
      ...kiosk,
      kind: `kind ${20 - i}`,
      priority: 20 - i,
      oneFieldIn: 1,
    }));
    const wanted = wantedKinds(setupOf(kinds), fieldAt(0, 0));
    expect(wanted.map(({ kind }) => kind)).toEqual(
      Array.from({ length: 16 }, (_, i) => `kind ${i + 1}`),
    );
  });

  // Why this test matters: a promise holds with any number of kinds, so it is
  // looked for anyway. Counted here, 16 promised kinds that have no ground in a
  // field would keep it empty although an ordinary kind wants it and fits.
  it("does not count promised kinds, and drops none of them", () => {
    const kindsOf = (count: number, from: number, more: Partial<KindRule>) =>
      Array.from({ length: count }, (_, i) => ({
        ...kiosk,
        kind: `kind ${from + i}`,
        priority: from + i,
        oneFieldIn: 1,
        ...more,
      }));
    const promised = { atLeastOnePerKm: 0.35, ratingColumn: "none" };
    const namesOf = (kinds: readonly KindRule[]) =>
      wantedKinds(setupOf(kinds), fieldAt(0, 0)).map(({ kind }) => kind);
    const first = [...kindsOf(16, 1, promised), ...kindsOf(1, 17, {})];
    expect(namesOf(first)).toEqual(first.map(({ kind }) => kind));
    const last = [...kindsOf(18, 1, {}), ...kindsOf(2, 19, promised)];
    expect(namesOf(last)).toEqual(
      [...last.slice(0, 16), ...last.slice(18)].map(({ kind }) => kind),
    );

    const setup = setupOf(first);
    const spotsIn = spotsOn(setup, {
      ratingOf: (_, column) => (column === "none" ? 0 : 1),
    });
    const view = [fieldAt(0, 0)];
    const { answers } = settle(createAllocation(setup), spotsIn, view);
    expect(answers.get(fieldAt(0, 0))).toMatchObject({ kind: "kind 17" });
  });
});
