import { configureStore } from "@reduxjs/toolkit";
import { describe, expect, it } from "vitest";

import { liveActions as A, liveReducer, progressOf } from "./live-slice.js";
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

// Why this test matters: a file that is no recording is a slip, a browser
// without WebGPU is not, and only the first may choose again.
it("lets another recording be opened after a refused one only", () => {
  const store = configureStore({ reducer: liveReducer });
  store.dispatch(A.opening());
  store.dispatch(A.refused({ head: "No", body: [], again: true }));
  store.dispatch(A.opening());
  expect(store.getState().phase).toBe("reading");
  const none = configureStore({ reducer: liveReducer });
  none.dispatch(
    A.probed({
      kind: "no-webgpu",
      refusal: { head: "No", body: [], again: false },
    }),
  );
  none.dispatch(A.opening());
  expect(none.getState().phase).toBe("start");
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
