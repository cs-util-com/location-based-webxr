/**
 * `measuringMode` slice: what is open on the screen while measuring, and in
 * which tracking frame the phone is.
 *
 * NOT PERSISTED: its prefix is not in the recorder store's persisted
 * whitelist. What was measured is in `measurements-slice.ts`.
 *
 * @see measuring-mode-slice.ts.md
 */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { isOdometryFrameMoveType } from 'gps-plus-slam-app-framework/state/odometry-frame-slice';
import { endSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import {
  poseLost,
  poseReceived,
} from 'gps-plus-slam-app-framework/state/tracking-slice';
import { stopStepReached } from './session-export-slice';

/** What the card at the bottom is about. */
export type MeasuringCard =
  | { readonly kind: 'point'; readonly id: string }
  | {
      readonly kind: 'segment';
      readonly fromId: string;
      readonly toId: string;
    }
  | { readonly kind: 'shape'; readonly id: string };

/** A short message in place of the guidance. */
export interface MeasuringNotice {
  readonly text: string;
  readonly detail: string;
  /** Something was achieved: the shutter shows a tick. */
  readonly isDone: boolean;
  /** Epoch ms. */
  readonly untilMs: number;
}

export interface MeasuringModeState {
  readonly isOpen: boolean;
  readonly card: MeasuringCard | null;
  readonly notice: MeasuringNotice | null;
  /** Grows with every move of the tracking frame. A tracking loss counts too:
   *  found again, the phone may believe it is somewhere else. */
  readonly frame: number;
  readonly isLost: boolean;
}

const initialState: MeasuringModeState = {
  isOpen: false,
  card: null,
  notice: null,
  frame: 0,
  isLost: false,
};

const CLOSED = { isOpen: false, card: null, notice: null } as const;

const measuringModeSlice = createSlice({
  name: 'measuringMode',
  initialState,
  reducers: {
    modeOpened: (state): MeasuringModeState => ({ ...state, isOpen: true }),
    modeClosed: (state): MeasuringModeState => ({ ...state, ...CLOSED }),
    cardOpened: (
      state,
      { payload }: PayloadAction<MeasuringCard>
    ): MeasuringModeState => ({ ...state, card: payload, notice: null }),
    cardClosed: (state): MeasuringModeState => ({ ...state, card: null }),
    noticeShown: (
      state,
      { payload }: PayloadAction<MeasuringNotice>
    ): MeasuringModeState => ({ ...state, notice: payload }),
    noticeCleared: (state): MeasuringModeState => ({ ...state, notice: null }),
  },
  extraReducers: (builder) => {
    builder
      // Stop, by the button, by Back or by the end of the AR session.
      .addCase(stopStepReached, (state) => ({ ...state, ...CLOSED }))
      .addCase(endSession, (state) => ({ ...state, ...CLOSED }))
      .addCase(poseLost, (state) =>
        state.isLost ? state : { ...state, isLost: true }
      )
      .addCase(poseReceived, (state) =>
        state.isLost
          ? { ...state, isLost: false, frame: state.frame + 1 }
          : state
      )
      .addMatcher(
        (action: { type: string }) => isOdometryFrameMoveType(action.type),
        (state) => ({ ...state, frame: state.frame + 1 })
      );
  },
});

export const {
  modeOpened,
  modeClosed,
  cardOpened,
  cardClosed,
  noticeShown,
  noticeCleared,
} = measuringModeSlice.actions;
export const measuringModeReducer = measuringModeSlice.reducer;

export function selectMeasuringMode(state: {
  readonly measuringMode: MeasuringModeState;
}): MeasuringModeState {
  return state.measuringMode;
}
