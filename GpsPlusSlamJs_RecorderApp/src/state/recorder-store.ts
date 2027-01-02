/**
 * Recorder Store — composable store for the recorder app.
 *
 * Wraps the framework's `createSlamAppStore` factory and supplies the
 * recorder-specific slices (refPoints, routing, scenario) plus the
 * framework `qrDetected` slice, and narrows the state type to
 * `CombinedRootState` for recorder consumers. The framework does not
 * ship a `createRecorderStore`; that wrapper lives here in the app.
 *
 * Consumers import each symbol from its own source (e.g. recording actions
 * from `gps-plus-slam-app-framework/state/recording-slice`, GPS/QR actions
 * and raw sensor types from `gps-plus-slam-app-framework/state`, scenario
 * actions from `./scenario-slice`).
 *
 * NOTE: The recorder app takes no direct dependency on `gps-plus-slam-js`;
 * core-library symbols are consumed via the framework's curated re-export
 * surface. Raw sensor types (`RawDeviceOrientation` & friends) must come from
 * the `gps-plus-slam-app-framework/state` subpath, not the framework root
 * barrel: the root barrel exposes a structurally different (nullable) sensor
 * variant from `sensors/gps.ts`. See `recorder-store-types.test.ts`.
 */

import { type LibraryRootState } from 'gps-plus-slam-app-framework/core';
import {
  createSlamAppStore,
  type SlamAppCompassOptions,
  type SlamAppStore,
} from 'gps-plus-slam-app-framework/state/create-slam-app-store';
import {
  slicePrefixOf,
  qrDetectedReducer,
  recordQrDetection,
  setQrMaxHistory,
  type QrDetectedState,
} from 'gps-plus-slam-app-framework/state';
import {
  addRefPointEntry,
  refPointsReducer,
  type RefPointsState,
} from './ref-points-slice';
import type { RecordingState } from 'gps-plus-slam-app-framework/state/recording-slice';
import type { TrackingSliceState } from 'gps-plus-slam-app-framework/state/tracking-slice';
import type { TrackingQualitySliceState } from 'gps-plus-slam-app-framework';
import type { ArSpaceCorrectionState } from 'gps-plus-slam-app-framework/state/ar-space-correction-slice';
import type { OdometryFrameState } from 'gps-plus-slam-app-framework/state/odometry-frame-slice';
import type { StorageBackend } from 'gps-plus-slam-app-framework/storage/storage-backend';
import { ScenarioWrappingStorageBackend } from '../storage/scenario-storage';
import type { SessionMetadata as OpfsSessionMetadata } from 'gps-plus-slam-app-framework/storage/opfs-storage';
import { routingReducer, type RoutingState } from './routing-slice';
import { scenarioReducer, type ScenarioState } from './scenario-slice';
import {
  sessionExportReducer,
  type SessionExportState,
} from './session-export-slice';
import { endPageReducer, type EndPageState } from './end-page-slice';
import {
  photoPositionsReducer,
  type PhotoPositionsState,
} from './photo-positions-slice';
import {
  scanHandoverReducer,
  type ScanHandoverState,
} from './scan-handover-slice';
import {
  recordingSizeReducer,
  type RecordingSizeState,
} from './recording-size-slice';
import {
  unfinishedSheetReducer,
  type UnfinishedSheetState,
} from './unfinished-sheet-slice';
import {
  startScreenReducer,
  type StartScreenState,
} from './start-screen-slice';
import {
  recordingCounterReducer,
  type RecordingCounterState,
} from './recording-counter';
import {
  replayNotesReducer,
  type ReplayNotesState,
} from './replay-notes-slice';
import {
  surveyPointsReducer,
  type SurveyPointsState,
} from './survey-points-slice';
import {
  measurementsReducer,
  rayFired,
  type MeasurementsState,
} from './measurements-slice';
import {
  measuringModeReducer,
  type MeasuringModeState,
} from './measuring-mode-slice';

// --- Recorder-owned types ---

/**
 * Combined root state: library state + recorder slices (recording, refPoints,
 * routing, scenario). Composed by `createRecorderStore`.
 */
export interface CombinedRootState extends LibraryRootState {
  recording: RecordingState;
  tracking: TrackingSliceState;
  trackingQuality: TrackingQualitySliceState;
  arSpaceCorrection: ArSpaceCorrectionState;
  odometryFrame: OdometryFrameState;
  refPoints: RefPointsState;
  routing: RoutingState;
  scenario: ScenarioState;
  qrDetected: QrDetectedState;
  sessionExport: SessionExportState;
  photoPositions: PhotoPositionsState;
  scanHandover: ScanHandoverState;
  endPage: EndPageState;
  recordingSize: RecordingSizeState;
  unfinishedSheet: UnfinishedSheetState;
  startScreen: StartScreenState;
  recordingCounter: RecordingCounterState;
  replayNotes: ReplayNotesState;
  surveyPoints: SurveyPointsState;
  measurements: MeasurementsState;
  measuringMode: MeasuringModeState;
}

/**
 * Per-marker live-history cap the recorder opts into: a longer debug trail
 * than the framework default (32) WITHOUT moving that shared default for one
 * consumer. The action LOG still captures every detection regardless of the
 * cap; this only bounds the live reduced state the debug viz reads.
 */
export const RECORDER_QR_MAX_HISTORY = 100;

/**
 * Recorder store handle: the framework's `SlamAppStore` already provides
 * this surface; we narrow the state type to `CombinedRootState` for
 * recorder consumers.
 */
export interface RecorderStore {
  getState: () => CombinedRootState;
  dispatch: SlamAppStore['dispatch'];
  subscribe: (listener: () => void) => () => void;
  writeFrame: (blob: Blob, index: number) => Promise<void>;
  writeSessionMetadata: (metadata: OpfsSessionMetadata) => Promise<void>;
  /**
   * Drains the persistence middleware's async WriteQueue. The stop flow
   * awaits this before anything reads the session's `actions/` (final
   * sync, ZIP export) — see recording-session-handlers `performStop`.
   */
  flushPendingActionWrites: () => Promise<void>;
  /**
   * Resolves once every `writeFrame` started so far has settled (failed
   * ones included). The stop flow awaits it before packaging, so a frame
   * still being written is not missing from the zip.
   */
  flushPendingFrameWrites: () => Promise<void>;
}

export interface RecorderStoreOptions {
  /** Show toast / surface errors on persistence failures. */
  onWriteFailure?: (error: Error) => void;
  /** Override default OPFS backend (tests / replay → NullStorageBackend). */
  storageBackend?: StorageBackend;
  /** Disable RTK dev-only middleware in high-throughput replay scenarios. */
  enableDevChecks?: boolean;
  /** Override the bundled community license key. */
  licenseKey?: string;
  /**
   * Compass alignment opt-ins (Phase-4). Each is forwarded to `createSlamAppStore`,
   * which enables it on the `gpsData` slice once that slice exists (after the
   * first `setZeroPos`). Sourced from `RecordingOptions.compassDebug` so the
   * operator toggles them in the recorder settings. Defaults follow the framework:
   * **Stage 0 (`enableCompassColdStartOverride`) defaults ON** (field-validated),
   * Stage C + the consistency gate default OFF (field-gated). NB: the resulting
   * `gpsData` actions persist into the recording (replay re-applies them): turn
   * Stage 0 OFF for calibration captures so the compass behaviour is unmodified.
   * Since gps-plus-slam-js 1.16.0 the framework dispatches **Stage 0's** value
   * explicitly, `false` included, because the library's own default for that flag
   * is now `true` and an absent action would therefore mean "on". So a calibration
   * capture records `setColdStartOverrideEnabled(false)` and replays faithfully.
   * Stage C and the consistency gate are unchanged — still dispatch-on-`true`,
   * since their library defaults are `false` and "absent ⇒ off" still holds.
   */
  enableCompassColdStartOverride?: boolean;
  enableCompassRotationPrior?: boolean;
  enableCompassWebXRConsistency?: boolean;
  /**
   * Field-test opt-ins: the compass experiment combo (rotation prior + trust
   * tolerance 15° + C′ pair selection) and the alternative robust-solver
   * comparison arm. Sourced from
   * `RecordingOptions.compassDebug.{experiment,consensusSolverComparison}`;
   * default OFF.
   */
  enableCompassExperiment?: boolean;
  enableConsensusSolverComparison?: boolean;
  /**
   * Steady-state compass vote weight ∈ [0,1] (the settings slider). Absent ⇒
   * library default. Only consulted while the experiment / rotation prior is
   * active. Sourced from `RecordingOptions.compassDebug.voteWeight`.
   */
  compassVoteWeight?: number;
  /**
   * The library's revisit alignment switch, sourced from
   * `RecordingOptions.revisitCorrection.alignment`; absent means off.
   */
  enableRevisitAlignment?: boolean;
  /**
   * Read the compass options each time they are applied, in place of the
   * seven fields above (the live store: one store records every session, and
   * a settings change must reach the next recording).
   */
  readCompassOptions?: () => SlamAppCompassOptions;
}

/**
 * The slices that survive `resetSlamAppState`, the reset the live store
 * gets where a new store was built before: the screen, the scenario, the
 * unfinished sheet, the start screen (it clears the file of the last
 * recording itself), the QR slice (which clears itself on
 * the reset and keeps its history cap) and the recording counter (which
 * the reset moves). Everything else starts each recording as a fresh store
 * would; `gpsData` above all, or the compass opt-ins are not recorded again.
 * `tracking` starts fresh too, as it did when the AR session was re-pointed
 * at a new store: a loss or origin reset from the last recording must not
 * turn the next recording's first pose into a restart.
 */
export const RECORDER_KEEP_ON_RESET = [
  'scenario',
  'routing',
  'unfinishedSheet',
  'startScreen',
  'qrDetected',
  'recordingCounter',
  'replayNotes',
] as const;

/**
 * Construct the recorder store. Delegates to the framework factory and
 * supplies recorder-only slices via `extraReducers`.
 */
export function createRecorderStore(
  options: RecorderStoreOptions = {}
): RecorderStore {
  const storageBackend: StorageBackend =
    options.storageBackend ?? new ScenarioWrappingStorageBackend();

  const store = createSlamAppStore({
    storageBackend,
    onWriteFailure: options.onWriteFailure,
    enableDevChecks: options.enableDevChecks,
    licenseKey: options.licenseKey,
    enableCompassColdStartOverride: options.enableCompassColdStartOverride,
    enableCompassRotationPrior: options.enableCompassRotationPrior,
    enableCompassWebXRConsistency: options.enableCompassWebXRConsistency,
    enableCompassExperiment: options.enableCompassExperiment,
    enableConsensusSolverComparison: options.enableConsensusSolverComparison,
    compassVoteWeight: options.compassVoteWeight,
    enableRevisitAlignment: options.enableRevisitAlignment,
    ...(options.readCompassOptions
      ? { readCompassOptions: options.readCompassOptions }
      : {}),
    keepOnReset: RECORDER_KEEP_ON_RESET,
    // Persist the recorder-owned refPoints slice and the framework qrDetected
    // slice. Derived from each slice's own action type (never a literal) so a
    // rename can't silently drop data from recordings — see the 2026-05-28
    // refPointsV2/ regression. `slicePrefixOf(recordQrDetection.type)` is
    // `qrDetected`, so every `qrDetected/*` action is whitelisted (matching the
    // refPoints pattern); only `recordQrDetection` is dispatched during recording.
    // The rays of the measuring mode are recorded too: a recording is the one
    // place a measurement is kept.
    persistedExtraPrefixes: [
      slicePrefixOf(addRefPointEntry.type),
      slicePrefixOf(recordQrDetection.type),
      slicePrefixOf(rayFired.type),
    ],
    extraReducers: {
      refPoints: refPointsReducer,
      routing: routingReducer,
      scenario: scenarioReducer,
      qrDetected: qrDetectedReducer,
      // App workflow state (Stop steps, background packaging). Its prefix
      // is deliberately NOT in persistedExtraPrefixes above.
      sessionExport: sessionExportReducer,
      // How far the exact photo positions of the finished recording are; not
      // persisted either.
      photoPositions: photoPositionsReducer,
      // The way of a finished scan to the page that makes its splat; not
      // persisted either.
      scanHandover: scanHandoverReducer,
      // What a tap on the page after the recording has started; not persisted
      // either.
      endPage: endPageReducer,
      // The bytes this recording has written; not persisted either (a
      // persisted count would be a file to count).
      recordingSize: recordingSizeReducer,
      // The setup screen's sheet of recordings whose zip is incomplete,
      // loaded from the list file and OPFS; not persisted into recordings.
      unfinishedSheet: unfinishedSheetReducer,
      // What the start screen shows and has been told; not persisted.
      startScreen: startScreenReducer,
      // Counts the resets of the live store; the views that keep state of
      // their own compare it to know a new recording started.
      recordingCounter: recordingCounterReducer,
      // What a replay changed in the recording it plays (the dropped
      // corrections); only a replay dispatches into it, never persisted.
      replayNotes: replayNotesReducer,
      // Official boundary points around the user; empty unless the page was
      // opened with `?surveyPoints=1`, and never persisted.
      surveyPoints: surveyPointsReducer,
      // Lengths and areas measured while recording: rays only, the rest is
      // worked out in `measurements-view.ts`.
      measurements: measurementsReducer,
      // What the measuring mode has open on the screen; not persisted.
      measuringMode: measuringModeReducer,
    },
  });

  // Opt into a longer live QR history than the shared framework default (D-B).
  // Dispatched at setup, BEFORE any recording starts, so it is never persisted;
  // the replay store (also built here) gets the same cap so live == replay.
  // The slice keeps it across the reset between two recordings.
  store.dispatch(setQrMaxHistory(RECORDER_QR_MAX_HISTORY));

  // Frame writes are fire-and-forget at the call site (main.ts), so the store
  // keeps the in-flight set the stop flow drains. Each entry settles, never
  // rejects, and removes itself when it does.
  const framesInFlight = new Set<Promise<void>>();

  return {
    getState: () => store.getState(),
    dispatch: store.dispatch,
    subscribe: store.subscribe,
    writeFrame: (blob, index) => {
      const write = store.writeFrame(blob, index);
      const settled: Promise<void> = write.then(
        () => undefined,
        () => undefined
      );
      framesInFlight.add(settled);
      void settled.then(() => framesInFlight.delete(settled));
      return write;
    },
    flushPendingFrameWrites: async () => {
      // A write started while waiting is waited for too.
      while (framesInFlight.size > 0) {
        await Promise.all([...framesInFlight]);
      }
    },
    writeSessionMetadata: store.writeSessionMetadata,
    flushPendingActionWrites: store.flushPendingActionWrites,
  };
}

export type RootState = CombinedRootState;
export type AppDispatch = RecorderStore['dispatch'];
