/**
 * `odometryFrame` slice: counts the actions that move the raw odometry frame
 * (every segmenting action, and the XR reference-space reset), so a store
 * subscriber can tell that the frame moved without seeing the actions.
 *
 * The count is the one decision point for "the frame moved since I last
 * looked": a subscriber compares it with the value it saw. Only a change
 * means anything. The reference-space reset (`tracking/originReset`) is not
 * recorded, so a replay counts fewer moves than its live session; the
 * segmenting actions it is followed by are recorded.
 *
 * Sidecar: `odometry-frame-slice.ts.md`.
 */

import { createSlice, type UnknownAction } from '@reduxjs/toolkit';
import { isSegmentingActionType } from './segmenting-actions';
import { originReset } from './tracking-slice';

export interface OdometryFrameState {
  /** Actions seen so far that moved the raw odometry frame. */
  readonly moves: number;
}

const initialState: OdometryFrameState = { moves: 0 };

/** Does an action of this type move the raw odometry frame? */
export function isOdometryFrameMoveType(type: string): boolean {
  return isSegmentingActionType(type) || type === originReset.type;
}

function movesFrame(action: UnknownAction): boolean {
  return (
    typeof action.type === 'string' && isOdometryFrameMoveType(action.type)
  );
}

const odometryFrameSlice = createSlice({
  name: 'odometryFrame',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder.addMatcher(movesFrame, (state) => ({ moves: state.moves + 1 }));
  },
});

export const odometryFrameReducer = odometryFrameSlice.reducer;

/** The structural root the selector takes. */
export interface RootWithOdometryFrame {
  readonly odometryFrame?: OdometryFrameState;
}

/** How many frame moves the store has seen; 0 without the slice. */
export function selectOdometryFrameMoves(state: RootWithOdometryFrame): number {
  return state.odometryFrame?.moves ?? 0;
}
