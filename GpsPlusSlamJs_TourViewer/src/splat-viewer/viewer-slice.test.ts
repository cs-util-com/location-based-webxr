/**
 * Why these tests matter: these rules decide where a person stands. A slip
 * puts them in empty space, walks them through a wall where the tracking
 * jumped, or leaves them with no way back, and none of it throws.
 */
import { describe, expect, it } from "vitest";

import type { PackageStretch } from "../splat-view/splat-package-format.js";
import { splatViewActions as V } from "../splat-view/splat-view-slice.js";
import { LINE } from "../test-support/measured-line.js";
import {
  FILE,
  viewerStore,
  walkStretch,
} from "../test-support/splat-viewer-fixtures.js";
import {
  goesByItself,
  hasLines,
  hereOf,
  isAtEnd,
  phaseOf,
  reachOf,
  runsOf,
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
  it("starts at the first stretch that can be shown", () => {
    expect(at(viewerStore())).toBe(0);
    const stretches = [walkStretch(1, { splat: null }), walkStretch(2)];
    expect(at(viewerStore({ stretches }))).toBe(30);
  });

  it("orders the stretches along the walk", () => {
    const store = viewerStore({ stretches: [walkStretch(2), walkStretch(1)] });
    expect(store.getState().stretches.map((s) => s.number)).toEqual([1, 2]);
  });

  // Why: the picture is empty until the first stretch is drawn.
  it("shows the walk only once a frame held a stretch", () => {
    const store = viewerStore();
    expect(phaseOf(store.getState())).toBe("view");
    store.dispatch(A.opening({ file: "f2" }));
    expect(phaseOf(store.getState())).toBe("opening");
    store.dispatch(A.seen());
    expect(phaseOf(store.getState())).toBe("opening");
  });

  // Why: a file is read for a while, and another may be opened meanwhile.
  it("ignores what is said of a file that was replaced", () => {
    const store = viewerStore();
    store.dispatch(A.opening({ file: "f2" }));
    const now = store.getState();
    store.dispatch(A.stopped({ file: FILE, kind: "damaged" }));
    store.dispatch(
      A.opened({
        file: FILE,
        stretches: [walkStretch(1)],
        pieces: null,
        lineDamaged: false,
      }),
    );
    expect(store.getState()).toEqual(now);
  });
});

/** A walk that goes by itself from `atM`. */
const walking = (setup: Parameters<typeof viewerStore>[0] = {}, atM = 0) =>
  viewerStore({ ...setup, from: { atM, walking: true } });

describe("the measured lines", () => {
  const measured = walkStretch(1, { measurements: [LINE] });

  // Why: a switch for nothing is in the way, and a stretch that cannot be shown
  // has nothing to hang its lines on.
  it("have a switch only where something shown was measured", () => {
    const of = (...stretches: PackageStretch[]) =>
      hasLines(viewerStore({ stretches }).getState());
    expect(of(measured, walkStretch(2))).toBe(true);
    expect(of(walkStretch(1))).toBe(false);
    expect(of({ ...measured, splat: null }, walkStretch(2))).toBe(false);
  });

  // Why: they are on at first. Who hid them and opens the next file wants them
  // hidden there too, but that file may have none.
  it("stay hidden in the next file", () => {
    const store = viewerStore({ stretches: [measured] });
    expect(store.getState().linesHidden).toBe(false);
    store.dispatch(A.linesSwitched());
    store.dispatch(A.linesFound(true));
    store.dispatch(A.opening({ file: "f2" }));
    expect(store.getState()).toMatchObject({
      ...{ linesHidden: true, linesFound: false },
    });
  });
});

describe("walking", () => {
  it("moves along the line, never past its end, and stops there", () => {
    const store = walking();
    store.dispatch(A.walkedBy(5));
    expect(at(store)).toBe(5);
    store.dispatch(A.walkedBy(500));
    expect(at(store)).toBe(90);
    expect(isAtEnd(store.getState())).toBe(true);
    store.dispatch(A.walkedBy(1));
    expect(store.getState().walking).toBe(false);
  });

  it("does not move while nobody asked for it", () => {
    const store = viewerStore();
    store.dispatch(A.walkedBy(5));
    store.dispatch(A.steppedOn(5));
    expect(store.getState()).toMatchObject({ atM: 0, leap: null });
  });

  // Why: a leap where the next stretch is about to be there would blink for
  // nothing.
  it("waits at a stretch that is not loaded yet, and goes on once it is", () => {
    const store = walking({ loaded: [1] });
    store.dispatch(A.walkedBy(29));
    store.dispatch(A.walkedBy(5));
    expect(at(store)).toBeCloseTo(29.8, 6);
    expect(hereOf(store.getState())?.number).toBe(1);
    expect(store.getState()).toMatchObject({ walking: true, leap: null });
    store.dispatch(V.stretchLoading({ file: FILE, number: 2 }));
    store.dispatch(V.stretchLoaded({ file: FILE, number: 2 }));
    store.dispatch(A.walkedBy(5));
    expect(at(store)).toBeCloseTo(34.8, 6);
  });

  // Why: with room for one stretch the next one is loaded only when the
  // person is there. Waiting for it at the seam would never end.
  it("leaps over the seam when only one stretch is held", () => {
    const store = walking({ keep: 1, loaded: [2] }, 30);
    store.dispatch(A.walkedBy(40));
    expect(store.getState().leap).toMatchObject({ thenWalk: true });
    store.dispatch(A.leapCovered());
    expect(hereOf(store.getState())?.number).toBe(3);
  });

  // Why: the one just left stays held for the first metres behind its seam.
  // Where the stretch is shorter than that, the next one does not come.
  it("goes on over a stretch too short for the next one to come", () => {
    const stretches = [
      walkStretch(1),
      walkStretch(2, { toM: 31.5 }),
      walkStretch(3, { fromM: 31.5 }),
    ];
    const store = walking({ stretches, keep: 2, loaded: [1, 2] });
    store.dispatch(A.walkedBy(40));
    land(store);
    expect(hereOf(store.getState())?.number).toBe(3);
  });
});

describe("a gap", () => {
  // Why: where the tracking jumped nobody knows the way. The person is put
  // on the other side behind a cover and never led across.
  it("is leapt over by the walk, which then goes on", () => {
    for (const [setup, end, next] of [
      [{ pieces: JUMP }, 12, 20],
      [{ stretches: WITH_HOLE }, 29.8, 60],
      // One that was thrown away is not even listed in the file.
      [{ stretches: [walkStretch(1), walkStretch(3)] }, 29.8, 60],
    ] as const) {
      const store = walking(setup);
      store.dispatch(A.walkedBy(40));
      expect(at(store)).toBeCloseTo(end, 6);
      expect(store.getState()).toMatchObject({
        ...{ walking: false, leap: { toM: next, thenWalk: true } },
      });
      land(store);
      expect(store.getState().walking).toBe(true);
      store.dispatch(A.walkedBy(1));
      expect(at(store)).toBe(next + 1);
    }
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
  it("do not hold a walk", () => {
    const pieces = [
      { fromM: 0, toM: 12 },
      { fromM: 12, toM: 90 },
    ];
    const store = walking({ pieces });
    store.dispatch(A.walkedBy(20));
    expect(at(store)).toBeCloseTo(11.99, 6);
    land(store);
    expect(at(store)).toBe(12);
    store.dispatch(A.walkedBy(20));
    expect(at(store)).toBe(32);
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

describe("a walk with reduced motion", () => {
  it("shows a new view every few metres, over a gap too", () => {
    const store = walking({ pieces: JUMP });
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) {
      store.dispatch(A.steppedOn(5));
      land(store);
      seen.push(at(store));
    }
    expect(seen).toEqual([5, 10, 12, 20, 25, 30]);
    expect(store.getState().walking).toBe(true);
  });

  // Why: most of such a walk is leaps. A stop that is lost in one walks the
  // person on against their will.
  it("ends where the leap goes when it is stopped during one", () => {
    const store = walking();
    store.dispatch(A.steppedOn(5));
    expect(goesByItself(store.getState())).toBe(true);
    store.dispatch(A.playPressed());
    expect(goesByItself(store.getState())).toBe(false);
    land(store);
    expect(store.getState()).toMatchObject({ atM: 5, walking: false });
  });
});

describe("a file without a line", () => {
  // Why: a guessed walk would put people in walls. The first stretch is looked
  // at from outside instead.
  it("is never walked, only looked at", () => {
    const store = viewerStore({ pieces: null });
    expect(at(store)).toBe(15);
    store.dispatch(A.playPressed());
    store.dispatch(A.slidTo(45));
    store.dispatch(A.walkedBy(20));
    expect(store.getState()).toMatchObject({
      ...{ atM: 15, walking: false, leap: null },
    });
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
  const store = walking({ keep: 1, loaded: [1], pieces });
  const refuse = (number: number): void => {
    store.dispatch(V.stretchLoading({ file: FILE, number }));
    store.dispatch(V.stretchRefused({ file: FILE, number, sentence: "No." }));
  };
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
  const store = walking({ keep: 1, loaded: [1] });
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
    store.dispatch(A.slidTo(40));
    land(store);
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
    const store = walking({}, 3);
    leave(store);
    store.dispatch(A.walkedBy(5));
    expect(store.getState()).toMatchObject({
      ...{ atM: 3, walking: false, free: { view, way: "glide", pivotM: 2 } },
    });
    store.dispatch(A.wentBack());
    expect(store.getState()).toMatchObject({ free: null, atM: 3, leap: null });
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

  // Why: whoever turned a thing in the hand and went back expects their finger
  // to look round again, not to swing the place.
  it("one finger looks round again after each return to the walk", () => {
    const store = viewerStore();
    leave(store);
    store.dispatch(A.wayChosen({ way: "turn", pivotM: 3 }));
    expect(store.getState().free).toMatchObject({ way: "turn", pivotM: 3 });
    store.dispatch(A.wentBack());
    leave(store);
    expect(store.getState().free?.way).toBe("glide");
  });
});
