/**
 * Replay notes: what a replay changed in the recording it plays, for the
 * views that say why they show what they show. Only a replay dispatches
 * into it; a live store keeps the defaults.
 *
 * - `loopClosuresIgnored`: how many recorded revisit corrections
 *   (`gpsData/revisitCorrectionReceived`) the "Ignore loop closures" replay
 *   option dropped before the replay started. The stats overlay's revisit
 *   row says so instead of dashes.
 *
 * Kept across the store reset: the note describes the whole replay, which
 * can span a reset. Not persisted: the slice prefix is not in the store's
 * persisted prefixes, and a replay store records nothing anyway.
 *
 * Sidecar: `replay-notes-slice.ts.md`.
 */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export interface ReplayNotesState {
  /** Recorded revisit corrections dropped at replay start (0: none). */
  readonly loopClosuresIgnored: number;
}

const initialState: ReplayNotesState = { loopClosuresIgnored: 0 };

const replayNotesSlice = createSlice({
  name: 'replayNotes',
  initialState,
  reducers: {
    /** Set the count; a value that is not a whole number >= 0 is ignored. */
    loopClosuresIgnored(state, action: PayloadAction<number>) {
      const count = action.payload;
      if (!Number.isInteger(count) || count < 0) return state;
      return { loopClosuresIgnored: count };
    },
  },
});

export const { loopClosuresIgnored } = replayNotesSlice.actions;
export const replayNotesReducer = replayNotesSlice.reducer;

/** The count of ignored recorded corrections; 0 for a store without notes. */
export function selectLoopClosuresIgnored(state: {
  readonly replayNotes?: ReplayNotesState;
}): number {
  return state.replayNotes?.loopClosuresIgnored ?? 0;
}
