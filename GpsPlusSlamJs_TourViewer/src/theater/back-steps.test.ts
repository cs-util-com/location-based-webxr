/**
 * Why these tests matter: the back gesture is how a person leaves
 * anything. One that leaves the page instead of the sheet on top takes the
 * play from under the finger, and one that is out of step needs two swipes,
 * or closes two things at once.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createBackSteps, type BackSteps } from "./back-steps";

/** A browser whose history says where it is only later. */
function browser() {
  const entries: unknown[] = ["the page before", null];
  let at = 1;
  let heard: (event: PopStateEvent) => void = () => undefined;
  let waiting: number[] = [];
  const arrive = (): void => {
    const [by, ...later] = waiting;
    waiting = later;
    if (by === undefined) return;
    at += by;
    heard({ state: entries[at] } as PopStateEvent);
    arrive();
  };
  return {
    page: {
      addEventListener: ((_: string, hear: typeof heard) =>
        void (heard = hear)) as unknown as Window["addEventListener"],
      history: {
        get state() {
          return entries[at];
        },
        pushState(state: unknown) {
          at += 1;
          entries.splice(at, Infinity, state);
        },
        go: (by = 0) => void waiting.push(by),
      },
    },
    arrive,
    /** A person swipes. */
    swipe(by = -1) {
      waiting.push(by);
      arrive();
    },
    /** A person swipes while the browser is on its way: it tells of both as
     *  of one step. */
    join() {
      waiting = [waiting.reduce((sum, by) => sum + by, -1)];
      arrive();
    },
    /** How many steps back leave the page. */
    left: () => at,
  };
}

let tab: ReturnType<typeof browser>;
let open: number;
let steps: BackSteps;
let isStuck: boolean;
/** That what ran is over, and then that the layer is closed. */
let isToldTwice: boolean;
const show = (layers: number): void => {
  open = layers;
  steps.follow(open);
};
beforeEach(() => {
  tab = browser();
  isStuck = false;
  isToldTwice = false;
  open = 0;
  steps = createBackSteps(
    tab.page,
    () => {
      if (isToldTwice) show(open);
      if (!isStuck) show(open - 1);
    },
    new AbortController().signal,
  );
});

describe("the back gesture", () => {
  it("closes one layer after the other, and then leaves", () => {
    show(1);
    show(3);
    expect(tab.left()).toBe(4);
    for (const left of [2, 1, 0]) {
      tab.swipe();
      expect(open).toBe(left);
    }
    expect(tab.left()).toBe(1);
  });

  it("closes as many as a long one goes back", () => {
    show(3);
    tab.swipe(-2);
    expect(open).toBe(1);
  });

  it("is in step after a button closed a layer", () => {
    show(2);
    show(1);
    tab.arrive();
    expect(tab.left()).toBe(2);
    tab.swipe();
    expect(open).toBe(0);
  });

  it("is in step when one closes and another opens at once", () => {
    show(2);
    show(1);
    show(2);
    // Only now the browser has gone back.
    tab.arrive();
    expect(open).toBe(2);
    expect(tab.left()).toBe(3);
  });

  it("closes one more when a gesture joins the page on its own way back", () => {
    // Why this test matters: a sheet that is put away takes its entry with it
    // a moment later. A swipe within it arrived as one long step, which was
    // taken for the page's own, and the layer stayed.
    show(2);
    show(1);
    tab.join();
    expect(open).toBe(0);
    expect(tab.left()).toBe(1);
    // Nor does it close one that has opened in the meantime and one more.
    show(2);
    show(1);
    show(2);
    tab.join();
    tab.arrive();
    expect(open).toBe(1);
    expect(tab.left()).toBe(2);
  });

  it("does not close what cannot be closed now", () => {
    show(1);
    isStuck = true;
    tab.swipe();
    expect(open).toBe(1);
    expect(tab.left()).toBe(2);
    isStuck = false;
    tab.swipe();
    expect(open).toBe(0);
  });

  it("asks nothing of the history when the page tells of one step twice", () => {
    // Why this test matters: an entry that is pushed and gone back over again
    // takes the browser a moment. A second swipe within it was lost.
    show(3);
    let asked = 0;
    const { history } = tab.page;
    const { pushState, go } = history;
    history.pushState = (state) => void ((asked += 1), pushState(state));
    history.go = (by) => void ((asked += 1), go(by));
    isToldTwice = true;
    tab.swipe();
    tab.swipe();
    expect(open).toBe(1);
    expect(asked).toBe(0);
    // It listens again afterwards.
    show(0);
    expect(asked).toBe(1);
  });

  it("goes to no layer that is closed by going forward", () => {
    show(1);
    tab.swipe();
    tab.swipe(1);
    expect(open).toBe(0);
    expect(tab.left()).toBe(1);
  });

  it("begins at the page itself after a reload within a layer", () => {
    show(2);
    const { signal } = new AbortController();
    steps = createBackSteps(tab.page, () => show(open - 1), signal);
    tab.arrive();
    expect(tab.left()).toBe(1);
  });
});
