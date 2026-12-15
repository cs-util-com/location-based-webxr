/**
 * Why these tests matter: a ring cell's redraw must never abort the refresh
 * in flight (that can be the centre's own first draw), and must never be
 * lost either, or the ring would stay half drawn until the user moves. The
 * pane state is what the browser suite waits on, so its `ready` must mean
 * every wanted cell is settled.
 *
 * @see ring-follow-up.ts.md
 */

import { describe, expect, it } from "vitest";

import {
  busyWithRingFollowUp,
  createRingFollowUp,
  createRingForestWatch,
  ringPaneState,
} from "./ring-follow-up.js";

function harness() {
  let busy = false;
  let refreshes = 0;
  const followUp = createRingFollowUp({
    busy: () => busy,
    refresh: () => {
      refreshes += 1;
    },
  });
  return {
    followUp,
    setBusy(value: boolean) {
      busy = value;
      followUp.busyChanged(value);
    },
    refreshes: () => refreshes,
  };
}

describe("createRingFollowUp", () => {
  it("refreshes at once when nothing runs", () => {
    const h = harness();
    h.followUp.changed();
    expect(h.refreshes()).toBe(1);
  });

  it("holds notices during a refresh and answers them once when it ends", () => {
    const h = harness();
    h.setBusy(true);
    h.followUp.changed();
    h.followUp.changed();
    expect(h.refreshes()).toBe(0);
    h.setBusy(false);
    expect(h.refreshes()).toBe(1);
    // Nothing held any more: the next end of a refresh starts none.
    h.setBusy(true);
    h.setBusy(false);
    expect(h.refreshes()).toBe(1);
  });
});

describe("busyWithRingFollowUp", () => {
  it("leaves the page busy when the end of a refresh starts the held follow-up", () => {
    // Why this test matters: the follow-up refresh starts inside the call
    // that ends the previous one, and sets the page busy before that call
    // returns. If the outer call showed idle after it, the status dot and
    // the info button would say "done" while the follow-up still runs.
    const shown: boolean[] = [];
    let busy = false;
    const held: { followUp?: ReturnType<typeof createRingFollowUp> } = {};
    const setBusy = busyWithRingFollowUp(
      (value) => {
        busy = value;
        shown.push(value);
      },
      () => held.followUp,
    );
    const followUp = createRingFollowUp({
      busy: () => busy,
      // The refresh reports busy synchronously, as `latestOnly` does.
      refresh: () => setBusy(true),
    });
    held.followUp = followUp;
    setBusy(true);
    followUp.changed();
    setBusy(false);
    expect(shown.at(-1)).toBe(true);
    expect(busy).toBe(true);
  });
});

describe("ringPaneState", () => {
  it("is ready only when the ring settled, and counts held of wanted", () => {
    expect(
      ringPaneState({
        wanted: 6,
        held: 4,
        failed: 0,
        settled: false,
        featureCount: 10,
      }),
    ).toEqual({ ring: "loading", cells: "4/6" });
    expect(
      ringPaneState({
        wanted: 6,
        held: 5,
        failed: 1,
        settled: true,
        featureCount: 10,
      }),
    ).toEqual({ ring: "ready", cells: "5/6" });
  });
});

describe("createRingForestWatch", () => {
  it("counts only tiles whose latest reply waits on a cell inside the seven", () => {
    // Why this test matters: the browser suite reads this count to show
    // that the forests over the ring stop waiting once the ring is drawn; a
    // tile answered later, or one waiting only on a cell outside the seven,
    // must not count, or the suite would wait on a state that never comes.
    const watch = createRingForestWatch();
    const seven = new Set(["a", "b"]);
    watch.replied("t1", { status: "not-ready", missingCells: ["a"] }, seven);
    watch.replied("t2", { status: "not-ready", missingCells: ["z"] }, seven);
    watch.replied(
      "t3",
      { status: "not-ready", missingCells: ["z", "b"] },
      seven,
    );
    expect(watch.waitingInside(seven)).toBe(2);
    watch.replied("t1", { status: "outside-window" }, seven);
    expect(watch.waitingInside(seven)).toBe(1);
  });

  it("forgets a tile the layer stopped asking for once the seven move", () => {
    // Why this test matters: after a move the layer drops the tiles that
    // left its window without a further reply. Were their last `not-ready`
    // kept, a tile waiting on a cell that is now inside the new seven would
    // keep `data-ring-forests-waiting` above 0 for good.
    const watch = createRingForestWatch();
    const before = new Set(["a", "b"]);
    const after = new Set(["b", "c"]);
    watch.replied("t1", { status: "not-ready", missingCells: ["c"] }, before);
    expect(watch.waitingInside(before)).toBe(0);
    // The move: no further reply for t1, which waited on c, now inside.
    expect(watch.waitingInside(after)).toBe(0);
    // A tile the layer still wants asks again and is counted anew.
    watch.replied("t2", { status: "not-ready", missingCells: ["c"] }, after);
    expect(watch.waitingInside(after)).toBe(1);
  });
});
