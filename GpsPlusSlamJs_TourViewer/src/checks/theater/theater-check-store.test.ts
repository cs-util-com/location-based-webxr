import { describe, expect, it } from "vitest";
import {
  latencyResult,
  micResult,
  run,
} from "../../test-support/theater-check-results";
import {
  answered,
  createTheaterCheckStore,
  failureAdded,
  newestRun,
  runAdded,
  statusChanged,
  stepShown,
} from "./theater-check-store";

function memory(fails = false) {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem(key: string, value: string) {
      if (fails) throw new Error("QuotaExceededError");
      kept.set(key, value);
    },
  };
}

describe("createTheaterCheckStore", () => {
  // Why this test matters: AR can make the browser drop the page. The steps
  // already done must survive that, every attempt with its answer.
  it("keeps every attempt over a reload, the answer with the newest", () => {
    const storage = memory();
    const store = createTheaterCheckStore(storage);
    store.dispatch(runAdded(run("mic-on", micResult())));
    store.dispatch(runAdded(run("mic-on", micResult())));
    store.dispatch(runAdded(run("speaker", latencyResult())));
    store.dispatch(answered({ step: "mic-on", answer: "Quieter" }));
    expect(store.getState().saved).toBe(true);
    const again = createTheaterCheckStore(storage).getState();
    expect(again.runs.map((r) => [r.step, r.answer])).toEqual([
      ["mic-on", null],
      ["mic-on", "Quieter"],
      ["speaker", null],
    ]);
    expect(again.step).toBe("mic-off");
    expect(newestRun(again, "mic-on")?.answer).toBe("Quieter");
    expect(newestRun(again, "wired")).toBeUndefined();
  });

  // Why this test matters: a step that never works leaves no result. How
  // often and why it failed is then all there is to learn from.
  it("keeps failed attempts over a reload", () => {
    const storage = memory();
    const failure = {
      step: "swings",
      at: "2030-05-06T07:08:00.000Z",
      name: "NotAllowedError",
      message: "denied",
    };
    createTheaterCheckStore(storage).dispatch(failureAdded(failure));
    expect(createTheaterCheckStore(storage).getState().failures).toEqual([
      failure,
    ]);
  });

  // Why this test matters: a run with a hole in it is to be done again, so
  // the page must not pass over it after a reload.
  it("goes on at a run that did not complete", () => {
    const storage = memory();
    const whole = micResult();
    createTheaterCheckStore(storage).dispatch(
      runAdded(
        run("mic-on", { ...whole, ar: { ...whole.ar, complete: false } }),
      ),
    );
    expect(createTheaterCheckStore(storage).getState().step).toBe("mic-on");
  });

  // Why this test matters: a full or blocked storage must be said on the
  // page, and must not lose the result of a step that just took minutes.
  it("says when the browser keeps nothing, and goes on", () => {
    const store = createTheaterCheckStore(memory(true));
    store.dispatch(runAdded(run("speaker", latencyResult())));
    expect(store.getState().saved).toBe(false);
    expect(store.getState().runs).toHaveLength(1);
  });

  // Why this test matters: the words of one step's result beside another
  // step's button would read as that step's result.
  it("clears the status when another step is shown", () => {
    const store = createTheaterCheckStore(memory());
    expect(store.getState().step).toBe("prepare");
    store.dispatch(statusChanged({ text: "Done.", state: "done" }));
    store.dispatch(stepShown("swings"));
    expect(store.getState()).toMatchObject({
      step: "swings",
      status: { text: "", state: "idle" },
    });
  });
});
