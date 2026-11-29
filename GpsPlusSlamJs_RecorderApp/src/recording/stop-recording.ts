/**
 * Stopping a recording: tearing down what feeds it, then the ordered flow that
 * persists, packages and summarises what it produced.
 *
 * WHY IT IS OUT HERE. `performStop` is 170 lines doing nine things in
 * sequence, and it was the largest single function in a 939-line factory. It
 * could not move while the nine variables it reads and writes were loose
 * `let`s in that factory's closure; naming them as {@link SessionRuntime} is
 * what made this possible.
 *
 * **`handleStopRecording` DELIBERATELY STAYED BEHIND.** It is the re-entrancy
 * guard, and the flag it owns must not travel — a guard that moved with the
 * flow would be re-created per call and guard nothing.
 *
 * @see stop-recording.ts.md
 */

import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  getDepthSampleCount,
  getImageCaptureFrameCount,
  stopDepthCapture,
  stopImageCapture,
} from 'gps-plus-slam-app-framework/ar/webxr-session';
import { stopAbsoluteOrientationWatch } from 'gps-plus-slam-app-framework/sensors/absolute-orientation';
import {
  stopGpsWatch,
  stopOrientationWatch,
} from 'gps-plus-slam-app-framework/sensors/gps';
import { endSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import { gpsEventVisualizer } from 'gps-plus-slam-app-framework/visualization/gps-event-markers';
import {
  hideAbsCompass,
  hideFrameCount,
  hideQrStatus,
  hideRecordingControls,
  hideTrackingQuality,
  showError,
} from '../ui/hud';
import {
  disableBeforeUnloadWarning,
  replaceScreenState,
} from '../ui/navigation';
import { showSessionSummary } from '../ui/session-summary';
import { pendingExportStore } from '../storage/pending-exports';
import { selectRefPointEntries } from '../state/ref-points-slice';
import { selectPhaseMarkerCount } from '../state/phase-markers-slice';
import {
  generateSessionFilename,
  getSaveFileHandle,
  getSaveFileName,
} from '../storage/external-file-storage';
import {
  exportScenarioSessionAsZip,
  syncScenarioSessionToExternalZip,
} from '../storage/scenario-zip-export';
import { stopStepReached } from '../state/session-export-slice';
import { runPackagingJob } from './packaging-job';
import { buildSessionSummary } from './build-session-summary';
import {
  sanitizedPageUrl,
  writeSessionMetadata,
} from 'gps-plus-slam-app-framework/storage/session-metadata-record';
import { getBuildInfo } from 'gps-plus-slam-app-framework/utils/build-info';
import { buildZipContributors } from './zip-contributors';
import type { ZipContributorDeps } from './zip-contributors';
import { FALLBACK_SCENARIO, type SessionRuntime } from './session-runtime';
import type { LeafletMapOverlay } from 'gps-plus-slam-app-framework/visualization/leaflet-map-overlay';
import type { ImageQualityClient } from './image-quality-client';

const log = createLogger('StopRecording');

/**
 * The slice of `RecordingSessionDeps` the stop flow needs.
 *
 * Narrow on purpose: see the same note in `zip-contributors.ts`. Seven of that
 * interface's sixteen members, and stating which six is documentation the full
 * type cannot carry. It extends {@link ZipContributorDeps} because the final
 * export builds the contributors.
 */
export interface StopRecordingDeps extends ZipContributorDeps {
  setImageQualityAnalyzer: (
    analyzer: ImageQualityClient['analyze'] | null
  ) => void;
  getMapOverlay: () => LeafletMapOverlay | null;
  collectTrackerErrors: (
    tracker: { getFailureCount(): number; reset(): void } | null,
    label: string,
    errors: string[]
  ) => void;
  /**
   * End the WebXR session (camera, renderer, frame loop). Safe to call when
   * none is running. The app's AR-scoped resources (occupancy grid, QR
   * feeder) are NOT disposed by it; the zip build still reads them.
   */
  endArSession: () => Promise<void>;
}

/**
 * Clear the live AbsCompass HUD poll.
 *
 * OUT HERE RATHER THAN IN THE FACTORY because it is half of a pair whose other
 * half is a stop-path concern: `stopLiveFeeds` must clear the timer, and
 * `startAbsCompassHudUpdates` calls this first so re-arming can never leak the
 * previous interval. The factory imports it back for that second reason.
 */
export function stopAbsCompassHudUpdates(runtime: SessionRuntime): void {
  if (runtime.absCompassHudTimer !== null) {
    clearInterval(runtime.absCompassHudTimer);
    runtime.absCompassHudTimer = null;
  }
}

/**
 * Stop everything that actively FEEDS a recording — captures, sensor
 * watches, the off-thread quality analyzer — plus their HUD readouts. The
 * ONE teardown for this resource cluster, shared by `performStop` (the
 * ordered stop flow) and `cleanupForNewRecording` (the start-over path),
 * which previously skipped it and left the camera/GPS feeds and the analyzer
 * Worker running (recurring PR #115/#120/#123 review finding). Every call is
 * idempotent, so running it on an already-stopped session is a no-op.
 *
 * NOT the XR-session-end path, despite what this comment said until
 * 2026-08-17: a system-ended XRSession is handled by `system-session-end.ts`,
 * which calls the regular `handleStopRecording` — so that path reaches this
 * function through `performStop`, never through `cleanupForNewRecording`.
 */
export function stopLiveFeeds(
  runtime: SessionRuntime,
  deps: StopRecordingDeps
): void {
  stopImageCapture();
  // Tear down the off-thread quality analyzer (worker) for this recording
  // and clear the injected callback so the next recording starts clean.
  deps.setImageQualityAnalyzer(null);
  runtime.imageQualityClient?.dispose();
  runtime.imageQualityClient = null;
  hideFrameCount();
  hideTrackingQuality();
  stopDepthCapture();
  stopGpsWatch();
  stopOrientationWatch();
  stopAbsCompassHudUpdates(runtime);
  stopAbsoluteOrientationWatch();
  hideAbsCompass();
  hideQrStatus();
}

/** Await one drain step; a failure is logged and the stop carries on. */
async function drain(label: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (err) {
    log.error(`Failed to flush pending ${label}:`, err);
  }
}

/**
 * The awaited half of Stop. It ends with the summary on screen; the zip is
 * then built by {@link startPackaging}, which the caller starts.
 *
 * The order is what keeps the recording whole:
 * 1. Stop the live feeds, so nothing new is captured.
 * 2. Drain the frame writes and the action WriteQueue, then write
 *    session.json, so the folder is complete on disk.
 * 3. Stop the periodic external sync and wait for one in flight, so the
 *    final zip is the only writer of the picked file.
 * 4. End the AR session (camera, renderer, frame loop) so the phone has its
 *    resources back while the zip is built. What the summary reads from the
 *    AR side is read before this.
 * 5. Dispatch endSession and drain its write, so the zip holds it.
 * 6. Show the summary.
 *
 * The leave-page warning stays on: it is lifted only when the zip is ready.
 * Each step is reported to the store (`stopStepReached`) for the Stop
 * button's label.
 */
export async function performStop(
  runtime: SessionRuntime,
  deps: StopRecordingDeps
): Promise<void> {
  log.info('Stop recording');
  const store = deps.getStore();
  store.dispatch(stopStepReached('stopping'));

  // Capture counts before stopping
  const imageCount = getImageCaptureFrameCount();
  const depthSampleCount = getDepthSampleCount();

  stopLiveFeeds(runtime, deps);

  // Capture authoritative end time immediately when recording stops,
  // before the async steps below. Used for both metadata and summary.
  const endTime = Date.now();

  store.dispatch(stopStepReached('saving'));
  // Frame writes are fire-and-forget at their call site; one still in
  // flight would be missing from the zip's images/.
  await drain('frame writes', () => store.flushPendingFrameWrites());
  // Drain the persistence middleware's async WriteQueue BEFORE anything
  // reads this session's `actions/` - an action dispatched moments before
  // Stop could otherwise land after the export listed the directory and
  // silently miss the zip.
  await drain('action writes', () => store.flushPendingActionWrites());

  const state = store.getState();
  const sessionMetadata = state.recording.sessionMetadata;
  const gpsEvents = state.gpsData?.gpsEvents;
  // Reference points come from the recorder's flat `refPoints` slice (the
  // canonical post-slice-collapse source). The legacy `gpsData.referencePoints`
  // slice is no longer dispatched to (Step 5.7a-1), so reading it here would
  // always yield an empty list. The flat entries carry `timestamp`, which the
  // summary map needs to classify each marker as prior vs. current.
  const refPoints = selectRefPointEntries(state.refPoints);
  const gpsPositions = gpsEvents?.gpsPositions ?? [];

  if (!sessionMetadata?.startTime) {
    log.error(
      'sessionMetadata.startTime is missing at stop — this indicates an inconsistent state. ' +
        'The recorded startedAt will be incorrect (≈ endedAt).'
    );
  }

  // WRITTEN BY ITS OWN MODULE since 2026-09-22. This was forty-five lines
  // here, and it is the one part of the stop pipeline whose inputs are all
  // values - everything around it closes over mutable state of this factory,
  // which is why it moved first. See `session-metadata-record.ts`, in the
  // framework since the Tour Viewer's recording writes the same record.
  await writeSessionMetadata((record) => store.writeSessionMetadata(record), {
    endTime,
    startTime: sessionMetadata?.startTime,
    contextTag: sessionMetadata?.contextTag ?? FALLBACK_SCENARIO,
    gpsPositions,
    frameCount: imageCount,
    userAgent: navigator.userAgent,
    pageUrl: sanitizedPageUrl(globalThis.location?.href),
    getBuildInfo,
  });

  // Note the recording as not yet packaged BEFORE the summary appears: if
  // the page dies while the zip builds, the setup screen offers it on the
  // next start. Removed when the zip is ready.
  await notePendingExport(
    runtime.currentSessionName,
    scenarioNameOf(store),
    endTime
  );

  // Stop the periodic sync and wait for a sync already running: the final
  // zip goes to the same file. Claim the manager (null the shared field)
  // before the await, so a concurrent teardown path sees null and no-ops
  // instead of stopping it from under us (Sentry issue 7319627943).
  const sm = runtime.syncManager;
  runtime.syncManager = null;
  if (sm) {
    try {
      await sm.stopAndSettle();
      log.info('External ZIP sync stopped');
    } catch (err) {
      log.error('Stopping the external sync failed:', err);
    }
  }

  // Cleanup store subscription
  if (runtime.unsubscribeStore) {
    runtime.unsubscribeStore();
    runtime.unsubscribeStore = null;
  }

  // Collect tracker errors before resetting
  const errors: string[] = [];
  deps.collectTrackerErrors(
    runtime.writeFailureTracker,
    'image write failures',
    errors
  );
  runtime.writeFailureTracker = null;
  deps.collectTrackerErrors(
    runtime.captureFailureTracker,
    'image capture failures',
    errors
  );
  runtime.captureFailureTracker = null;

  // Hide map overlay
  const mapOverlay = deps.getMapOverlay();
  if (mapOverlay?.isVisible()) {
    mapOverlay.hide();
  }

  // Read from the AR side what the summary needs, before AR ends.
  const alignmentSnapshotNuePositions =
    gpsEventVisualizer.getAlignmentSnapshotPositions();

  store.dispatch(stopStepReached('closingAr'));
  try {
    await deps.endArSession();
  } catch (err) {
    log.warn('Ending the AR session at stop failed; continuing:', err);
  }

  // End the session BEFORE packaging, so its own endSession action is in
  // the zip, and drain that write.
  store.dispatch(endSession());
  await drain('action writes', () => store.flushPendingActionWrites());

  // Build summary data (pure derivation: see build-session-summary.ts).
  // The QR verdicts come from the zip build; the summary shows them once
  // the zip is ready.
  const summaryData = buildSessionSummary({
    endTime,
    startTime: sessionMetadata?.startTime,
    imageCount,
    depthSampleCount,
    errors,
    qrAnchors: [],
    failedWriteCount: state.recording.failedWriteCount,
    gpsPositions,
    odometryPositions: gpsEvents?.odometryPositions ?? [],
    alignmentMatrix: gpsEvents?.alignmentMatrix ?? null,
    alignmentSnapshotNuePositions,
    refPoints,
    phaseMarkerCount: selectPhaseMarkerCount(state),
  });

  log.info('Session summary:', summaryData);

  hideRecordingControls();
  replaceScreenState('summary');
  showSessionSummary(summaryData);
  store.dispatch(stopStepReached('done'));
}

/** The zip's name; a failing lookup must not cost the recording its zip. */
function scenarioNameOf(store: ReturnType<StopRecordingDeps['getStore']>) {
  return store.getState().scenario.currentScenarioName || FALLBACK_SCENARIO;
}

/**
 * Put the recording on the durable not-yet-packaged list. A failure is shown
 * but does not stop the flow: the recording's files are already saved.
 */
async function notePendingExport(
  sessionName: string,
  scenarioName: string,
  recordedAt: number
): Promise<void> {
  try {
    await pendingExportStore.add({ sessionName, scenarioName, recordedAt });
  } catch (err) {
    log.error('Could not note the recording as not yet packaged:', err);
    showError(
      'Could not note this recording for later packaging - see logs. Its files are saved.'
    );
  }
}

function zipFilenameForSession(): string {
  try {
    return getSaveFileName() ?? generateSessionFilename();
  } catch (err) {
    log.warn('Could not name the zip; using a fallback:', err);
    return 'session.zip';
  }
}

/**
 * The background half of Stop (and its retry): build this recording's zip
 * while the summary is on screen. With a save location picked (desktop) the
 * zip is written to that file too.
 *
 * Never rejects; the outcome lands in the store as `ready` or `failed`.
 * Only `ready` lifts the leave-page warning: until the zip exists, closing
 * the page must still ask first.
 */
export function startPackaging(
  runtime: SessionRuntime,
  deps: StopRecordingDeps
): Promise<boolean> {
  const store = deps.getStore();
  const sessionName = runtime.currentSessionName;
  return runPackagingJob({
    dispatch: store.dispatch,
    sessionName,
    zipFilename: zipFilenameForSession(),
    build: (onProgress) => {
      const scenarioName = scenarioNameOf(store);
      const options = {
        contributors: buildZipContributors(runtime, deps),
        onProgress,
      };
      const saveHandle = getSaveFileHandle();
      return saveHandle
        ? syncScenarioSessionToExternalZip(
            saveHandle,
            scenarioName,
            sessionName,
            options
          )
        : exportScenarioSessionAsZip(scenarioName, sessionName, options);
    },
    keepBlob: (_sessionName, blob) => {
      runtime.zipBlob = blob;
    },
    takeQrAnchors: () => {
      // Never carry these verdicts into a later recording's summary.
      const outcomes = runtime.latestQrAnchorOutcomes;
      runtime.latestQrAnchorOutcomes = [];
      return outcomes;
    },
    onReady: () => {
      disableBeforeUnloadWarning();
      pendingExportStore.remove(sessionName).catch((err: unknown) => {
        // Harmless: the setup screen lists it once more, and it can be
        // removed there.
        log.warn('Could not take the packaged recording off the list:', err);
      });
    },
    onFailed: (message) =>
      showError(
        `Packaging the recording failed: ${message}. Tap Retry packaging.`
      ),
  });
}
