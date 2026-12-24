import { describe, expect, it } from "vitest";

import {
  type AllocationRules,
  type KindRule,
  checkRules,
  regionSizeFor,
} from "./rules.js";

const kiosk: KindRule = {
  kind: "kiosk",
  priority: 2,
  groundSizeM: 20,
  oneFieldIn: 4,
};
const stage: KindRule = {
  kind: "stage",
  priority: 1,
  groundSizeM: 30,
  oneFieldIn: 10,
};

/** Where each mistake sits, for comparing a whole list at once. */
function mistakesOf(rules: unknown, ratingColumns?: readonly string[]) {
  const check = checkRules(
    rules as AllocationRules,
    ratingColumns === undefined ? {} : { ratingColumns },
  );
  if (check.ok) return [];
  return check.mistakes.map((m) => `${m.kinds.join("+")}.${m.property}`);
}

describe("checkRules", () => {
  // Why this test matters: every later step reads the filled-in form, so a
  // wrong default (rating 1, one per region, own name as column) would change
  // places without any error.
  it("fills in the blanks and puts the first priority in front", () => {
    const check = checkRules({
      kinds: [{ ...kiosk, atLeastOnePerKm: 1 }, stage],
      pairs: [{ kinds: ["kiosk", "stage"], rule: 30 }],
    });
    if (!check.ok) throw new Error(JSON.stringify(check.mistakes));
    expect(check.rules.kinds.map((k) => k.kind)).toEqual(["stage", "kiosk"]);
    expect(check.rules.kinds[1]).toEqual({
      kind: "kiosk",
      groundRadiusM: 10,
      share: 0.25,
      promise: { size: "medium", count: 1 },
      ratingColumn: "kiosk",
      minRating: 1,
      maxSlopePercent: undefined,
      bestGroundFirst: false,
    });
    expect(check.rules.distanceM("stage", "kiosk")).toBe(30);
    expect(check.rules.distanceM("kiosk", "stage")).toBe(30);
  });

  // Why this test matters: a pair nobody wrote down and a pair written as
  // "apart" have to mean the same, or adding a line to a sheet moves places.
  it("asks for no metres from a pair that is apart or not listed", () => {
    const listed = checkRules({
      kinds: [kiosk, stage],
      pairs: [{ kinds: ["stage", "kiosk"], rule: "apart" }],
    });
    const blank = checkRules({ kinds: [kiosk, stage] });
    for (const check of [listed, blank]) {
      if (!check.ok) throw new Error("refused");
      expect(check.rules.distanceM("kiosk", "stage")).toBe(0);
      expect(check.rules.distanceM("kiosk", "kiosk")).toBe(0);
    }
  });

  // Why this test matters: a person mends a sheet once, not once per mistake.
  it("names every mistake of a rule set at once", () => {
    expect(
      mistakesOf({
        kinds: [
          { ...kiosk, priority: 1.5, groundSizeM: 0, oneFieldIn: 0.5 },
          { ...stage, distanceToSameM: -1, minRating: 0, maxSlopePercent: "9" },
        ],
        pairs: [{ kinds: ["kiosk", "bench"], rule: "near" }],
      }),
    ).toEqual([
      "kiosk.priority",
      "kiosk.groundSizeM",
      "kiosk.oneFieldIn",
      "stage.distanceToSameM",
      "stage.minRating",
      "stage.maxSlopePercent",
      "kiosk+bench.kinds",
      "kiosk+bench.rule",
    ]);
  });

  // Why this test matters: with two equal priorities or two rows for one pair,
  // which of them wins would hang on the order of a list.
  it("refuses what would leave the order open", () => {
    expect(mistakesOf({ kinds: [kiosk, { ...stage, priority: 2 }] })).toEqual([
      "kiosk+stage.priority",
    ]);
    expect(mistakesOf({ kinds: [kiosk, { ...kiosk, priority: 3 }] })).toEqual([
      "kiosk+kiosk.kind",
    ]);
    expect(
      mistakesOf({
        kinds: [kiosk, stage],
        pairs: [
          { kinds: ["kiosk", "stage"], rule: 20 },
          { kinds: ["stage", "kiosk"], rule: 30 },
        ],
      }),
    ).toEqual(["stage+kiosk.kinds"]);
  });

  // Why this test matters: both look like sensible wishes, so the message has
  // to say where the wish belongs or that it does not work yet.
  it("points a pair of one kind to its own distance, and refuses inside", () => {
    const check = checkRules({
      kinds: [kiosk, stage],
      pairs: [
        { kinds: ["kiosk", "kiosk"], rule: 100 },
        { kinds: ["kiosk", "stage"], rule: "inside" as "apart" },
      ],
    });
    if (check.ok) throw new Error("accepted");
    expect(check.mistakes.map((m) => m.message)).toEqual([
      expect.stringContaining("distanceToSameM"),
      expect.stringContaining("not supported yet"),
    ]);
  });

  // Why this test matters: a promise outside of the three region sizes, or for
  // more places than a region has fields, could never be kept.
  it("refuses a promise no region can keep", () => {
    const promise = (more: Partial<KindRule>) =>
      mistakesOf({ kinds: [{ ...kiosk, ...more }] });
    expect(promise({ atLeastOnePerKm: 0.2 })).toEqual([
      "kiosk.atLeastOnePerKm",
    ]);
    expect(promise({ atLeastOnePerKm: 4.1 })).toEqual([
      "kiosk.atLeastOnePerKm",
    ]);
    expect(promise({ atLeast: 2 })).toEqual(["kiosk.atLeast"]);
    expect(promise({ atLeastOnePerKm: 0.3, atLeast: 8 })).toEqual([
      "kiosk.atLeast",
    ]);
    expect(promise({ atLeastOnePerKm: 0.3, atLeast: 7 })).toEqual([]);
  });

  // Why this test matters: a slope counts in whole percent, so a limit of 10.9
  // would refuse 10.6 and one of 0.5 would refuse 0.5. Whoever writes a fraction
  // has to be told that it does nothing.
  it("takes a steepest slope in whole percent only", () => {
    const limited = (maxSlopePercent: number) =>
      checkRules({ kinds: [{ ...kiosk, maxSlopePercent }] });
    for (const whole of [0, 1, 10, 100]) {
      expect(limited(whole).ok).toBe(true);
    }
    for (const wrong of [0.5, 10.5, 10.9, -1, Number.NaN, Infinity]) {
      const check = limited(wrong);
      if (check.ok) throw new Error(`accepted ${wrong}`);
      expect(check.mistakes).toEqual([
        {
          kinds: ["kiosk"],
          property: "maxSlopePercent",
          message: `is ${wrong}; write a whole number of percent from 0`,
        },
      ]);
    }
  });

  // Why this test matters: a misspelt property or rating would otherwise be
  // read as "not set" and the app would get places its author forbade.
  it("refuses a property or a rating that does not exist", () => {
    expect(mistakesOf({ kinds: [{ ...kiosk, maxSlope: 10 }] })).toEqual([
      "kiosk.maxSlope",
    ]);
    expect(mistakesOf({ kinds: [kiosk, stage] }, ["kiosk"])).toEqual([
      "stage.ratingColumn",
    ]);
  });

  // Why this test matters: "pair" for "pairs" looks right to whoever wrote it.
  // Passed over in silence, it takes away every distance between two kinds.
  it("refuses a list that does not exist", () => {
    const pair = [{ kinds: ["kiosk", "stage"], rule: 30 }];
    expect(mistakesOf({ kinds: [kiosk, stage], pair })).toEqual([".pair"]);
    expect(mistakesOf({ kinds: [kiosk, stage], pairs: pair })).toEqual([]);
  });

  // Why this test matters: a list with a gap comes from code that fills it by
  // number. `filter` and `forEach` pass over a gap and `map` keeps it, so it can
  // get through a check and fail afterwards. This check promises never to throw.
  it("names the gaps in a list", () => {
    const gappy = <T>(...rows: T[]) => {
      const list = new Array<T>(rows.length + 1);
      for (const [i, row] of rows.entries()) list[i + 1] = row;
      return list;
    };
    expect(mistakesOf({ kinds: gappy(kiosk, stage) })).toEqual([".kinds"]);
    expect(
      mistakesOf({
        kinds: [kiosk, stage],
        pairs: gappy({ kinds: ["kiosk", "stage"], rule: 30 }),
      }),
    ).toEqual([".pairs"]);
    expect(
      mistakesOf({
        kinds: [kiosk, stage],
        pairs: [{ kinds: gappy("kiosk"), rule: 30 }],
      }),
    ).toEqual([".kinds"]);
  });

  // Why this test matters: rules come from files and links, so a value that is
  // no rule at all has to end in the same list, not in a thrown TypeError.
  it.each([
    [undefined, [".kinds"]],
    [{}, [".kinds"]],
    ["kinds", [".kinds"]],
    [[kiosk], [".kinds"]],
    [{ kinds: [null], pairs: 3 }, [".kinds", ".pairs"]],
    [{ kinds: [{}] }, [".kind", ".priority", ".groundSizeM", ".oneFieldIn"]],
    [{ kinds: [kiosk], pairs: [{ rule: 3 }] }, [".kinds"]],
    [{ kinds: [{ ...kiosk, oneFieldIn: Number.NaN }] }, ["kiosk.oneFieldIn"]],
  ])("answers with mistakes for %j", (rules, expected) => {
    expect(mistakesOf(rules)).toEqual(expected);
  });
});

describe("checkRules, on how far a rule set reaches", () => {
  const kindsOf = (count: number, more: Partial<KindRule> = {}) =>
    Array.from({ length: count }, (_, i) => ({
      ...kiosk,
      kind: `kind ${i}`,
      priority: i + 1,
      ...more,
    }));
  const [far, near] = kindsOf(2);

  // Why this test matters: one field hangs on a chain of fields, a distance
  // farther per kind. A sheet with many long distances looks harmless and asks
  // a phone for half a town.
  it("refuses distances that reach too far together", () => {
    expect(
      mistakesOf({ kinds: kindsOf(2, { distanceToSameM: 1500 }) }),
    ).toEqual([]);
    expect(
      mistakesOf({ kinds: kindsOf(2, { distanceToSameM: 1501 }) }),
    ).toEqual([".distanceToSameM"]);
    // A long pair counts for both of its kinds.
    const pairOf = (rule: number) => ({
      kinds: [far, near],
      pairs: [{ kinds: ["kind 0", "kind 1"], rule }],
    });
    expect(mistakesOf(pairOf(1500))).toEqual([]);
    expect(mistakesOf(pairOf(1501))).toEqual([".distanceToSameM"]);
  });

  // Why this test matters: regions lie inside each other, so only the widest
  // one makes the reach longer.
  it("counts the widest promised region once", () => {
    const promised = { atLeastOnePerKm: 2.4, distanceToSameM: 200 };
    expect(mistakesOf({ kinds: kindsOf(3, promised) })).toEqual([]);
    expect(mistakesOf({ kinds: kindsOf(4, promised) })).toEqual([
      ".distanceToSameM",
    ]);
  });

  // Why this test matters: these are sheets people write. The limit is there
  // for the others.
  it("takes one very rare kind, and a sheet with two promises", () => {
    expect(
      mistakesOf({ kinds: kindsOf(1, { distanceToSameM: 3000 }) }),
    ).toEqual([]);
    const [a, b, c] = kindsOf(3, { distanceToSameM: 300 });
    expect(
      mistakesOf({
        kinds: [
          { ...a, atLeastOnePerKm: 0.9 },
          { ...b, atLeastOnePerKm: 0.35 },
          { ...c, distanceToSameM: 150 },
        ],
      }),
    ).toEqual([]);
  });

  it("refuses more than 32 kinds", () => {
    expect(mistakesOf({ kinds: kindsOf(32) })).toEqual([]);
    expect(mistakesOf({ kinds: kindsOf(33) })).toEqual([".kinds"]);
  });

  // Why this test matters: rules come from links too. If each kind is compared
  // with every other one, a list of 100,000 holds up the page to be refused.
  it("reads a list that is far too long only a few times", () => {
    let reads = 0;
    const kinds = kindsOf(2000).map((row) => ({
      ...row,
      get priority() {
        reads++;
        return row.priority;
      },
    }));
    expect(mistakesOf({ kinds })).toEqual([".kinds"]);
    expect(reads).toBeLessThan(kinds.length * 5);
  });
});

describe("checkRules, on values that break something later", () => {
  // Why this test matters: a larger ground would be found nowhere in a narrow
  // field, and the app would wait for places that never come.
  it("takes a ground that fits the narrowest field, and no larger one", () => {
    const sized = (groundSizeM: number) =>
      mistakesOf({ kinds: [{ ...kiosk, groundSizeM }] });
    expect(sized(79)).toEqual([]);
    expect(sized(79.1)).toEqual(["kiosk.groundSizeM"]);
  });

  // Why this test matters: the draws write the name into a text that half a
  // character breaks, and nobody sees the difference between two names that
  // only differ in a blank at the end.
  it.each(["kiosk\uD800", "kiosk ", " kiosk", " "])(
    "refuses the name %j",
    (kind) => {
      expect(mistakesOf({ kinds: [{ ...kiosk, kind }] })).toEqual([
        `${kind}.kind`,
      ]);
    },
  );

  it("takes a name with a character of two halves", () => {
    expect(mistakesOf({ kinds: [{ ...kiosk, kind: "\u{1F3EA} 1" }] })).toEqual(
      [],
    );
  });

  // Why this test matters: the check promises a list of mistakes for whatever
  // it is given. These two cannot be written as JSON.
  it("names a value that cannot be written down", () => {
    const circle: Record<string, unknown> = {};
    circle["self"] = circle;
    const bare: unknown = Object.create(null);
    expect(
      mistakesOf({
        kinds: [
          { ...kiosk, priority: 1n, groundSizeM: circle },
          { ...stage, kind: circle },
          { ...stage, kind: bare, priority: 5 },
          { ...stage, kind: bare, priority: 6 },
        ],
      }),
    ).toEqual([
      "kiosk.priority",
      "kiosk.groundSizeM",
      ".kind",
      ".kind",
      ".kind",
      "{}+{}.kind",
    ]);
  });
});

describe("regionSizeFor", () => {
  // Why this test matters: the sheet speaks kilometres, the map has three
  // sizes; the middle between two of them decides which promise is meant.
  it.each([
    [0.25, "small"],
    [0.62, "small"],
    [0.63, "medium"],
    [1.64, "medium"],
    [1.66, "large"],
    [4, "large"],
  ])("takes the nearest size for %d km", (km, size) => {
    expect(regionSizeFor(km)).toBe(size);
  });
});
