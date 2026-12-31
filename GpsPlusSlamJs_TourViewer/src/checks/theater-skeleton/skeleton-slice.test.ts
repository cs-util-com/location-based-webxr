/**
 * Why these tests matter: a person tries things out only as long as every one
 * of them can be taken back in one step. A drag that is a hundred steps is as
 * bad as none.
 */
import { describe, expect, it } from "vitest";
import { madeSkeleton } from "../../test-support/made-skeleton";
import { stickOf, type Spot, type SpotName } from "../../theater/skeleton";
import {
  pageActions,
  pageReducer,
  pageStart,
  type SkeletonPageState,
} from "./skeleton-slice";

const {
  figureShown,
  guessTaken,
  heldSet,
  limbSet,
  pointDragged,
  pointLeft,
  redone,
  undone,
} = pageActions;
type Action = Parameters<typeof pageReducer>[1];

const after = (
  state: SkeletonPageState,
  ...actions: Action[]
): SkeletonPageState => actions.reduce(pageReducer, state);
const guess = madeSkeleton();
const shown = after(
  pageStart(),
  figureShown({
    figure: { key: "k", name: "K", aspect: 0.8, drawings: [], own: [] },
    ...{ guess, kept: null },
  }),
);
const dragged = (name: SpotName, ...ways: Spot[]): Action[] => [
  ...ways.map((to) => pointDragged({ name, to })),
  pointLeft(),
];

describe("a step back", () => {
  it("takes back all that one finger did, with the hip joints", () => {
    const moved = after(shown, ...dragged("hips", [0.1, 0.5], [0.2, 0.6]));
    expect(moved.skeleton!.points.hipR[0]).toBeCloseTo(0.15, 6);
    expect(moved.past).toHaveLength(1);
    const back = after(moved, undone());
    expect(back.skeleton).toEqual(guess);
    expect(after(back, redone()).skeleton).toEqual(moved.skeleton);
  });

  it("goes over settings and the way back to the guess as well", () => {
    const set = limbSet({ limb: "armR", change: { swings: false } });
    const all = after(
      shown,
      ...dragged("handR", [-0.3, 0.5]),
      ...[set, guessTaken()],
    );
    expect(all.skeleton).toEqual(guess);
    const one = after(all, undone());
    expect(one.skeleton!.limbs.armR.swings).toBe(false);
    const two = after(one, undone());
    expect(two.skeleton!.limbs.armR.swings).toBe(true);
    expect(two.skeleton!.points.handR).toEqual([-0.3, 0.5]);
  });

  it("goes over what a hand holds: the choice, and the drag of an end", () => {
    const thing = stickOf([0.16, 0.8], [0.16, 0.2]);
    const all = after(
      shown,
      heldSet({ side: "L", thing }),
      ...dragged("tipL", [0.2, 0.15], [0.25, 0.1]),
    );
    expect(all.skeleton!.held!.L).toEqual({ ...thing, tip: [0.25, 0.1] });
    // What carries something does not swing.
    expect(all.skeleton!.limbs.armL.swings).toBe(false);
    const one = after(all, undone());
    expect(one.skeleton!.held!.L).toEqual(thing);
    expect(after(one, undone()).skeleton).toEqual(guess);
    const empty = after(all, heldSet({ side: "L", thing: null }));
    expect(empty.skeleton!.held).toEqual({});
    expect(after(all, guessTaken()).skeleton).toEqual(guess);
  });

  it("is forgotten by what is done instead", () => {
    const other = after(
      shown,
      ...dragged("handR", [-0.3, 0.5]),
      undone(),
      ...dragged("handL", [0.3, 0.5]),
    );
    expect(other.future).toEqual([]);
    expect(after(other, redone())).toBe(other);
  });

  // Ctrl+Z is within reach while the other hand still drags.
  it("taken while a finger holds a point takes back that drag only", () => {
    const one = after(shown, ...dragged("handR", [-0.3, 0.5]));
    const held = after(one, pointDragged({ name: "handR", to: [-0.4, 0.4] }));
    const back = after(held, undone());
    expect(back.skeleton).toEqual(one.skeleton);
    expect(back.past).toEqual(one.past);
    expect(after(back, redone()).skeleton).toEqual(held.skeleton);
  });

  it("is not lost by what is done while a finger holds a point", () => {
    const one = after(shown, ...dragged("handR", [-0.3, 0.5]));
    const held = after(one, pointDragged({ name: "handR", to: [-0.4, 0.4] }));
    const set = limbSet({ limb: "armR", change: { swings: false } });
    for (const [action, steps] of [
      [redone(), 1],
      [set, 2],
      [guessTaken(), 2],
    ] as const) {
      let state = after(held, action);
      for (let i = 0; i < steps; i++) state = after(state, undone());
      expect(state.skeleton, action.type).toEqual(one.skeleton);
    }
  });

  it("does nothing where there is none, nor does a finger that moved nothing", () => {
    expect(after(shown, undone())).toBe(shown);
    expect(after(shown, pointLeft())).toBe(shown);
  });
});

it("shows what was kept, and can still go back to the guess", () => {
  const kept = after(shown, ...dragged("neck", [0.01, 0.2])).skeleton;
  const figure = shown.figure!;
  const again = after(shown, figureShown({ figure, guess, kept }));
  expect(again.skeleton).toEqual(kept);
  expect(after(again, guessTaken()).skeleton).toEqual(guess);
});

// Why: the words of a refused sheet are long and lie over the figure that is
// still there, and the steps of a cut must not stay when the next one begins.
it("takes the words of a fault away once they are read", () => {
  const { figureAsked, figureFailed, figureTold, troubleRead } = pageActions;
  const busy = after(shown, figureAsked(), figureTold("Finding the poses…"));
  expect(busy.doing).toBe("Finding the poses…");
  const failed = after(busy, figureFailed("Drawing 9 is missing."));
  expect(failed.figure).toEqual(shown.figure);
  expect(after(failed, troubleRead()).trouble).toBe("");
  expect(after(failed, figureAsked()).doing).toBe("");
});

describe("a figure that could not be saved", () => {
  const figure = {
    key: "sheet:a",
    name: "a",
    aspect: 1,
    drawings: [],
    own: [],
  };
  const unsaved = after(
    pageStart(),
    pageActions.figureShown({ figure, guess, kept: null, unsaved: "no room" }),
    ...dragged("handR", [-0.3, 0.5]),
  );
  const saved = { key: "saved:x", name: "Guide 1", libraryId: "x" };

  // Why: the points that were corrected and every step back belong to the
  // person, not to the try that went wrong.
  it("becomes that character with all that was done to it", () => {
    const again = after(unsaved, pageActions.savedAgain());
    expect(again.unsaved).toEqual({ reason: "no room", isSaving: true });
    const now = after(
      again,
      pageActions.savingEnded({ key: "sheet:a", saved }),
    );
    expect(now.figure).toEqual({ ...figure, ...saved });
    expect(now.unsaved).toBeNull();
    expect(now.skeleton).toBe(unsaved.skeleton);
    expect(now.past).toBe(unsaved.past);
  });

  it("says why it went wrong again", () => {
    const now = after(
      unsaved,
      pageActions.savedAgain(),
      pageActions.savingEnded({ key: "sheet:a", reason: "still no room" }),
    );
    expect(now.unsaved).toEqual({ reason: "still no room", isSaving: false });
  });

  // Why: the skeleton of the figure on the canvas would be kept under the
  // character of another one from then on.
  it("changes nothing of another one that is shown by now", () => {
    const other = after(
      after(unsaved, pageActions.savedAgain()),
      pageActions.figureShown({
        ...{ figure: { ...figure, key: "k" }, guess, kept: null },
        // The disk is full for this one, too.
        unsaved: "no room",
      }),
    );
    const end = pageActions.savingEnded({ key: "sheet:a", saved });
    expect(after(other, end)).toBe(other);
  });
});
