/**
 * What the skeleton page is about: the figure, its skeleton with every step
 * back, what is selected, where the copies stand and what is on the screen.
 *
 * Sidecar: `skeleton-slice.ts.md`.
 */

import { createSlice, original, type PayloadAction } from "@reduxjs/toolkit";
import { MathUtils } from "three";
import { STRENGTH } from "../../theater/figure-player";
import { carried, type Rest } from "../../theater/carried-skeleton";
import type { ActId, PoseId } from "../../theater/figure-poses";
import {
  withHeld,
  withLimb,
  withPoint,
  type Held,
  type LimbName,
  type LimbSettings,
  type Side,
  type Skeleton,
  type Spot,
  type SpotName,
} from "../../theater/skeleton";
import type { Size, View } from "./canvas-view";
import {
  NEW_PAGE,
  type CopyPlace,
  type KeptPage,
  type MovedCopies,
} from "./copy-places";

/** Who is on the canvas; its pictures are kept beside the store. */
export interface ShownFigure {
  /** Its skeleton is kept under this. */
  readonly key: string;
  /** As it was called when it came. That of a character can change since. */
  readonly name: string;
  /** A picture of one figure, which is nowhere else. */
  readonly isAlone?: true;
  /** Its id in the library, for a character of this device. */
  readonly libraryId?: string;
  /** How wide its picture is, times its height. */
  readonly aspect: number;
  /** Where it stands in its picture at rest. */
  readonly rest: Rest;
  /** All of its sheet, in heights of the figure; empty for one that is no
   *  sheet. */
  readonly drawings: readonly {
    readonly index: number;
    readonly name: string;
    readonly wide: number;
    readonly high: number;
    /** A person left it out and can take it in again. */
    readonly isOut?: boolean;
  }[];
  /** What it holds is probably in the wrong hand in its back. */
  readonly isBackTheWrongWay?: boolean;
  /** Those that a movement of their own shows: bent by the skeleton of the
   *  first one, or as they are. `share`: of the outline, with the first one. */
  readonly own: readonly {
    readonly id: ActId;
    readonly share: number;
    readonly isBent: boolean;
  }[];
}

export type Selected =
  | { readonly is: "point"; readonly name: SpotName }
  | { readonly is: "limb"; readonly name: LimbName }
  | { readonly is: "copy"; readonly id: PoseId };

/** What the settings of each limb can change on this figure. */
export type Effects = Readonly<
  Record<
    LimbName,
    {
      readonly swings: boolean;
      readonly front: boolean;
      /** As long as no person said that it is held still, it swings a little. */
      readonly movesUnasked: boolean;
    }
  >
>;

export interface SkeletonPageState {
  readonly figure: ShownFigure | null;
  /** Another one is being fetched. */
  readonly isBusy: boolean;
  /** What that is doing now, in words; empty for nothing in particular. */
  readonly doing: string;
  /** So many pictures that a person opened are on their way. */
  readonly opening: number;
  /** What went wrong, in words. */
  readonly trouble: string;
  /** Set for a figure that should be in the library and is not: why, and
   *  whether it is being saved again. `isCut`: the figure is there, and only its
   *  new cut is not. */
  readonly unsaved: {
    readonly reason: string;
    readonly isSaving: boolean;
    readonly isCut?: true;
  } | null;
  /** Whether this browser keeps the skeleton as it is now. */
  readonly isKept: boolean;
  readonly guess: Skeleton | null;
  readonly skeleton: Skeleton | null;
  readonly past: readonly Skeleton[];
  readonly future: readonly Skeleton[];
  /** The skeleton before the finger that is moving a point took hold. */
  readonly before: Skeleton | null;
  readonly selected: Selected | null;
  readonly effects: Effects | null;
  readonly moved: MovedCopies;
  readonly strength: number;
  readonly size: Size;
  readonly view: View;
}

export const pageStart = (kept: KeptPage = NEW_PAGE): SkeletonPageState => ({
  ...{ figure: null, isBusy: true, doing: "", trouble: "", effects: null },
  ...{ isKept: true, unsaved: null, opening: 0 },
  ...{ guess: null, skeleton: null, past: [], future: [], before: null },
  selected: null,
  ...kept,
  size: { w: 1, h: 1 },
  view: { x: 0, y: 0.5, px: 100 },
});

/** So many steps go back. */
const STEPS = 200;

/** The skeleton becomes `next` in one step that can be taken back. */
function step(
  state: SkeletonPageState,
  next: Skeleton,
  from: Skeleton | null = state.skeleton,
): SkeletonPageState {
  if (from === null) return state;
  return {
    ...state,
    skeleton: next,
    past: [...state.past, from].slice(-STEPS),
    future: [],
    before: null,
  };
}

/** What a finger has moved so far becomes a step of its own. */
const settled = (state: SkeletonPageState): SkeletonPageState =>
  state.before === null || state.skeleton === null
    ? state
    : step(state, state.skeleton, state.before);

const slice = createSlice({
  name: "theaterSkeleton",
  initialState: pageStart(),
  reducers: {
    figureAsked: (state) => ({
      ...state,
      ...{ isBusy: true, doing: "", trouble: "" },
    }),
    figureTold: (state, { payload }: PayloadAction<string>) => ({
      ...state,
      doing: payload,
    }),
    pictureAsked: (state) => ({ ...state, opening: state.opening + 1 }),
    /** It is on the canvas, or something came between. */
    pictureSettled: (state) => ({ ...state, opening: state.opening - 1 }),
    troubleRead: (state) => ({ ...state, trouble: "" }),
    figureFailed: (state, { payload }: PayloadAction<string>) => ({
      ...state,
      isBusy: false,
      trouble: payload,
    }),
    figureShown: (
      state,
      {
        payload: { figure, guess, kept, unsaved },
      }: PayloadAction<{
        readonly figure: ShownFigure;
        readonly guess: Skeleton;
        readonly kept: Skeleton | null;
        /** Why it could not be saved. */
        readonly unsaved?: string | undefined;
      }>,
    ) => ({
      ...state,
      unsaved:
        unsaved === undefined ? null : { reason: unsaved, isSaving: false },
      ...{ figure, guess, skeleton: kept ?? guess },
      ...{ past: [], future: [], before: null, selected: null },
      ...{ effects: null, isBusy: false, trouble: "", isKept: true },
    }),
    /** The same figure with other pictures: a drawing was left out, or the sheet
     *  cut anew. Its skeleton and every step back come along. `oldRest`: where
     *  the figure of before stands in the new pictures, for one whose edge is
     *  another one now. */
    figureChanged: (
      given,
      {
        payload: { figure, guess, oldRest = figure.rest },
      }: PayloadAction<{
        readonly figure: ShownFigure;
        readonly guess: Skeleton;
        readonly oldRest?: Rest | undefined;
      }>,
    ) => {
      // The guess is known by being the same object, which a draft is not.
      const state = original(given);
      const old = state.figure;
      if (old === null || state.skeleton === null) return state;
      const moved = (one: Skeleton): Skeleton =>
        one === state.guess ? guess : carried(one, old.rest, oldRest);
      return {
        ...state,
        ...{ figure, guess, skeleton: moved(state.skeleton) },
        ...{ past: state.past.map(moved), future: state.future.map(moved) },
        effects: null,
      };
    },
    /** No new cut waits to be saved: it is a character of this device and on the
     *  canvas, or the settings are those of before again. */
    cutTaken: (state) =>
      state.unsaved?.isCut ? { ...state, unsaved: null } : state,
    /** One that no movement and no edge of the figure comes from. */
    drawingMarked: (
      state,
      {
        payload: { index, isOut },
      }: PayloadAction<{ readonly index: number; readonly isOut: boolean }>,
    ) => ({
      ...state,
      figure: state.figure && {
        ...state.figure,
        drawings: state.figure.drawings.map((one) =>
          one.index === index ? { ...one, isOut } : one,
        ),
      },
    }),
    /** The figure on the canvas keeps the cut that it has. Another one can be on
     *  its way. */
    cutNotSaved: (state, { payload }: PayloadAction<string>) => ({
      ...state,
      unsaved: { reason: payload, isSaving: false, isCut: true as const },
    }),
    /** The figure with that key is being saved again. */
    savedAgain: (state) => ({
      ...state,
      unsaved: state.unsaved && { ...state.unsaved, isSaving: true },
    }),
    /** What became of it, unless another figure is shown by now. */
    savingEnded: (
      state,
      {
        payload: { key, reason, saved },
      }: PayloadAction<{
        readonly key: string;
        readonly reason?: string;
        readonly saved?: Required<
          Pick<ShownFigure, "key" | "name" | "libraryId">
        >;
      }>,
    ) => {
      const { figure } = state;
      if (figure?.key !== key || state.unsaved === null) return state;
      return saved === undefined
        ? { ...state, unsaved: { reason: reason ?? "", isSaving: false } }
        : { ...state, unsaved: null, figure: { ...figure, ...saved } };
    },
    keepingTried: (state, { payload }: PayloadAction<boolean>) => ({
      ...state,
      isKept: payload,
    }),
    pointDragged: (
      state,
      {
        payload: { name, to },
      }: PayloadAction<{ readonly name: SpotName; readonly to: Spot }>,
    ) => {
      const { skeleton, figure } = state;
      if (skeleton === null || figure === null) return state;
      return {
        ...state,
        before: state.before ?? skeleton,
        skeleton: withPoint(skeleton, name, to, figure.aspect),
        selected: { is: "point" as const, name },
      };
    },
    /** All that one finger did is one step. */
    pointLeft: settled,
    limbSet: (
      given,
      {
        payload: { limb, change },
      }: PayloadAction<{
        readonly limb: LimbName;
        readonly change: Partial<Pick<LimbSettings, "swings" | "front">>;
      }>,
    ) => {
      const state = settled(given);
      return state.skeleton === null
        ? state
        : step(state, withLimb(state.skeleton, limb, change));
    },
    /** What a hand holds; `null`: nothing. */
    heldSet: (
      given,
      {
        payload: { side, thing },
      }: PayloadAction<{ readonly side: Side; readonly thing: Held | null }>,
    ) => {
      const state = settled(given);
      return state.skeleton === null
        ? state
        : step(state, withHeld(state.skeleton, side, thing));
    },
    guessTaken: (given) => {
      const state = settled(given);
      return state.guess === null || state.guess === state.skeleton
        ? state
        : step(state, state.guess);
    },
    undone: (given) => {
      const state = settled(given);
      const last = state.past.at(-1);
      if (last === undefined || state.skeleton === null) return state;
      return {
        ...state,
        skeleton: last,
        past: state.past.slice(0, -1),
        future: [state.skeleton, ...state.future],
      };
    },
    redone: (given) => {
      const state = settled(given);
      const [next, ...future] = state.future;
      if (next === undefined || state.skeleton === null) return state;
      return {
        ...state,
        skeleton: next,
        past: [...state.past, state.skeleton],
        future,
      };
    },
    selected: (state, { payload }: PayloadAction<Selected | null>) => ({
      ...state,
      selected: payload,
    }),
    effectsFound: (state, { payload }: PayloadAction<Effects>) => ({
      ...state,
      effects: payload,
    }),
    copyPlaced: (
      state,
      {
        payload: { id, place },
      }: PayloadAction<{ readonly id: PoseId; readonly place: CopyPlace }>,
    ) => ({ ...state, moved: { ...state.moved, [id]: place } }),
    arrangedAgain: (state) => ({ ...state, moved: {} }),
    strengthSet: (state, { payload }: PayloadAction<number>) =>
      Number.isFinite(payload)
        ? {
            ...state,
            strength: MathUtils.clamp(payload, STRENGTH.least, STRENGTH.most),
          }
        : state,
    sized: (state, { payload }: PayloadAction<Size>) => ({
      ...state,
      size: payload,
    }),
    viewed: (state, { payload }: PayloadAction<View>) => ({
      ...state,
      view: payload,
    }),
  },
});

/** Whether Undo of a delete may put that character onto the canvas. A picture
 *  that is not saved, or not yet, may be nowhere else. */
export const mayUndoReplace = ({
  opening,
  unsaved,
  figure,
}: SkeletonPageState): boolean =>
  opening === 0 && unsaved === null && !figure?.isAlone;

export const pageReducer = slice.reducer;
export const pageActions = slice.actions;
