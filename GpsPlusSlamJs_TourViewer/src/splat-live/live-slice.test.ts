import { configureStore } from "@reduxjs/toolkit";
import { describe, expect, it } from "vitest";

import { liveActions as A, liveReducer, progressOf } from "./live-slice.js";
import type { RoundResult } from "./live-trainer.js";
import { mainLine, sideLine } from "./live-words.js";

const result = (round: number, heldOutDb: number | null): RoundResult => ({
  ...{ round, step: round * 3000, splats: 10, heldOutDb, atCameraDb: 25 },
  photosUsed: 20,
  speed: { rest: { steps: 1, s: 1 }, moving: { steps: 0, s: 0 } },
});

function training() {
  const store = configureStore({ reducer: liveReducer });
  store.dispatch(A.opening());
  store.dispatch(A.opened({ pieces: 1 }));
  store.dispatch(A.stepped({ step: 1200, from: 0, until: 3000 }));
  return store;
}

describe("which round is kept", () => {
  // Why this test matters: nobody is asked to compare; a round that made the
  // splat worse must not replace, or be saved instead of, a better one.
  it("keeps the better round by itself", () => {
    const store = training();
    store.dispatch(A.roundEnded(result(1, 21)));
    store.dispatch(A.continued());
    store.dispatch(A.roundEnded(result(2, 20.4)));
    expect(store.getState().kept?.round).toBe(1);
    expect(mainLine(store.getState())).toMatch(/no better/);
    store.dispatch(A.continued());
    store.dispatch(A.roundEnded(result(3, 22)));
    expect(store.getState().kept?.round).toBe(3);
    expect(store.getState().lastWasWorse).toBe(false);
  });

  // Why this test matters: a card that dropped the work gives no score, and
  // its splat would replace the good one. A walk without held-out photos never
  // has a score, and the person asked for more steps.
  it("takes a round without a score only where none had one", () => {
    const keptAfter = (first: number | null, second: number | null) => {
      const store = training();
      store.dispatch(A.roundEnded(result(1, first)));
      store.dispatch(A.continued());
      store.dispatch(A.roundEnded(result(2, second)));
      return store.getState().kept?.round;
    };
    expect(keptAfter(21, null)).toBe(1);
    expect(keptAfter(null, null)).toBe(2);
    expect(keptAfter(null, 21)).toBe(2);
    const store = training();
    store.dispatch(A.roundEnded(result(1, null)));
    store.dispatch(A.continued());
    store.dispatch(
      A.roundEnded({
        ...result(2, null),
        atCameraDb: Number.POSITIVE_INFINITY,
      }),
    );
    expect(store.getState().kept?.round).toBe(1);
  });
});

describe("the page's course", () => {
  // Why this test matters: these are the only words on the page while it works.
  it("tells how far the round is", () => {
    const store = training();
    expect(mainLine(store.getState())).toBe("Getting sharper, 40 %");
    store.dispatch(A.roundEnded(result(1, 21)));
    store.dispatch(A.continued());
    store.dispatch(A.stepped({ step: 5500, from: 3000, until: 8000 }));
    expect(progressOf(store.getState())).toBe(0.5);
  });

  // Why this test matters: a trainer that stops must not take the splat that
  // is already there with it.
  it("still saves what it has after a failure", () => {
    const store = training();
    store.dispatch(A.roundEnded(result(1, 21)));
    store.dispatch(A.continued());
    store.dispatch(A.failed("The graphics card stopped."));
    expect(sideLine(store.getState())).toMatch(/still be saved/);
    store.dispatch(A.saveChanged("saving"));
    expect(store.getState().save).toBe("saving");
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
});
