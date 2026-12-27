/**
 * Why these tests matter: the back gesture is how a person leaves
 * anything. One that leaves the page instead of the sheet on top takes the
 * play from under the finger, and one that is out of step needs two swipes,
 * or closes two things at once.
 */
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import { createBackSteps, type BackSteps } from "./back-steps";

/** A browser whose history says where it is only later. */
function browser() {
  const entries: unknown[] = ["the page before", null];
  let at = 1;
  let heard: (event: PopStateEvent) => void = () => undefined;
  let waiting: number[] = [];
  const arriveOnce = (): void => {
    const [by, ...later] = waiting;
    waiting = later;
    // There is nothing to go forward to.
    if (by === undefined || at + by >= entries.length) return;
    at += by;
    heard({ state: entries[at] } as PopStateEvent);
  };
  const arrive = (): void => {
    while (waiting.length > 0) arriveOnce();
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
    arriveOnce,
    /** What it was asked to do is forgotten for the next step. */
    forget: () => void (waiting = []),
    isOnItsWay: () => waiting.length > 0,
    /** A person goes back or forward before the browser is on its way. */
    overtake(by: number) {
      waiting = [by, ...waiting];
      arriveOnce();
    },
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

  it("stays on the page when somebody goes forward on its own way back", () => {
    // Why this test matters: the page then went back once more than it had
    // layers, and with that away from the play.
    show(2);
    tab.swipe();
    show(0);
    tab.overtake(1);
    tab.arrive();
    expect(open).toBe(0);
    expect(tab.left()).toBe(1);
  });

  it("is in step after the next one where a browser drops its own way for that", () => {
    show(2);
    tab.swipe();
    show(0);
    tab.forget();
    tab.swipe(1);
    tab.swipe();
    expect(open).toBe(0);
    expect(tab.left()).toBe(1);
  });

  it("is in step in the end, whoever goes forward meanwhile", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.record({
              is: fc.constant("open" as const),
              n: fc.nat({ max: 3 }),
            }),
            fc.record({
              is: fc.constant("goes" as const),
              n: fc.constantFrom(-1, 1),
            }),
            fc.record({ is: fc.constant("arrives" as const) }),
          ),
        ),
        (events) => {
          tab = browser();
          open = 0;
          const { signal } = new AbortController();
          steps = createBackSteps(tab.page, () => show(open - 1), signal);
          for (const event of events) {
            if (event.is === "open") show(event.n);
            else if (event.is === "arrives") tab.arriveOnce();
            // Going back with no layer leaves the page, as it should.
            else if (event.n > 0 || (open > 0 && !tab.isOnItsWay())) {
              tab.overtake(event.n);
            }
            expect(tab.left()).toBeGreaterThan(0);
          }
          tab.arrive();
          expect(tab.left()).toBe(open + 1);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("begins at the page itself after a reload within a layer", () => {
    show(2);
    const { signal } = new AbortController();
    steps = createBackSteps(tab.page, () => show(open - 1), signal);
    tab.arrive();
    expect(tab.left()).toBe(1);
  });
});
