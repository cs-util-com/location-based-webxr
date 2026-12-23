import { describe, expect, it } from "vitest";

import { settle, settledPromise, spotsOn } from "../test-utils/settle.js";
import {
  evenGround,
  fieldAt,
  fieldsUpTo,
  patchyGround,
  squareFields,
} from "../test-utils/square-fields.js";
import { type Placed, createAllocation } from "./allocation.js";
import { type AllocationRules, checkRules } from "./rules.js";
import type { AllocationSetup } from "./wishes.js";

const grid = squareFields();

function setupOf(
  rules: AllocationRules,
  more: Partial<AllocationSetup> = {},
): AllocationSetup {
  const check = checkRules(rules);
  if (!check.ok) throw new Error(JSON.stringify(check.mistakes));
  return { rules: check.rules, seed: 7, grid, ...more };
}

const placesOn = (
  setup: AllocationSetup,
  ground = evenGround(),
  fields = fieldsUpTo(4),
): Placed[] =>
  [
    ...settle(createAllocation(setup), spotsOn(setup, ground), fields).answers,
  ].flatMap(([, answer]) => (answer.state === "placed" ? [answer] : []));

/** One hall for each small region, benches by chance. */
const rules: AllocationRules = {
  kinds: [
    {
      kind: "hall",
      priority: 1,
      groundSizeM: 30,
      oneFieldIn: 12,
      distanceToSameM: 200,
      atLeastOnePerKm: 0.35,
    },
    { kind: "bench", priority: 2, groundSizeM: 10, oneFieldIn: 2 },
  ],
  pairs: [{ kinds: ["hall", "bench"], rule: 60 }],
};

describe("createAllocation", () => {
  // Why this test matters: people mark these places on their maps. An update
  // of the library that moves them has to be a decision, not an accident.
  it("keeps its places from one version to the next", () => {
    const places = placesOn(setupOf(rules), patchyGround(3, 0.2)).map(
      ({ field, kind, promised, missingM }) =>
        `${field} ${kind}${promised ? " promised" : ""} ${missingM}`,
    );
    expect(places).toMatchInlineSnapshot(`
      [
        "field:2:0 hall promised 50.41",
        "field:0:1 hall promised 33.8",
        "field:1:1 bench 0",
        "field:1:2 hall promised 38.67",
        "field:0:3 bench 0",
        "field:1:3 bench 0",
        "field:2:3 hall promised 29.3",
      ]
    `);
  });

  // Why this test matters: the map around a player is never loaded whole. The
  // app has to know what to load, and must not draw a guess meanwhile.
  it("says which fields it has to know, and answers once it knows them", () => {
    const setup = setupOf(rules);
    const allocation = createAllocation(setup);
    const answer = allocation.decide(fieldAt(0, 0));
    if (answer.state !== "undecided") throw new Error(answer.state);
    expect(answer.fields).toEqual(
      expect.arrayContaining([...grid.fieldsOf("small:0:0")]),
    );
    expect(answer.regions).toContain("small:0:0");

    // Its own region is always needed, so one field of it keeps all open.
    const last = fieldAt(1, 1);
    const spotsIn = spotsOn(setup, evenGround());
    for (const field of answer.fields) {
      if (field !== last) allocation.learn(spotsIn(field));
    }
    expect(allocation.decide(fieldAt(0, 0))).toMatchObject({
      state: "undecided",
      fields: [last],
    });
    allocation.learn(spotsIn(last));
    expect(allocation.decide(fieldAt(0, 0)).state).not.toBe("undecided");
  });

  // Why this test matters: without a promise nobody has to look at a whole
  // region. This keeps a sparse set of rules cheap on a phone.
  it("asks for one field only when nothing around it matters", () => {
    const setup = setupOf({
      kinds: [{ kind: "bench", priority: 1, groundSizeM: 10, oneFieldIn: 1 }],
    });
    expect(createAllocation(setup).decide(fieldAt(5, 5))).toEqual({
      state: "undecided",
      fields: [fieldAt(5, 5)],
      regions: [],
    });
  });

  // Why this test matters: a region of water has no room. "None" is an answer
  // the app can act on, "not known yet" would make it wait for ever.
  it("says that a region has no room for what was promised", () => {
    const setup = setupOf(rules);
    const spotsIn = spotsOn(setup, evenGround(0));
    const field = fieldAt(1, 1);
    expect(
      settledPromise(createAllocation(setup), spotsIn, field, "hall"),
    ).toEqual({
      state: "decided",
      kind: "hall",
      region: "small:0:0",
      asked: 1,
      places: [],
    });
    expect(createAllocation(setup).promiseAround(field, "bench")).toBe(
      undefined,
    );
  });

  // Why this test matters: a promise goes before a distance. The app shows
  // by how much, so that a designer can choose other rules.
  it("stands too near to another promise rather than not at all", () => {
    const setup = setupOf({
      kinds: [
        {
          kind: "hall",
          priority: 1,
          groundSizeM: 30,
          oneFieldIn: 1,
          distanceToSameM: 500,
          atLeastOnePerKm: 0.35,
          atLeast: 2,
        },
      ],
    });
    const places = placesOn(setup, evenGround(), fieldsUpTo(2));
    expect(places).toHaveLength(2);
    // The region is 240 m wide: 500 m cannot be kept.
    expect(Math.max(...places.map(({ missingM }) => missingM))).toBeGreaterThan(
      160,
    );
  });

  // Why this test matters: a field that loses its own place must not keep the
  // next one empty too, or strong kinds would clear wide rings around them.
  it("is not blocked by a neighbour that cannot have the place itself", () => {
    const draws: Record<string, number> = {
      "hall field:1:0": 0.1,
      "bench field:1:0": 0.1,
      "bench field:0:0": 0.2,
    };
    const setup = setupOf(
      {
        kinds: [
          { kind: "hall", priority: 1, groundSizeM: 10, oneFieldIn: 2 },
          {
            kind: "bench",
            priority: 2,
            groundSizeM: 10,
            oneFieldIn: 2,
            distanceToSameM: 130,
          },
        ],
      },
      {
        // The first number decides, the others put the place in the middle.
        rowFor: (kind, field) => {
          const numbers = [draws[`${kind} ${field}`] ?? 0.9];
          return () => numbers.shift() ?? 0.5;
        },
      },
    );
    const places = placesOn(setup, evenGround(), fieldsUpTo(2));
    expect(places.map(({ field, kind }) => `${field} ${kind}`)).toEqual([
      "field:0:0 bench",
      "field:1:0 hall",
    ]);
  });

  // Why this test matters: two equal numbers are rare, and that is why nobody
  // would find out that two phones then choose differently.
  it("takes the lower field when two draws are equal", () => {
    const setup = setupOf(
      {
        kinds: [
          {
            kind: "hall",
            priority: 1,
            groundSizeM: 30,
            oneFieldIn: 1,
            distanceToSameM: 100,
          },
        ],
      },
      // Every place stands in the middle of its field, 90 m from the next.
      { rowFor: () => () => 0.5 },
    );
    const spotsIn = spotsOn(setup, evenGround());
    const view = ["a", "b"].map((_, i) => fieldAt(i, 0));
    for (const order of [view, [...view].reverse()]) {
      const { answers } = settle(createAllocation(setup), spotsIn, order);
      // Neighbours to the west win over `field:0:0`, whose id is higher.
      expect(answers.get(fieldAt(0, 0))?.state).toBe("empty");
    }
  });

  // Why this test matters: an answer that is out already hangs on the first
  // spots. Taking others for the same field would make it wrong afterwards.
  it("keeps the first spots it learned about a field", () => {
    const setup = setupOf({
      kinds: [{ kind: "bench", priority: 1, groundSizeM: 10, oneFieldIn: 1 }],
    });
    const allocation = createAllocation(setup);
    const field = fieldAt(0, 0);
    allocation.learn(spotsOn(setup, evenGround())(field));
    allocation.learn({ field, spots: { bench: null } });
    expect(allocation.decide(field).state).toBe("placed");
  });

  // Why this test matters: a seed that is no number would give every draw the
  // same row, and the map would look right at first sight.
  it.each([Number.NaN, Infinity])("refuses the seed %s", (seed) => {
    expect(() => createAllocation(setupOf(rules, { seed }))).toThrow(
      RangeError,
    );
  });
});
