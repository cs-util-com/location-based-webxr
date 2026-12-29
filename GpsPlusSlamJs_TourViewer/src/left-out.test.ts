import { describe, expect, it } from "vitest";

import {
  LEFT_OUT_KINDS,
  leftOutCounts,
  leftOutLine,
  NOTHING_LEFT_OUT,
  withoutLeftOut,
} from "./left-out.js";

describe("what a page says about changes it keeps without an offer", () => {
  // Why: a creator who reads "replaced" or "could not be read" takes the work
  // for lost. Each line says why it does not show and when it comes back.
  it.each(LEFT_OUT_KINDS)(
    "%s: says that it comes back, for one and more",
    (kind) => {
      expect(leftOutLine(kind, 1)).toMatch(
        /^1 (item|station) .* comes back with the file/,
      );
      expect(leftOutLine(kind, 3)).toMatch(
        /^3 (item|station)s .* come back with the file/,
      );
    },
  );
});

describe("the kept changes a page tells of", () => {
  const some = {
    ...NOTHING_LEFT_OUT,
    gone: ["a", "b"],
    fileless: ["c"],
    stations: ["a"],
  };

  // Why: a kind without any would be a line about nothing, with a button.
  it("counts only the kinds that have some, in one order", () => {
    expect(leftOutCounts(some)).toEqual([
      { kind: "gone", count: 2 },
      { kind: "fileless", count: 1 },
      { kind: "stations", count: 1 },
    ]);
    expect(leftOutCounts(NOTHING_LEFT_OUT)).toEqual([]);
  });

  // Why: an item changed here since is new work, which the line's button would
  // delete. A station of the same id is another thing.
  it("takes out an item changed here, and no station", () => {
    expect(withoutLeftOut(some, "a")).toEqual({ ...some, gone: ["b"] });
    expect(withoutLeftOut(some, "z")).toEqual(some);
  });
});
