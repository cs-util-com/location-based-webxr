import { describe, expect, it } from "vitest";

import { liveReducer, type LiveState } from "./live-slice.js";
import { mainLine, sideLine } from "./live-words.js";

const base = liveReducer(undefined, { type: "none" });
const state = (
  over: Partial<Omit<LiveState, "ar">>,
  ar: Partial<LiveState["ar"]> = {},
): LiveState => ({ ...base, ...over, ar: { ...base.ar, ...ar } });

describe("the words of the AR measurement", () => {
  // Why this test matters: the start takes seconds behind a permission prompt,
  // and training rests meanwhile.
  it("says that AR starts", () => {
    const s = state({ phase: "training" }, { status: "starting" });
    expect(mainLine(s)).toBe("Starting AR");
  });

  // Why this test matters: a failed save without a word is a lost splat.
  it("never hides what became of a save", () => {
    for (const status of ["done", "error"] as const) {
      const of = (save: LiveState["save"]): string =>
        sideLine(state({ phase: "rest", save }, { status }));
      expect(of("failed")).toMatch(/did not work/);
      expect(of("saved")).toMatch(/is saved/);
    }
  });

  it("says how the measurement ended", () => {
    const done = { status: "done" } as const;
    expect(mainLine(state({}, done))).toBe("AR test complete");
    expect(mainLine(state({}, { ...done, early: true }))).toMatch(/early/);
    expect(
      mainLine(state({ phase: "failed", failure: "The card gave up." }, done)),
    ).toBe("The card gave up.");
    expect(sideLine(state({ phase: "rest" }, { status: "error" }))).toMatch(
      /could not start/,
    );
  });
});
