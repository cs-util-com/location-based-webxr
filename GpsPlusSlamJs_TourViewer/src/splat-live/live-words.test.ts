import { describe, expect, it } from "vitest";

import { liveReducer, type LiveState } from "./live-slice.js";
import { wordsOf } from "./live-words.js";

const base = liveReducer(undefined, { type: "none" });
const state = (
  over: Partial<Omit<LiveState, "ar">>,
  ar: Partial<LiveState["ar"]> = {},
): LiveState => ({ ...base, ...over, ar: { ...base.ar, ...ar } });
const kept = { step: 500, result: null };

describe("the words of the run", () => {
  // Why this test matters: a page in the background stops working. This is the
  // one thing the person has to know, in both long waits.
  it("say that the page must stay open while it works by itself", () => {
    for (const phase of ["preparing", "training", "finishing"] as const)
      expect(wordsOf(state({ phase })).line).toMatch(/Keep this page open/);
  });

  // Why this test matters: training stands still under a finger; without a
  // word that looks like a fault. Paused, the finger changes nothing.
  it("say why it rests", () => {
    const turning = true;
    expect(wordsOf(state({ phase: "training", turning })).head).toMatch(/Rest/);
    expect(wordsOf(state({ phase: "paused", turning })).head).toBe("Paused");
  });

  // Why this test matters: "as sharp as it gets" is untrue for a run the
  // person ended early.
  it("tell an end by itself from one by hand", () => {
    const line = (enough: boolean) =>
      wordsOf(state({ phase: "ended", kept, enough })).line;
    expect(line(false)).toMatch(/as sharp as it gets/);
    expect(line(true)).toBe("Save it to keep it.");
  });

  // Why this test matters: the reason tells whether another try is worth it,
  // and "can still be saved" must be true.
  it("say why it stopped early, and only offer what is there", () => {
    const failed = { phase: "failed", failure: "The card gave up." } as const;
    expect(wordsOf(state(failed)).line).toBe(
      "The card gave up. Reload the page to try again.",
    );
    expect(wordsOf(state({ ...failed, kept })).line).toMatch(
      /^The card gave up\. .*still be saved/,
    );
  });

  // Why this test matters: a failed save without a word is a lost splat.
  it("never hide what became of a save", () => {
    for (const phase of ["ended", "failed"] as const) {
      const head = (save: LiveState["save"]) =>
        wordsOf(state({ phase, kept, save }, { status: "done" })).head;
      expect(head("failed")).toMatch(/did not work/);
      expect(head("saving")).toBe("Saving");
      expect(head("saved")).toBe("Saved");
    }
  });

  // Why this test matters: of a long walk only the first part is there, which
  // looks like a loss when nobody said so: before the minutes of work, and
  // again where the file is taken for the whole walk.
  it.each([
    ["while it prepares", { phase: "preparing" }],
    ["as it starts to train", { phase: "training" }],
    ["at the end", { phase: "ended", kept }],
    ["at an early end by hand", { phase: "ended", kept, enough: true }],
    ["after a stop", { phase: "failed", failure: "It stopped.", kept }],
    ["once it is saved", { phase: "ended", kept, save: "saved" }],
    [
      "once it is exported",
      { phase: "ended", kept, export: { status: "done" } },
    ],
  ] as const)(
    "say that only the first part of a long walk is trained, %s",
    (_when, over) => {
      const line = (pieces: number) => wordsOf(state({ ...over, pieces })).line;
      expect(line(3)).toMatch(/first part/);
      expect(line(3)).not.toMatch(/whole walk/);
      expect(line(1)).not.toMatch(/first part/);
    },
  );
});

describe("the words of the AR measurement", () => {
  const training = { phase: "training" } as const;
  // Why this test matters: the start takes seconds behind a permission prompt,
  // and training rests meanwhile.
  it("say that AR starts, or why it could not", () => {
    expect(wordsOf(state(training, { status: "starting" })).head).toBe(
      "Starting AR",
    );
    expect(wordsOf(state(training, { status: "error" })).head).toMatch(
      /could not start/,
    );
  });

  // Why this test matters: the trainer can stop behind the permission prompt.
  // "Starting AR" would then stand there with no reason and no end.
  it("give way to why training stopped", () => {
    const failed = { phase: "failed", failure: "The card gave up." } as const;
    for (const status of ["starting", "running", "error", "done"] as const)
      expect(wordsOf(state(failed, { status })).line).toMatch(/card gave up/);
  });

  // Why this test matters: the results are read only after AR has closed, so
  // the page must say whether they are whole.
  it("say how the measurement ended", () => {
    const done = { status: "done" } as const;
    expect(wordsOf(state(training, done)).head).toBe("AR test complete");
    expect(wordsOf(state(training, { ...done, early: true })).head).toMatch(
      /early/,
    );
  });
});
