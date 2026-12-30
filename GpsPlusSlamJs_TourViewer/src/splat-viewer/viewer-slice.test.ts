/**
 * Why these tests matter: these rules decide where a person stands. A slip
 * puts them in empty space, walks them through a wall where the tracking
 * jumped, or leaves them with no way back, and none of it throws.
 */
import { describe, expect, it } from "vitest";

import { splatViewActions as V } from "../splat-view/splat-view-slice.js";
import {
  FILE,
  viewerStore,
  walkStretch,
} from "../test-support/splat-viewer-fixtures.js";
import {
  beyond,
  goesByItself,
  hereOf,
  isAtEnd,
  mainActionOf,
  phaseOf,
  reachOf,
  runsOf,
  stripOf,
  viewerActions as A,
} from "./viewer-slice.js";

type Store = ReturnType<typeof viewerStore>;

/** Through a leap, as the page does it. */
function land(store: Store): void {
  expect(store.getState().leap).not.toBeNull();
  store.dispatch(A.leapCovered());
  store.dispatch(A.leapEnded());
}
const at = (store: Store): number => store.getState().atM;

const WITH_HOLE = [
  walkStretch(1),
  walkStretch(2, { splat: null }),
  walkStretch(3),
];
/** Two pieces: the tracking jumped 8 m between them, inside stretch 1. */
const JUMP = [
  { fromM: 0, toM: 12 },
  { fromM: 20, toM: 90 },
];

describe("a page with one button and a slider", () => {
  const free = A.freed({
    view: { position: [0, 0, 0], yaw: 0, pitch: 0 },
    pivotM: 1,
  });
  // Why: this one button is all there is to walk with. From wherever somebody
  // is, a tap on it has to go, and the next one to stop.
  it("plays from the walk, from off it, and from its end", () => {
    const store = viewerStore();
    const walks = () => goesByItself(store.getState());
    store.dispatch(A.playPressed());
    expect(walks()).toBe(true);
    store.dispatch(A.playPressed());
    expect(walks()).toBe(false);
    store.dispatch(free);
    store.dispatch(A.playPressed());
    expect(store.getState().free).toBeNull();
    expect(walks()).toBe(true);
    store.dispatch(A.slidTo(90));
    land(store);
    expect(walks()).toBe(false);
    expect(isAtEnd(store.getState())).toBe(true);
    store.dispatch(A.playPressed());
    land(store);
    expect(at(store)).toBe(0);
    expect(walks()).toBe(true);
  });

  // Why: the picture can be lost while somebody is off the walk. A tap on the
  // button before it is back asked for the walk, and got neither: the button
  // showed that it goes, and nothing moved.
  it("plays from off the walk also while the picture is made anew", () => {
    const store = viewerStore();
    store.dispatch(free);
    store.dispatch(A.stopped({ file: FILE, kind: "lost" }));
    store.dispatch(A.resumed());
    store.dispatch(A.playPressed());
    expect(store.getState().free).toBeNull();
    store.dispatch(V.stretchLoading({ file: FILE, number: 1 }));
    store.dispatch(V.stretchLoaded({ file: FILE, number: 1 }));
    store.dispatch(A.seen());
    store.dispatch(A.walkedBy(5));
    expect(at(store)).toBe(5);
  });

  // Why: a phone holds two stretches. The slider would stop at the end of
  // them, or show an empty place.
  it("slides to a place that is not loaded, behind the cover", () => {
    const store = viewerStore({ loaded: [1], keep: 1 });
    store.dispatch(A.slidTo(5));
    expect(at(store)).toBe(5);
    expect(store.getState().leap).toBeNull();
    store.dispatch(A.slidTo(50));
    store.dispatch(A.slidTo(70));
    expect(at(store)).toBe(5);
    store.dispatch(A.leapCovered());
    expect(at(store)).toBe(70);
    // The finger goes on while that place is still loading.
    store.dispatch(A.slidTo(40));
    store.dispatch(A.leapCovered());
    store.dispatch(A.leapEnded());
    expect(at(store)).toBe(40);
  });

  // Why: the camera glides to a place nearby. To one far off it would rush for
  // many seconds, and whoever touched the picture then would be somewhere else.
  it("leaps to a far place, also one that is loaded", () => {
    const store = viewerStore();
    store.dispatch(A.slidTo(64));
    expect(at(store)).toBe(0);
    land(store);
    expect(at(store)).toBe(64);
  });

  it("slides back to the walk, and never into a gap", () => {
    const store = viewerStore({ stretches: WITH_HOLE });
    store.dispatch(free);
    store.dispatch(A.slidTo(50));
    expect(store.getState().free).toBeNull();
    land(store);
    expect(at(store)).toBe(60);
  });

  // Why: the first tap on it also opens the walk; what was asked for must not
  // be lost while that takes a moment.
  it("begins where and how it was asked to", () => {
    const store = viewerStore({ from: { atM: 42, walking: true } });
    expect(at(store)).toBe(42);
    expect(goesByItself(store.getState())).toBe(true);
    const none = viewerStore({
      ...{ pieces: null, from: { atM: 42, walking: true } },
    });
    expect(goesByItself(none.getState())).toBe(false);
  });
});

describe("opening a walk", () => {
  it("starts where the walk starts, or at the stretch asked for", () => {
    expect(at(viewerStore())).toBe(0);
    expect(at(viewerStore({ startAt: 2 }))).toBe(30);
    expect(at(viewerStore({ startAt: 9 }))).toBe(0);
    // Without a line the first metre of a stretch is as far from the middle
    // of the one before it.
    expect(at(viewerStore({ startAt: 2, pieces: null }))).toBe(45);
  });

  it("starts at the first stretch that can be shown", () => {
    const stretches = [walkStretch(1, { splat: null }), walkStretch(2)];
    expect(at(viewerStore({ stretches }))).toBe(30);
    expect(at(viewerStore({ stretches, startAt: 1 }))).toBe(30);
  });

  it("orders the stretches along the walk", () => {
    const store = viewerStore({ stretches: [walkStretch(2), walkStretch(1)] });
    expect(store.getState().stretches.map((s) => s.number)).toEqual([1, 2]);
  });

  // Why: the picture is empty until the first stretch is drawn.
  it("shows the walk only once a frame held a stretch", () => {
    const store = viewerStore();
    expect(phaseOf(store.getState())).toBe("view");
    store.dispatch(A.opening({ file: "f2", name: "b.zip" }));
    expect(phaseOf(store.getState())).toBe("opening");
    store.dispatch(A.seen());
    expect(phaseOf(store.getState())).toBe("opening");
  });

  // Why: a file is read for a while, and another may be opened meanwhile.
  it("ignores what is said of a file that was replaced", () => {
    const store = viewerStore();
    store.dispatch(A.opening({ file: "f2", name: "b.zip" }));
    const now = store.getState();
    store.dispatch(A.stopped({ file: FILE, kind: "damaged" }));
    store.dispatch(
      A.opened({
        file: FILE,
        stretches: [walkStretch(1)],
        pieces: null,
        lineDamaged: false,
        startAt: null,
      }),
    );
    expect(store.getState()).toEqual(now);
  });
});

describe("walking", () => {
  it("moves along the line and never past its ends", () => {
    const store = viewerStore();
    store.dispatch(A.movedBy(5));
    expect(at(store)).toBe(5);
    store.dispatch(A.movedBy(-50));
    expect(at(store)).toBe(0);
    store.dispatch(A.movedBy(500));
    expect(at(store)).toBe(90);
    expect(isAtEnd(store.getState())).toBe(true);
  });

  it("waits at a stretch that is not loaded yet, and goes on once it is", () => {
    const store = viewerStore({ loaded: [1] });
    store.dispatch(A.walkStarted());
    store.dispatch(A.walkedBy(29));
    store.dispatch(A.walkedBy(5));
    expect(at(store)).toBeCloseTo(29.8, 6);
    expect(hereOf(store.getState())?.number).toBe(1);
    expect(store.getState().walking).toBe(true);
    store.dispatch(V.stretchLoading({ file: FILE, number: 2 }));
    store.dispatch(V.stretchLoaded({ file: FILE, number: 2 }));
    store.dispatch(A.walkedBy(5));
    expect(at(store)).toBeCloseTo(34.8, 6);
  });

  // Why: with room for one stretch the next one is loaded only when the
  // person is there. Waiting for it at the seam would never end.
  it.each([1, -1] as const)(
    "leaps over the seam when only one stretch is held: %d",
    (direction) => {
      const store = viewerStore({ keep: 1, loaded: [2], startAt: 2 });
      store.dispatch(A.movedBy(direction * 40));
      expect(store.getState().leap).not.toBeNull();
      store.dispatch(A.leapCovered());
      expect(hereOf(store.getState())?.number).toBe(2 + direction);
    },
  );

  // Why: with two held, the one behind the start of a stretch is let go for
  // the next one ahead and does not come while the person stands there.
  // Waiting for it, they could never walk back.
  it("goes back over the start of a stretch when the one before is not coming", () => {
    const store = viewerStore({ keep: 2, loaded: [2, 3], startAt: 2 });
    store.dispatch(A.movedBy(-0.5));
    expect(store.getState()).toMatchObject({ atM: 30, leap: null });
    store.dispatch(A.movedBy(-0.5));
    land(store);
    expect(hereOf(store.getState())?.number).toBe(1);
    expect(at(store)).toBeCloseTo(29.6, 6);
  });

  // Why: the one just left stays held for the first metres behind its seam.
  // Where the stretch is shorter than that, the next one does not come.
  it("goes on over a stretch too short for the next one to come", () => {
    const stretches = [
      walkStretch(1),
      walkStretch(2, { toM: 31.5 }),
      walkStretch(3, { fromM: 31.5 }),
    ];
    const store = viewerStore({ stretches, keep: 2, loaded: [1, 2] });
    store.dispatch(A.movedBy(40));
    expect(at(store)).toBeCloseTo(31.3, 6);
    store.dispatch(A.movedBy(1));
    land(store);
    expect(hereOf(store.getState())?.number).toBe(3);
  });

  // Why: a leap where the next stretch is about to be there would blink for
  // nothing.
  it.each([
    ["ahead", 1, [1, 2], 59.8],
    ["behind", -1, [3], 60],
  ] as const)(
    "waits for the one %s while it is on its way, however hard it is pushed",
    (_what, direction, loaded, end) => {
      const store = viewerStore({
        keep: 2,
        loaded,
        startAt: direction === 1 ? 2 : 3,
      });
      store.dispatch(A.movedBy(direction * 40));
      store.dispatch(A.movedBy(direction * 40));
      expect(at(store)).toBeCloseTo(end, 6);
      expect(store.getState().leap).toBeNull();
    },
  );

  it("stops walking by itself at the end, and when a hand takes over", () => {
    const store = viewerStore();
    store.dispatch(A.walkStarted());
    store.dispatch(A.walkedBy(200));
    store.dispatch(A.walkedBy(1));
    expect(store.getState().walking).toBe(false);
    store.dispatch(A.walkStarted());
    store.dispatch(A.movedBy(-3));
    expect(store.getState().walking).toBe(false);
    store.dispatch(A.walkedBy(1));
    expect(at(store)).toBe(87);
  });
});

describe("a gap", () => {
  // Why: where the tracking jumped nobody knows the way. The person is put
  // on the other side behind a cover and never led across.
  it("where the tracking jumped is leapt over, pushed on by hand", () => {
    const store = viewerStore({ pieces: JUMP });
    store.dispatch(A.movedBy(12.5));
    expect(at(store)).toBe(12);
    expect(store.getState().leap).toBeNull();
    store.dispatch(A.movedBy(0.5));
    expect(store.getState().leap).toMatchObject({ toM: 20, thenWalk: false });
    land(store);
    expect(at(store)).toBe(20);
    store.dispatch(A.movedBy(-1));
    land(store);
    expect(at(store)).toBe(12);
  });

  it("is leapt over by a walk that goes by itself, which then goes on", () => {
    for (const setup of [{ pieces: JUMP }, { stretches: WITH_HOLE }]) {
      const store = viewerStore(setup);
      store.dispatch(A.walkStarted());
      store.dispatch(A.walkedBy(40));
      expect(store.getState().walking).toBe(false);
      land(store);
      expect(store.getState().walking).toBe(true);
      store.dispatch(A.walkedBy(1));
      expect(at(store)).toBe("pieces" in setup ? 21 : 61);
    }
  });

  // Why: 30 m that are not there are worth a word; a swipe that went over
  // them without one would hide that they are missing.
  it("of a missing stretch is crossed by the button, not by a swipe", () => {
    const store = viewerStore({ stretches: WITH_HOLE });
    store.dispatch(A.movedBy(40));
    store.dispatch(A.movedBy(40));
    expect(store.getState().leap).toBeNull();
    expect(at(store)).toBeCloseTo(29.8, 6);
    expect(hereOf(store.getState())?.number).toBe(1);
    const next = beyond(store.getState(), 1);
    expect(next?.toM).toBe(60);
    expect(next?.missingM).toBeCloseTo(30, 6);
    expect(mainActionOf(store.getState())).toBe("cross");
    store.dispatch(A.mainActionTaken());
    land(store);
    expect(at(store)).toBe(60);
  });

  // Why: a stretch the person threw away while training is not listed in the
  // file at all. The walk still has that hole, and it is not a mere jump.
  it("is there where the file lists no stretch", () => {
    const stretches = [walkStretch(1), walkStretch(3)];
    const store = viewerStore({ stretches });
    store.dispatch(A.movedBy(40));
    store.dispatch(A.movedBy(40));
    expect(store.getState().leap).toBeNull();
    expect(beyond(store.getState(), 1)?.missingM).toBeCloseTo(30, 6);
    expect(
      stripOf(store.getState()).map((p) => [p.fromM, p.toM, p.look]),
    ).toEqual([
      [0, 30, "good"],
      [30, 60, "missing"],
      [60, 90, "good"],
    ]);
  });

  it("is made by a stretch that turns out to be damaged", () => {
    const store = viewerStore({ loaded: [1] });
    store.dispatch(V.stretchLoading({ file: FILE, number: 2 }));
    store.dispatch(
      V.stretchRefused({ file: FILE, number: 2, sentence: "No." }),
    );
    expect(runsOf(store.getState())).toEqual([
      { fromM: 0, toM: 29.8 },
      { fromM: 60, toM: 90 },
    ]);
  });

  it("does not stop a walk at a single photo between two pieces", () => {
    const pieces = [
      { fromM: 0, toM: 10 },
      { fromM: 14, toM: 14 },
      { fromM: 18, toM: 90 },
    ];
    expect(runsOf(viewerStore({ pieces }).getState())).toHaveLength(2);
    // Alone in its stretch it is the only place to see it from.
    const alone = [
      { fromM: 0, toM: 29 },
      { fromM: 40, toM: 40 },
    ];
    expect(runsOf(viewerStore({ pieces: alone }).getState())).toHaveLength(2);
  });
});

// Why: the file's metres are rounded to a centimetre, so two pieces can meet
// at the same one. A metre that belongs to both would hold the person there:
// each leap to the other piece would end in the one they came from.
describe("two pieces that touch at the same metre", () => {
  const pieces = [
    { fromM: 0, toM: 12 },
    { fromM: 12, toM: 90 },
  ];
  it("are crossed by a leap, there and back, by hand", () => {
    const store = viewerStore({ pieces });
    store.dispatch(A.movedBy(14));
    land(store);
    expect(at(store)).toBe(12);
    store.dispatch(A.movedBy(3));
    expect(at(store)).toBe(15);
    store.dispatch(A.movedBy(-5));
    land(store);
    expect(at(store)).toBeCloseTo(11.99, 6);
    store.dispatch(A.movedBy(-3));
    expect(at(store)).toBeCloseTo(8.99, 6);
  });

  it("do not hold a walk by itself, nor the button", () => {
    const store = viewerStore({ pieces });
    store.dispatch(A.walkStarted());
    store.dispatch(A.walkedBy(20));
    land(store);
    store.dispatch(A.walkedBy(20));
    expect(at(store)).toBe(32);
    store.dispatch(A.wentTo({ atM: 11.99, leaps: true }));
    land(store);
    expect(mainActionOf(store.getState())).toBe("cross");
    store.dispatch(A.mainActionTaken());
    land(store);
    expect(mainActionOf(store.getState())).toBe("walk");
  });

  it("are one place where a single photo meets the next piece", () => {
    const single = [
      { fromM: 0, toM: 29 },
      { fromM: 40, toM: 40 },
      { fromM: 40, toM: 40 },
    ];
    expect(runsOf(viewerStore({ pieces: single }).getState())).toEqual([
      { fromM: 0, toM: 29 },
      { fromM: 40, toM: 40 },
    ]);
  });
});

describe("going to a place", () => {
  it("walks to a near one and leaps to a far one", () => {
    const store = viewerStore();
    store.dispatch(A.wentTo({ atM: 6, leaps: false }));
    expect(at(store)).toBe(6);
    store.dispatch(A.wentTo({ atM: 70, leaps: false }));
    expect(at(store)).toBe(6);
    land(store);
    expect(at(store)).toBe(70);
    store.dispatch(A.wentTo({ atM: 72, leaps: true }));
    expect(store.getState().leap?.toM).toBe(72);
  });

  it("goes to the nearest place that can be shown", () => {
    const store = viewerStore({ stretches: WITH_HOLE });
    store.dispatch(A.wentTo({ atM: 50, leaps: false }));
    expect(store.getState().leap?.toM).toBe(60);
  });

  it("takes nothing else while the leap is under way, and looks ahead after it", () => {
    const store = viewerStore();
    store.dispatch(A.turnedBy({ yaw: 1, pitch: 0.2 }));
    store.dispatch(A.wentTo({ atM: 70, leaps: false }));
    store.dispatch(A.movedBy(3));
    store.dispatch(A.turnedBy({ yaw: 1, pitch: 0 }));
    store.dispatch(A.wentTo({ atM: 40, leaps: false }));
    expect(store.getState()).toMatchObject({ atM: 0, leap: { toM: 70 } });
    land(store);
    expect(store.getState().aside).toEqual({ yaw: 0, pitch: 0, side: 0 });
  });

  it("drags the dot as far as the piece goes", () => {
    const store = viewerStore({ pieces: JUMP });
    store.dispatch(A.draggedTo(50));
    expect(at(store)).toBe(12);
  });
});

describe("looking aside", () => {
  it("offers the way back once the person looks away", () => {
    const store = viewerStore();
    expect(mainActionOf(store.getState())).toBe("walk");
    store.dispatch(A.turnedBy({ yaw: 1.5, pitch: 9 }));
    const { pitch } = store.getState().aside;
    expect(pitch).toBeLessThan(1);
    expect(mainActionOf(store.getState())).toBe("ahead");
    store.dispatch(A.mainActionTaken());
    expect(store.getState().aside).toEqual({ yaw: 0, pitch: 0, side: 0 });
  });

  it("goes one step aside and no further", () => {
    const store = viewerStore();
    store.dispatch(A.steppedAside(5));
    expect(store.getState().aside.side).toBe(0.7);
  });

  it("comes back from everything in one action", () => {
    const store = viewerStore();
    store.dispatch(A.turnedBy({ yaw: 2, pitch: 0.4 }));
    store.dispatch(A.rose(1));
    store.dispatch(A.cardShown(true));
    store.dispatch(A.cameBack());
    expect(store.getState()).toMatchObject({
      aside: { yaw: 0, pitch: 0, side: 0 },
      lift: 0,
      card: false,
    });
  });

  it("offers the start at the end of the walk", () => {
    const store = viewerStore();
    store.dispatch(A.movedBy(90));
    expect(mainActionOf(store.getState())).toBe("start");
    store.dispatch(A.mainActionTaken());
    land(store);
    expect(at(store)).toBe(0);
  });
});

describe("a walk with reduced motion", () => {
  it("shows a new view every few metres, over a gap too", () => {
    const store = viewerStore({ pieces: JUMP });
    store.dispatch(A.walkStarted());
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) {
      store.dispatch(A.steppedOn(5));
      land(store);
      seen.push(at(store));
    }
    expect(seen).toEqual([5, 10, 12, 20, 25, 30]);
    expect(store.getState().walking).toBe(true);
  });
});

// Why: with reduced motion most of a walk by itself is leaps. A stop that is
// lost in one walks the person on against their will.
describe("a stop during a leap of a walk by itself", () => {
  it.each([
    ["a tap", A.walkStopped()],
    ["Escape", A.cameBack()],
    ["the card", A.cardShown(true)],
  ])("by %s ends the walk where the leap goes", (_what, stop) => {
    const store = viewerStore();
    store.dispatch(A.walkStarted());
    store.dispatch(A.steppedOn(5));
    expect(goesByItself(store.getState())).toBe(true);
    store.dispatch(stop);
    expect(goesByItself(store.getState())).toBe(false);
    land(store);
    expect(store.getState()).toMatchObject({ atM: 5, walking: false });
  });
});

describe("a file without a line", () => {
  const withoutLine = () => viewerStore({ pieces: null });

  // Why: a guessed walk would put people in walls. Each stretch is looked at
  // from outside instead, from one stretch to the next.
  it("is never walked, only looked at, stretch by stretch", () => {
    const store = withoutLine();
    expect(at(store)).toBe(15);
    store.dispatch(A.movedBy(20));
    store.dispatch(A.walkStarted());
    store.dispatch(A.steppedAside(1));
    store.dispatch(A.rose(1));
    expect(store.getState()).toMatchObject({ atM: 15, walking: false });
    expect(store.getState().lift).toBe(0);
    expect(mainActionOf(store.getState())).toBe("next");
    store.dispatch(A.mainActionTaken());
    land(store);
    expect(at(store)).toBe(45);
  });

  it("comes nearer within limits, and back to all of it in one action", () => {
    const store = withoutLine();
    store.dispatch(A.cameNearer(100));
    expect(store.getState().near).toBe(6);
    expect(mainActionOf(store.getState())).toBe("whole");
    store.dispatch(A.mainActionTaken());
    expect(store.getState().near).toBe(1);
  });

  it("offers nothing where one stretch is all there is", () => {
    const store = viewerStore({ pieces: null, stretches: [walkStretch(1)] });
    expect(mainActionOf(store.getState())).toBeNull();
  });

  // Why: such a line leads nowhere, and the person would stand at no place.
  it("is what a file becomes whose line passes no stretch", () => {
    const store = viewerStore({ pieces: [{ fromM: 500, toM: 600 }] });
    expect(store.getState()).toMatchObject({
      pieces: null,
      lineDamaged: true,
      atM: 15,
    });
  });
});

// Why: with room for one stretch each is read again when the person comes
// back. A walk by itself that lost its line meanwhile would go nowhere.
it("ends a walk by itself when the last stretch on the line is refused", () => {
  const pieces = [{ fromM: 0, toM: 59 }];
  const store = viewerStore({ keep: 1, loaded: [1], pieces });
  const refuse = (number: number): void => {
    store.dispatch(V.stretchLoading({ file: FILE, number }));
    store.dispatch(V.stretchRefused({ file: FILE, number, sentence: "No." }));
  };
  store.dispatch(A.walkStarted());
  store.dispatch(A.walkedBy(40));
  store.dispatch(A.leapCovered());
  store.dispatch(V.stretchLetGo({ file: FILE, number: 1 }));
  refuse(2);
  refuse(1);
  store.dispatch(A.leapEnded());
  expect(store.getState()).toMatchObject({ pieces: null, walking: false });
});

// Why: a walk by itself that ended up elsewhere, because the stretch it leapt
// to is damaged, goes on from there; else it stops without a word.
it("goes on walking after a leap whose goal is refused behind the cover", () => {
  const store = viewerStore({ keep: 1, loaded: [1] });
  store.dispatch(A.walkStarted());
  store.dispatch(A.walkedBy(40));
  store.dispatch(A.leapCovered());
  store.dispatch(V.stretchLoading({ file: FILE, number: 2 }));
  store.dispatch(V.stretchRefused({ file: FILE, number: 2, sentence: "No." }));
  const { atM, leap } = store.getState();
  expect(leap).toMatchObject({ toM: atM, thenWalk: true });
  store.dispatch(A.leapEnded());
  expect(store.getState().walking).toBe(true);
});

describe("a picture that was lost", () => {
  it("is made again where the person was", () => {
    const store = viewerStore({ loaded: [1, 2] });
    store.dispatch(V.stretchLoading({ file: FILE, number: 3 }));
    store.dispatch(A.movedBy(40));
    store.dispatch(A.stopped({ file: FILE, kind: "lost" }));
    expect(phaseOf(store.getState())).toBe("trouble");
    store.dispatch(A.resumed());
    const state = store.getState();
    expect(phaseOf(state)).toBe("opening");
    expect(state.atM).toBe(40);
    expect(state.view.stretches.map((s) => s.status)).toEqual([
      "waiting",
      "waiting",
      "waiting",
    ]);
  });
});

// Why: a finger or a key let go while the picture is gone is not heard of by
// the walk. What it held must not stay: the person would look down from high
// above, or stand beside the line, with nothing in their hand to undo it.
it("is made again on the line and at its height, whatever was held", () => {
  const store = viewerStore();
  store.dispatch(A.turnedBy({ yaw: 0.5, pitch: 0 }));
  store.dispatch(A.rose(1));
  store.dispatch(A.steppedAside(0.7));
  store.dispatch(A.stopped({ file: FILE, kind: "lost" }));
  // Let go now.
  store.dispatch(A.rose(0));
  store.dispatch(A.steppedAside(0));
  store.dispatch(A.resumed());
  expect(store.getState()).toMatchObject({
    lift: 0,
    aside: { yaw: 0.5, pitch: 0, side: 0 },
  });
});

describe("how far one can walk now", () => {
  it("is the loaded part of the piece", () => {
    const store = viewerStore({ loaded: [1, 2] });
    expect(reachOf(store.getState())).toEqual({ fromM: 0, toM: 59.8 });
  });

  it("is nothing where the stretch stood in is not loaded", () => {
    const store = viewerStore({ loaded: [2] });
    expect(reachOf(store.getState())).toEqual({ fromM: 0, toM: 0 });
  });
});

describe("off the walk", () => {
  const view = { position: [1, 2, 3], yaw: 1, pitch: 0 } as const;
  const leave = (store: Store) => store.dispatch(A.freed({ view, pivotM: 2 }));

  it("nothing on the walk moves any more until one goes back", () => {
    const store = viewerStore();
    store.dispatch(A.movedBy(3));
    store.dispatch(A.walkStarted());
    leave(store);
    store.dispatch(A.movedBy(5));
    store.dispatch(A.turnedBy({ yaw: 1, pitch: 0 }));
    store.dispatch(A.walkStarted());
    store.dispatch(A.cardShown(true));
    expect(store.getState()).toMatchObject({
      ...{ atM: 3, walking: false, card: false, free: { view, way: "thumbs" } },
    });
    expect(mainActionOf(store.getState())).toBe("back");
    store.dispatch(A.mainActionTaken());
    expect(store.getState().free).toBeNull();
    expect(mainActionOf(store.getState())).toBe("walk");
  });

  // Why: the stretches round the person are loaded by this metre, and there
  // they come back.
  it("one is near the walk only where somebody can stand", () => {
    const store = viewerStore({ stretches: WITH_HOLE });
    leave(store);
    store.dispatch(A.strayedTo(44));
    expect(at(store)).toBeCloseTo(29.8);
    store.dispatch(A.strayedTo(70));
    expect(at(store)).toBe(70);
  });

  it("one comes back behind the cover where nothing is loaded yet", () => {
    const store = viewerStore({ loaded: [1] });
    leave(store);
    store.dispatch(A.strayedTo(70));
    store.dispatch(A.wentBack());
    expect(store.getState().leap?.toM).toBe(70);
    land(store);
    expect(at(store)).toBe(70);
  });

  it("the way chosen last is taken again, with its hint", () => {
    const store = viewerStore();
    leave(store);
    store.dispatch(A.wayLearnt());
    store.dispatch(A.wayChosen({ way: "turn", pivotM: 3 }));
    expect(store.getState().free).toMatchObject({ learnt: false, pivotM: 3 });
    store.dispatch(A.wentBack());
    leave(store);
    expect(store.getState().free?.way).toBe("turn");
  });

  it("a stretch seen from outside is gone back to as a whole", () => {
    const store = viewerStore({ pieces: null });
    leave(store);
    expect(mainActionOf(store.getState())).toBe("whole");
    store.dispatch(A.mainActionTaken());
    expect(store.getState().free).toBeNull();
  });
});
