/**
 * Why these tests matter: an edit is one action, so that a later undo has one
 * step per gesture; and an edit with nothing selected must not touch an item.
 */
import { describe, expect, it } from "vitest";

import {
  createGestureItemsStore,
  itemSelected,
  selectedEdited,
} from "./gesture-items";

describe("the gesture page's items", () => {
  it("stand on the floor in front of the viewer, facing them, none selected", () => {
    const { poses, selected } = createGestureItemsStore().getState();
    expect(selected).toBeNull();
    for (const pose of Object.values(poses)) {
      expect(pose.z).toBeLessThan(-2);
      // Within 20 degrees of straight ahead, so that nobody has to turn.
      expect(Math.abs(pose.x / pose.z)).toBeLessThan(0.36);
      expect(pose).toMatchObject({ liftM: 0, headingDeg: 180 });
    }
  });

  it("changes the selected item alone, in what the edit names", () => {
    const store = createGestureItemsStore();
    const before = store.getState().poses;
    store.dispatch(itemSelected("picture"));
    store.dispatch(selectedEdited({ kind: "lift", liftM: 1.5 }));
    expect(store.getState()).toEqual({
      selected: "picture",
      poses: { ...before, picture: { ...before.picture, liftM: 1.5 } },
    });
  });

  it("changes nothing while nothing is selected", () => {
    const store = createGestureItemsStore();
    const before = store.getState();
    store.dispatch(selectedEdited({ kind: "size", sizeM: 3 }));
    expect(store.getState()).toBe(before);
  });
});
