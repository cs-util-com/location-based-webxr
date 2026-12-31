import { describe, expect, it } from "vitest";

import { liveReducer, type LiveState } from "./live-slice.js";
import { earlierLine, wordsOf } from "./live-words.js";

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
    // Nor of one that could be sharper, only not here or not now.
    expect(line(false)).toBe("Save it to keep it.");
    expect(line(true)).toBe("Save it to keep it.");
    const result = { step: 16_000, heldOutDb: 22 };
    const ofTwo = (enough: boolean, offer: number | null) =>
      wordsOf({
        ...state({ phase: "ended", enough }),
        offer,
        kept: { step: 16_000, result },
        sharper: {
          ...{ from: 8000, shows: "sharper" },
          other: {
            kept: { step: 8000, result: { step: 8000, heldOutDb: 21 } },
            ...{ save: "idle", enough: false },
          },
        },
      } as LiveState).line;
    expect(ofTwo(false, null)).toMatch(/^This is as sharp as it gets\./);
    expect(ofTwo(true, null)).toMatch(/^Compare/);
    expect(ofTwo(true, 3)).toMatch(/^Compare/);
  });

  // Why this test matters: the reason tells whether another try is worth it,
  // and "can still be saved" must be true.
  it("say why it stopped early, and only offer what is there", () => {
    const failed = { phase: "failed", failure: "The card gave up." } as const;
    expect(wordsOf(state(failed)).line).toBe(
      "The card gave up. Reload the page to try again.",
    );
    expect(wordsOf(state({ ...failed, kept, stored: true })).line).toMatch(
      /^The card gave up\. .*save it/,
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
      expect(head("unproven")).toMatch(/file could not be written/);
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

describe("the words of a run that came back", () => {
  const back = { phase: "returned", kept } as const;
  // Why this test matters: whoever finds the page changed must learn that the
  // splat is there, and that going on is safe or has failed twice already.
  it("say that it is still there, and when it stopped twice", () => {
    const once = wordsOf(state({ ...back, stopped: 1 }));
    expect(once).toEqual({
      head: "Your splat is still here",
      line: "Go on where it stopped, or keep it like this. Another recording takes its place.",
    });
    expect(wordsOf(state({ ...back, stopped: 2 })).line).toMatch(/twice/);
    expect(wordsOf(state({ ...back, stopped: 4 })).line).toMatch(/4 times/);
    const gone = state({ ...back, stopped: 1, gpu: "no-adapter" });
    expect(wordsOf(gone).line).toMatch(/cannot go on/);
  });

  // Why this test matters: "ready" would sound as if it had just been made.
  it("say of an ended one that it was never saved", () => {
    const over = state({ phase: "ended", back: "over", kept });
    expect(wordsOf(over)).toEqual({
      head: "Your splat is still here",
      line: "It was never saved. Save it to keep it. Another recording takes its place.",
    });
  });

  // Why this test matters: a person who knows that no copy is kept may charge
  // the phone or close other apps first; a card on it all the time would hide
  // the picture.
  it("say while it trains that a crash would lose the splat, only where it would", () => {
    const line = (unkept: boolean) =>
      wordsOf(state({ phase: "training", unkept })).line;
    expect(line(true)).toMatch(/crash would lose/);
    expect(line(false)).not.toMatch(/crash/);
  });

  // Why this test matters: a save ends the way back into the training, so
  // whoever could still go on must hear of it before.
  it("say after a failure that it can go on, only where it is stored", () => {
    const line = (stored: boolean, unkept: boolean) =>
      wordsOf(
        state({ phase: "failed", failure: "Gone.", kept, stored, unkept }),
      ).line;
    expect(line(true, false)).toMatch(/reload the page to go on/);
    expect(line(true, true)).not.toMatch(/reload/);
    // The first write may still be on its way, or never have been asked for.
    expect(line(false, false)).not.toMatch(/reload/);
    expect(line(false, false)).toMatch(/can still be saved/);
  });

  // Why this test matters: "none" and "could not be read" are not the same to
  // somebody who left a splat here.
  it("say on the start page what became of an earlier splat", () => {
    const line = (earlier: LiveState["earlier"]) =>
      earlierLine(state({ earlier }));
    expect(line("none")).toBe("");
    expect(line("opening")).toMatch(/earlier visit/);
    expect(line("unreadable")).toMatch(/could not be read.*Reload/);
    expect(line("newer")).toMatch(/newer version.*Reload/);
    expect(line("not-shown")).toMatch(/could not be shown.*Reload.*place/);
    expect(line("left")).toMatch(/still here.*Reload.*place/);
    expect(line("damaged")).toMatch(/damaged/);
  });
});
