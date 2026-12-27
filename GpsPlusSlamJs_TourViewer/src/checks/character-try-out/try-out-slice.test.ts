/**
 * Why these tests matter: the page opens right after someone has made a
 * character. It must show that one without a tap, and never stay empty when a
 * link or a picture is broken.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  candidatesOf,
  createTryOutStore,
  hintOf,
  isPhoneHead,
  KING_ID,
  NO_NECK,
  NOT_HERE,
  partnerOf,
  tryOutActions as did,
  UNREADABLE,
} from "./try-out-slice";

let store = createTryOutStore();
const state = () => store.getState();
const saved = [
  { id: "new", name: "Newest" },
  { id: "old", name: "Older" },
];
const read = (wantedId: string | null, list = saved) =>
  store.dispatch(did.charactersRead({ saved: list, wantedId }));

beforeEach(() => void (store = createTryOutStore()));

describe("who is chosen", () => {
  it("is the newest saved one, before the three built in", () => {
    read(null);
    expect(state().chosenId).toBe("new");
    expect(candidatesOf(state()).map(({ name }) => name)).toEqual([
      ...["Newest", "Older", "King", "Jester", "Squirrel"],
    ]);
  });

  it("is the one that the address names", () => {
    read("old");
    expect(state()).toMatchObject({ chosenId: "old", note: "" });
  });

  it("is another one, with a word, when that one is not here", () => {
    read("gone");
    expect(state()).toMatchObject({ chosenId: "new", note: NOT_HERE });
  });

  it("is the King when none is saved, or the picture is broken", () => {
    read(null, []);
    expect(state().chosenId).toBe(KING_ID);
    read(null);
    store.dispatch(did.characterFailed("new"));
    expect(state()).toMatchObject({ chosenId: KING_ID, note: UNREADABLE });
  });

  // Why this test matters: a saved one takes a moment to read. Whoever taps
  // another face meanwhile must not get the first one after it.
  it("stays when an earlier one is ready late, or fails late", () => {
    read(null);
    store.dispatch(did.characterChosen("old"));
    store.dispatch(did.characterReady({ id: "new", hasNeck: true }));
    store.dispatch(did.characterFailed("new"));
    expect(state()).toMatchObject({ chosenId: "old", shownId: null });
    store.dispatch(did.characterReady({ id: "old", hasNeck: false }));
    expect(state()).toMatchObject({ shownId: "old", note: NO_NECK });
  });

  it("never plays with itself", () => {
    expect(partnerOf(KING_ID)).not.toBe(KING_ID);
    expect(partnerOf("new")).toBe(KING_ID);
  });
});

describe("the hint", () => {
  it("goes once it was followed, in each of the three ways", () => {
    for (const variant of ["a", "b", "c"] as const) {
      store.dispatch(did.variantChosen(variant));
      expect(hintOf(state())).not.toBe("");
      store.dispatch(did.tried());
      expect(hintOf(state())).toBe("");
    }
  });

  it("says that there is no sensor, and gives the figure to the finger", () => {
    store.dispatch(did.variantChosen("b"));
    expect(isPhoneHead(state())).toBe(true);
    store.dispatch(did.sensorChanged("missing"));
    expect(isPhoneHead(state())).toBe(false);
    expect(hintOf(state())).toContain("finger");
  });
});
