import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  evenGround,
  fieldAt,
  patchyGround,
  squareFields,
} from "../test-utils/square-fields.js";
import { rowOfText } from "./draws.js";
import {
  circleShape,
  covers,
  depthIn,
  marginIn,
  outlineShape,
  reachesTo,
} from "./ground-shape.js";
import type { CheckedKind } from "./rules.js";
import {
  type GroundAnswer,
  type GroundFacts,
  type HouseFacts,
  type Spot,
  flatFieldOf,
  hundredthsOf,
  spotIn,
  unknownCells,
} from "./spot.js";

const kiosk: CheckedKind = {
  kind: "kiosk",
  groundRadiusM: 10,
  share: 1,
  promise: undefined,
  ratingColumn: "trade",
  minRating: 1,
  maxSlopePercent: undefined,
  bestGroundFirst: false,
};
const grid = squareFields(6);
const field = flatFieldOf(grid, fieldAt(2, -1));

const spotWith = (
  kind: Partial<CheckedKind>,
  facts: GroundFacts,
  row = rowOfText("a row"),
) => known(spotIn(field, { ...kiosk, ...kind }, facts, circleShape(10), row));

function known(spot: Spot | null | undefined): Spot | null {
  if (spot === undefined) throw new Error("a house is not known");
  return spot;
}

/** The small cells a spot lies on, with the middle of the field as 0. */
function cellsUnder(spot: Spot): string[] {
  const at = field.frame.toEnu(spot.position);
  return field.cells
    .filter((one) =>
      covers(spot.ground, field.cell, {
        x: one.at.x - at.x,
        y: one.at.y - at.y,
      }),
    )
    .map(({ cell }) => cell);
}

/** Good ground only where a condition on metres from the middle holds. */
const goodWhere = (isGood: (x: number, y: number) => boolean): GroundFacts => {
  const good = new Set(
    field.cells.filter(({ at }) => isGood(at.x, at.y)).map(({ cell }) => cell),
  );
  return { ratingOf: (cell) => (good.has(cell) ? 1 : 0) };
};

describe("spotIn", () => {
  // Why this test matters: apps share places by seed. When one of these
  // numbers moves, every place that was ever shared moves too.
  it("keeps its spots for ever", () => {
    const at = (spot: Spot | null) => {
      if (spot === null) return null;
      const { x, y } = field.frame.toEnu(spot.position);
      return `${x.toFixed(4)} ${y.toFixed(4)} at ${spot.directionDeg}`;
    };
    const tent = outlineShape([
      { x: -20, y: -3 },
      { x: 20, y: -3 },
      { x: 20, y: 3 },
      { x: -20, y: 3 },
    ]);
    const strip = goodWhere((x, y) => Math.abs(x - y) <= 12);
    expect([
      at(spotWith({}, evenGround())),
      at(
        spotWith(
          {},
          goodWhere((x) => x > 15),
        ),
      ),
      at(known(spotIn(field, kiosk, strip, tent, rowOfText("a row")))),
      at(spotWith({ bestGroundFirst: true }, patchyGround(3, 0))),
    ]).toMatchInlineSnapshot(`
      [
        "-25.6539 -35.2821 at 0",
        "22.3471 -35.2821 at 0",
        "-31.6541 -35.2821 at 135",
        "23.7096 -1.9853 at 0",
      ]
    `);
  });

  // Why this test matters: this is the promise of a spot. Ground outside of
  // its field could be another place's, and one bad cell is a place on water.
  it("lies whole on good ground, inside its field with the margin", () => {
    fc.assert(
      fc.property(fc.nat(), fc.boolean(), (seed, bestGroundFirst) => {
        const facts = patchyGround(seed, 0);
        const spot = spotWith(
          { bestGroundFirst },
          facts,
          rowOfText(String(seed)),
        );
        if (spot === null) return;
        const at = field.frame.toEnu(spot.position);
        const reaches = reachesTo(field.sides, spot.ground);
        expect(marginIn(field.sides, reaches, at)).toBeGreaterThan(5.999);
        const under = cellsUnder(spot);
        expect(under.length).toBeGreaterThan(0);
        for (const cell of under) {
          expect(facts.ratingOf(cell, "trade")).toBeGreaterThanOrEqual(1);
        }
      }),
    );
  });

  // Why this test matters: "best ground first" that takes the first ground
  // would be a setting without effect.
  it("takes the best of the spots that fit when asked to", () => {
    let better = 0;
    for (let seed = 0; seed < 20; seed++) {
      const facts = patchyGround(seed, 0);
      const row = () => rowOfText(String(seed));
      const first = spotWith({}, facts, row());
      const best = spotWith({ bestGroundFirst: true }, facts, row());
      if (first === null || best === null) throw new Error("no spot");
      expect(best.ratingHundredths).toBeGreaterThanOrEqual(
        first.ratingHundredths,
      );
      if (best.ratingHundredths > first.ratingHundredths) better++;
    }
    expect(better).toBeGreaterThan(15);
  });

  // Why this test matters: each of the three alone has to keep a place away,
  // or an app sets a rule that does nothing.
  it("finds none on low ratings, slopes or ground that is kept free", () => {
    expect(spotWith({}, evenGround(0.99))).toBeNull();
    expect(spotWith({ minRating: 0.99 }, evenGround(0.99))).not.toBeNull();
    const steep = { ...evenGround(), slopePercentOf: () => 20.6 };
    expect(spotWith({}, steep)).not.toBeNull();
    expect(spotWith({ maxSlopePercent: 20 }, steep)).toBeNull();
    expect(spotWith({ maxSlopePercent: 21 }, steep)).not.toBeNull();
    expect(
      spotWith({}, { ...evenGround(), isKeptFree: () => true }),
    ).toBeNull();
  });

  // Why this test matters: a slope counts in whole percent, so that a last bit
  // seldom decides. Nothing may pass that lies half a percent above the limit.
  it.each([
    [10, 10.49, true],
    [10, 10.5, false],
    [10, 10.51, false],
    [11, 10.51, true],
    [11, 11.49, true],
    [0, 0.49, true],
    [0, 0.5, false],
  ])("with a limit of %d percent, %d percent passes: %s", (limit, is, ok) => {
    const facts = { ...evenGround(), slopePercentOf: () => is };
    expect(spotWith({ maxSlopePercent: limit }, facts) !== null).toBe(ok);
  });

  // Why this test matters: a field with good ground that is too small for the
  // ground of the kind has no room, however often one tries.
  it("finds none where the good ground is too small", () => {
    expect(
      spotWith(
        {},
        goodWhere((x) => Math.abs(x) < 7),
      ),
    ).toBeNull();
    expect(
      spotWith(
        {},
        goodWhere((x) => Math.abs(x) < 16),
      ),
    ).not.toBeNull();
  });
});

describe("lots by the score", () => {
  const scored = (ratings: readonly number[]): GroundFacts => {
    const by = new Map(
      field.cells.map(({ cell, at }) => [cell, ratings[at.x < 0 ? 0 : 1] ?? 0]),
    );
    return { ratingOf: (cell) => by.get(cell) };
  };
  /** How many of many draws end on the better half of the field. */
  const onTheBetterHalf = (facts: GroundFacts): number => {
    const draws = 3000;
    let better = 0;
    for (let i = 0; i < draws; i++) {
      const spot = known(
        spotIn(
          field,
          { ...kiosk, groundRadiusM: 1 },
          facts,
          circleShape(1),
          rowOfText(`lot ${i}`),
        ),
      );
      if (spot === null) throw new Error("no spot");
      if (field.frame.toEnu(spot.position).x > 0) better++;
    }
    return better / draws;
  };

  // Why this test matters: a better place has to come up more often, and by the
  // root of its score. With plain lots nearly everything would stand on the
  // best ground, and 2,000 against 9 would be 222 to 1 instead of 15 to 1.
  it.each([
    [1, 1, 1 / 2],
    [1, 4, 2 / 3],
    [9, 2000, 45 / 48],
  ])("ground of %d and %d: the second gets its share", (low, high, share) => {
    expect(onTheBetterHalf(scored([low, high]))).toBeCloseTo(share, 1.4);
  });

  // Why this test matters: a kind can allow ground of rating 0. A lot of 0
  // would leave it without any place there.
  it("gives a lot to every cell that is allowed", () => {
    expect(spotWith({ minRating: 0 }, evenGround(0))).not.toBeNull();
  });
});

describe("houses", () => {
  /** A house over all that lies east of a line, by the middle of the cells. */
  const houseFrom = (
    metres: number,
    inside: GroundAnswer,
    isKnown = true,
  ): HouseFacts => {
    const east = new Set(
      field.cells.filter(({ at }) => at.x > metres).map(({ cell }) => cell),
    );
    return {
      groundAt: (cell, purpose) =>
        !isKnown
          ? undefined
          : !east.has(cell)
            ? "outside"
            : purpose === "trade"
              ? inside
              : "house",
      isInHouse: (position, purpose) =>
        isKnown
          ? field.frame.toEnu(position).x > metres &&
            !(purpose === "trade" && inside === "usableHouse")
          : undefined,
    };
  };
  const xOf = (spot: Spot | null): number | undefined =>
    spot === null ? undefined : field.frame.toEnu(spot.position).x;
  const seeds = Array.from({ length: 60 }, (_, i) => rowOfText(`house ${i}`));

  // Why this test matters: this is the rule. The cells near a wall lie on both
  // sides of it, so a start outside is not enough.
  it("puts the middle of the ground outside", () => {
    // The wall runs 1 m behind the middles of a row of cells.
    for (const row of seeds) {
      const houses = houseFrom(4, "house");
      const x = xOf(spotWith({}, { ...evenGround(), houses }, row));
      expect(x).toBeLessThanOrEqual(4);
    }
  });

  // Why this test matters: an outline can lie to one side of the point it is
  // drawn around. That point is what the app shows, and it can be behind a wall
  // while the middle of the ground is in the street.
  it("puts the point of a ground that lies to one side outside too", () => {
    const shape = outlineShape([
      { x: 0, y: -5 },
      { x: 20, y: -5 },
      { x: 20, y: 5 },
      { x: 0, y: 5 },
    ]);
    const houses = houseFrom(4, "house");
    for (const row of seeds) {
      const spot = spotIn(
        field,
        kiosk,
        { ...evenGround(), houses },
        shape,
        row,
      );
      expect(xOf(known(spot))).toBeLessThanOrEqual(4);
    }
  });

  // Why this test matters: turned another way the same ground keeps its point
  // out of the house. A try that gave up here would leave good ground empty.
  it("tries the next direction when the point would be in a house", () => {
    const shape = outlineShape([
      { x: 0, y: -5 },
      { x: 20, y: -5 },
      { x: 20, y: 5 },
      { x: 0, y: 5 },
    ]);
    // Every try is the same: one cell, its middle, and 180 degrees first.
    const half = () => 0.5;
    // The cells all count as outside, so that a try starts from the same one.
    const spotWithWallAt = (metres: number) => {
      const { isInHouse } = houseFrom(metres, "house");
      const houses: HouseFacts = { groundAt: () => "outside", isInHouse };
      return known(
        spotIn(field, kiosk, { ...evenGround(), houses }, shape, half),
      );
    };
    const free = spotWithWallAt(Infinity);
    expect(free?.directionDeg).toBe(180);

    // The point lies 10 m east of the middle, and the wall 5 m east of it.
    const wall = (xOf(free) ?? 0) - 5;
    const turned = spotWithWallAt(wall);
    expect(turned).not.toBeNull();
    expect(turned?.directionDeg).not.toBe(180);
    expect(xOf(turned)).toBeLessThanOrEqual(wall);
  });

  // Why this test matters: between large halls only a yard is left. Tries that
  // start in the halls would all be thrown away, and the yard stays empty.
  it("finds a small yard between houses", () => {
    const middle = field.cells.reduce((best, one) =>
      Math.hypot(one.at.x, one.at.y) < Math.hypot(best.at.x, best.at.y)
        ? one
        : best,
    );
    const houses: HouseFacts = {
      groundAt: (cell) => (cell === middle.cell ? "outside" : "house"),
      isInHouse: (position) => {
        const { x, y } = field.frame.toEnu(position);
        return Math.hypot(x - middle.at.x, y - middle.at.y) > 4;
      },
    };
    for (const row of seeds) {
      expect(spotWith({}, { ...evenGround(), houses }, row)).not.toBeNull();
    }
  });

  /** A hall that may be used west of a line, and flats east of it. */
  const hallWestOf = (metres: number): HouseFacts => {
    const hall = new Set(
      field.cells.filter(({ at }) => at.x < metres).map(({ cell }) => cell),
    );
    return {
      groundAt: (cell, purpose) =>
        purpose === "trade" && hall.has(cell) ? "usableHouse" : "house",
      isInHouse: (position, purpose) =>
        purpose !== "trade" || field.frame.toEnu(position).x >= metres,
    };
  };

  // Why this test matters: the way into a hall that may be used is no way into
  // the flats beside it. A point is drawn up to half a cell from the middle of
  // its cell, and the outline of an app can lie farther from its point.
  it.each([
    ["the middle of the ground", circleShape(10)],
    [
      "the point of a ground to one side",
      outlineShape([
        { x: 0, y: -5 },
        { x: 20, y: -5 },
        { x: 20, y: 5 },
        { x: 0, y: 5 },
      ]),
    ],
  ])("puts %s in no other house than a usable one", (_name, shape) => {
    let count = 0;
    // The wall behind the middles of a row of cells, wherever it runs exactly.
    for (const wall of [1, 2, 4, 6]) {
      const facts = { ...evenGround(), houses: hallWestOf(wall) };
      for (const row of seeds) {
        const x = xOf(known(spotIn(field, kiosk, facts, shape, row)));
        if (x === undefined) continue;
        expect(x).toBeLessThan(wall);
        count++;
      }
    }
    expect(count).toBeGreaterThan(200);
  });

  // Why this test matters: a point can need more map than the cell it was drawn
  // from. Taking the next one meanwhile would move the place later.
  it("has no answer while the house of a point in a hall is not known", () => {
    const houses: HouseFacts = {
      ...hallWestOf(0),
      isInHouse: (_position, purpose) =>
        purpose === undefined ? true : undefined,
    };
    const facts = { ...evenGround(), houses };
    const row = rowOfText("a row");
    expect(spotIn(field, kiosk, facts, circleShape(10), row)).toBeUndefined();
  });

  // Why this test matters: no score makes up for a wall.
  it("finds none where everything lies in houses", () => {
    const houses = houseFrom(-Infinity, "house");
    expect(spotWith({}, { ...evenGround(2000), houses })).toBeNull();
  });

  // Why this test matters: a market hall is for the hexagon that has nothing
  // else. Where there is a street, everything stands in the street.
  it("uses a usable house only when nothing fits outside", () => {
    for (const row of seeds) {
      const houses = houseFrom(-20, "usableHouse");
      const x = xOf(spotWith({}, { ...evenGround(), houses }, row));
      expect(x).toBeLessThanOrEqual(-20);
    }
    // The ground needs 16 m to the border of the field, at -60.
    const houses = houseFrom(-45, "usableHouse");
    const spot = spotWith({}, { ...evenGround(), houses });
    expect(xOf(spot)).toBeGreaterThan(-45);
  });

  // Why this test matters: which houses are usable takes the map around them.
  // Where something fits outside nobody should have to load it.
  it("does not ask which house is usable while something fits outside", () => {
    const { groundAt, ...rest } = houseFrom(0, "house");
    const houses = {
      ...rest,
      groundAt: (cell: string, purpose?: string) =>
        purpose === undefined ? groundAt(cell) : undefined,
    };
    expect(spotWith({}, { ...evenGround(), houses })).not.toBeNull();
  });

  // Why this test matters: a guess would have to be taken back.
  it("has no answer while a house is not known", () => {
    const facts = { ...evenGround(), houses: houseFrom(0, "house", false) };
    const row = rowOfText("a row");
    expect(spotIn(field, kiosk, facts, circleShape(10), row)).toBeUndefined();
  });
});

describe("unknownCells", () => {
  // Why this test matters: ground without a height is not flat, and asking for
  // heights nobody needs would hold up places for nothing.
  it("asks for slopes only when the kind has a limit", () => {
    const nothing: GroundFacts = { ratingOf: () => undefined };
    expect(unknownCells(field, kiosk, nothing).ratings).toHaveLength(400);
    expect(unknownCells(field, kiosk, nothing).slopes).toEqual([]);
    const flat = { ...kiosk, maxSlopePercent: 10 };
    expect(unknownCells(field, flat, evenGround()).ratings).toEqual([]);
    expect(unknownCells(field, flat, evenGround()).slopes).toHaveLength(400);
  });
});

describe("hundredthsOf", () => {
  // Why this test matters: the same three factors in another order give
  // another last bit. A rating that counts as 1.15 on one phone and as 1.16 on
  // another gives two maps.
  it("does not see the order in which a rating was multiplied", () => {
    const factor = fc.oneof(
      fc.constantFrom(0.5, 0.7, 1.05, 1.1, 1.5, 2.1, 3),
      fc.double({ min: 0.01, max: 10, noNaN: true }),
      fc.integer({ min: 1, max: 1e9 }).map((n) => n / 1e8),
    );
    fc.assert(
      fc.property(factor, factor, factor, (a, b, c) => {
        const rating = a * b * c;
        // The one place where it does see it: the test below.
        const fromLimit = ((rating * 1e8) % 1e6) - 499_999.5;
        if (Math.abs(fromLimit) < 0.001) return;
        expect(hundredthsOf(rating)).toBe(hundredthsOf(c * b * a));
        expect(hundredthsOf(rating)).toBe(hundredthsOf(b * (c * a)));
      }),
      { numRuns: 2000 },
    );
  });

  // Why this test matters: every rounding has a limit, and at it the last bit
  // still decides. Whoever multiplies a rating therefore needs a fixed order of
  // the factors, as `settledRatings` has one; rounding alone is not enough.
  it("sees the order at its own limit", () => {
    expect(hundredthsOf(1.5 * 1.5 * 0.44222222)).toBe(100);
    expect(hundredthsOf(0.44222222 * 1.5 * 1.5)).toBe(99);
  });
});

describe("flatFieldOf", () => {
  // Why this test matters: the order of the cells decides which one a number
  // picks, so it may not hang on the order a grid lists them in.
  it("sorts the cells and leaves out those of the next fields", () => {
    const shuffled = {
      ...grid,
      cellsOf: (id: string) => {
        const { cells, ...rest } = grid.cellsOf(id);
        const next = grid.cellsOf(fieldAt(3, -1)).cells;
        return { ...rest, cells: [...next, ...cells].reverse() };
      },
    };
    const flat = flatFieldOf(shuffled, fieldAt(2, -1));
    expect(flat.cells).toEqual(field.cells);
    expect(flat.cells.every(({ at }) => depthIn(flat.sides, at) > 0)).toBe(
      true,
    );
  });
});
