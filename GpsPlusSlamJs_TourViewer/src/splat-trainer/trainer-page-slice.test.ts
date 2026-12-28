/**
 * Why these tests matter: the slice IS the run's rule book. A stop that
 * throws away a finished stretch, a "train again" that re-runs the wrong
 * one, or a late event from a stopped run that overwrites the next
 * stretch's progress would each lose an hour of graphics-card time
 * without any error on screen.
 */
import { configureStore } from "@reduxjs/toolkit";
import { describe, expect, it } from "vitest";

import {
  CENSUS,
  failCurrent,
  finishCurrent,
  judged,
  plan,
  storeAt,
} from "../test-support/splat-trainer-fixtures.js";
import type { WindowJudgement } from "./trainer-adapter.js";
import {
  canTrainAgain,
  isMissing,
  needsDecision,
  runFraction,
  secondsLeftInRun,
  trainerPageActions as A,
  trainerPageReducer,
  type TrainerPageState,
  windowsInFile,
} from "./trainer-page-slice.js";

const statuses = (s: TrainerPageState) => s.windows.map((w) => w.status);

describe("reading a recording", () => {
  it("ignores the answer of a read that is no longer the current one", () => {
    const store = configureStore({ reducer: trainerPageReducer });
    store.dispatch(A.readingStarted({ id: "r2", name: "b.zip" }));
    store.dispatch(
      A.readFinished({ id: "r1", census: CENSUS, line: [], windows: plan(3) }),
    );
    expect(store.getState().phase).toBe("reading");
    store.dispatch(A.readRefused({ id: "r1", reason: "old" }));
    expect(store.getState().phase).toBe("reading");
  });

  it("refuses a recording whose plan has no stretch", () => {
    const store = configureStore({ reducer: trainerPageReducer });
    store.dispatch(A.readingStarted({ id: "r1", name: "a.zip" }));
    store.dispatch(
      A.readFinished({ id: "r1", census: CENSUS, line: [], windows: [] }),
    );
    expect(store.getState().refusal?.kind).toBe("recording");
  });

  it("goes back to the drop area, keeping what the probe found", () => {
    const store = storeAt(3);
    store.dispatch(A.anotherRecordingChosen());
    const s = store.getState();
    expect(s.phase).toBe("start");
    expect(s.windows).toEqual([]);
    expect(s.gpu.status).toBe("ready");
  });
});

describe("starting", () => {
  // Why: the GPU trainer starts exactly as the practice one does.
  it("starts with the GPU trainer", () => {
    const store = storeAt(3, "gpu");
    store.dispatch(A.trainingStarted());
    expect(store.getState().phase).toBe("training");
  });

  it("waits for a yes before training on built-in graphics", () => {
    const store = storeAt(3);
    store.dispatch(A.probeFinished("integrated"));
    store.dispatch(A.trainingStarted());
    expect(store.getState().phase).toBe("census");
    store.dispatch(A.integratedAccepted());
    store.dispatch(A.trainingStarted());
    expect(store.getState().phase).toBe("training");
  });

  it("checks the graphics again without hiding the warning, and says when nothing changed", () => {
    // Why: "Check again" took the warning card away while the probe ran
    // (the status went back to probing), and a probe that found the same
    // built-in graphics gave no sign that it had looked at all.
    const store = storeAt(3);
    store.dispatch(A.probeFinished("integrated"));
    store.dispatch(A.recheckRequested());
    expect(store.getState().gpu).toMatchObject({
      status: "integrated",
      recheck: "checking",
    });
    store.dispatch(A.probeFinished("integrated"));
    expect(store.getState().gpu.recheck).toBe("unchanged");
    store.dispatch(A.recheckRequested());
    store.dispatch(A.probeFinished("ready"));
    expect(store.getState().gpu).toMatchObject({
      status: "ready",
      recheck: "idle",
    });
  });

  it("carries a refusal code from the reader into the state", () => {
    // Why: the page words a "no depth" refusal by this code, never by
    // matching the sentence.
    const store = configureStore({ reducer: trainerPageReducer });
    store.dispatch(A.readingStarted({ id: "r1", name: "a.zip" }));
    store.dispatch(
      A.readRefused({ id: "r1", reason: "No depth.", code: "no-depth" }),
    );
    expect(store.getState().refusal).toEqual({
      kind: "recording",
      reason: "No depth.",
      code: "no-depth",
    });
  });

  it("refuses the page when the probe finds no WebGPU", () => {
    const store = storeAt(3);
    store.dispatch(A.probeFinished("no-webgpu"));
    expect(store.getState().refusal?.kind).toBe("no-webgpu");
  });

  // Why: the page says why it cannot run, so the probe's reason must get
  // that far.
  it("refuses the page with the probe's reason when there is no adapter", () => {
    const store = storeAt(3);
    store.dispatch(A.probeFinished("no-adapter", "The browser offers none."));
    expect(store.getState()).toMatchObject({
      phase: "refused",
      refusal: { kind: "no-adapter", reason: "The browser offers none." },
    });
  });

  it("trains the stretches in order and ends done", () => {
    const store = storeAt(3);
    store.dispatch(A.trainingStarted());
    expect(statuses(store.getState())).toEqual([
      "training",
      "waiting",
      "waiting",
    ]);
    finishCurrent(store);
    finishCurrent(store);
    finishCurrent(store);
    expect(store.getState().phase).toBe("done");
    expect(statuses(store.getState())).toEqual(["done", "done", "done"]);
  });
});

describe("events from the trainer", () => {
  it("ignores progress of an earlier attempt or another stretch", () => {
    const store = storeAt(3);
    store.dispatch(A.trainingStarted());
    store.dispatch(
      A.progressed({
        id: "w1",
        attempt: 1,
        fraction: 0.5,
        secondsLeft: 9,
        previewEveryS: 1,
        stage: "training",
      }),
    );
    store.dispatch(
      A.progressed({
        id: "w0",
        attempt: 2,
        fraction: 0.5,
        secondsLeft: 9,
        previewEveryS: 1,
        stage: "training",
      }),
    );
    expect(store.getState().windows.map((w) => w.progress)).toEqual([0, 0, 0]);
  });

  it("clamps progress, never moves it back, and drops non-numbers", () => {
    const store = storeAt(2);
    store.dispatch(A.trainingStarted());
    const p = (fraction: number, secondsLeft: number | null) =>
      store.dispatch(
        A.progressed({
          id: "w0",
          attempt: 1,
          fraction,
          secondsLeft,
          previewEveryS: null,
          stage: "training",
        }),
      );
    p(0.4, 30);
    p(0.2, 20);
    expect(store.getState().windows[0]?.progress).toBe(0.4);
    p(Number.NaN, Number.NaN);
    expect(store.getState().windows[0]?.progress).toBe(0.4);
    p(7, Number.POSITIVE_INFINITY);
    expect(store.getState().windows[0]?.progress).toBe(1);
    expect(store.getState().windows[0]?.secondsLeft).toBeNull();
  });

  it("never judges a cancelled run", () => {
    const store = storeAt(2);
    store.dispatch(A.trainingStarted());
    store.dispatch(
      A.windowFinished({
        id: "w0",
        attempt: 1,
        outcome: "cancelled",
        metrics: null,
        judgement: judged("poor"),
        trainingS: 1,
      }),
    );
    expect(store.getState().windows[0]?.status).toBe("training");
  });
});

describe("stopping and continuing", () => {
  it("keeps finished stretches and starts the stopped one over", () => {
    const store = storeAt(4);
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    store.dispatch(
      A.progressed({
        id: "w1",
        attempt: 1,
        fraction: 0.5,
        secondsLeft: 9,
        previewEveryS: 1,
        stage: "training",
      }),
    );
    store.dispatch(A.stopAsked());
    store.dispatch(A.stopConfirmed({ id: "w1" }));
    let s = store.getState();
    expect(s.phase).toBe("stopped");
    expect(statuses(s)).toEqual(["done", "stopped", "waiting", "waiting"]);
    expect(s.windows[1]?.progress).toBe(0);
    expect(s.queue).toEqual(["w1", "w2", "w3"]);
    store.dispatch(A.continued());
    s = store.getState();
    expect(s.current).toBe("w1");
    expect(s.windows[0]?.status).toBe("done");
  });

  it("does not stop a stretch the dialog was not opened for", () => {
    const store = storeAt(3);
    store.dispatch(A.trainingStarted());
    store.dispatch(A.stopAsked());
    store.dispatch(A.stopConfirmed({ id: "w2" }));
    expect(store.getState().phase).toBe("training");
    expect(store.getState().stopDialog).toBe("w0");
  });

  it("holds the next stretch while the dialog is open, and Stop then stops nothing else", () => {
    const store = storeAt(3);
    store.dispatch(A.trainingStarted());
    store.dispatch(A.stopAsked());
    finishCurrent(store);
    let s = store.getState();
    expect(s.held).toBe(true);
    expect(s.current).toBeNull();
    expect(statuses(s)).toEqual(["done", "waiting", "waiting"]);
    store.dispatch(A.stopConfirmed({ id: "w0" }));
    s = store.getState();
    expect(s.phase).toBe("stopped");
    expect(statuses(s)).toEqual(["done", "waiting", "waiting"]);
    expect(s.queue).toEqual(["w1", "w2"]);
  });

  it("starts the held stretch on Keep training", () => {
    const store = storeAt(3);
    store.dispatch(A.trainingStarted());
    store.dispatch(A.stopAsked());
    finishCurrent(store);
    store.dispatch(A.stopDismissed());
    expect(store.getState().current).toBe("w1");
    expect(store.getState().held).toBe(false);
  });
});

function doneWith(verdicts: WindowJudgement["verdict"][]) {
  const store = storeAt(verdicts.length);
  store.dispatch(A.trainingStarted());
  for (const v of verdicts) finishCurrent(store, v);
  return store;
}

const inFile = (s: TrainerPageState) => windowsInFile(s).map((w) => w.id);

// Why: a phone that runs out of memory in one place would otherwise lose that
// place for good, or, tried the same way again, lose it a second time.
describe("a piece that fails", () => {
  it.each(["failed", "gpu-lost"] as const)(
    "is tried once more at once, with less memory and the same time: %s",
    (outcome) => {
      const store = storeAt(3);
      store.dispatch(A.trainingStarted());
      finishCurrent(store);
      failCurrent(store, { outcome });
      expect(store.getState()).toMatchObject({ current: "w1", queue: ["w2"] });
      expect(store.getState().windows[1]).toMatchObject({
        status: "training",
        attempt: 2,
        lessMemory: true,
        timeScale: 1,
        progress: 0,
      });
      finishCurrent(store);
      // The next piece gets all the memory again.
      expect(store.getState().windows[2]).toMatchObject({
        attempt: 1,
        lessMemory: false,
      });
    },
  );

  it("is missing after the second time, and the rest is the splat", () => {
    const store = storeAt(3);
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    failCurrent(store);
    failCurrent(store);
    expect(store.getState().current).toBe("w2");
    finishCurrent(store);
    const s = store.getState();
    expect(s.phase).toBe("done");
    expect(s.windows.map(isMissing)).toEqual([false, true, false]);
    expect(s.windows[1]?.memoryRanOut).toBe(true);
    expect(inFile(s)).toEqual(["w0", "w2"]);
  });

  // Why: "ran out of memory" must be the trainer's word, never a guess.
  it("ran out of memory only when the trainer said so", () => {
    const store = storeAt(1);
    store.dispatch(A.trainingStarted());
    failCurrent(store);
    expect(store.getState().windows[0]?.memoryRanOut).toBe(true);
    failCurrent(store, { judgement: judged("poor") });
    expect(store.getState().windows[0]?.memoryRanOut).toBe(false);
  });

  it("is not tried again by itself for a cause no second try can change", () => {
    const store = storeAt(2);
    store.dispatch(A.trainingStarted());
    failCurrent(store, {
      judgement: { ...judged("poor"), retryHelps: false },
    });
    expect(store.getState()).toMatchObject({ current: "w1", queue: [] });
    expect(store.getState().windows.map(isMissing)).toEqual([true, false]);
  });

  // Why: somebody who wants to stop must not find the phone at work again.
  it("is not tried again after Stop, nor while the question is open", () => {
    const store = storeAt(2);
    store.dispatch(A.trainingStarted());
    store.dispatch(A.stopAsked());
    failCurrent(store);
    expect(store.getState()).toMatchObject({ current: null, held: true });
    store.dispatch(A.stopConfirmed({ id: "w0" }));
    expect(store.getState()).toMatchObject({
      phase: "stopped",
      current: null,
      queue: ["w0", "w1"],
    });
    store.dispatch(A.continued());
    expect(store.getState().windows[0]).toMatchObject({
      status: "training",
      lessMemory: true,
    });
  });

  it("goes on with the second try when the stop question is put away", () => {
    const store = storeAt(2);
    store.dispatch(A.trainingStarted());
    store.dispatch(A.stopAsked());
    failCurrent(store);
    store.dispatch(A.stopDismissed());
    expect(store.getState().current).toBe("w0");
  });
});

describe("trying the missing part again", () => {
  function withGap() {
    const store = storeAt(3);
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    failCurrent(store);
    failCurrent(store);
    finishCurrent(store);
    return store;
  }

  it("trains it alone, with twice the time and no more memory than it had, and keeps the rest", () => {
    const store = withGap();
    const [w0, , w2] = store.getState().windows;
    store.dispatch(A.missingAsked());
    const s = store.getState();
    expect(s).toMatchObject({ phase: "training", current: "w1", queue: [] });
    expect(s.windows[1]).toMatchObject({
      attempt: 3,
      lessMemory: true,
      timeScale: 2,
    });
    expect([s.windows[0], s.windows[2]]).toEqual([w0, w2]);
    expect(runFraction(s)).toBe(0);
    finishCurrent(store);
    expect(inFile(store.getState())).toEqual(["w0", "w1", "w2"]);
  });

  it("does nothing where nothing is missing", () => {
    const store = doneWith(["good"]);
    const before = store.getState();
    store.dispatch(A.missingAsked());
    expect(store.getState()).toBe(before);
  });

  // Why: with no splat at all there is nothing to lose, and a page that only
  // offers the same again would be a dead end.
  it("is offered beside another recording when there is no splat at all", () => {
    const store = storeAt(1);
    store.dispatch(A.trainingStarted());
    failCurrent(store);
    failCurrent(store);
    expect(store.getState().phase).toBe("done");
    store.dispatch(A.missingAsked());
    expect(store.getState().current).toBe("w0");
    // It has less memory already, so there is no second try of this one.
    failCurrent(store);
    store.dispatch(A.anotherRecordingChosen());
    expect(store.getState().phase).toBe("start");
    const made = withGap();
    made.dispatch(A.anotherRecordingChosen());
    expect(made.getState().phase).toBe("done");
  });
});

describe("a walk that is not good enough", () => {
  it("is trained again only after a yes, its poor pieces alone, with twice the time", () => {
    const store = doneWith(["poor", "weak", "poor"]);
    expect(canTrainAgain(store.getState())).toBe(true);
    const before = store.getState();
    store.dispatch(A.trainAgainConfirmed());
    expect(store.getState()).toBe(before);
    store.dispatch(A.trainAgainAsked());
    expect(store.getState().windows).toBe(before.windows);
    store.dispatch(A.trainAgainDismissed());
    store.dispatch(A.trainAgainConfirmed());
    expect(store.getState().windows).toBe(before.windows);
    store.dispatch(A.trainAgainAsked());
    store.dispatch(A.trainAgainConfirmed());
    const s = store.getState();
    expect(s).toMatchObject({ current: "w0", queue: ["w2"], askAgain: false });
    expect(s.windows.map((w) => w.timeScale)).toEqual([2, 1, 2]);
    expect(s.windows[1]).toBe(before.windows[1]);
  });

  // Why: one blurred corner must not hold up a walk that is fine.
  it("is not one with a poor piece in it: that goes into the file", () => {
    const store = doneWith(["good", "poor", "good"]);
    const s = store.getState();
    expect(needsDecision(s)).toBe(false);
    expect(canTrainAgain(s)).toBe(false);
    expect(inFile(s)).toEqual(["w0", "w1", "w2"]);
  });

  it("is kept all the same by saving it", () => {
    const store = doneWith(["poor"]);
    expect(needsDecision(store.getState())).toBe(true);
    store.dispatch(A.saveCancelled());
    expect(needsDecision(store.getState())).toBe(true);
    store.dispatch(A.saveSucceeded({}));
    expect(store.getState().windows[0]?.decision).toBe("keep");
    expect(needsDecision(store.getState())).toBe(false);
    expect(canTrainAgain(store.getState())).toBe(true);
    const good = doneWith(["good"]);
    good.dispatch(A.saveSucceeded({}));
    expect(good.getState().windows[0]?.decision).toBeNull();
  });
});

describe("what is saved", () => {
  it("is unsaved again when a stretch finishes after a save", () => {
    // Why: a save while stopped wrote the finished stretches; one that
    // finishes after Continue is not in that file, so "Saved" would hide
    // a stretch that a closed page loses.
    const store = storeAt(3);
    store.dispatch(A.trainingStarted());
    finishCurrent(store);
    store.dispatch(A.stopAsked());
    store.dispatch(A.stopConfirmed({ id: "w1" }));
    store.dispatch(A.saveStarted());
    store.dispatch(A.saveSucceeded({}));
    store.dispatch(A.continued());
    failCurrent(store);
    expect(store.getState().save.status).toBe("saved");
    finishCurrent(store);
    expect(store.getState().save.status).toBe("idle");
  });
});

describe("how far the run is", () => {
  const progress = (
    store: ReturnType<typeof storeAt>,
    fraction: number,
    secondsLeft: number | null,
  ) => {
    const cur = store.getState().windows.find((w) => w.status === "training");
    store.dispatch(
      A.progressed({
        id: cur?.id ?? "",
        attempt: cur?.attempt ?? 0,
        fraction,
        secondsLeft,
        previewEveryS: null,
        stage: "training",
      }),
    );
  };

  // Why: one bar over the whole walk; one per piece would start over again
  // and again.
  it("counts over all its pieces, and a missing one as done", () => {
    const store = storeAt(4);
    expect(runFraction(store.getState())).toBe(0);
    store.dispatch(A.trainingStarted());
    progress(store, 0.5, null);
    expect(runFraction(store.getState())).toBeCloseTo(1 / 8);
    finishCurrent(store);
    failCurrent(store);
    failCurrent(store);
    progress(store, 0.5, null);
    expect(runFraction(store.getState())).toBeCloseTo(5 / 8);
  });

  it("is told in time once the trainer measured, the waiting pieces at the average", () => {
    const store = storeAt(3);
    store.dispatch(A.trainingStarted());
    expect(secondsLeftInRun(store.getState())).toBeNull();
    progress(store, 0.5, 30);
    // This piece takes 60 s, so do the two that wait.
    expect(secondsLeftInRun(store.getState())).toBe(150);
    finishCurrent(store);
    progress(store, 0.5, 40);
    // 40 s of piece 2, then piece 3 at the 60 s piece 1 took.
    expect(secondsLeftInRun(store.getState())).toBe(100);
    finishCurrent(store);
    // The last piece needs nobody else's time.
    progress(store, 0.01, 55);
    expect(secondsLeftInRun(store.getState())).toBe(55);
  });

  it("is null or a finite number, also at the end of a stretch", () => {
    // Why: progress 1 with no finished stretch divided by zero and the
    // bar read "about Infinity hours".
    const store = storeAt(3);
    store.dispatch(A.trainingStarted());
    store.dispatch(
      A.progressed({
        id: "w0",
        attempt: 1,
        fraction: 1,
        secondsLeft: 5,
        previewEveryS: null,
        stage: "training",
      }),
    );
    expect(secondsLeftInRun(store.getState())).toBeNull();
  });
});

describe("reading progress", () => {
  // Why: a phone or a slow disk takes a long time over a large zip; the
  // page shows how far the read is from its first frame, and a late
  // report of an earlier read never moves the bar of the current one.
  it("counts the read from zero, only forward, only for the current read", () => {
    const store = configureStore({ reducer: trainerPageReducer });
    expect(store.getState().read).toBeNull();
    store.dispatch(A.readingStarted({ id: "r1", name: "a.zip" }));
    expect(store.getState().read).toEqual({ done: 0, total: 0 });
    store.dispatch(A.readProgressed({ id: "r1", done: 3, total: 10 }));
    expect(store.getState().read).toEqual({ done: 3, total: 10 });
    store.dispatch(A.readProgressed({ id: "r1", done: 2, total: 10 }));
    expect(store.getState().read).toEqual({ done: 3, total: 10 });
    store.dispatch(A.readProgressed({ id: "r0", done: 9, total: 10 }));
    expect(store.getState().read).toEqual({ done: 3, total: 10 });
    store.dispatch(A.readProgressed({ id: "r1", done: 40, total: 10 }));
    expect(store.getState().read).toEqual({ done: 10, total: 10 });
    store.dispatch(A.readProgressed({ id: "r1", done: Number.NaN, total: 10 }));
    expect(store.getState().read).toEqual({ done: 10, total: 10 });
  });

  it("ends with the read, finished or refused", () => {
    const store = configureStore({ reducer: trainerPageReducer });
    store.dispatch(A.readingStarted({ id: "r1", name: "a.zip" }));
    store.dispatch(A.readProgressed({ id: "r1", done: 1, total: 2 }));
    store.dispatch(
      A.readFinished({ id: "r1", census: CENSUS, line: [], windows: plan(2) }),
    );
    expect(store.getState().read).toBeNull();
    const refused = configureStore({ reducer: trainerPageReducer });
    refused.dispatch(A.readingStarted({ id: "r1", name: "a.zip" }));
    refused.dispatch(A.readRefused({ id: "r1", reason: "no" }));
    expect(refused.getState().read).toBeNull();
    refused.dispatch(A.readProgressed({ id: "r1", done: 1, total: 2 }));
    expect(refused.getState().read).toBeNull();
  });
});

describe("what a stretch is doing", () => {
  // Why: loading the trainer and preparing the graphics card take a while
  // before the first step; the stretch says so from the moment it starts,
  // never an empty "0 %".
  it("starts as loading and follows the trainer's stage", () => {
    const store = storeAt(2);
    store.dispatch(A.trainingStarted());
    const first = () => store.getState().windows[0];
    expect(first()?.stage).toBe("loading");
    expect(store.getState().windows[1]?.stage).toBeNull();
    for (const stage of ["preparing", "training", "checking"] as const) {
      store.dispatch(
        A.progressed({
          id: "w0",
          attempt: 1,
          fraction: 0.5,
          secondsLeft: null,
          previewEveryS: null,
          stage,
        }),
      );
      expect(first()?.stage).toBe(stage);
    }
    finishCurrent(store);
    expect(first()?.stage).toBeNull();
    expect(store.getState().windows[1]?.stage).toBe("loading");
  });

  it("forgets the stage of a stopped stretch and of one queued again", () => {
    const store = storeAt(2);
    store.dispatch(A.trainingStarted());
    store.dispatch(A.stopAsked());
    store.dispatch(A.stopConfirmed({ id: "w0" }));
    expect(store.getState().windows[0]?.stage).toBeNull();
    store.dispatch(A.continued());
    expect(store.getState().windows[0]?.stage).toBe("loading");
  });
});
