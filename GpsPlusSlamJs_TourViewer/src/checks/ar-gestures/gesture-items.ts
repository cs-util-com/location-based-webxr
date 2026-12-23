/**
 * The state of `ar-gestures.html`: where the three items stand and which one
 * is selected. One gesture is one action.
 *
 * Sidecar: `gesture-items.ts.md`.
 */
import {
  configureStore,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit";
import {
  editedPose,
  type ArEdit,
  type ArItemPose,
} from "../../ar-edit/ar-gesture";

export type GestureItemId = "model" | "picture" | "pin";

interface GestureItemsState {
  readonly poses: Readonly<Record<GestureItemId, ArItemPose>>;
  readonly selected: GestureItemId | null;
}

/** Facing the viewer, who stands at 0, 0 and looks north. */
const standing = (x: number, aheadM: number, sizeM: number): ArItemPose => ({
  x,
  z: -aheadM,
  liftM: 0,
  headingDeg: 180,
  sizeM,
});

const initialState: GestureItemsState = {
  poses: {
    model: standing(0, 2.5, 0.8),
    picture: standing(0.75, 6, 1.4),
    pin: standing(-1.2, 10, 1),
  },
  selected: null,
};

const slice = createSlice({
  name: "gestureItems",
  initialState,
  reducers: {
    itemSelected: (s, a: PayloadAction<GestureItemId | null>) => ({
      ...s,
      selected: a.payload,
    }),
    selectedEdited: (s, a: PayloadAction<ArEdit>) => {
      if (s.selected === null) return s;
      const pose = editedPose(s.poses[s.selected], a.payload);
      return { ...s, poses: { ...s.poses, [s.selected]: pose } };
    },
  },
});

export const { itemSelected, selectedEdited } = slice.actions;

export const createGestureItemsStore = () =>
  configureStore({ reducer: slice.reducer });

export type GestureItemsStore = ReturnType<typeof createGestureItemsStore>;
