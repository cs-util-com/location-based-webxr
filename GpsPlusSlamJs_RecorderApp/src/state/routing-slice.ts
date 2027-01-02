/**
 * Routing Slice — Redux state for current application screen.
 *
 * Recorder-only routing state. The framework intentionally does not impose a
 * routing pattern; apps that don't need a `'setup' → 'ar' → 'recording' →
 * 'summary'` flow can compose their own slice (or skip Redux routing
 * entirely) via `createSlamAppStore`'s `extraReducers` seam.
 */

import type { PayloadAction } from '@reduxjs/toolkit';
import { createSlice } from '@reduxjs/toolkit';

/** Application screen states for history-based navigation. `replay` is the 3D
 *  view opened from the summary, which waits behind it; a replay opened from
 *  the start screen has no screen of its own. */
export type AppScreen = 'setup' | 'ar' | 'recording' | 'summary' | 'replay';

export interface RoutingState {
  currentScreen: AppScreen;
}

const initialState: RoutingState = {
  currentScreen: 'setup',
};

const routingSlice = createSlice({
  name: 'routing',
  initialState,
  reducers: {
    navigateTo(state, action: PayloadAction<AppScreen>) {
      state.currentScreen = action.payload;
    },
  },
});

export const { navigateTo } = routingSlice.actions;
export const routingReducer = routingSlice.reducer;
