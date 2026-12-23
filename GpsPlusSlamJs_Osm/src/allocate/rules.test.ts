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

  // Why this test matters: rules come from files and links, so a value that is
  // no rule at all has to end in the same list, not in a thrown TypeError.
  it.each([
    [undefined, [".kinds"]],
    [{}, [".kinds"]],
    [{ kinds: [null], pairs: 3 }, [".kinds", ".pairs"]],
    [{ kinds: [{}] }, [".kind", ".priority", ".groundSizeM", ".oneFieldIn"]],
    [{ kinds: [kiosk], pairs: [{ rule: 3 }] }, [".kinds"]],
    [{ kinds: [{ ...kiosk, oneFieldIn: Number.NaN }] }, ["kiosk.oneFieldIn"]],
  ])("answers with mistakes for %j", (rules, expected) => {
    expect(mistakesOf(rules)).toEqual(expected);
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
