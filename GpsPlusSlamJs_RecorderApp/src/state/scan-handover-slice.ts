/**
 * `scanHandover` slice: how far the finished recording is on its way to the
 * page that makes a splat of it, and whether a splat can be made of it at all.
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
  /** `offered`: the recording lies in its file, and its copy for that page is
   *  made once the person asks. `ready`: the way on is open. */
  status: 'none' | 'offered' | 'saving' | 'ready';
  scanId: string | null;
  /** The photos of the recording so far. */
  photos: number;
  /** The recording has one depth sample at least. */
  hasDepth: boolean;
}

/**
 * Fewest photos a splat is offered for. The splat page itself trains on
 * anything; from one or two views there is no shape to find. PROVISIONAL: no
 * walk this short was ever trained to compare.
 */
export const MIN_SPLAT_PHOTOS = 3;

const initialState: ScanHandoverState = {
  status: 'none',
  scanId: null,
  photos: 0,
  hasDepth: false,
};

const isOnItsWay = (state: ScanHandoverState, scanId: string): boolean =>
  state.scanId === scanId &&
  (state.status === 'offered' || state.status === 'saving');

const scanHandoverSlice = createSlice({
  name: 'scanHandover',
  initialState,
  reducers: {
    handoverOffered(state, action: PayloadAction<string>) {
      state.status = 'offered';
      state.scanId = action.payload;
    },
    handoverBegun(state, action: PayloadAction<string>) {
      state.status = 'saving';
      state.scanId = action.payload;
    },
    handoverEnded(state, action: PayloadAction<string>) {
      if (state.status === 'saving' && state.scanId === action.payload) {
        state.status = 'ready';
      }
    },
    /** The zip is not proven whole: there is nothing to go on with. */
    handoverRefused(state, action: PayloadAction<string>) {
      if (!isOnItsWay(state, action.payload)) return;
      state.status = 'none';
      state.scanId = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(CAPTURE_ACTION, (state) => {
        state.photos += 1;
      })
      .addCase(recordDepthSample, (state) => {
        state.hasDepth = true;
      });
  },
});

export const {
  handoverOffered,
  handoverBegun,
  handoverEnded,
  handoverRefused,
} = scanHandoverSlice.actions;
export const scanHandoverReducer = scanHandoverSlice.reducer;

/** The slice; a store without it (replay, tests) reads as none. */
export const selectScanHandover = (state: {
  scanHandover?: ScanHandoverState;
}): ScanHandoverState => state.scanHandover ?? initialState;

/** What this recording has too little of for a splat, or null. */
export const scanLacks = ({
  photos,
  hasDepth,
}: ScanHandoverState): 'photos' | 'more-photos' | 'depth' | null => {
  if (photos === 0) return 'photos';
  if (photos < MIN_SPLAT_PHOTOS) return 'more-photos';
  return hasDepth ? null : 'depth';
};
