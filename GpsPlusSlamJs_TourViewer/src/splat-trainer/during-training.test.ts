/**
 * Why these tests matter: a computer that goes to sleep, or a phone whose
 * screen turns off, stops the training for good while the page still says
 * "Training". The lock has to be there for every stretch, and it has to be
 * gone on every way a run ends, or the page drains a battery for nothing.
 */
import { describe, expect, it } from "vitest";

import { guardRun } from "../run-guard.js";
import { fakeGuardEnv } from "../test-support/fake-guard-env.js";
import {
  finishCurrent,
  finishSharper,
  judged,
  storeAt,
} from "../test-support/splat-trainer-fixtures.js";
import { duringTraining, type TrainingEnd } from "./during-training.js";
import {
  currentWindow,
  trainerPageActions as A,
} from "./trainer-page-slice.js";

const settle = () => new Promise((r) => setTimeout(r, 0));

function setup(stretches = 3) {
  const page = fakeGuardEnv();
  const store = storeAt(stretches, "gpu");
  const ends: TrainingEnd[] = [];
  const dispose = duringTraining(store, () => {
    const guard = guardRun(page.e);
    return (why) => {
      ends.push(why);
      guard.end();
    };
  });
  return { page, store, ends, dispose };
}

async function training(stretches = 3) {
  const t = setup(stretches);
  t.store.dispatch(A.trainingStarted());
  await settle();
  return t;
}

describe("duringTraining with the wake lock", () => {
  // Why: a sharper version takes several times as long as the first, so a
  // screen that turns off is the likeliest way to lose it.
  it("holds it for the sharper versions too, and tells how they ended", async () => {
    const { page, store, ends } = await training(2);
    finishCurrent(store);
    finishCurrent(store, "poor");
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    await settle();
    expect(page.held()).toBe(1);
    store.dispatch(A.sharperStopped());
    store.dispatch(A.sharperAsked({ ids: ["w0"] }));
    finishSharper(store);
    await settle();
    expect(page.held()).toBe(0);
    expect(ends).toEqual(["done", "stopped", "done"]);
  });

  it("takes the lock when training starts, not before", async () => {
    const { page, store } = setup();
    await settle();
    expect(page.requests()).toBe(0);
    store.dispatch(A.trainingStarted());
    await settle();
    expect(page.held()).toBe(1);
  });

  it("keeps the one lock from stretch to stretch and lets go after the last", async () => {
    const { page, store, ends } = await training(3);
    finishCurrent(store);
    finishCurrent(store);
    await settle();
    expect(page.held()).toBe(1);
    expect(page.requests()).toBe(1);
    finishCurrent(store);
    await settle();
    expect(page.held()).toBe(0);
    expect(ends).toEqual(["done"]);
  });

  it("takes it again when the page was hidden and comes back", async () => {
    const { page } = await training();
    page.flip("hidden");
    expect(page.held()).toBe(0);
    page.flip("visible");
    await settle();
    expect(page.held()).toBe(1);
    expect(page.requests()).toBe(2);
  });

  it("lets go on stop and takes it again on continue", async () => {
    const { page, store, ends } = await training();
    store.dispatch(A.stopAsked());
    store.dispatch(A.stopConfirmed({ id: "w0" }));
    await settle();
    expect(page.held()).toBe(0);
    expect(ends).toEqual(["stopped"]);
    store.dispatch(A.continued());
    await settle();
    expect(page.held()).toBe(1);
  });

  // Why: with the stop dialog open a finished stretch starts no next one;
  // nothing trains until the person answers, and that can take hours.
  it("lets go while the next stretch waits for an answer", async () => {
    const { page, store, ends } = await training();
    store.dispatch(A.stopAsked());
    finishCurrent(store);
    await settle();
    expect(page.held()).toBe(0);
    expect(ends).toEqual(["waiting"]);
    store.dispatch(A.stopDismissed());
    await settle();
    expect(page.held()).toBe(1);
  });

  it("lets go when the last stretch fails", async () => {
    const { page, store } = await training(1);
    const cur = currentWindow(store.getState());
    store.dispatch(
      A.windowFinished({
        id: cur?.id ?? "",
        attempt: 1,
        outcome: "gpu-lost",
        metrics: null,
        judgement: judged("poor"),
        trainingS: 5,
      }),
    );
    await settle();
    expect(page.held()).toBe(0);
  });

  it("lets go when the page is left, once", async () => {
    const { page, store, ends, dispose } = await training();
    dispose();
    dispose();
    await settle();
    expect(page.held()).toBe(0);
    expect(page.listeners.size).toBe(0);
    finishCurrent(store);
    expect(ends).toEqual(["left"]);
  });
});
