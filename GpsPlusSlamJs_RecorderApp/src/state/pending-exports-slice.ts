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

/** A recording folder in OPFS that has no list entry (an older version's
 *  recording, or the legacy flat layout): not finished either. */
interface UnlistedRecordingState {
  readonly scenarioName: string;
  readonly sessionName: string;
  /** The start its folder name carries, or null. */
  readonly recordedAt: number | null;
}

export interface PendingExportsState {
  readonly entries: readonly PendingExport[];
  /** The recording folders without an entry, from the last scan. */
  readonly unlisted: readonly UnlistedRecordingState[];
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
  /**
   * The last load of the unfinished recordings failed: nothing is known
   * about them, so it is not "nothing unfinished". Cleared by the next
   * full load (the folder scan, {@link unlistedRecordingsFound}).
   */
  readonly loadFailed: boolean;
}

const initialState: PendingExportsState = {
  entries: [],
  unlisted: [],
  busySession: null,
  readySession: null,
  progress: null,
  loadFailed: false,
};

const isCount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0;

function isUnlisted(value: unknown): value is UnlistedRecordingState {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.scenarioName === 'string' &&
    typeof v.sessionName === 'string' &&
    v.sessionName.length > 0 &&
    (v.recordedAt === null ||
      (typeof v.recordedAt === 'number' && Number.isFinite(v.recordedAt)))
  );
}

/** Whether `name` is a listed entry or an unlisted folder. */
function isKnown(
  state: {
    readonly entries: readonly PendingExport[];
    readonly unlisted: readonly UnlistedRecordingState[];
  },
  name: string | null
): boolean {
  return (
    name !== null &&
    (state.entries.some((e) => e.sessionName === name) ||
      state.unlisted.some((u) => u.sessionName === name))
  );
}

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
      // A released entry is on its way out: it is never shown.
      state.entries = list
        .filter(isPendingExport)
        .filter((e) => e.released !== true)
        .map((e) => ({ ...e }));
      // A busy or ready row that left the list is neither any more.
      if (!isKnown(state, state.busySession)) {
        state.busySession = null;
        state.progress = null;
      }
      if (!isKnown(state, state.readySession)) state.readySession = null;
    },
    /**
     * The recording folders without an entry, as the last scan found them.
     * A malformed item is dropped alone; a busy or ready row that is in
     * neither list any more is neither.
     */
    unlistedRecordingsFound(
      state,
      action: PayloadAction<readonly UnlistedRecordingState[]>
    ) {
      const list = action.payload as readonly unknown[] | undefined;
      if (!Array.isArray(list)) return;
      state.loadFailed = false;
      state.unlisted = list.filter(isUnlisted).map((u) => ({
        scenarioName: u.scenarioName,
        sessionName: u.sessionName,
        recordedAt: u.recordedAt,
      }));
      if (!isKnown(state, state.busySession)) {
        state.busySession = null;
        state.progress = null;
      }
      if (!isKnown(state, state.readySession)) state.readySession = null;
    },
    /** The load of the unfinished recordings failed; the rows on screen
     *  are kept, but they may not be all. */
    unfinishedLoadFailed(state) {
      state.loadFailed = true;
    },
    /** Only for a known session, and only one at a time. */
    recoveryStarted(state, action: PayloadAction<string>) {
      if (state.busySession !== null) return;
      const name = action.payload;
      if (!isKnown(state, name)) return;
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
  unlistedRecordingsFound,
  unfinishedLoadFailed,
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
