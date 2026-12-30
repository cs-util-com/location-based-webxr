import { configureStore } from "@reduxjs/toolkit";
import { describe, expect, it } from "vitest";

import {
  canOpen,
  canSave,
  liveActions as A,
  liveReducer,
  progressOf,
} from "./live-slice.js";
import type { RunResult } from "./live-trainer.js";

const result: RunResult = {
  ...{ step: 8000, splats: 10, heldOutDb: 21, atCameraDb: 25, photosUsed: 20 },
  speed: { steps: 1, s: 1, restedS: 0 },
};
const at = (step: number) => A.stepped({ step, from: 0, until: 8000 });

function training() {
  const store = configureStore({ reducer: liveReducer });
  store.dispatch(A.opening());
  store.dispatch(A.opened({ pieces: 1 }));
  store.dispatch(at(1200));
  const phase = () => store.getState().phase;
  return { ...store, phase };
}

describe("holding and ending the run", () => {
  // Why this test matters: "Good enough" cannot be taken back, so a stray tap
  // while it trains must not reach it, and the finish takes no Pause.
  it("refuses what does not fit the state", () => {
    const s = training();
    s.dispatch(A.goodEnough());
    s.dispatch(A.continued());
    expect(s.phase()).toBe("training");
    s.dispatch(A.paused());
    expect(s.phase()).toBe("paused");
    s.dispatch(A.goodEnough());
    for (const a of [A.paused(), A.continued(), A.goodEnough()]) {
      s.dispatch(a);
      expect(s.phase()).toBe("finishing");
    }
    s.dispatch(A.ended({ ...result, step: 1500 }));
    for (const a of [A.paused(), A.goodEnough(), at(1600)]) {
      s.dispatch(a);
      expect(s.phase()).toBe("ended");
    }
  });

  // Why this test matters: the last batches come in after the tap on Pause.
  // They must neither end the pause nor be lost from the log.
  it("counts the steps that still come in while it is paused", () => {
    const s = training();
    s.dispatch(A.paused());
    s.dispatch(at(1230));
    expect(s.getState()).toMatchObject({ phase: "paused", step: 1230 });
    s.dispatch(A.continued());
    expect(s.phase()).toBe("training");
  });

  // Why this test matters: the finish has a ring of its own. A late word of
  // the plan would make it jump.
  it("shows how far the finish is, whatever the plan still says", () => {
    const s = training();
    s.dispatch(A.paused());
    s.dispatch(A.goodEnough());
    expect(progressOf(s.getState())).toBe(0);
    s.dispatch(at(1210));
    expect(progressOf(s.getState())).toBe(0);
    s.dispatch(A.stepped({ step: 1350, from: 1200, until: 1500 }));
    expect(progressOf(s.getState())).toBe(0.5);
  });

  // Why this test matters: the measurement sets the pace of each part itself; a
  // Pause under it would spoil the numbers without a word.
  it("takes no Pause while AR starts or runs", () => {
    const s = training();
    s.dispatch(A.arSupported(true));
    s.dispatch(A.arRequested());
    s.dispatch(A.paused());
    expect(s.phase()).toBe("training");
    s.dispatch(A.arStarted(0));
    s.dispatch(A.paused());
    expect(s.phase()).toBe("training");
  });
});

describe("what can be saved", () => {
  // Why this test matters: a run takes half an hour. Whatever stops it, the
  // splat in the picture must not be lost; the start splats are no result.
  it("is the newest splat shown, from the first renewal on", () => {
    const s = training();
    s.dispatch(A.splatShown(0));
    expect(s.getState().kept).toBeNull();
    s.dispatch(A.splatShown(500));
    s.dispatch(A.splatShown(1000));
    s.dispatch(A.saveChanged("saving"));
    expect(s.getState().save).toBe("idle");
    s.dispatch(A.failed("The graphics card stopped."));
    expect(s.getState().kept).toEqual({ step: 1000, result: null });
    s.dispatch(A.saveChanged("saving"));
    expect(s.getState().save).toBe("saving");
  });

  // Why this test matters: at the end the scored splat is the one in the file;
  // its own showing must not take the score away again.
  it("is the scored one at the end", () => {
    const s = training();
    s.dispatch(A.splatShown(7500));
    s.dispatch(A.ended(result));
    s.dispatch(A.splatShown(8000));
    expect(s.getState().kept).toEqual({ step: 8000, result });
  });
});

describe("the ring", () => {
  // Why this test matters: a ring that runs backwards looks like lost work.
  it("only grows from the photos to the end", () => {
    const store = configureStore({ reducer: liveReducer });
    const seen: number[] = [];
    store.subscribe(() => seen.push(progressOf(store.getState())));
    store.dispatch(A.opening());
    store.dispatch(A.readOn(0.7));
    store.dispatch(A.opened({ pieces: 1 }));
    for (const stage of ["lining-up", "photos", "start", "card"] as const)
      for (const done of stage === "photos" ? [0.1, 1] : [0, 0.5, 1])
        store.dispatch(A.stageReached({ stage, done }));
    for (const step of [1, 4000, 8000]) store.dispatch(at(step));
    store.dispatch(A.ended(result));
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(1);
  });
});

// Why this test matters: a file that is no recording is a slip, and the next
// one must open; the words about the first must not stay.
it("lets another file be opened after a refused one", () => {
  const store = configureStore({ reducer: liveReducer });
  store.dispatch(A.opening());
  store.dispatch(A.refused({ head: "No", body: [] }));
  store.dispatch(A.sortingStarted());
  expect(store.getState()).toMatchObject({ sorting: true, refusal: null });
  store.dispatch(A.turnedAway({ head: "No", body: [] }));
  expect(canOpen(store.getState())).toBe(true);
  store.dispatch(A.opening());
  expect(store.getState()).toMatchObject({ phase: "reading", refusal: null });
});

// Why this test matters: a file dropped on a run would end a quarter of an
// hour's work; one chosen before the look ended would hide a stored splat.
it("takes no file beside a run, while it looks, or while one is looked into", () => {
  const refuses = (s: ReturnType<typeof training>): void => {
    s.dispatch(A.sortingStarted());
    expect(s.getState().sorting).toBe(false);
  };
  const s = training();
  refuses(s);
  s.dispatch(A.paused());
  refuses(s);
  s.dispatch(A.failed("The card gave up."));
  refuses(s);
  const looks = configureStore({ reducer: liveReducer });
  looks.dispatch(A.earlierRun("looking"));
  expect(canOpen(looks.getState())).toBe(false);
  looks.dispatch(A.earlierRun("none"));
  looks.dispatch(A.sortingStarted());
  expect(canOpen(looks.getState())).toBe(false);
});

// Why this test matters: a newer splat can come after the run failed in AR.
// Files made of the one before must not be handed over as it.
it("takes an export's offer back when a newer splat is shown", () => {
  const s = training();
  s.dispatch(A.splatShown(500));
  s.dispatch(A.failed("The card gave up."));
  s.dispatch(A.exportOpened());
  s.dispatch(A.splatShown(900));
  s.dispatch(A.exportOffered({ spz: 1, ply: 2 }));
  expect(s.getState().export).toEqual({ status: "closed" });
  s.dispatch(A.exportOpened());
  s.dispatch(A.exportOffered({ spz: null, ply: 2 }));
  // Not there, so it cannot be chosen.
  s.dispatch(A.exportChosen("spz"));
  expect(s.getState().export.status).toBe("choosing");
});

describe("a run that came back", () => {
  const came = (over: Partial<Parameters<typeof A.cameBack>[0]> = {}) => {
    const store = configureStore({ reducer: liveReducer });
    store.dispatch(A.earlierRun("opening"));
    store.dispatch(
      A.cameBack({
        ...{ step: 3000, until: 8000, over: null, result: null, stopped: 1 },
        ...over,
      }),
    );
    return { ...store, phase: () => store.getState().phase };
  };

  // Why this test matters: a splat of an earlier visit that arrives after a
  // recording was chosen would take the place of what the person asked for.
  it("comes only at the start, before a recording is chosen", () => {
    expect(came().phase()).toBe("returned");
    const chosen = configureStore({ reducer: liveReducer });
    chosen.dispatch(A.opening());
    const was = chosen.getState();
    chosen.dispatch(A.earlierRun("opening"));
    chosen.dispatch(
      A.cameBack({
        ...{ step: 3000, until: 8000, over: null, result: null, stopped: 1 },
      }),
    );
    expect(chosen.getState()).toEqual(was);
    // And none can be chosen while it is looked for, or on its way into the
    // picture: it would take the place of a splat nobody has seen.
    for (const way of ["looking", "opening"] as const) {
      const coming = configureStore({ reducer: liveReducer });
      coming.dispatch(A.earlierRun(way));
      coming.dispatch(A.opening());
      expect(coming.getState().phase).toBe("start");
    }
  });

  // Why this test matters: past the end of its plan the trainer makes no step
  // and only says that it ended. Unheard, the page would prepare for ever.
  it("can end without a step", () => {
    const s = came();
    s.dispatch(A.wentOn());
    s.dispatch(A.ended(result));
    expect(s.phase()).toBe("ended");
  });

  // Why this test matters: "Go on" and "Continue" are two things: only the
  // first has to load the photos and the card. The ring must not fall back.
  it("goes on through the preparation, with its splat and its ring", () => {
    const s = came();
    const ring = progressOf(s.getState());
    expect(ring).toBeGreaterThan(0.4);
    for (const a of [A.continued(), A.paused()]) s.dispatch(a);
    expect(s.phase()).toBe("returned");
    s.dispatch(A.wentOn());
    expect(s.phase()).toBe("preparing");
    s.dispatch(A.stageReached({ stage: "photos", done: 0.5 }));
    expect(progressOf(s.getState())).toBe(ring);
    s.dispatch(at(3008));
    expect(s.getState()).toMatchObject({
      ...{ phase: "training", kept: { step: 3000, result: null } },
    });
  });

  // Why this test matters: the calculation may be what killed the page. "Good
  // enough" must not start it again for a last few steps.
  it("ends at once with Good enough, ready to be saved", () => {
    const s = came();
    s.dispatch(A.goodEnough());
    expect(s.getState()).toMatchObject({ phase: "ended", enough: true });
    expect(canSave(s.getState())).toBe(true);
  });

  // Why this test matters: an ended run has nothing to go on with; what is
  // missing is only the save.
  it("is ready to be saved when it had ended", () => {
    const s = came({ step: 8000, over: "itself", result });
    expect(s.getState()).toMatchObject({
      ...{ phase: "ended", back: "over", enough: false },
      kept: { step: 8000, result },
    });
  });

  // Why this test matters: after a crash of the card the browser may refuse it
  // until a restart. The splat needs none to be shown and saved.
  it("stays when the browser has no graphics card for the training", () => {
    const none = A.probed("no-adapter");
    const s = came();
    s.dispatch(none);
    s.dispatch(A.wentOn());
    expect(s.phase()).toBe("returned");
    s.dispatch(A.goodEnough());
    expect(canSave(s.getState())).toBe(true);
    const before = configureStore({ reducer: liveReducer });
    before.dispatch(none);
    before.dispatch(A.earlierRun("opening"));
    before.dispatch(
      A.cameBack({
        ...{ step: 3000, until: 8000, over: null, result: null, stopped: 1 },
      }),
    );
    expect(before.getState().phase).toBe("returned");
  });

  // Why this test matters: whoever wants another recording must not have to go
  // on with, or save, the old one first; nothing of the old may stay behind
  // but the word that it is still stored, for when the other one is refused.
  it("gives way to another recording", () => {
    for (const s of [came(), came({ over: "enough" })]) {
      s.dispatch(A.opening());
      const fresh = configureStore({ reducer: liveReducer });
      fresh.dispatch(A.opening());
      expect(s.getState()).toEqual({ ...fresh.getState(), earlier: "left" });
    }
    const own = training();
    own.dispatch(A.ended(result));
    own.dispatch(A.opening());
    expect(own.phase()).toBe("ended");
  });

  // Why this test matters: it waits behind a saved splat, not saved anywhere
  // else. Not one field of it may be another one afterwards.
  it("is the same after a saved splat was looked at", () => {
    for (const s of [came(), came({ over: "enough" })]) {
      const was = s.getState();
      s.dispatch(A.sortingStarted());
      s.dispatch(A.sorted("saved"));
      expect(s.getState().open).toBe("saved");
      s.dispatch(A.savedClosed());
      expect(s.getState()).toEqual(was);
    }
  });
});
