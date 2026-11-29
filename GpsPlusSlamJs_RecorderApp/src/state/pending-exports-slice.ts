/**
 * The setup screen's list of recordings that were never packaged
 * (`storage/pending-exports.ts` is the durable copy), and which one is being
 * packaged from that list right now. Not persisted: the OPFS file is the
 * source, loaded into each store. See pending-exports-slice.ts.md.
 */

import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import {
  isPendingExport,
  type PendingExport,
} from '../storage/pending-exports';

export interface PendingExportsState {
  readonly entries: readonly PendingExport[];
  /** The session being packaged or dismissed from the list, if any. */
  readonly busySession: string | null;
}

const initialState: PendingExportsState = { entries: [], busySession: null };

const pendingExportsSlice = createSlice({
  name: 'pendingExports',
  initialState,
  reducers: {
    /** The list as read from (or just written to) the file. */
    pendingExportsLoaded(
      state,
      action: PayloadAction<readonly PendingExport[]>
    ) {
      const list = action.payload as readonly unknown[] | undefined;
      if (!Array.isArray(list)) return;
      state.entries = list.filter(isPendingExport).map((e) => ({ ...e }));
      // A busy row that left the list is no longer busy.
      if (!state.entries.some((e) => e.sessionName === state.busySession)) {
        state.busySession = null;
      }
    },
    /** Only for a listed session, and only one at a time. */
    recoveryStarted(state, action: PayloadAction<string>) {
      if (state.busySession !== null) return;
      const name = action.payload;
      if (!state.entries.some((e) => e.sessionName === name)) return;
      state.busySession = name;
    },
    recoveryEnded(state) {
      state.busySession = null;
    },
  },
});

export const { pendingExportsLoaded, recoveryStarted, recoveryEnded } =
  pendingExportsSlice.actions;
export const pendingExportsReducer = pendingExportsSlice.reducer;

/** The slice, or the empty list when a store does not carry it. */
export function selectPendingExports(state: {
  pendingExports?: PendingExportsState;
}): PendingExportsState {
  return state.pendingExports ?? initialState;
}
