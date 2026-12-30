/**
 * `scanHandover` slice: how far the finished scan is on its way to the page
 * that makes a splat of it, and whether a splat can be made of it at all. Only
 * a scan for a splat ever leaves `none`.
 *
 * Not persisted into recordings, and gone with the next recording.
 *
 * @see scan-handover-slice.ts.md
 */
import type { PayloadAction } from '@reduxjs/toolkit';
import { createSlice } from '@reduxjs/toolkit';
import { CAPTURE_ACTION } from 'gps-plus-slam-app-framework/ar/walk-captures';
import { recordDepthSample } from 'gps-plus-slam-app-framework/state/recording-slice';

export interface ScanHandoverState {
  /** `ready`: the recording is safe in its file, and the way on is open. */
  status: 'none' | 'saving' | 'ready';
  scanId: string | null;
  /** The recording has one photo at least, and one depth sample. */
  hasPhotos: boolean;
  hasDepth: boolean;
}

const initialState: ScanHandoverState = {
  status: 'none',
  scanId: null,
  hasPhotos: false,
  hasDepth: false,
};

const waitsFor = (state: ScanHandoverState, scanId: string): boolean =>
  state.status === 'saving' && state.scanId === scanId;

const scanHandoverSlice = createSlice({
  name: 'scanHandover',
  initialState,
  reducers: {
    handoverBegun(state, action: PayloadAction<string>) {
      state.status = 'saving';
      state.scanId = action.payload;
    },
    handoverEnded(state, action: PayloadAction<string>) {
      if (waitsFor(state, action.payload)) state.status = 'ready';
    },
    /** The zip is not proven whole: there is nothing to go on with. */
    handoverRefused(state, action: PayloadAction<string>) {
      if (!waitsFor(state, action.payload)) return;
      state.status = 'none';
      state.scanId = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(CAPTURE_ACTION, (state) => {
        state.hasPhotos = true;
      })
      .addCase(recordDepthSample, (state) => {
        state.hasDepth = true;
      });
  },
});

export const { handoverBegun, handoverEnded, handoverRefused } =
  scanHandoverSlice.actions;
export const scanHandoverReducer = scanHandoverSlice.reducer;

/** The slice; a store without it (replay, tests) reads as none. */
export const selectScanHandover = (state: {
  scanHandover?: ScanHandoverState;
}): ScanHandoverState => state.scanHandover ?? initialState;

/** What this recording has none of although a splat needs it, or null. */
export const scanLacks = ({
  hasPhotos,
  hasDepth,
}: ScanHandoverState): 'photos' | 'depth' | null =>
  hasPhotos ? (hasDepth ? null : 'depth') : 'photos';
