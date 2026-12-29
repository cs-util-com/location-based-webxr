/**
 * Why these tests matter: a ring cell must never abort the refresh in flight
 * (that can be the centre's own first draw), and must never be lost either,
 * or the ring would stay half drawn until the user moves. Nor may it be asked
 * for without need. The pane state is what the browser suite waits on, so its
 * `ready` must mean that every wanted cell failed or is drawn.
 *
 * @see ring-follow-up.ts.md
 */

import { describe, expect, it } from "vitest";

import {
  busyThen,
  createRingFollowUp,
  createRingForestWatch,
  ringPaneState,
} from "./ring-follow-up.js";
import type { RingStatus } from "./worker/ring-cells.js";

/** A ring of six with `held` cells drawn or arrived and `failed` given up. */
const ringAt = (version: number, held: number, failed = 0): RingStatus => ({
  wanted: 6,
  held,
  failed,
  settled: held + failed === 6,
  version,
});

function harness() {
  let busy = false;
  let asked = 0;
  const shown: RingStatus[] = [];
  const owed: number[] = [];
  const followUp = createRingFollowUp({
    busy: () => busy,
    ask: () => {
      asked += 1;
    },
    show: (status, left) => {
      shown.push(status);
      owed.push(left);
    },
  });
  return {
    followUp,
    shown,
    owed,
    setBusy(value: boolean) {
      busy = value;
      followUp.busyChanged(value);
    },
    asked: () => asked,
  };
}

describe("createRingFollowUp", () => {
  it("asks at once when nothing runs", () => {
    const h = harness();
    h.followUp.changed(ringAt(1, 1));
    expect(h.asked()).toBe(1);
    // The cell is not drawn yet, so the pane must not count it.
    expect(h.shown).toEqual([]);
  });

  it("holds notices during a refresh and answers them once when it ends", () => {
    const h = harness();
    h.setBusy(true);
    h.followUp.changed(ringAt(1, 1));
    h.followUp.changed(ringAt(2, 2));
    expect(h.asked()).toBe(0);
    h.setBusy(false);
    expect(h.asked()).toBe(1);
    // Nothing held any more: the next end of a refresh starts none.
    h.setBusy(true);
    h.setBusy(false);
    expect(h.asked()).toBe(1);
  });

  it("asks once more when the last missing cell is given up", () => {
    // Why this test matters: the details near the camera are built when no
    // neighbour is on its way any more. With a failed one at the end nothing
    // new arrives, and without the question they would never come.
    const h = harness();
    h.followUp.drawn(ringAt(5, 5), 0);
    h.followUp.changed(ringAt(5, 5, 1));
    expect(h.asked()).toBe(1);
    h.followUp.drawn(ringAt(5, 5, 1), 0);
    h.followUp.changed(ringAt(5, 5, 1));
    expect(h.asked()).toBe(1);
    // Also when it is given up while a refresh runs.
    const later = harness();
    later.followUp.drawn(ringAt(5, 5), 0);
    later.setBusy(true);
    later.followUp.changed(ringAt(5, 5, 1));
    later.setBusy(false);
    expect(later.asked()).toBe(1);
  });

  it("asks nothing for a cell the running refresh knew after all", () => {
    // Why this test matters: a pass that starts after the cell arrived plans
    // the city with it, and its reply says whether the cell is still owed.
    const h = harness();
    h.setBusy(true);
    h.followUp.changed(ringAt(1, 1));
    h.followUp.drawn(ringAt(1, 1), 0);
    h.setBusy(false);
    expect(h.asked()).toBe(0);
    expect(h.shown).toEqual([ringAt(1, 1)]);
  });

  it("still asks when the running refresh knew only an earlier cell", () => {
    const h = harness();
    h.setBusy(true);
    h.followUp.changed(ringAt(1, 1));
    h.followUp.changed(ringAt(2, 2));
    h.followUp.drawn(ringAt(1, 1), 0);
    h.setBusy(false);
    expect(h.asked()).toBe(1);
  });

  it("shows a failed cell without asking, idle or busy, with what is still owed", () => {
    // Why this test matters: a failure changes nothing that is drawn, but it
    // can be what settles the ring, and an orbit waits for that.
    const h = harness();
    h.followUp.drawn(ringAt(5, 5), 2);
    h.followUp.changed(ringAt(5, 5, 1));
    expect(h.asked()).toBe(0);
    expect(h.owed).toEqual([2, 2]);
    expect(h.shown.at(-1)).toEqual(ringAt(5, 5, 1));
    expect(h.shown.at(-1)?.settled).toBe(true);
    h.setBusy(true);
    h.followUp.changed(ringAt(5, 5, 1));
    h.setBusy(false);
    expect(h.asked()).toBe(0);
  });

  it("does not show the ring settled by a failure before the cell that came first is drawn", () => {
    // Why this test matters: `data-ring` says `ready` once every cell is
    // DRAWN or failed. A failure that settles the ring while an arrived cell
    // still waits for its pass would start the orbit on a half-drawn city.
    const h = harness();
    h.followUp.drawn(ringAt(4, 4), 0);
    h.setBusy(true);
    h.followUp.changed(ringAt(5, 5));
    h.followUp.changed(ringAt(5, 5, 1));
    expect(h.shown.some(({ settled }) => settled)).toBe(false);
    h.setBusy(false);
    expect(h.asked()).toBe(1);
    h.followUp.drawn(ringAt(5, 5, 1), 0);
    expect(h.shown.at(-1)?.settled).toBe(true);
  });

  it("shows nothing before the first pass is drawn", () => {
    // Why this test matters: a ring that fails whole while the centre still
    // loads has version 0, like a drawn scene without a ring cell. Taken for
    // drawn, it would release the orbit over an empty scene.
    const h = harness();
    h.setBusy(true);
    h.followUp.changed(ringAt(0, 0, 6));
    expect(h.shown).toEqual([]);
    h.followUp.drawn(ringAt(0, 0, 6), 0);
    h.setBusy(false);
    expect(h.asked()).toBe(0);
    expect(h.shown).toEqual([ringAt(0, 0, 6)]);
  });
});

describe("busyThen", () => {
  it("leaves the page busy when the end of a refresh starts the held follow-up", () => {
    // Why this test matters: the follow-up refresh starts inside the call
    // that ends the previous one, and sets the page busy before that call
    // returns. If the outer call showed idle after it, the status dot and
    // the info button would say "done" while the follow-up still runs.
    const shown: boolean[] = [];
    let busy = false;
    const held: { followUp?: ReturnType<typeof createRingFollowUp> } = {};
    const setBusy = busyThen(
      (value) => {
        busy = value;
        shown.push(value);
      },
      (value) => held.followUp?.busyChanged(value),
    );
    const followUp = createRingFollowUp({
      busy: () => busy,
      // The refresh reports busy synchronously, as `latestOnly` does.
      ask: () => setBusy(true),
      show: () => undefined,
    });
    held.followUp = followUp;
    setBusy(true);
    followUp.changed(ringAt(1, 1));
    setBusy(false);
    expect(shown.at(-1)).toBe(true);
    expect(busy).toBe(true);
  });
});

describe("ringPaneState", () => {
  it("is ready only when the ring settled and no cell is owed, and counts held of wanted", () => {
    expect(ringPaneState(ringAt(4, 4), 0)).toEqual({
      ring: "loading",
      cells: "4/6",
    });
    // Every cell arrived, two are not drawn yet.
    expect(ringPaneState(ringAt(5, 5, 1), 2).ring).toBe("loading");
    expect(ringPaneState(ringAt(5, 5, 1), 0)).toEqual({
      ring: "ready",
      cells: "5/6",
    });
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
