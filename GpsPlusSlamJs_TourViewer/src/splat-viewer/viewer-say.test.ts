/**
 * Why these tests matter: these words are how a person learns that a blurry
 * stretch is not a broken page, that metres are missing, and how to move at
 * all. A word at the wrong place is worse than none.
 */
import { describe, expect, it } from "vitest";

import {
  viewerStore,
  walkStretch,
  type WalkSetup,
} from "../test-support/splat-viewer-fixtures.js";
import { noLineWords, sayOf } from "./viewer-say.js";
import { viewerActions as A } from "./viewer-slice.js";

const HAND = { touch: true, quiet: true };

/** What is said at `atM`, with everything known already. */
function saidAt(atM: number, setup: WalkSetup = {}): string {
  const store = viewerStore(setup);
  store.dispatch(A.rose(1));
  store.dispatch(A.rose(0));
  store.dispatch(A.movedBy(atM));
  return sayOf(store.getState(), HAND);
}

const FOGGY = [
  walkStretch(1),
  walkStretch(2, { verdict: "poor", reasons: ["photos far apart"] }),
  walkStretch(3),
];

describe("what is said on the walk", () => {
  it.each<[number, string, WalkSetup]>([
    [10, "", { stretches: FOGGY }],
    [26, "Foggy in 4 m: photos far apart", { stretches: FOGGY }],
    [31, "Foggy from here: photos far apart", { stretches: FOGGY }],
    [45, "", { stretches: FOGGY }],
    [61, "Sharp again from here", { stretches: FOGGY }],
    [90, "Your walk ends here.", { stretches: FOGGY }],
    [29, "", {}],
    [
      40,
      "30 m are missing here. They are not in the file.",
      { stretches: [walkStretch(1), walkStretch(3)] },
    ],
    [
      12,
      "Your phone lost its place here. The walk goes on a little further.",
      {
        pieces: [
          { fromM: 0, toM: 12 },
          { fromM: 20, toM: 90 },
        ],
      },
    ],
    [40, "The next stretch is still opening.", { loaded: [1] }],
  ])("at %d m: %s", (atM, words, setup) => {
    expect(saidAt(atM, setup)).toBe(words);
  });

  it("says how to move until somebody does, then how to rise", () => {
    const store = viewerStore();
    expect(sayOf(store.getState(), HAND)).toMatch(/^Swipe up/);
    expect(sayOf(store.getState(), { ...HAND, touch: false })).toMatch(
      /^Scroll/,
    );
    store.dispatch(A.movedBy(3));
    expect(sayOf(store.getState(), { ...HAND, quiet: false })).toBe("");
    expect(sayOf(store.getState(), HAND)).toMatch(/^Hold still/);
    store.dispatch(A.rose(1));
    expect(sayOf(store.getState(), HAND)).toMatch(/^This is your walk/);
    store.dispatch(A.rose(0));
    expect(sayOf(store.getState(), HAND)).toBe("");
  });

  it("says that it falls apart further off", () => {
    const store = viewerStore();
    store.dispatch(A.steppedAside(0.7));
    expect(sayOf(store.getState(), HAND)).toMatch(/^Further off/);
  });

  it("is quiet during a leap and under an open card", () => {
    const store = viewerStore();
    store.dispatch(A.cardShown(true));
    expect(sayOf(store.getState(), HAND)).toBe("");
    store.dispatch(A.cardShown(false));
    store.dispatch(A.wentTo({ atM: 80, leaps: true }));
    expect(sayOf(store.getState(), HAND)).toBe("");
  });
});

// Why: such a file opens to a wholly different view, and one sentence is
// what keeps a person from thinking it is broken.
it("says once why a file without a line is not walked", () => {
  const store = viewerStore({ pieces: null });
  expect(sayOf(store.getState(), HAND)).toMatch(/does not say where/);
  store.dispatch(A.cameNearer(1.2));
  expect(sayOf(store.getState(), HAND)).toBe("");
  const damaged = viewerStore({ pieces: [{ fromM: 900, toM: 901 }] });
  expect(noLineWords(damaged.getState())).toMatch(/damaged/);
  expect(noLineWords(viewerStore().getState())).toBe("");
});
