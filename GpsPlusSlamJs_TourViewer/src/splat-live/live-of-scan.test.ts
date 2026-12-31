/**
 * Why these tests matter: a run made from a scan of this phone decides when the
 * browser's copy of that scan is deleted, and whether a scan may take the place
 * of a splat. Both could cost a person's work.
 */
import { configureStore } from "@reduxjs/toolkit";
import { describe, expect, it, vi } from "vitest";

import { keptBed } from "../test-support/kept-run-bed.js";
import { idle, keeperIn, LIVE_DIR } from "../test-support/live-run-bed.js";
import { runSplat, runStart } from "../test-support/live-run-bed.js";
import { settled, visit } from "../test-support/live-visit-bed.js";
import {
  canOpen,
  canStartNext,
  liveActions as A,
  liveReducer,
} from "./live-slice.js";

const result = {
  ...{ step: 8000, splats: 9, heldOutDb: 21, atCameraDb: 25, photosUsed: 5 },
  speed: { steps: 1, s: 1, restedS: 0 },
};

/** A run of this visit that is over. */
function over() {
  const store = configureStore({ reducer: liveReducer });
  for (const a of [
    A.opening({ scan: "one" }),
    A.opened({ pieces: 1 }),
    A.stepped({ step: 9, from: 0, until: 8000 }),
    A.splatShown(9),
    A.ended(result),
  ])
    store.dispatch(a);
  return store;
}

describe("the next scan after a run", () => {
  // Why this test matters: a splat that is not in a file yet would be lost to a
  // tap that is only meant for the scan.
  it("takes its place only once all of it is saved", () => {
    const store = over();
    const start = () => {
      store.dispatch(A.sortingStarted("scan"));
      store.dispatch(A.sorted("recording"));
      store.dispatch(A.opening({ scan: "two" }));
      return store.getState();
    };
    expect(canStartNext(store.getState())).toBe(false);
    expect(start()).toMatchObject({ phase: "ended", scan: "one" });
    store.dispatch(A.saveChanged("saving"));
    expect(start()).toMatchObject({ phase: "ended", scan: "one" });
    store.dispatch(A.saveChanged("saved"));
    expect(canStartNext(store.getState())).toBe(true);
    // No other file has this way.
    expect(canOpen(store.getState())).toBe(false);
    store.dispatch(A.opening());
    expect(store.getState().scan).toBe("one");
    // It is in a file, so nothing of it is left here to speak of.
    expect(start()).toMatchObject({
      ...{ phase: "reading", scan: "two", earlier: "none", kept: null },
    });
  });

  // Why this test matters: a scan whose copy turns out to be no recording must
  // not take the saved splat, which is still in the picture, off the page.
  it("leaves the picture and its save when it cannot be opened", () => {
    const store = over();
    store.dispatch(A.saveChanged("saving"));
    store.dispatch(A.saveChanged("saved"));
    store.dispatch(A.sortingStarted("scan"));
    store.dispatch(A.turnedAway({ head: "No", body: [] }));
    expect(store.getState()).toMatchObject({ phase: "ended", save: "saved" });
  });

  // Why this test matters: a refused scan is offered again; a run that is not
  // there must not count as made from it.
  it("is not taken for the run's once the recording is refused", () => {
    const store = configureStore({ reducer: liveReducer });
    store.dispatch(A.opening({ scan: "one" }));
    expect(store.getState().scan).toBe("one");
    store.dispatch(A.refused({ head: "No", body: [] }));
    expect(store.getState().scan).toBeNull();
  });
});

describe("the scan of a stored run", () => {
  // Why this test matters: without it the page would offer the scan of the very
  // splat it shows as a new one, and never let its copy go.
  it("is known again after the page died, and let go at the whole save", async () => {
    const bed = keptBed(LIVE_DIR);
    const first = await settled(visit(bed));
    await first.open("walk.zip", 6, "one");
    await first.splat(500);
    await first.dies();
    const scanDone = vi.fn(() => Promise.resolve());
    const back = await settled(visit(bed, { scanDone }));
    expect(back.store.getState()).toMatchObject({
      ...{ phase: "returned", scan: "one" },
    });
    back.run.goodEnough();
    await idle();
    expect(scanDone).not.toHaveBeenCalled();
    await back.run.pack();
    back.run.saved();
    await idle();
    expect(scanDone.mock.calls).toEqual([["one"]]);
    expect(await bed.keys()).toEqual([]);
  });

  // Why this test matters: the pieces that are still to come need the scan.
  it("is not let go by a save in the middle of a walk", async () => {
    const scanDone = vi.fn(() => Promise.resolve());
    const v = await settled(visit(keptBed(LIVE_DIR), { scanDone }));
    await v.open("walk.zip", 48, "one");
    v.run.choose("all");
    await idle();
    await v.end();
    await v.splat(500);
    v.run.pause();
    await v.run.pack();
    v.run.saved();
    await idle();
    expect(scanDone).not.toHaveBeenCalled();
  });

  // Why this test matters: the rest of the walk can be made only from the scan,
  // while the splat that is in a file needs no store any more.
  it("is not let go by the first piece of a long walk alone", async () => {
    const scanDone = vi.fn(() => Promise.resolve());
    const bed = keptBed(LIVE_DIR);
    const v = await settled(visit(bed, { scanDone }));
    await v.open("walk.zip", 48, "one");
    v.run.choose("first");
    await idle();
    await v.end();
    expect(v.store.getState().phase).toBe("ended");
    await v.run.pack();
    v.run.saved();
    await idle();
    expect(scanDone).not.toHaveBeenCalled();
    expect(await bed.keys()).toEqual([]);
  });

  // Why this test matters: a chosen file has no copy, and must not touch one.
  it("is none for a file the person chose", async () => {
    const scanDone = vi.fn(() => Promise.resolve());
    const v = await settled(visit(keptBed(LIVE_DIR), { scanDone }));
    await v.open("walk.zip");
    await v.end();
    await v.run.pack();
    v.run.saved();
    await idle();
    expect(v.store.getState().scan).toBeNull();
    expect(scanDone).not.toHaveBeenCalled();
  });
});

describe("a whole save", () => {
  // Why this test matters: the other way round a crash in between would leave a
  // scan that offers itself again although its splat is in a file.
  it("lets the scan go before the stored run", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const k = keeperIn(tab);
    await k.look();
    k.begin(runStart());
    k.splat(runSplat(500));
    await idle();
    let there: string[] = [];
    await k.saved(async () => void (there = await bed.keys()));
    expect(there).not.toEqual([]);
    expect(await bed.keys()).toEqual([]);
  });

  // Why this test matters: a copy that cannot be deleted must not keep the run,
  // which would come back as never saved.
  it("removes the run also where the scan stays", async () => {
    const bed = keptBed(LIVE_DIR);
    const k = keeperIn(bed.tab());
    await k.look();
    k.begin(runStart());
    k.splat(runSplat(500));
    await idle();
    await k.saved(() => Promise.reject(new Error("no")));
    expect(await bed.keys()).toEqual([]);
  });
});

describe("a run that another tab has", () => {
  // Why this test matters: a scan must not start by itself beside a run that is
  // made in another tab, so the page has to know of it, and hear of its end.
  it("is told of, and looked for again", async () => {
    const bed = keptBed(LIVE_DIR);
    const other = await settled(visit(bed));
    await other.open("walk.zip");
    await other.splat(500);
    const v = visit(bed);
    await vi.waitFor(
      () => expect(v.store.getState().earlier).toBe("held"),
      5000,
    );
    await other.dies();
    await v.run.lookAgain();
    expect(v.store.getState().phase).toBe("returned");
  });

  // Why this test matters: a second look while a run is there would put another
  // one in its place.
  it("is not looked for beside a run", async () => {
    const v = await settled(visit(keptBed(LIVE_DIR)));
    await v.open("walk.zip");
    const was = v.store.getState();
    await v.run.lookAgain();
    expect(v.store.getState()).toEqual(was);
  });
});
