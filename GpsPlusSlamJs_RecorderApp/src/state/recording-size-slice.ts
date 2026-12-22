/**
 * `recordingSize` slice: how many bytes the running recording has written to
 * storage, and whether its one size warning was shown.
 *
 * The splat trainer refuses a zip above the framework's
 * `maxArchiveBytes`, so the recorder warns before a walk grows past it. The
 * files are packed without compression, so their sum is close to the zip's
 * size.
 *
 * The rules the reducer enforces:
 * - Only a finite, non-negative byte count is added, so one bad number
 *   never poisons the sum.
 * - `startSession` starts at zero, as the reset for a new recording does.
 *
 * NOT PERSISTED: the slice prefix is not in the recorder store's persisted
 * whitelist (pinned in `recorder-store.test.ts`). A persisted count would be
 * a file of its own, counted again, without end.
 *
 * @see recording-size-slice.ts.md
 */

import type { PayloadAction } from '@reduxjs/toolkit';
import { createSlice } from '@reduxjs/toolkit';
import {
  startSession,
  type RecordingState,
} from 'gps-plus-slam-app-framework/state/recording-slice';
import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import { isRecordingActive } from './recording-active';
import {
  selectSessionExport,
  type SessionExportState,
} from './session-export-slice';

/**
 * From which share of the archive limit the recording is warned about. A
 * starting value, not tried in the field: the last 10 % (about 100 MB) are
 * several minutes of recording, and also hold what the zip adds to the
 * counted files (its list of contents, the COLMAP model, the log). A very
 * small depth cell size makes the COLMAP model alone larger than that, and
 * the warning then comes too late; only the summary's sentence is left. At 0.6
 * the warning would end walks that still fit; 0.95 halves the room for both.
 */
export const SIZE_WARNING_SHARE = 0.9;

export interface RecordingSizeState {
  /** Bytes of the actions and photos that reached storage. */
  bytesWritten: number;
  /** The size warning of this recording was shown. */
  warningShown: boolean;
}

const initialState: RecordingSizeState = {
  bytesWritten: 0,
  warningShown: false,
};

const recordingSizeSlice = createSlice({
  name: 'recordingSize',
  initialState,
  reducers: {
    recordingBytesWritten(state, action: PayloadAction<number>) {
      const bytes = action.payload;
      if (!Number.isFinite(bytes) || bytes < 0) return;
      state.bytesWritten += bytes;
    },
    sizeWarningShown(state) {
      state.warningShown = true;
    },
  },
  extraReducers: (builder) => {
    builder.addCase(startSession, () => initialState);
  },
});

export const { recordingBytesWritten, sizeWarningShown } =
  recordingSizeSlice.actions;
export const recordingSizeReducer = recordingSizeSlice.reducer;

interface SizedState {
  readonly recordingSize?: RecordingSizeState;
  readonly recording?: RecordingState;
  readonly sessionExport?: SessionExportState;
}

/** The bytes written; a store without the slice reads as 0. */
export function selectRecordingBytes(state: SizedState): number {
  return (state.recordingSize ?? initialState).bytesWritten;
}

/** The running recording nears the archive limit and was not warned about.
 *  False while it stops: the summary then says how large the zip became. */
export function selectSizeWarningDue(state: SizedState): boolean {
  const { bytesWritten, warningShown } = state.recordingSize ?? initialState;
  return (
    !warningShown &&
    bytesWritten >=
      SIZE_WARNING_SHARE * DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes &&
    isRecordingActive(state, selectSessionExport(state).stopStep !== null)
  );
}
