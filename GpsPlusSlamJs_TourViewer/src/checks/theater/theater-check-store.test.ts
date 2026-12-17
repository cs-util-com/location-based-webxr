import { describe, expect, it } from "vitest";
import {
  latencyResult,
  micResult,
  run,
} from "../../test-support/theater-check-results";
import {
  answered,
  createTheaterCheckStore,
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
