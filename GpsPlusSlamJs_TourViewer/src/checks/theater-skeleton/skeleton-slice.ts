/**
 * What the skeleton page is about: the figure, its skeleton with every step
 * back, what is selected, where the copies stand and what is on the screen.
 *
 * Sidecar: `skeleton-slice.ts.md`.
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { MathUtils } from "three";
import { STRENGTH } from "../../theater/figure-player";
import type { PoseId } from "../../theater/figure-poses";
import {
  withLimb,
  withPoint,
  type LimbName,
  type LimbSettings,
  type PointName,
  type Skeleton,
  type Spot,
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
  readonly name: string;
  /** How wide its picture is, times its height. */
  readonly aspect: number;
}

export type Selected =
  | { readonly is: "point"; readonly name: PointName }
  | { readonly is: "limb"; readonly name: LimbName }
  | { readonly is: "copy"; readonly id: PoseId };

/** What the settings of each limb can change on this figure. */
export type Effects = Readonly<
  Record<LimbName, { readonly swings: boolean; readonly front: boolean }>
>;

export interface SkeletonPageState {
  readonly figure: ShownFigure | null;
  /** Another one is being fetched. */
  readonly isBusy: boolean;
  /** What went wrong, in words. */
  readonly trouble: string;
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
  ...{ figure: null, isBusy: true, trouble: "", effects: null },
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

const slice = createSlice({
  name: "theaterSkeleton",
  initialState: pageStart(),
  reducers: {
    figureAsked: (state) => ({ ...state, isBusy: true, trouble: "" }),
    figureFailed: (state, { payload }: PayloadAction<string>) => ({
      ...state,
      isBusy: false,
      trouble: payload,
    }),
    figureShown: (
      state,
      {
        payload: { figure, guess, kept },
      }: PayloadAction<{
        readonly figure: ShownFigure;
        readonly guess: Skeleton;
        readonly kept: Skeleton | null;
      }>,
    ) => ({
      ...state,
      ...{ figure, guess, skeleton: kept ?? guess },
      ...{ past: [], future: [], before: null, selected: null },
      ...{ effects: null, isBusy: false, trouble: "" },
    }),
    pointDragged: (
      state,
      {
        payload: { name, to },
      }: PayloadAction<{ readonly name: PointName; readonly to: Spot }>,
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
    pointLeft: (state) =>
      state.before === null || state.skeleton === null
        ? state
        : step(state, state.skeleton, state.before),
    limbSet: (
      state,
      {
        payload: { limb, change },
      }: PayloadAction<{
        readonly limb: LimbName;
        readonly change: Partial<LimbSettings>;
      }>,
    ) =>
      state.skeleton === null
        ? state
        : step(state, withLimb(state.skeleton, limb, change)),
    guessTaken: (state) =>
      state.guess === null || state.guess === state.skeleton
        ? state
        : step(state, state.guess),
    undone: (state) => {
      const last = state.past.at(-1);
      if (last === undefined || state.skeleton === null) return state;
      // A finger that still holds a point goes back with it.
      return {
        ...state,
        skeleton: last,
        past: state.past.slice(0, -1),
        future: [state.skeleton, ...state.future],
        before: null,
      };
    },
    redone: (state) => {
      const [next, ...future] = state.future;
      if (next === undefined || state.skeleton === null) return state;
      return {
        ...state,
        skeleton: next,
        past: [...state.past, state.skeleton],
        future,
        before: null,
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

export const pageReducer = slice.reducer;
export const pageActions = slice.actions;
