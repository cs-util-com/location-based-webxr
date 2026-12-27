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
import { flatFrameAt } from "./flat-frame.js";
import { type AllocationRules, checkRules } from "./rules.js";
import type { Spot } from "./spot.js";
import type { AllocationSetup, FieldSpots } from "./wishes.js";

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

  // Why this test matters: a region asks for borders again and again. Each one
  // is work of the map, and a wide region has hundreds of fields.
  it("reads the borders around a region once", () => {
    const asked: string[] = [];
    const setup = setupOf(rules, {
      grid: {
        ...grid,
        borderOf(field) {
          asked.push(field);
          return grid.borderOf(field);
        },
      },
    });
    const allocation = createAllocation(setup);
    const spotsIn = spotsOn(setupOf(rules), evenGround());
    const region = grid.fieldsOf("small:1:1");
    for (const field of region) allocation.learn(spotsIn(field));
    const answer = allocation.promiseAround(fieldAt(2, 2), "hall");
    expect(answer?.state).toBe("decided");
    expect(asked.length).toBeGreaterThan(0);
    expect(asked).toHaveLength(new Set(asked).size);
    expect(asked.filter((field) => region.includes(field))).toEqual([]);
  });

  // Why this test matters: two equal numbers are rare, and that is why nobody
  // would find out that two phones then choose differently.
  it("takes the lower field when two draws are equal", () => {
    const view = [fieldAt(0, 0), fieldAt(1, 0)];
    const setup = setupOf(
      {
        kinds: [
          {
            kind: "hall",
            priority: 1,
            groundSizeM: 10,
            oneFieldIn: 2,
            distanceToSameM: 120,
          },
        ],
      },
      {
        // Two fields want a place, with the same draw. Their places stand at
        // the same point of each field, 110 m apart.
        rowFor: (_, field) => {
          const numbers = [view.includes(field) ? 0.25 : 0.9];
          return () => numbers.shift() ?? 0.5;
        },
      },
    );
    const spotsIn = spotsOn(setup, evenGround());
    for (const order of [view, [...view].reverse()]) {
      const { answers } = settle(createAllocation(setup), spotsIn, order);
      expect(view.map((field) => answers.get(field)?.state)).toEqual([
        "placed",
        "empty",
      ]);
    }
  });

  // Why this test matters: a promise chooses among all fields of its region,
  // so there a tie decides about the whole region.
  it("promises the lower fields when all draws are equal", () => {
    const setup = setupOf(
      {
        kinds: [
          {
            kind: "hall",
            priority: 1,
            groundSizeM: 10,
            oneFieldIn: 9,
            atLeastOnePerKm: 0.35,
            atLeast: 2,
          },
        ],
      },
      { rowFor: () => () => 0.5 },
    );
    const { places } = settledPromise(
      createAllocation(setup),
      spotsOn(setup, evenGround()),
      fieldAt(1, 1),
      "hall",
    );
    // The map lists `field:1:0` before `field:0:1`, whose id is lower.
    expect(places.map(({ field }) => field)).toEqual([
      "field:0:0",
      "field:0:1",
    ]);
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

  // Why this test matters: spots come back from a worker or a store. A value
  // that is no spot would be held for ever: the field stays undecided however
  // often the app brings it, or a place counts as far away from everything.
  it.each([
    ["undefined", undefined],
    ["no position", { position: undefined }],
    ["no latitude", { position: { lat: Number.NaN, lng: 8 } }],
    ["no direction", { directionDeg: Number.NaN }],
    ["no ground", { ground: undefined }],
    ["no corners", { ground: { corners: [], roundM: 5 } }],
    ["a corner of nothing", { ground: { corners: [null], roundM: 5 } }],
    ["a round below 0", { ground: { corners: [{ x: 0, y: 0 }], roundM: -1 } }],
    ["no rating", { ratingHundredths: Number.NaN }],
  ])("refuses to learn a spot with %s, and learns it later", (_, broken) => {
    const setup = setupOf({
      kinds: [{ kind: "bench", priority: 1, groundSizeM: 10, oneFieldIn: 1 }],
    });
    const allocation = createAllocation(setup);
    const field = fieldAt(0, 0);
    const good = spotsOn(setup, evenGround())(field);
    const bench = broken && { ...good.spots["bench"], ...broken };
    expect(() =>
      allocation.learn({ field, spots: { bench } } as unknown as FieldSpots),
    ).toThrow(/bench.*field:0:0/);
    allocation.learn(good);
    expect(allocation.decide(field).state).toBe("placed");
  });

  // Why this test matters: spots come back from a store that an older version or
  // somebody else wrote. A name in there that the answer uses as well would say
  // that nothing stands here, or that another kind does.
  it("answers with its own words, whatever else a spot carries", () => {
    const setup = setupOf({
      kinds: [{ kind: "bench", priority: 1, groundSizeM: 10, oneFieldIn: 1 }],
    });
    const field = fieldAt(0, 0);
    const good = spotsOn(setup, evenGround())(field);
    const plain = createAllocation(setup);
    plain.learn(good);
    const more = createAllocation(setup);
    const { bench } = good.spots;
    if (!bench) throw new Error("no bench");
    more.learn({
      field,
      spots: {
        bench: {
          ...bench,
          ...{ state: "empty", field: "elsewhere", kind: "hall", note: 1 },
          position: { ...bench.position, ...{ alt: 5 } },
          ground: { ...bench.ground, ...{ colour: "red" } },
        },
      },
    });
    expect(plain.decide(field)).toMatchObject({ state: "placed", field });
    expect(more.decide(field)).toEqual(plain.decide(field));
  });

  // Why this test matters: a final answer never changes. An app that moves the
  // spot it handed over, or the place it was given, must not move the place.
  it("does not change when a spot is changed after it was learned", () => {
    const setup = setupOf(rules);
    const settled = settle(
      createAllocation(setup),
      spotsOn(setup, evenGround()),
      fieldsUpTo(4),
    ).answers;
    const allocation = createAllocation(setup);
    const handed: FieldSpots[] = [];
    const spotsIn = (field: string) => {
      const spots = structuredClone(spotsOn(setup, evenGround())(field));
      handed.push(spots);
      return spots;
    };
    const [first = ""] = fieldsUpTo(4);
    settle(allocation, spotsIn, [first]);
    expect(handed.length).toBeGreaterThan(0);
    for (const { spots } of handed) {
      for (const spot of Object.values(spots)) {
        if (spot === null) continue;
        Object.assign(spot.position, { lat: 0, lng: 0 });
        Object.assign(spot.ground, { roundM: 500 });
        Object.assign(spot.ground.corners[0] ?? {}, { x: 900 });
      }
    }
    const { answers } = settle(
      allocation,
      spotsOn(setup, evenGround()),
      fieldsUpTo(4),
    );
    expect(answers).toEqual(settled);

    const place = [...answers.values()].find((one) => one.state === "placed");
    if (place?.state !== "placed") throw new Error("nothing stands");
    const before = structuredClone(place);
    for (const [part, change] of [
      [place.position, { lat: 0 }],
      [place.ground, { roundM: 500 }],
      [place.ground.corners[0], { x: 900 }],
    ]) {
      expect(() => Object.assign(part ?? {}, change)).toThrow(TypeError);
    }
    expect(allocation.decide(place.field)).toEqual(before);
  });

  // Why this test matters: a store gives back what was written into it, also
  // half of it. The error has to say what is wrong instead of failing somewhere
  // inside, and nothing of it may be held.
  it.each([
    ["nothing", undefined],
    ["null", null],
    ["no field", { spots: {} }],
    ["an empty field", { field: "", spots: {} }],
    ["a number as field", { field: 7, spots: {} }],
    ["no spots", { field: fieldAt(0, 0) }],
    ["null as spots", { field: fieldAt(0, 0), spots: null }],
    ["a list of spots", { field: fieldAt(0, 0), spots: [] }],
    ["a text as spots", { field: fieldAt(0, 0), spots: "" }],
  ])("refuses to learn %s", (_, broken) => {
    const allocation = createAllocation(setupOf(rules));
    expect(() => allocation.learn(broken as unknown as FieldSpots)).toThrow(
      RangeError,
    );
  });

  // Why this test matters: a designer reads "0 m missing" as kept. Two places
  // 150 m apart come out a little nearer or farther by the way through latitude
  // and longitude, and that must not read as a centimetre too near.
  it.each([
    [150.000001, 0],
    [149.999995, 0],
    [149.99998, 0.01],
    [149.991, 0.01],
    [149.989, 0.02],
  ])("says of %d m where 150 are asked for that %d are missing", (way, cm) => {
    const setup = setupOf({
      kinds: [
        {
          kind: "hall",
          priority: 1,
          groundSizeM: 10,
          oneFieldIn: 1,
          atLeastOnePerKm: 0.9,
        },
        {
          kind: "stage",
          priority: 2,
          groundSizeM: 10,
          oneFieldIn: 1,
          atLeastOnePerKm: 0.9,
        },
      ],
      pairs: [{ kinds: ["hall", "stage"], rule: 150 }],
    });
    // Far from the border of the region, whose distance counts as well.
    const [a, b] = [fieldAt(1, 1), fieldAt(2, 1)];
    const frame = flatFrameAt(grid.middleOf(a));
    const spotAt = (x: number): Spot => ({
      position: frame.toLatLng({ x, y: 0 }),
      directionDeg: 0,
      ground: { corners: [{ x: 0, y: 0 }], roundM: 5 },
      ratingHundredths: 100,
    });
    const allocation = createAllocation(setup);
    for (const field of grid.fieldsOf(grid.regionOf(a, "medium"))) {
      allocation.learn({
        field,
        spots: {
          hall: field === a ? spotAt(-20) : null,
          stage: field === b ? spotAt(-20 + 10 + way) : null,
        },
      });
    }
    expect(allocation.decide(b)).toMatchObject({
      kind: "stage",
      missingM: cm,
    });
  });

  // Why this test matters: spots that come from a store were never drawn for
  // here, so the first look at a wrong number of the app is in the answer. The
  // sidecar names this error, and an app that asks for a place has to catch it.
  it("throws for a number of the app's own row that is none", () => {
    const row = { rowFor: () => () => 1 };
    const kind = { kind: "hall", priority: 1, groundSizeM: 10, oneFieldIn: 1 };
    const field = fieldAt(1, 1);
    const good = setupOf({ kinds: [kind] });
    const byChance = createAllocation(setupOf({ kinds: [kind] }, row));
    byChance.learn(spotsOn(good, evenGround())(field));
    expect(() => byChance.decide(field)).toThrow(RangeError);

    const promised = { kinds: [{ ...kind, atLeastOnePerKm: 0.35 }] };
    const byPromise = createAllocation(setupOf(promised, row));
    for (const near of grid.fieldsOf(grid.regionOf(field, "small"))) {
      byPromise.learn(spotsOn(good, evenGround())(near));
    }
    expect(() => byPromise.promiseAround(field, "hall")).toThrow(RangeError);
    expect(() => byPromise.decide(field)).toThrow(RangeError);
  });

  // Why this test matters: a seed that is no number would give every draw the
  // same row, and the map would look right at first sight.
  it.each([Number.NaN, Infinity])("refuses the seed %s", (seed) => {
    expect(() => createAllocation(setupOf(rules, { seed }))).toThrow(
      RangeError,
    );
  });
});
