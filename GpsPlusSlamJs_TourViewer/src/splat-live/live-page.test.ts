// @vitest-environment jsdom
import { configureStore } from "@reduxjs/toolkit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type LivePageDeps, mountLivePage } from "./live-page.js";
import { liveActions as A, liveReducer } from "./live-slice.js";
import type { RunResult } from "./live-trainer.js";

const result: RunResult = {
  ...{ step: 8000, splats: 10, heldOutDb: 21, atCameraDb: 25, photosUsed: 20 },
  speed: { steps: 1, s: 1, restedS: 0 },
};

beforeEach(() => void vi.useFakeTimers());
let mountedPage: { dispose(): void } | null = null;
afterEach(() => {
  mountedPage?.dispose();
  vi.useRealTimers();
});

/** The page on its real store, with a save the test ends itself. */
function mounted() {
  const store = configureStore({ reducer: liveReducer });
  document.body.replaceChildren();
  const root = document.createElement("div");
  document.body.append(root);
  let end: { resolve(done: boolean): void; reject(err: Error): void } = {
    resolve() {},
    reject() {},
  };
  const deps = {
    onSave: vi.fn(
      () =>
        new Promise<boolean>((resolve, reject) => (end = { resolve, reject })),
    ),
    onPause: vi.fn(() => void store.dispatch(A.paused())),
    onContinue: vi.fn(() => void store.dispatch(A.continued())),
    onEnough: vi.fn(() => void store.dispatch(A.goodEnough())),
    onAr: vi.fn(),
    ...{ onFile() {}, onHome() {}, onCopyLog() {} },
  } satisfies Omit<LivePageDeps, "store">;
  mountedPage?.dispose();
  const page = (mountedPage = mountLivePage(root, { store, ...deps }));
  const el = (name: string): HTMLButtonElement => {
    const found = root.querySelector<HTMLButtonElement>(`[data-ref="${name}"]`);
    if (found === null) throw new Error(`no ${name}`);
    return found;
  };
  /** What a person can see: hidden with everything it lies in. */
  const shows = (name: string): boolean =>
    el(name).closest("[hidden]") === null;
  /** The main button's name for a screen reader, the quieter one's words, and
   *  what stands there while it only waits; null for what is not there. */
  const control = () => ({
    main: shows("main") ? el("main").getAttribute("aria-label") : null,
    second: shows("second") ? el("second").textContent : null,
    wait: shows("wait") ? el("wait").textContent : null,
  });
  const prepare = (): void => {
    store.dispatch(A.opening());
    store.dispatch(A.opened({ pieces: 1 }));
    store.dispatch(A.photoShown());
  };
  const train = (): void => {
    prepare();
    store.dispatch(A.splatShown(0));
    store.dispatch(A.stepped({ step: 1200, from: 0, until: 8000 }));
  };
  const settle = () => vi.advanceTimersByTimeAsync(1000);
  return {
    ...{ store, ...deps, page, el, shows, control, prepare, train, settle },
    saveEnds: async (how: boolean | Error) => {
      if (how instanceof Error) end.reject(how);
      else end.resolve(how);
      await vi.advanceTimersByTimeAsync(0);
    },
    words: () => `${el("words").textContent} / ${el("line").textContent}`,
    away: () => el("say").classList.contains("away"),
    ring: () => el("ring").getAttribute("stroke-dasharray"),
  };
}

describe("the control in each state", () => {
  // Why this test matters: this one button is all the person has to run it
  // with. Two that compete, or none, and the run cannot be held or saved.
  it("offers one main action, and the way on that fits", async () => {
    const p = mounted();
    expect(p.shows("knob")).toBe(false);
    p.prepare();
    expect(p.control()).toEqual({
      ...{ main: null, second: null, wait: "first look" },
    });
    p.store.dispatch(A.minutesLeft(3));
    expect(p.control().wait).toBe("first look\n3 min");
    p.store.dispatch(A.splatShown(0));
    expect(p.control().wait).toBe("");
    p.store.dispatch(A.stepped({ step: 1200, from: 0, until: 8000 }));
    // Nothing is measured yet: the ring and the way to hold it, no number.
    expect(p.control()).toEqual({ main: "Pause", second: null, wait: null });
    expect(p.el("main").textContent).toBe("");
    p.store.dispatch(A.minutesLeft(12));
    expect(p.control().main).toBe("Pause, about 12 min left");
    expect(p.el("main").textContent).toBe("12 min");

    p.el("main").click();
    expect(p.onPause).toHaveBeenCalledOnce();
    expect(p.control()).toEqual({
      ...{ main: "Continue", second: "Good enoughends it here", wait: null },
    });
    p.el("main").click();
    expect(p.onContinue).toHaveBeenCalledOnce();
    expect(p.control()).toMatchObject({ second: null });

    p.el("main").click();
    await p.settle();
    p.el("second").click();
    expect(p.onEnough).toHaveBeenCalledOnce();
    expect(p.control()).toEqual({
      ...{ main: null, second: null, wait: "Finishing" },
    });
    p.store.dispatch(A.ended(result));
    expect(p.control()).toEqual({ main: "Save", second: null, wait: null });
    expect(p.ring()).toBe("100.0 100");
  });

  // Why this test matters: "Good enough" opens under the thumb that pressed
  // "Pause". The second half of a double tap would end the run for good.
  it("does not take the second half of a double tap for Good enough", async () => {
    const p = mounted();
    p.train();
    p.el("main").click();
    await vi.advanceTimersByTimeAsync(300);
    p.el("second").click();
    expect(p.onEnough).not.toHaveBeenCalled();
    await p.settle();
    p.el("second").click();
    expect(p.onEnough).toHaveBeenCalledOnce();
  });

  // Why this test matters: in measurement mode the second button is there
  // before the tap: that tap turns "Pause" into "Good enough" under the same
  // finger, and the second half of a double tap would end the run for good.
  it("guards Good enough too where Pause was the second button before", async () => {
    const p = mounted();
    p.store.dispatch(A.arSupported(true));
    p.train();
    await p.settle();
    p.el("second").click();
    expect(p.onPause).toHaveBeenCalledOnce();
    expect(p.control().second).toMatch(/^Good enough/);
    await vi.advanceTimersByTimeAsync(300);
    p.el("second").click();
    expect(p.onEnough).not.toHaveBeenCalled();
    await p.settle();
    p.el("second").click();
    expect(p.onEnough).toHaveBeenCalledOnce();
  });

  // Why this test matters: after a failure the splat in the picture is all
  // that is left; and a Save that gives nothing would be a lie.
  it("offers Save after a failure only where a splat was shown", () => {
    const p = mounted();
    p.train();
    p.store.dispatch(A.failed("The card gave up."));
    expect(p.shows("knob")).toBe(false);
    expect(p.words()).toMatch(/The card gave up/);
    const q = mounted();
    q.train();
    q.store.dispatch(A.splatShown(500));
    q.store.dispatch(A.failed("The card gave up."));
    expect(q.control()).toEqual({ main: "Save", second: null, wait: null });
  });

  // Why this test matters: the measurement is started by hand on a tap, and
  // whoever cannot start it must still be able to end the run.
  it("offers the AR test in measurement mode, and Pause beside it", () => {
    const p = mounted();
    p.store.dispatch(A.arSupported(true));
    p.train();
    expect(p.control()).toMatchObject({
      ...{ main: "Start AR", second: "Pausewithout AR" },
    });
    p.el("main").click();
    expect(p.onAr).toHaveBeenCalledOnce();
    p.store.dispatch(A.arRequested());
    expect(p.control()).toMatchObject({ main: "Starting", second: null });
    expect(p.el("main").disabled).toBe(true);
    p.store.dispatch(A.arStarted(0));
    expect(p.shows("overlay")).toBe(true);
    const part = { fps: 30, losses: 1, stepsPerS: 0 } as never;
    p.store.dispatch(A.arMeasured({ result: part, at: 1, early: true }));
    p.store.dispatch(A.arEnded());
    expect(p.shows("overlay")).toBe(false);
    expect(p.el("results").textContent).toMatch(/30\.0 pictures a second/);
    expect(p.control()).toMatchObject({ main: "Pause", second: null });
  });
});

describe("the card of words", () => {
  // Why this test matters: it covers the picture, so it has to go; and it is
  // the only place that says the page must stay open, so it has to come back.
  it("fades while it trains, and comes back when it is needed", async () => {
    const p = mounted();
    p.train();
    const read = () => vi.advanceTimersByTimeAsync(9500);
    expect(p.away()).toBe(false);
    await read();
    expect(p.away()).toBe(true);
    // Each batch of steps draws the page; that alone is no news.
    p.store.dispatch(A.stepped({ step: 1300, from: 0, until: 8000 }));
    expect(p.away()).toBe(true);

    document.dispatchEvent(new Event("visibilitychange"));
    expect(p.away()).toBe(false);
    await read();
    expect(p.away()).toBe(true);

    const touch = (type: string, clientX: number) =>
      p.page.view.dispatchEvent(new MouseEvent(type, { clientX }));
    touch("pointerdown", 100);
    touch("pointerup", 180);
    expect(p.away()).toBe(true);
    touch("pointerdown", 100);
    touch("pointerup", 103);
    expect(p.away()).toBe(false);
    await read();
    expect(p.away()).toBe(true);

    p.store.dispatch(A.paused());
    expect(p.away()).toBe(false);
    await read();
    expect(p.away()).toBe(false);
  });

  // Why this test matters: a timer or a listener left behind would touch a
  // page that is gone.
  it("leaves nothing behind", () => {
    const p = mounted();
    p.train();
    p.page.dispose();
    expect(vi.getTimerCount()).toBe(0);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("saving", () => {
  const ended = () => {
    const p = mounted();
    p.train();
    p.store.dispatch(A.ended(result));
    return p;
  };

  // Why this test matters: packing takes seconds. Without a word the button
  // looks dead, and a second tap would save the file twice.
  it("says that it saves, takes no second tap, and says when it is done", async () => {
    const p = ended();
    p.el("main").click();
    expect(p.control().main).toBe("Saving");
    expect(p.el("main").disabled).toBe(true);
    p.el("main").click();
    expect(p.onSave).toHaveBeenCalledOnce();
    await p.saveEnds(true);
    expect(p.control().main).toBe("Save again");
    expect(p.el("main").disabled).toBe(false);
    expect(p.words()).toMatch(/^Saved/);
  });

  // Why this test matters: the splat is on no other place of the device; a
  // failure nobody is told of is a lost splat.
  it("says that it failed and can be tried again", async () => {
    const p = ended();
    p.el("main").click();
    await p.saveEnds(new Error("no room"));
    expect(p.words()).toMatch(/did not work/);
    expect(p.control().main).toBe("Save");
    p.el("main").click();
    await p.saveEnds(true);
    expect(p.words()).toMatch(/^Saved/);
  });

  // Why this test matters: closing the browser's dialog saves nothing, so the
  // page must claim neither a file nor a fault.
  it("says nothing when the person closed the dialog", async () => {
    const p = ended();
    p.el("main").click();
    await p.saveEnds(false);
    expect(p.words()).toMatch(/^Your splat is ready/);
    expect(p.el("main").disabled).toBe(false);
  });
});
