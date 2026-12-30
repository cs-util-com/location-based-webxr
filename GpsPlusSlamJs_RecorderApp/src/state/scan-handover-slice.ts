/**
 * `scanHandover` slice: how far the finished scan is on its way to the page
 * that makes a splat of it. Only a scan for a splat ever leaves `none`.
 *
 * Not persisted into recordings, and gone with the next recording.
 *
 * @see scan-handover-slice.ts.md
 */
import type { PayloadAction } from '@reduxjs/toolkit';
import { createSlice } from '@reduxjs/toolkit';

export interface ScanHandoverState {
  /** `ready`: the recording is safe in its file, and the way on is open. */
  status: 'none' | 'saving' | 'ready';
  scanId: string | null;
  /** The copy is there too; else the splat page asks for the file. */
  copied: boolean;
}

const initialState: ScanHandoverState = {
  status: 'none',
  scanId: null,
  copied: false,
};

const waitsFor = (state: ScanHandoverState, scanId: string): boolean =>
  state.status === 'saving' && state.scanId === scanId;

const scanHandoverSlice = createSlice({
  name: 'scanHandover',
  initialState,
  reducers: {
    handoverBegun: (_state, action: PayloadAction<string>) => ({
      status: 'saving' as const,
      scanId: action.payload,
      copied: false,
    }),
    handoverEnded(
      state,
      { payload }: PayloadAction<{ scanId: string; copied: boolean }>
    ) {
      if (!waitsFor(state, payload.scanId)) return;
      state.status = 'ready';
      state.copied = payload.copied;
    },
    /** The zip is not proven whole: there is nothing to go on with. */
    handoverRefused: (state, action: PayloadAction<string>) =>
      waitsFor(state, action.payload) ? initialState : state,
  },
});

export const { handoverBegun, handoverEnded, handoverRefused } =
  scanHandoverSlice.actions;
export const scanHandoverReducer = scanHandoverSlice.reducer;

/** The slice; a store without it (replay, tests) reads as none. */
export const selectScanHandover = (state: {
  scanHandover?: ScanHandoverState;
}): ScanHandoverState => state.scanHandover ?? initialState;
