/**
 * What the start screen knows: which of its two lists it shows, the answers
 * to the permission questions, the file of the next recording, the scenario
 * choice with the notes, the opened recordings folder with its recordings,
 * and which second-level page is open. The incomplete recordings have their
 * own slice (`unfinished-sheet-slice.ts`), the chosen scenario too.
 *
 * File handles are imperative and stay outside (`ui/older-recordings.ts`);
 * this state holds plain values only.
 *
 * @see start-screen-slice.ts.md
 */

import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { PermissionCheckResult } from 'gps-plus-slam-app-framework/sensors/permission-checker';

/** The normal recorder, or a scan for a splat. */
export type StartMode = 'record' | 'splat';
/** The second level of the start screen. */
export type StartPage =
  'about' | 'older' | 'scenario' | 'settings' | 'unfinished';

/** The file the next recording is saved into. */
type SaveFileState =
  | { readonly status: 'open' | 'cancelled' }
  | { readonly status: 'chosen'; readonly name: string }
  | { readonly status: 'failed'; readonly reason: string };

/** One recording of the opened folder, without its file handle. */
export interface RecordingSummary {
  /** Its place in the folder's index; the key of its file handle. */
  readonly id: number;
  readonly filename: string;
  readonly recordedAt: number | null;
  readonly scenario: string;
  /** The H3 cells its way crossed; empty without GPS. */
  readonly cells: readonly string[];
  /** Its zip carries no map data yet, so that can be written into it. */
  readonly lacksMapData: boolean;
}

/** The import of reference points from the opened folder. */
export type PointsImport =
  | { readonly kind: 'running'; readonly done: number; readonly total: number }
  | { readonly kind: 'done'; readonly points: number; readonly zips: number }
  | { readonly kind: 'failed'; readonly reason: string };

/** Writing map data into the older zips. */
type MapDataWrite =
  | { readonly kind: 'idle' | 'running' | 'refused' }
  | {
      readonly kind: 'done';
      readonly written: number;
      readonly failed: number;
    };

/** The opened recordings folder. */
export interface OlderRecordingsState {
  readonly folder: {
    readonly status: 'none' | 'reading' | 'open' | 'failed';
    readonly name: string;
    readonly reason: string;
  };
  /** Recordings read so far, and how many there are; null: not counted. */
  readonly total: number | null;
  readonly recordings: readonly RecordingSummary[];
  readonly pointsImport: PointsImport | null;
  readonly mapData: MapDataWrite;
  readonly scenario: string;
  readonly find: string;
  /** The recordings of the place tapped on the map; null: every place. */
  readonly place: readonly number[] | null;
  readonly chosen: number | null;
  readonly ignoreLoopClosures: boolean;
}

export interface StartScreenState {
  readonly mode: StartMode;
  /** Nobody has started the recorder in this browser before. */
  readonly firstVisit: boolean;
  /** The two steps of a scan were read. */
  readonly begun: boolean;
  readonly page: StartPage | null;
  /** The settled needs are shown again. */
  readonly unfolded: boolean;
  readonly storage: 'opening' | 'ready' | 'failed';
  readonly permissions: PermissionCheckResult | null;
  readonly asking: boolean;
  /** The check found no AR and the page gave up recording, until a reload. */
  readonly recordingGivenUp: boolean;
  /** The questions were answered once, whatever the answers were. */
  readonly asked: boolean;
  /** The last question ended with something still refused. */
  readonly stillRefused: boolean;
  /** The device has AR, but it did not start for the last question. */
  readonly arProbeFailed: boolean;
  readonly saveFile: SaveFileState;
  readonly ar: 'closed' | 'opening' | 'failed';
  readonly arReason: string;
  /** A recording is being loaded for a replay, from the tap until the replay
   *  stands or failed. */
  readonly replay: 'none' | 'loading';
  /** One sentence above the button about what just went wrong. */
  readonly problem: string | null;
  readonly scenarios: readonly string[];
  readonly notes: string;
  readonly older: OlderRecordingsState;
}

const NO_FOLDER: OlderRecordingsState = {
  folder: { status: 'none', name: '', reason: '' },
  total: null,
  recordings: [],
  pointsImport: null,
  mapData: { kind: 'idle' },
  scenario: '',
  find: '',
  place: null,
  chosen: null,
  ignoreLoopClosures: false,
};

export const initialStartScreenState: StartScreenState = {
  mode: 'record',
  firstVisit: false,
  begun: false,
  page: null,
  unfolded: false,
  storage: 'opening',
  permissions: null,
  recordingGivenUp: false,
  asking: false,
  asked: false,
  stillRefused: false,
  arProbeFailed: false,
  saveFile: { status: 'open' },
  ar: 'closed',
  arReason: '',
  replay: 'none',
  problem: null,
  scenarios: [],
  notes: '',
  older: NO_FOLDER,
};

const startScreenSlice = createSlice({
  name: 'startScreen',
  initialState: initialStartScreenState,
  reducers: {
    startScreenOpened: (
      state,
      action: PayloadAction<{ mode: StartMode; firstVisit: boolean }>
    ) => ({ ...state, ...action.payload }),
    /** This device cannot record, so the page is the normal recorder's and
     *  offers the older recordings. */
    scanGivenUp: (state) => ({
      ...state,
      mode: 'record' as const,
      recordingGivenUp: true,
    }),
    scanBegun: (state) => ({ ...state, begun: true }),
    startPageOpened: (state, action: PayloadAction<StartPage>) => ({
      ...state,
      page: action.payload,
      problem: null,
    }),
    startPageClosed: (state) => ({ ...state, page: null }),
    needsUnfolded: (state, action: PayloadAction<boolean>) => ({
      ...state,
      unfolded: action.payload,
    }),
    storageOpened: (state) => ({ ...state, storage: 'ready' as const }),
    storageFailed: (state) => ({ ...state, storage: 'failed' as const }),
    permissionsAsked: (state) => ({
      ...state,
      asking: true,
      problem: null,
    }),
    /** The answers of the check or of the browser's own settings. */
    permissionsRead: (state, action: PayloadAction<PermissionCheckResult>) => ({
      ...state,
      // The check also says "no AR" when AR was only slow to answer. By then
      // the page has dropped what a recording needs, so a later "yes" must
      // not offer one: only a reload sets it up again.
      permissions:
        state.recordingGivenUp && state.permissions
          ? { ...action.payload, webxr: state.permissions.webxr }
          : action.payload,
    }),
    /** The answers to the questions just asked. */
    permissionsAnswered: (
      state,
      action: PayloadAction<PermissionCheckResult>
    ) => {
      const { webxr } = action.payload;
      // The question opens AR for a moment, and every fault of that moment
      // reads as "not supported". Only the check knows whether there is AR.
      const arProbeFailed =
        state.permissions?.webxr.supported === true && !webxr.supported;
      return {
        ...state,
        permissions: arProbeFailed
          ? {
              ...action.payload,
              webxr: { ...webxr, supported: true, granted: false },
            }
          : action.payload,
        asking: false,
        asked: true,
        stillRefused: !action.payload.allMandatoryReady,
        arProbeFailed,
      };
    },
    permissionQuestionFailed: (state) => ({
      ...state,
      asking: false,
      problem: 'The browser could not ask. Please try again.',
    }),
    saveFileSettled: (state, action: PayloadAction<SaveFileState>) => ({
      ...state,
      // A dismissed dialog takes nothing back that was chosen before.
      saveFile:
        action.payload.status === 'cancelled' &&
        state.saveFile.status === 'chosen'
          ? state.saveFile
          : action.payload,
    }),
    arOpening: (state) => ({
      ...state,
      ar: 'opening' as const,
      arReason: '',
      problem: null,
    }),
    arOpened: (state) => ({ ...state, ar: 'closed' as const }),
    arFailed: (state, action: PayloadAction<string>) => ({
      ...state,
      ar: 'failed' as const,
      arReason: action.payload,
    }),
    replayLoading: (state) => ({
      ...state,
      replay: 'loading' as const,
      problem: null,
    }),
    replaySettled: (state) => ({ ...state, replay: 'none' as const }),
    startProblemShown: (state, action: PayloadAction<string | null>) => ({
      ...state,
      problem: action.payload,
    }),
    scenariosFound: (state, action: PayloadAction<readonly string[]>) => ({
      ...state,
      scenarios: action.payload,
    }),
    scenarioAdded: (state, action: PayloadAction<string>) => ({
      ...state,
      scenarios: [...new Set([...state.scenarios, action.payload])].sort(),
    }),
    notesWritten: (state, action: PayloadAction<string>) => ({
      ...state,
      notes: action.payload,
    }),

    folderReading: (state, action: PayloadAction<string>) => ({
      ...state,
      problem: null,
      older: {
        ...NO_FOLDER,
        ignoreLoopClosures: state.older.ignoreLoopClosures,
        folder: { status: 'reading', name: action.payload, reason: '' },
      },
    }),
    folderFailed: (state, action: PayloadAction<string>) => ({
      ...state,
      older: {
        ...state.older,
        folder: {
          ...state.older.folder,
          status: 'failed',
          reason: action.payload,
        },
      },
    }),
    /** The browser took the permission for the folder back. */
    folderForgotten: (state) => ({ ...state, older: NO_FOLDER }),
    recordingsCounted: (state, action: PayloadAction<number>) => ({
      ...state,
      older: { ...state.older, total: action.payload },
    }),
    recordingRead: (state, action: PayloadAction<RecordingSummary>) => ({
      ...state,
      older: {
        ...state.older,
        recordings: [...state.older.recordings, action.payload],
      },
    }),
    folderRead: (state) => ({
      ...state,
      older: {
        ...state.older,
        folder: { ...state.older.folder, status: 'open' },
      },
    }),
    pointsImportMoved: (state, action: PayloadAction<PointsImport | null>) => ({
      ...state,
      older: { ...state.older, pointsImport: action.payload },
    }),
    mapDataMoved: (state, action: PayloadAction<MapDataWrite>) => ({
      ...state,
      older: { ...state.older, mapData: action.payload },
    }),
    olderNarrowed: (
      state,
      action: PayloadAction<
        Partial<Pick<OlderRecordingsState, 'scenario' | 'find' | 'place'>>
      >
    ) => ({ ...state, older: { ...state.older, ...action.payload } }),
    recordingChosen: (state, action: PayloadAction<number>) => ({
      ...state,
      problem: null,
      older: { ...state.older, chosen: action.payload },
    }),
    loopClosuresIgnored: (state, action: PayloadAction<boolean>) => ({
      ...state,
      older: { ...state.older, ignoreLoopClosures: action.payload },
    }),
    /** Each recording has a file of its own. */
    nextRecordingPrepared: (state) => ({
      ...state,
      saveFile: { status: 'open' as const },
      ar: 'closed' as const,
      arReason: '',
      problem: null,
      page: null,
      unfolded: false,
      firstVisit: false,
      begun: true,
    }),
  },
});

export const {
  startScreenOpened,
  scanGivenUp,
  scanBegun,
  startPageOpened,
  startPageClosed,
  needsUnfolded,
  storageOpened,
  storageFailed,
  permissionsAsked,
  permissionsRead,
  permissionsAnswered,
  permissionQuestionFailed,
  saveFileSettled,
  arOpening,
  arOpened,
  arFailed,
  replayLoading,
  replaySettled,
  startProblemShown,
  scenariosFound,
  scenarioAdded,
  notesWritten,
  folderReading,
  folderFailed,
  folderForgotten,
  recordingsCounted,
  recordingRead,
  folderRead,
  pointsImportMoved,
  mapDataMoved,
  olderNarrowed,
  recordingChosen,
  loopClosuresIgnored,
  nextRecordingPrepared,
} = startScreenSlice.actions;
export const startScreenReducer = startScreenSlice.reducer;

export function selectStartScreen(state: {
  readonly startScreen: StartScreenState;
}): StartScreenState {
  return state.startScreen;
}

/** The listed recordings: narrowed by place, scenario and name, newest
 *  first. */
export function selectListedRecordings(
  older: OlderRecordingsState
): readonly RecordingSummary[] {
  const find = older.find.trim().toLowerCase();
  return older.recordings
    .filter(
      (r) =>
        (older.place === null || older.place.includes(r.id)) &&
        (older.scenario === '' || r.scenario === older.scenario) &&
        r.filename.toLowerCase().includes(find)
    )
    .sort(
      (a, b) =>
        (b.recordedAt ?? 0) - (a.recordedAt ?? 0) ||
        b.filename.localeCompare(a.filename)
    );
}

/** The recording a replay would play: the chosen one while it is listed,
 *  else the newest listed one. */
export function selectChosenRecording(
  older: OlderRecordingsState
): RecordingSummary | null {
  const listed = selectListedRecordings(older);
  return listed.find((r) => r.id === older.chosen) ?? listed[0] ?? null;
}
