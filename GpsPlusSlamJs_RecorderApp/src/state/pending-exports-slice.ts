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
  /** The session being packaged, shared or dismissed from the list, if any. */
  readonly busySession: string | null;
  /**
   * The session whose zip was packaged from the list and waits for a tap on
   * Share (a share needs a fresh tap). The Blob is kept outside the store.
   */
  readonly readySession: string | null;
  /** How far the busy row's zip build is; null when no row is packaging. */
  readonly progress: {
    readonly filesDone: number;
    readonly filesTotal: number;
  } | null;
}

const initialState: PendingExportsState = {
  entries: [],
  busySession: null,
  readySession: null,
  progress: null,
};

const isCount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0;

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
      // A busy or ready row that left the list is neither any more.
      const listed = (name: string | null) =>
        state.entries.some((e) => e.sessionName === name);
      if (!listed(state.busySession)) {
        state.busySession = null;
        state.progress = null;
      }
      if (!listed(state.readySession)) state.readySession = null;
    },
    /** Only for a listed session, and only one at a time. */
    recoveryStarted(state, action: PayloadAction<string>) {
      if (state.busySession !== null) return;
      const name = action.payload;
      if (!state.entries.some((e) => e.sessionName === name)) return;
      state.busySession = name;
      state.progress = null;
      // Only one zip is kept: working on another row drops the ready one.
      if (state.readySession !== name) state.readySession = null;
    },
    /** The busy row's zip is built and waits for Share. */
    recoveryReady(state, action: PayloadAction<string>) {
      if (state.busySession !== action.payload) return;
      state.readySession = action.payload;
    },
    /**
     * The busy row's zip build moved on. Only for the busy session (a late
     * report from a job of an earlier store names another one), integers
     * only, in range, never backwards.
     */
    recoveryProgressed(
      state,
      action: PayloadAction<{
        sessionName: string;
        filesDone: number;
        filesTotal: number;
      }>
    ) {
      const { sessionName, filesDone, filesTotal } = action.payload ?? {};
      if (state.busySession === null || sessionName !== state.busySession) {
        return;
      }
      if (!isCount(filesDone) || !isCount(filesTotal)) return;
      if (filesDone > filesTotal) return;
      if (state.progress && filesDone < state.progress.filesDone) return;
      state.progress = { filesDone, filesTotal };
    },
    /** Only the busy session's own job ends it (see recoveryProgressed). */
    recoveryEnded(state, action: PayloadAction<string>) {
      if (state.busySession === null || action.payload !== state.busySession) {
        return;
      }
      state.busySession = null;
      state.progress = null;
    },
  },
});

export const {
  pendingExportsLoaded,
  recoveryStarted,
  recoveryReady,
  recoveryProgressed,
  recoveryEnded,
} = pendingExportsSlice.actions;
export const pendingExportsReducer = pendingExportsSlice.reducer;

/** The slice, or the empty list when a store does not carry it. */
export function selectPendingExports(state: {
  pendingExports?: PendingExportsState;
}): PendingExportsState {
  return state.pendingExports ?? initialState;
}
