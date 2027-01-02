/**
 * `sessionExport` slice: where the Stop of a recording is, and where the
 * packaging of its zip is.
 *
 * Stop runs in two parts. The first part is short and awaited: it stops the
 * live feeds, drains every pending write, writes session.json and ends the AR
 * session; `stopStep` names the step it is in, so the Stop button can say
 * so. The summary then shows at once while the second part, the zip, packs
 * in the background; `packaging` is that job's workflow status, and the
 * Share button and the zip tiles are drawn from it.
 *
 * The rules the reducer enforces:
 * - `stopStep` moves forward only (`stopReset` clears it after a failed stop).
 * - Packaging starts from `idle` or `failed` only, with a non-empty session
 *   name and filename, and never twice at once or over a ready zip.
 * - Progress is accepted only while packaging, as integers with
 *   `0 <= filesDone <= filesTotal`, and never counts down.
 * - `ready` and `failed` are reachable only from `packaging`.
 * - `delivered` is set only on a `ready` zip (it left the page, or was
 *   written to the picked save file), and only by a delivery naming its
 *   session; a new packaging clears it. `shared` is set with it when it left
 *   by the Share button. `doubted` takes nothing of that back: it says that
 *   the written file did not prove to be whole.
 * Anything else is ignored, never thrown, so a late or malformed action
 * cannot break the summary.
 *
 * NOT PERSISTED. The slice prefix is not in the recorder store's persisted
 * whitelist, so these actions never enter a recording even though some are
 * dispatched while `isRecording` is still true (pinned in
 * `recorder-store.test.ts`). The zip Blob is not here either: the recorder
 * runtime keeps it (`runtime.keptZip`) tagged with its session's name.
 *
 * @see session-export-slice.ts.md
 */

import type { PayloadAction } from '@reduxjs/toolkit';
import { createSlice } from '@reduxjs/toolkit';
import type { QrAnchorOutcome } from '../qr/qr-level-zip-contributor';

/** The awaited part of Stop, in order. */
export const STOP_STEPS = ['stopping', 'saving', 'closingAr', 'done'] as const;
export type StopStep = (typeof STOP_STEPS)[number];

type PackagingStatus = 'idle' | 'packaging' | 'ready' | 'failed';

export interface SessionExportState {
  /** The Stop step in progress, or null when no stop has started. */
  stopStep: StopStep | null;
  packaging: PackagingStatus;
  /** The recording being packaged (its OPFS folder name). */
  sessionName: string | null;
  /** The name the zip is shared or saved under. */
  zipFilename: string | null;
  /** Session files added to the zip so far, and how many there are. */
  filesDone: number;
  filesTotal: number;
  /** Set on `ready`. */
  zipSizeBytes: number | null;
  zipFileCount: number | null;
  /** What the zip build decided per printed QR code; set on `ready`. */
  qrAnchors: QrAnchorOutcome[];
  /** Set on `failed`. */
  error: string | null;
  /** The ready zip left the device (shared, downloaded or saved to file). */
  delivered: boolean;
  /** It left by the Share button, which proves nothing about the file. */
  shared: boolean;
  /** The file it was written to did not prove to hold all of it. */
  doubted: boolean;
}

const initialState: SessionExportState = {
  stopStep: null,
  packaging: 'idle',
  sessionName: null,
  zipFilename: null,
  filesDone: 0,
  filesTotal: 0,
  zipSizeBytes: null,
  zipFileCount: null,
  qrAnchors: [],
  error: null,
  delivered: false,
  shared: false,
  doubted: false,
};

const isCount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0;

const isName = (s: unknown): s is string =>
  typeof s === 'string' && s.trim().length > 0;

const isReadyZipOf = (state: SessionExportState, name: unknown): boolean =>
  state.packaging === 'ready' && isName(name) && name === state.sessionName;

const sessionExportSlice = createSlice({
  name: 'sessionExport',
  initialState,
  reducers: {
    stopStepReached(state, action: PayloadAction<StopStep>) {
      const next = STOP_STEPS.indexOf(action.payload);
      if (next < 0) return;
      const current =
        state.stopStep === null ? -1 : STOP_STEPS.indexOf(state.stopStep);
      if (next > current) state.stopStep = action.payload;
    },
    stopReset(state) {
      state.stopStep = null;
    },
    packagingStarted(
      state,
      action: PayloadAction<{ sessionName: string; zipFilename: string }>
    ) {
      if (state.packaging !== 'idle' && state.packaging !== 'failed') return;
      const { sessionName, zipFilename } = action.payload ?? {};
      if (!isName(sessionName) || !isName(zipFilename)) return;
      state.packaging = 'packaging';
      state.sessionName = sessionName;
      state.zipFilename = zipFilename;
      state.filesDone = 0;
      state.filesTotal = 0;
      state.zipSizeBytes = null;
      state.zipFileCount = null;
      state.qrAnchors = [];
      state.error = null;
      state.delivered = false;
      state.shared = false;
      state.doubted = false;
    },
    packagingProgressed(
      state,
      action: PayloadAction<{ filesDone: number; filesTotal: number }>
    ) {
      if (state.packaging !== 'packaging') return;
      const { filesDone, filesTotal } = action.payload ?? {};
      if (!isCount(filesDone) || !isCount(filesTotal)) return;
      if (filesDone > filesTotal || filesDone < state.filesDone) return;
      state.filesDone = filesDone;
      state.filesTotal = filesTotal;
    },
    packagingSucceeded(
      state,
      action: PayloadAction<{
        zipSizeBytes: number;
        zipFileCount: number;
        qrAnchors: readonly QrAnchorOutcome[];
      }>
    ) {
      if (state.packaging !== 'packaging') return;
      const payload = action.payload as typeof action.payload | undefined;
      if (!payload) return;
      const { zipSizeBytes, zipFileCount, qrAnchors } = payload;
      if (!isCount(zipSizeBytes) || !isCount(zipFileCount)) return;
      state.packaging = 'ready';
      state.zipSizeBytes = zipSizeBytes;
      state.zipFileCount = zipFileCount;
      // Array.isArray narrows a readonly array to any[]; restate its type.
      const anchors: readonly QrAnchorOutcome[] | undefined = qrAnchors;
      state.qrAnchors = Array.isArray(anchors)
        ? (anchors as readonly QrAnchorOutcome[]).slice()
        : [];
    },
    packagingFailed(state, action: PayloadAction<{ error: string }>) {
      if (state.packaging !== 'packaging') return;
      const error = action.payload?.error;
      state.packaging = 'failed';
      state.error = isName(error) ? error : 'Unknown error';
    },
    /** The ready zip of the named session has more in it now. */
    zipExtended(
      state,
      action: PayloadAction<{
        sessionName: string;
        zipSizeBytes: number;
        zipFileCount: number;
      }>
    ) {
      const { sessionName, zipSizeBytes, zipFileCount } = action.payload;
      if (state.packaging !== 'ready' || sessionName !== state.sessionName) {
        return;
      }
      if (!isCount(zipSizeBytes) || !isCount(zipFileCount)) return;
      state.zipSizeBytes = zipSizeBytes;
      state.zipFileCount = zipFileCount;
    },
    /** The zip of the named session left the page. A share resolves long
     *  after its tap, so a late one naming another session is ignored. */
    zipDelivered(state, action: PayloadAction<string>) {
      if (isReadyZipOf(state, action.payload)) state.delivered = true;
    },
    /** The same, by the Share button. */
    zipShared(state, action: PayloadAction<string>) {
      if (!isReadyZipOf(state, action.payload)) return;
      state.delivered = true;
      state.shared = true;
    },
    /** The browser kept its copy, because the written file is not proven. */
    zipDoubted(state, action: PayloadAction<string>) {
      if (isReadyZipOf(state, action.payload)) state.doubted = true;
    },
  },
});

export const {
  stopStepReached,
  stopReset,
  packagingStarted,
  packagingProgressed,
  packagingSucceeded,
  packagingFailed,
  zipExtended,
  zipDelivered,
  zipShared,
  zipDoubted,
} = sessionExportSlice.actions;
export const sessionExportReducer = sessionExportSlice.reducer;

/** The slice; a store without it (replay, tests) reads as idle. */
export function selectSessionExport(state: {
  sessionExport?: SessionExportState;
}): SessionExportState {
  return state.sessionExport ?? initialState;
}
