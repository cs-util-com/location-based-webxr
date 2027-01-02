/**
 * `endPage` slice: what a tap on the page after a recording has started and is
 * not over yet. Today that is the opening of the 3D view; once it is open, the
 * routing slice says so.
 *
 * Not persisted into recordings, and gone with the next recording.
 *
 * @see end-page-slice.ts.md
 */
import { createSlice } from '@reduxjs/toolkit';

export interface EndPageState {
  /** `failed`: the last try did not open it; another one is allowed. */
  replay: 'idle' | 'opening' | 'failed';
}

const initialState: EndPageState = { replay: 'idle' };

const endPageSlice = createSlice({
  name: 'endPage',
  initialState,
  reducers: {
    replayOpening(state) {
      state.replay = 'opening';
    },
    replayOpened(state) {
      if (state.replay === 'opening') state.replay = 'idle';
    },
    replayNotOpened(state) {
      if (state.replay === 'opening') state.replay = 'failed';
    },
  },
});

export const { replayOpening, replayOpened, replayNotOpened } =
  endPageSlice.actions;
export const endPageReducer = endPageSlice.reducer;

/** The slice; a store without it (tests) reads as idle. */
export const selectEndPage = (state: {
  endPage?: EndPageState;
}): EndPageState => state.endPage ?? initialState;
