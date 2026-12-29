/**
 * Why these tests matter: the list behind "Add" covers most of the camera
 * view. One that came although it was given up, or stayed over an item that
 * was tapped, would hide what the creator looks at.
 */
import { describe, expect, it } from "vitest";

import {
  creatorAddActions,
  selectCreatorAddList,
} from "./creator-add-slice.js";
import { creatorSelectionActions } from "./creator-selection-slice.js";
import { createTourViewerStore } from "./tour-viewer-session.js";

function opened() {
  const store = createTourViewerStore();
  const list = () => selectCreatorAddList(store.getState());
  store.dispatch(creatorAddActions.listOpening());
  return { store, list };
}

describe("the list behind Add", () => {
  it("opens once its code came", () => {
    const { store, list } = opened();
    expect(list()).toBe("opening");
    store.dispatch(creatorAddActions.listOpened());
    expect(list()).toBe("open");
  });

  it("does not come once it was given up", () => {
    const { store, list } = opened();
    store.dispatch(creatorAddActions.listClosed());
    store.dispatch(creatorAddActions.listOpened());
    expect(list()).toBe("closed");
  });

  it("goes on to the files of a kind while it is open, and starts anew the next time", () => {
    const { store } = opened();
    const files = () => store.getState().creatorAdd.filesOf;
    const show = creatorAddActions.filesShown({ kind: "audio" });
    store.dispatch(show);
    expect(files(), "not open yet").toBeNull();
    store.dispatch(creatorAddActions.listOpened());
    store.dispatch(show);
    expect(files()).toBe("audio");
    store.dispatch(creatorAddActions.listClosed());
    expect(files()).toBeNull();
  });

  it.each(["item", null])("goes at a tap on the scene (%s)", (id) => {
    const { store, list } = opened();
    store.dispatch(creatorAddActions.listOpened());
    store.dispatch(creatorSelectionActions.selected({ id }));
    expect(list()).toBe("closed");
  });
});
