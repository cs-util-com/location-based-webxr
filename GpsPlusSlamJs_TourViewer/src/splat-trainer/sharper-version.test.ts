/**
 * Why these tests matter: the first version is what the visitor already has,
 * minutes of a phone's work. A sharper one is an offer on top of it, so
 * whatever becomes of it - done, stopped, failed, out of time, out of memory,
 * refused - the first one's numbers, its place in the file and its verdict
 * stay as they were until the visitor chooses otherwise.
 */
import { describe, expect, it } from "vitest";

import {
  failCurrent,
  finishCurrent,
  finishSharper,
  judged,
  sharperStoreAt,
  storeAt,
} from "../test-support/splat-trainer-fixtures.js";
import { MEMORY_RAN_OUT, type TrainStage } from "./trainer-adapter.js";
import { barTexts } from "./walk-texts.js";
import {
  secondsLeftInSharpening,
  mustChoose,
  runFraction,
  sharperOffered,
  sharperTakes,
  trainerPageActions as A,
  type TrainerPageState,
  windowsInFile,
} from "./trainer-page-slice.js";
import { keptResult, keptVersion, sharperSeconds } from "./sharper-version.js";

/** Everything of a state but the sharper versions and their queue. */
function firstOnly(s: TrainerPageState) {
  return {
    ...s,
    sharpen: null,
    looked: null,
    windows: s.windows.map((w) => ({ ...w, sharper: null })),
  };
}

const first = (s: TrainerPageState) => {
  const w = s.windows[0];
  if (w === undefined) throw new Error("no stretch");
  return w;
};

describe("the first version stays as it was", () => {
  it("while a sharper one waits and trains", () => {
    const store = sharperStoreAt(2);
    const before = firstOnly(store.getState());
    store.dispatch(A.sharperAsked());
    expect(store.getState().sharpen.current).toBe("w0");
    expect(first(store.getState()).sharper?.status).toBe("training");
    const { run } = store.getState().sharpen;
    store.dispatch(
      A.sharperProgressed({
        id: "w0",
        run,
        fraction: 0.4,
        secondsLeft: 60,
        stage: "training",
      }),
    );
    expect(firstOnly(store.getState())).toEqual(before);
    expect(first(store.getState()).sharper?.progress).toBe(0.4);
  });

  it("when the sharper one is stopped, and it can be asked for again", () => {
    const store = sharperStoreAt(2);
    const before = store.getState();
    store.dispatch(A.sharperAsked());
    store.dispatch(A.sharperStopped());
    const s = store.getState();
    expect(firstOnly(s)).toEqual(firstOnly(before));
    expect(s.windows.map((w) => w.sharper)).toEqual([null, null]);
    expect(s.sharpen).toMatchObject({
      current: null,
      queue: [],
      stopped: true,
    });
    expect(sharperOffered(s)).toBe(true);
  });

  const noRetry = { ...judged("poor"), retryHelps: false as const };
  // The last column: only a cause that can pass is worth the same minutes
  // again; a second run ends the same way for the others.
  it.each([
    ["the card is lost", "gpu-lost", judged("poor"), "A sentence.", true],
    ["it fails", "failed", judged("poor"), "A sentence.", true],
    ["memory runs out", "failed", MEMORY_RAN_OUT, "ran out of memory", true],
    ["it can never run", "failed", noRetry, "A sentence.", false],
    ["time runs out", "deadline", judged("weak"), "ran out of time", false],
    ["it comes out poor", "finished", judged("poor"), "A sentence.", false],
  ] as const)(
    "when %s, saying why and never offering a choice",
    (_name, outcome, judgement, why, again) => {
      const store = sharperStoreAt(1);
      const before = store.getState();
      store.dispatch(A.sharperAsked());
      finishSharper(store, { outcome, judgement });
      // The second try, where there is one, ends the same way.
      if (store.getState().sharpen.current !== null)
        finishSharper(store, { outcome, judgement });
      const s = store.getState();
      expect(firstOnly(s)).toEqual(firstOnly(before));
      expect(first(s).sharper?.status).toBe("failed");
      expect(first(s).sharper?.why).toContain(why);
      store.dispatch(A.versionChosen({ version: "sharper" }));
      expect(keptVersion(first(store.getState()))).toBe("first");
      expect(mustChoose(s)).toBe(false);
      expect(sharperOffered(s)).toBe(again);
      store.dispatch(A.sharperAsked());
      expect(store.getState().sharpen.current).toBe(again ? "w0" : null);
    },
  );

  it("in the file while nobody chose, and after the first one was chosen", () => {
    const store = sharperStoreAt(1);
    store.dispatch(A.saveStarted());
    store.dispatch(A.saveSucceeded({}));
    const before = store.getState();
    store.dispatch(A.sharperAsked());
    finishSharper(store);
    expect(mustChoose(store.getState())).toBe(true);
    expect(keptVersion(first(store.getState()))).toBe("first");
    expect(windowsInFile(store.getState())).toHaveLength(1);
    store.dispatch(A.versionChosen({ version: "first" }));
    expect(mustChoose(store.getState())).toBe(false);
    // The saved file still holds what it would hold now.
    expect(firstOnly(store.getState())).toEqual(firstOnly(before));
  });

  // Why: the visitor may change their mind for as long as the page is open.
  it("after the sharper one was chosen, to go back to", () => {
    const store = sharperStoreAt(1);
    store.dispatch(A.saveStarted());
    store.dispatch(A.saveSucceeded({}));
    const before = first(store.getState());
    store.dispatch(A.sharperAsked());
    finishSharper(store, {
      metrics: { atCameraDb: 30, heldOutDb: 25, photosUsed: 5 },
    });
    store.dispatch(A.versionChosen({ version: "sharper" }));
    expect(keptResult(first(store.getState())).metrics?.heldOutDb).toBe(25);
    // The saved file holds the other version.
    expect(store.getState().save.status).toBe("idle");
    store.dispatch(A.versionChosen({ version: "first" }));
    expect(keptResult(first(store.getState()))).toEqual({
      metrics: before.metrics,
      judgement: before.judgement,
      trainingS: before.trainingS,
    });
  });

  // Why: a trainer that was stopped may still answer; its answer must not
  // land on the run that was started after it.
  it("when an answer of a stopped run comes late", () => {
    const store = sharperStoreAt(1);
    store.dispatch(A.sharperAsked());
    const stale = store.getState().sharpen.run;
    store.dispatch(A.sharperStopped());
    finishSharper(store, { run: stale });
    expect(first(store.getState()).sharper).toBeNull();
    store.dispatch(A.sharperAsked());
    finishSharper(store, { run: stale });
    expect(first(store.getState()).sharper?.status).toBe("training");
  });
});

describe("what is offered", () => {
  // Why: one way per case. A walk that is not good enough is trained again,
  // any other gets a sharper version, poor pieces in it included.
  it("is a sharper version of the whole walk, unless that is not good enough", () => {
    const store = storeAt(3);
    store.dispatch(A.trainingStarted());
    for (const v of ["good", "good", "poor"] as const) finishCurrent(store, v);
    expect(sharperOffered(store.getState())).toBe(true);
    store.dispatch(A.sharperAsked());
    expect(store.getState().sharpen).toMatchObject({
      current: "w0",
      queue: ["w1", "w2"],
    });
    const poor = storeAt(1);
    poor.dispatch(A.trainingStarted());
    finishCurrent(poor, "poor");
    expect(sharperOffered(poor.getState())).toBe(false);
    poor.dispatch(A.sharperAsked());
    expect(poor.getState().sharpen.current).toBeNull();
  });

  it("is nothing before the run is done", () => {
    const store = storeAt(2);
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    expect(sharperOffered(store.getState())).toBe(false);
    store.dispatch(A.sharperAsked());
    expect(first(store.getState()).sharper).toBeNull();
  });

  // Why: an address may set as many steps as the sharper version has.
  it("is nothing when more steps are not to be had", () => {
    expect(sharperOffered(sharperStoreAt(1, 1).getState())).toBe(false);
  });

  // Why: two trainings at once do not fit a phone's memory.
  it("is no second training beside the first", () => {
    const store = storeAt(2);
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    failCurrent(store);
    failCurrent(store);
    store.dispatch(A.sharperAsked());
    store.dispatch(A.missingAsked());
    expect(store.getState()).toMatchObject({ current: null, phase: "done" });
    finishSharper(store);
    store.dispatch(A.missingAsked());
    expect(store.getState().current).toBe("w1");
  });
});

describe("a piece of the sharper version that fails", () => {
  const failed = { outcome: "failed", judgement: MEMORY_RAN_OUT } as const;

  // Why: all the memory again is more than what just failed, and a tab that
  // dies takes the finished first version with it.
  it("starts with less memory where the first version needed that, and once only", () => {
    const store = storeAt(1);
    store.dispatch(A.trainingStarted());
    failCurrent(store);
    finishCurrent(store);
    store.dispatch(A.sharperAsked());
    expect(store.getState().windows[0]?.sharper?.lessMemory).toBe(true);
    finishSharper(store, failed);
    expect(store.getState().sharpen.current).toBeNull();
  });

  it("is tried once more with less memory, then its first version stands in", () => {
    const store = sharperStoreAt(3);
    store.dispatch(A.sharperAsked());
    finishSharper(store);
    finishSharper(store, failed);
    expect(store.getState().sharpen.current).toBe("w1");
    expect(store.getState().windows[1]?.sharper).toMatchObject({
      status: "training",
      lessMemory: true,
      progress: 0,
    });
    finishSharper(store, failed);
    expect(store.getState().sharpen.current).toBe("w2");
    finishSharper(store);
    const s = store.getState();
    expect(mustChoose(s)).toBe(true);
    // One choice at a time: nothing else is offered beside it.
    expect(sharperOffered(s)).toBe(false);
    store.dispatch(A.versionChosen({ version: "sharper" }));
    expect(store.getState().windows.map(keptVersion)).toEqual([
      "sharper",
      "first",
      "sharper",
    ]);
    expect(windowsInFile(store.getState())).toHaveLength(3);
  });

  it("can work the second time", () => {
    const store = sharperStoreAt(1);
    store.dispatch(A.sharperAsked());
    const { run } = store.getState().sharpen;
    finishSharper(store, failed);
    // The late word of the first try is not the second one's.
    finishSharper(store, { run });
    expect(first(store.getState()).sharper?.status).toBe("training");
    finishSharper(store);
    expect(mustChoose(store.getState())).toBe(true);
  });
});

describe("a stopped sharper run", () => {
  // Why: minutes of a phone's work; "Make it sharper" goes on where it was.
  it("keeps the pieces it finished and goes on with the rest", () => {
    const store = sharperStoreAt(3);
    store.dispatch(A.sharperAsked());
    finishSharper(store);
    store.dispatch(A.sharperStopped());
    let s = store.getState();
    expect(mustChoose(s)).toBe(false);
    expect(sharperOffered(s)).toBe(true);
    expect(sharperTakes(s)).toBe(300);
    expect(s.windows.map(keptVersion)).toEqual(["first", "first", "first"]);
    store.dispatch(A.sharperAsked());
    s = store.getState();
    expect(s.sharpen).toMatchObject({ current: "w1", queue: ["w2"] });
    expect(runFraction(s)).toBe(0);
    finishSharper(store);
    expect(runFraction(store.getState())).toBe(0.5);
    finishSharper(store);
    expect(mustChoose(store.getState())).toBe(true);
    store.dispatch(A.versionChosen({ version: "sharper" }));
    expect(store.getState().windows.map(keptVersion)).toEqual([
      "sharper",
      "sharper",
      "sharper",
    ]);
  });
});

describe("the minutes", () => {
  // Why: they come from this device, or a slow phone is told a fast one's.
  it("are the first version's steps scaled, and its loading once", () => {
    const w = first(sharperStoreAt(1, 2.5).getState());
    expect(sharperSeconds({ ...w, timing: { stepsS: 100, otherS: 30 } })).toBe(
      280,
    );
    expect(sharperSeconds({ ...w, timing: null })).toBeNull();
  });

  it("left are the trainer's own once it measured, and the estimate before", () => {
    const store = sharperStoreAt(2, 2);
    expect(secondsLeftInSharpening(store.getState())).toBeNull();
    store.dispatch(A.sharperAsked());
    // The fixture's first version takes 60 s: 120 s for each sharper one.
    expect(secondsLeftInSharpening(store.getState())).toBe(240);
    store.dispatch(
      A.sharperProgressed({
        id: "w0",
        run: store.getState().sharpen.run,
        fraction: 0.5,
        secondsLeft: 40,
        stage: "training",
      }),
    );
    expect(secondsLeftInSharpening(store.getState())).toBe(160);
  });

  // Why: nobody has measured how long lining up the photos takes here. A
  // number without it would be short by minutes, for every piece that waits.
  it("are not told where a stage nobody measured is still to come", () => {
    const store = sharperStoreAt(2, 2, true);
    expect(sharperTakes(store.getState())).toBeNull();
    store.dispatch(A.sharperAsked());
    expect(secondsLeftInSharpening(store.getState())).toBeNull();
    const progressed = (secondsLeft: number | null, stage: TrainStage) => {
      const { current, run } = store.getState().sharpen;
      store.dispatch(
        A.sharperProgressed({
          id: current ?? "",
          run,
          fraction: 0.3,
          secondsLeft,
          stage,
        }),
      );
    };
    progressed(null, "lining-up");
    expect(secondsLeftInSharpening(store.getState())).toBeNull();
    expect(barTexts(store.getState(), 0)?.[1]).toBe("Lining up the photos...");
    // The next piece has its own to line up.
    progressed(40, "training");
    expect(secondsLeftInSharpening(store.getState())).toBeNull();
    expect(barTexts(store.getState(), 0)?.[1]).toBe("Training...");
    finishSharper(store);
    // The last one trains: the trainer's own estimate is the whole of it.
    progressed(40, "training");
    expect(secondsLeftInSharpening(store.getState())).toBe(40);
  });
});
