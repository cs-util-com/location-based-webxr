/**
 * Why these tests matter: a back gesture closes what lies on top, one layer
 * each time. If the number of layers and what is closed do not go together,
 * a swipe leaves the page, or does nothing.
 */
import { describe, expect, it } from "vitest";
import {
  castActions,
  castReducer,
  layersOf,
  type CastState,
} from "./cast-slice";

type Action = Parameters<typeof castReducer>[1];
const run = (...actions: Action[]): CastState =>
  actions.reduce(castReducer, castReducer(undefined, { type: "begin" }));
const {
  castOpened,
  figureOpened,
  sheetShown,
  layerClosed,
  castSaid,
  castBegun,
} = castActions;
const NAME = {
  is: "name",
  name: "Ada",
  chosen: { is: "painted", libraryId: "builtin:king" },
} as const;

describe("the layers of the page", () => {
  it("close one by one, and each closing is one layer less", () => {
    for (const steps of [
      [castOpened(), sheetShown(NAME)],
      [castOpened(), sheetShown({ is: "add", actorId: null })],
      [
        castOpened(),
        figureOpened({ actorId: "a" }),
        sheetShown({ is: "remove", actorId: "a" }),
      ],
      [castOpened(), figureOpened({ actorId: "a", tab: "head" })],
    ]) {
      let s = run(...steps);
      for (let n = layersOf(s); n > 0; n--) {
        expect(layersOf(s)).toBe(n);
        s = castReducer(s, layerClosed());
      }
      expect(s.isOpen).toBe(false);
    }
  });

  it("go back from a name to whom to choose", () => {
    const s = run(castOpened(), sheetShown(NAME), layerClosed());
    expect(s.sheet).toEqual({ is: "add", actorId: null });
  });
});

describe("what is said", () => {
  it("is over with the next step, and ends what ran", () => {
    // Why this test matters: a button that still says that it works after it
    // failed can never be tapped again.
    const failed = run(
      castOpened(),
      castBegun("adding"),
      castSaid({ text: "No room.", isBad: true }),
    );
    expect(failed).toMatchObject({ busy: null, said: { isBad: true } });
    const next = figureOpened({ actorId: "a" });
    expect(castReducer(failed, next).said).toBeNull();
    expect(castReducer(failed, castBegun("adding")).said).toBeNull();
  });
});
