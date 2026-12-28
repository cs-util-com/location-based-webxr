/**
 * `photoPositions` slice: how far the calculation of the exact photo
 * positions of the finished recording is, as the summary shows it.
 *
 * The rules the reducer enforces:
 * - One recording at a time: every action names its recording, and one that
 *   names another (a late answer after the reset) is ignored.
 * - `running` starts from `off` only and never counts down.
 * - `leaving` is set only while a calculation belongs to the summary.
 * - `saving` comes from `running` only, `done` from `saving` only.
 * Anything else is ignored, never thrown.
 *
 * Not persisted: it describes this page's work, not the recording.
 *
 * @see photo-positions-slice.ts.md
 */

import type { PayloadAction } from '@reduxjs/toolkit';
import { createSlice } from '@reduxjs/toolkit';

export interface PhotoPositionsState {
  /** `kept`: the recorded positions stay. `failed`: the zip is not known to be
   *  whole, after the write or before it. */
  phase: 'off' | 'running' | 'saving' | 'done' | 'kept' | 'failed';
  sessionName: string | null;
  /** The piece of the walk that is calculated (from 1), and how many there
   *  are; both 0 until that is known. */
  piece: number;
  pieces: number;
  /** How far all of it is, 0 to 1. */
  fraction: number;
  /** The person has left the summary, which waits for the end of this. */
  leaving: boolean;
}

const initialState: PhotoPositionsState = {
  phase: 'off',
  sessionName: null,
  piece: 0,
  pieces: 0,
  fraction: 0,
  leaving: false,
};

interface Progress {
  readonly sessionName: string;
  readonly piece: number;
  readonly pieces: number;
  /** How far this piece is, 0 to 1. */
  readonly fraction: number;
}

interface Ended {
  readonly sessionName: string;
  readonly phase: 'done' | 'kept' | 'failed';
}

const photoPositionsSlice = createSlice({
  name: 'photoPositions',
  initialState,
  reducers: {
    photoPositionsStarted(state, action: PayloadAction<string>) {
      if (state.phase !== 'off') return;
      state.phase = 'running';
      state.sessionName = action.payload;
    },
    photoPositionsProgressed(state, action: PayloadAction<Progress>) {
      const { sessionName, piece, pieces, fraction } = action.payload;
      if (state.phase !== 'running' || sessionName !== state.sessionName) {
        return;
      }
      const all = (piece - 1 + fraction) / pieces;
      if (!(all >= state.fraction && all <= 1)) return;
      state.piece = piece;
      state.pieces = pieces;
      state.fraction = all;
    },
    photoPositionsSaving(state, action: PayloadAction<string>) {
      if (state.phase !== 'running' || action.payload !== state.sessionName) {
        return;
      }
      state.phase = 'saving';
    },
    /** Whether leaving the summary waits for the end. Without a calculation
     *  there is nothing to wait for. */
    photoPositionsAwaited(state, action: PayloadAction<boolean>) {
      if (state.phase !== 'off') state.leaving = action.payload;
    },
    photoPositionsEnded(state, action: PayloadAction<Ended>) {
      const { sessionName, phase } = action.payload;
      if (sessionName !== state.sessionName) return;
      const allowed =
        state.phase === 'saving' ||
        (state.phase === 'running' && phase !== 'done');
      if (allowed) state.phase = phase;
    },
  },
});

export const {
  photoPositionsStarted,
  photoPositionsProgressed,
  photoPositionsSaving,
  photoPositionsAwaited,
  photoPositionsEnded,
} = photoPositionsSlice.actions;
export const photoPositionsReducer = photoPositionsSlice.reducer;

/** A store that has the slice; one without it (tests) reads as `off`. */
export interface WithPhotoPositions {
  readonly photoPositions?: PhotoPositionsState;
}

export function selectPhotoPositions(
  state: WithPhotoPositions
): PhotoPositionsState {
  return state.photoPositions ?? initialState;
}

/** Whether the zip is being written right now: nobody may leave, share it or
 *  start a new recording. */
export function selectSavingPositions(state: WithPhotoPositions): boolean {
  return selectPhotoPositions(state).phase === 'saving';
}
