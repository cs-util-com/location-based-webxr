// @vitest-environment jsdom
import { configureStore } from "@reduxjs/toolkit";
import { describe, expect, it, vi } from "vitest";

import { mountLivePage } from "./live-page.js";
import { liveActions as A, liveReducer } from "./live-slice.js";
import type { RoundResult } from "./live-trainer.js";

const result = (round: number, heldOutDb = 21): RoundResult => ({
  ...{ round, step: round * 3000, splats: 10, heldOutDb, atCameraDb: 25 },
  photosUsed: 20,
  speed: { rest: { steps: 1, s: 1 }, moving: { steps: 0, s: 0 } },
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
  const onSave = vi.fn(
    () =>
      new Promise<boolean>((resolve, reject) => (end = { resolve, reject })),
  );
  const onContinue = vi.fn();
  mountLivePage(root, {
    ...{ store, onSave, onContinue },
    ...{ onFile() {}, onAr() {}, onHome() {}, onCopyLog() {} },
  });
  const button = (name: string): HTMLButtonElement => {
    const el = root.querySelector<HTMLButtonElement>(`[data-ref="${name}"]`);
    if (el === null) throw new Error(`no ${name}`);
    return el;
  };
  /** What a person can see: hidden with everything it lies in. */
  const shows = (name: string): boolean =>
    button(name).closest("[hidden]") === null;
  const train = (): void => {
    store.dispatch(A.opening());
    store.dispatch(A.opened({ pieces: 1 }));
    store.dispatch(A.photoShown());
    store.dispatch(A.stepped({ step: 1200, from: 0, until: 3000 }));
  };
  return {
    ...{ store, onSave, onContinue, button, shows, train },
    saveEnds: async (how: boolean | Error) => {
      if (how instanceof Error) end.reject(how);
      else end.resolve(how);
      await Promise.resolve();
      await Promise.resolve();
    },
    side: () => root.querySelector('[data-ref="side"]')?.textContent ?? "",
  };
}

describe("the buttons at the end of a round", () => {
  // Why this test matters: Continue during a round would ask for steps that
  // are already being made, and before the first round there is nothing to save.
  it("shows Continue and Save only once a round is over", () => {
    const p = mounted();
    expect([p.shows("more"), p.shows("save")]).toEqual([false, false]);
    p.train();
    expect([p.shows("more"), p.shows("save")]).toEqual([false, false]);
    p.store.dispatch(A.roundEnded(result(1)));
    expect([p.shows("more"), p.shows("save")]).toEqual([true, true]);
    p.button("more").click();
    expect(p.onContinue).toHaveBeenCalledOnce();
    p.store.dispatch(A.continued());
    expect([p.shows("more"), p.shows("save")]).toEqual([false, false]);
  });

  // Why this test matters: after a failure the kept splat is all that is left,
  // and there is no trainer that could go on.
  it("offers only Save after a failure, and nothing where no round was kept", () => {
    const p = mounted();
    p.train();
    p.store.dispatch(A.failed("The card gave up."));
    expect([p.shows("more"), p.shows("save")]).toEqual([false, false]);
    const q = mounted();
    q.train();
    q.store.dispatch(A.roundEnded(result(1)));
    q.store.dispatch(A.failed("The card gave up."));
    expect([q.shows("more"), q.shows("save")]).toEqual([false, true]);
  });
});

describe("saving", () => {
  const rested = () => {
    const p = mounted();
    p.train();
    p.store.dispatch(A.roundEnded(result(1)));
    return p;
  };

  // Why this test matters: packing takes seconds. Without a word the button
  // looks dead, and a second tap would save the file twice.
  it("says that it saves, takes no second tap, and says when it is done", async () => {
    const p = rested();
    const save = p.button("save");
    save.click();
    expect(save.textContent).toBe("Saving");
    expect(save.disabled).toBe(true);
    save.click();
    expect(p.onSave).toHaveBeenCalledOnce();
    await p.saveEnds(true);
    expect([save.textContent, save.disabled]).toEqual(["Save", false]);
    expect(p.side()).toMatch(/is saved/);
  });

  // Why this test matters: the splat is on no other place of the device; a
  // failure nobody is told of is a lost splat.
  it("says that it failed and can be tried again", async () => {
    const p = rested();
    p.button("save").click();
    await p.saveEnds(new Error("no room"));
    expect(p.side()).toMatch(/did not work/);
    expect(p.button("save").disabled).toBe(false);
    p.button("save").click();
    await p.saveEnds(true);
    expect(p.side()).toMatch(/is saved/);
  });

  // Why this test matters: closing the browser's dialog saves nothing, so the
  // page must claim neither a file nor a fault.
  it("says nothing when the person closed the dialog", async () => {
    const p = rested();
    p.button("save").click();
    await p.saveEnds(false);
    expect(p.side()).toBe("");
    expect(p.button("save").disabled).toBe(false);
  });
});
