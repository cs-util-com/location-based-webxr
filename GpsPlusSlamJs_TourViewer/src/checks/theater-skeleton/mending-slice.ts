/**
 * What the skeleton page knows of the drawing that is open, and of the cut of
 * the picture on the canvas while that is still at hand.
 *
 * Sidecar: `mending-slice.ts.md`.
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { CUTTING, NO_LINE, type CutLine } from "../../characters/cut-controls";
import {
  CUT_CHOICE_DEFAULTS,
  type CutChoice,
} from "../../characters/cut-settings";
import type { TalkChoice } from "../../characters/talk-choice";
import type { FrameCheck } from "../../characters/sheet-check";
import type { Ground } from "./backdrop-choice";
import type { SheetBox } from "../../theater/carried-skeleton";

export type TalkCheck = Pick<FrameCheck, "jitter" | "bodyDiff">;

/** How a sheet is cut, and how it talks. */
export interface CutState {
  readonly cut: CutChoice;
  readonly talk: TalkChoice;
}

/** The cut that a character has. */
interface SavedCut extends CutState {
  /** Where it has the first drawing in the sheet. */
  readonly first: SheetBox;
}

interface OpenPicture extends CutState {
  /** Each picture that is opened has another number. */
  readonly id: number;
  /** As the character on this device has it. */
  readonly saved: SavedCut;
  /** The last settings that cut the picture. */
  readonly good: CutChoice;
  /** One more for each new cut, so that a view draws it. */
  readonly version: number;
  readonly line: CutLine;
  readonly check: TalkCheck;
}

export interface MendingState {
  /** Which drawing of the sheet is open, from 0. */
  readonly drawing: number | null;
  /** One is being left out or taken in. */
  readonly isMarking: boolean;
  /** The character whose new cut is being saved, which takes its place. */
  readonly saving: { readonly libraryId: string; readonly name: string } | null;
  /** The picture on the canvas; `null` when there is only the character. */
  readonly picture: OpenPicture | null;
  /** What stands behind the drawings in the sheets. */
  readonly ground: Ground;
}

const start: MendingState = {
  ...{ drawing: null, isMarking: false, saving: null, picture: null },
  ground: "split",
};

/** The picture of the state, unless it is another one by now. */
const changed = (
  state: MendingState,
  id: number,
  how: (picture: OpenPicture) => Partial<OpenPicture>,
): MendingState =>
  state.picture?.id === id
    ? { ...state, picture: { ...state.picture, ...how(state.picture) } }
    : state;

const slice = createSlice({
  name: "mending",
  initialState: start,
  reducers: {
    drawingOpened: (state, { payload }: PayloadAction<number | null>) => ({
      ...state,
      drawing: payload,
    }),
    marking: (state, { payload }: PayloadAction<boolean>) => ({
      ...state,
      isMarking: payload,
    }),
    cutSaving: (state, { payload }: PayloadAction<MendingState["saving"]>) => ({
      ...state,
      saving: payload,
    }),
    pictureOpened: (
      state,
      {
        payload: { id, talk, check, first },
      }: PayloadAction<{
        readonly id: number;
        readonly talk: TalkChoice;
        readonly check: TalkCheck;
        readonly first: SheetBox;
      }>,
    ) => {
      const cut = CUT_CHOICE_DEFAULTS;
      return {
        ...state,
        picture: {
          ...{ id, cut, talk, check, saved: { cut, talk, first } },
          ...{ good: cut, version: 0, line: NO_LINE },
        },
      };
    },
    groundChosen: (state, { payload }: PayloadAction<Ground>) => ({
      ...state,
      ground: payload,
    }),
    pictureClosed: (state) => ({ ...state, picture: null }),
    cutMoved: (
      state,
      {
        payload: { id, cut },
      }: PayloadAction<{ readonly id: number; readonly cut: CutChoice }>,
    ) => changed(state, id, () => ({ cut, line: CUTTING })),
    talkChosen: (
      state,
      {
        payload: { id, talk },
      }: PayloadAction<{ readonly id: number; readonly talk: TalkChoice }>,
    ) => changed(state, id, () => ({ talk })),
    cutMade: (
      state,
      {
        payload: { id, cut, check, line },
      }: PayloadAction<{
        readonly id: number;
        readonly cut: CutChoice;
        readonly check: TalkCheck;
        readonly line: CutLine;
      }>,
    ) =>
      changed(state, id, ({ version }) => ({
        ...{ good: cut, check, line, version: version + 1 },
      })),
    cutRefused: (
      state,
      {
        payload: { id, line },
      }: PayloadAction<{ readonly id: number; readonly line: CutLine }>,
    ) => changed(state, id, () => ({ line })),
    /** Nobody moves the sliders any more: they show the last good cut. */
    cutLeft: (state, { payload }: PayloadAction<number>) =>
      changed(state, payload, ({ good }) => ({ cut: good, line: NO_LINE })),
    cutSaved: (
      state,
      {
        payload: { id, saved },
      }: PayloadAction<{ readonly id: number; readonly saved: SavedCut }>,
    ) => changed(state, id, () => ({ saved })),
  },
});

export const mendingReducer = slice.reducer;
export const mendingActions = slice.actions;
export type MendingAction = ReturnType<
  (typeof mendingActions)[keyof typeof mendingActions]
>;

const isSameCut = (a: CutChoice, b: CutChoice): boolean =>
  (Object.keys(a) as (keyof CutChoice)[]).every((key) => a[key] === b[key]);

/** Whether the character on this device has another cut than that. */
export const isOther = (one: CutState, saved: CutState): boolean =>
  one.talk !== saved.talk || !isSameCut(one.cut, saved.cut);
