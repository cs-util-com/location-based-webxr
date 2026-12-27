/**
 * Why these tests matter: the first version is what the visitor already has,
 * minutes of a phone's work. A sharper one is an offer on top of it, so
 * whatever becomes of it - done, stopped, failed, out of time, out of memory,
 * refused - the first one's numbers, its place in the file and its verdict
 * stay as they were until the visitor chooses otherwise.
 */
import { describe, expect, it } from "vitest";

import {
  finishCurrent,
  finishSharper,
  judged,
  sharperStoreAt,
  storeAt,
} from "../test-support/splat-trainer-fixtures.js";
import { MEMORY_RAN_OUT } from "./trainer-adapter.js";
import {
  canTrainAgain,
  secondsLeftInSharpening,
  sharpenable,
  trainerPageActions as A,
  type TrainerPageState,
  undecidedVersions,
  windowsInFile,
} from "./trainer-page-slice.js";
import {
  canSharpen,
  keptResult,
  keptVersion,
  sharperSeconds,
} from "./sharper-version.js";

/** Everything of a state but the sharper versions and their queue. */
function firstOnly(s: TrainerPageState) {
  return {
    ...s,
    sharpen: null,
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
    store.dispatch(A.sharperAsked({ ids: ["w0", "w1"] }));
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
    store.dispatch(A.sharperAsked({ ids: ["w0", "w1"] }));
    store.dispatch(A.sharperStopped());
    const s = store.getState();
    expect(firstOnly(s)).toEqual(firstOnly(before));
    expect(s.windows.map((w) => w.sharper)).toEqual([null, null]);
    expect(s.sharpen).toMatchObject({
      current: null,
      queue: [],
      stopped: true,
    });
    expect(sharpenable(s).map((w) => w.id)).toEqual(["w0", "w1"]);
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
      store.dispatch(A.sharperAsked({ ids: ["w0"] }));
      finishSharper(store, { outcome, judgement });
      const s = store.getState();
      expect(firstOnly(s)).toEqual(firstOnly(before));
      expect(first(s).sharper?.status).toBe("failed");
      expect(first(s).sharper?.why).toContain(why);
      store.dispatch(A.versionChosen({ id: "w0", version: "sharper" }));
      expect(keptVersion(first(store.getState()))).toBe("first");
      expect(undecidedVersions(s)).toEqual([]);
      expect(canSharpen(first(s))).toBe(again);
      store.dispatch(A.sharperAsked({ ids: ["w0"] }));
      expect(store.getState().sharpen.current).toBe(again ? "w0" : null);
    },
  );

  it("in the file while nobody chose, and after the first one was chosen", () => {
    const store = sharperStoreAt(1);
    store.dispatch(A.saveStarted());
    store.dispatch(A.saveSucceeded({ count: 1 }));
    const before = store.getState();
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    finishSharper(store);
    expect(undecidedVersions(store.getState()).map((w) => w.id)).toEqual([
      "w0",
    ]);
    expect(keptVersion(first(store.getState()))).toBe("first");
    expect(windowsInFile(store.getState())).toHaveLength(1);
    store.dispatch(A.versionChosen({ id: "w0", version: "first" }));
    expect(undecidedVersions(store.getState())).toEqual([]);
    // The saved file still holds what it would hold now.
    expect(firstOnly(store.getState())).toEqual(firstOnly(before));
  });

  // Why: the visitor may change their mind for as long as the page is open.
  it("after the sharper one was chosen, to go back to", () => {
    const store = sharperStoreAt(1);
    store.dispatch(A.saveStarted());
    store.dispatch(A.saveSucceeded({ count: 1 }));
    const before = first(store.getState());
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    finishSharper(store, {
      metrics: { atCameraDb: 30, heldOutDb: 25, photosUsed: 5 },
    });
    store.dispatch(A.versionChosen({ id: "w0", version: "sharper" }));
    expect(keptResult(first(store.getState())).metrics?.heldOutDb).toBe(25);
    // The saved file holds the other version.
    expect(store.getState().save.status).toBe("idle");
    store.dispatch(A.versionChosen({ id: "w0", version: "first" }));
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
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    const stale = store.getState().sharpen.run;
    store.dispatch(A.sharperStopped());
    finishSharper(store, { run: stale });
    expect(first(store.getState()).sharper).toBeNull();
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    finishSharper(store, { run: stale });
    expect(first(store.getState()).sharper?.status).toBe("training");
  });
});

describe("what is offered", () => {
  // Why: one way per case. A poor stretch is trained again, any other gets a
  // sharper version, and nobody has to choose between the two.
  it("is a sharper version for a good or weak stretch, another try for a poor one", () => {
    const store = storeAt(3);
    store.dispatch(A.trainingStarted());
    for (const v of ["good", "weak", "poor"] as const) finishCurrent(store, v);
    const { windows } = store.getState();
    expect(windows.map((w) => canSharpen(w))).toEqual([true, true, false]);
    expect(windows.map((w) => canTrainAgain(w))).toEqual([false, false, true]);
    store.dispatch(A.sharperAsked({ ids: ["w2"] }));
    expect(store.getState().sharpen.current).toBeNull();
  });

  it("is nothing before the run is done", () => {
    const store = storeAt(2);
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    expect(sharpenable(store.getState())).toEqual([]);
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    expect(first(store.getState()).sharper).toBeNull();
  });

  // Why: an address may set as many steps as the sharper version has.
  it("is nothing when more steps are not to be had", () => {
    const store = sharperStoreAt(1, 1);
    expect(sharpenable(store.getState())).toEqual([]);
  });

  // Why: two trainings at once do not fit a phone's memory.
  it("is no second training beside the first", () => {
    const store = storeAt(2);
    store.dispatch(A.trainingStarted());
    finishCurrent(store, "good");
    finishCurrent(store, "poor");
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    store.dispatch(A.trainAgainAsked({ id: "w1" }));
    expect(store.getState()).toMatchObject({ current: null, phase: "done" });
    finishSharper(store);
    store.dispatch(A.trainAgainAsked({ id: "w1" }));
    expect(store.getState().current).toBe("w1");
  });

  it("goes through the ticked stretches in the walk's order, past one that fails", () => {
    const store = sharperStoreAt(3);
    store.dispatch(A.sharperAsked({ ids: ["w2", "w0"] }));
    expect(store.getState().sharpen).toMatchObject({
      current: "w0",
      queue: ["w2"],
    });
    finishSharper(store, { outcome: "failed", judgement: judged("poor") });
    expect(store.getState().sharpen.current).toBe("w2");
    finishSharper(store);
    expect(store.getState().sharpen).toMatchObject({
      current: null,
      queue: [],
    });
    // The one that failed for a cause that can pass is offered again.
    expect(sharpenable(store.getState()).map((w) => w.id)).toEqual([
      "w0",
      "w1",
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
    store.dispatch(A.sharperAsked({ ids: ["w0", "w1"] }));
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
});
