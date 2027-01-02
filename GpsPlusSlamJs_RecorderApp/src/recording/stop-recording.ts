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
import { flushOccluderMeshLogs } from 'gps-plus-slam-app-framework/visualization/occluder-mesh-worker-client';
import {
  hideAbsCompass,
  hideFrameCount,
  hideQrStatus,
  hideRecordingControls,
  hideTrackingQuality,
} from '../ui/hud';
import { replaceScreenState } from '../ui/navigation';
import { showToast, TOAST_DURATION_ERROR } from '../ui/toast';
import { showSessionSummary } from '../ui/session-summary';
import {
  noteRecordingNotDelivered,
  recordingDelivered,
  recordingWrittenToFile,
  releaseWrittenRecording,
} from './pending-export-marks';
import type { WrittenZip } from './add-photo-positions';
import type { HandOverScan } from './scan-handover-app';
import type {
  PhotoPositionsJob,
  PhotoPositionsRequest,
} from './photo-positions-job';
import type { ReleaseOutcome, ReleaseProof } from './unfinished-recordings';
import { countRecordingFiles, keepZipOnly } from './unfinished-recordings-app';
import { selectRefPointDisplayEntries } from '../state/ref-point-display';
import type { SessionFolderRef } from '../storage/session-folders';
import {
  generateSessionFilename,
  getSaveFileHandle,
  getSaveFileName,
} from '../storage/external-file-storage';
import {
  exportScenarioSessionAsZip,
  syncScenarioSessionToExternalZip,
} from '../storage/scenario-zip-export';
import {
  stopStepReached,
  zipDelivered,
  zipDoubted,
  zipExtended,
} from '../state/session-export-slice';
import { runPackagingJob } from './packaging-job';
import { buildSessionSummary } from './build-session-summary';
import {
  measurementList,
  type MeasurementListItem,
} from '../measuring/measurement-list';
import { selectMeasurementsView } from '../state/measurements-view';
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
 * Summary line for frame writes that failed. A frame that never reached
 * storage is not in the zip (a refused write drops the empty file it
 * created), and the summary is the user's one place to learn that.
 */
export function imagesNotSaved(count: number): string {
  return count === 1
    ? '1 image could not be saved and is missing from the zip'
    : `${count} images could not be saved and are missing from the zip`;
}

/**
 * Summary line for action writes that failed (`recording.failedWriteCount`,
 * read after the final drain). Each is a gap in the recorded actions.
 */
export function actionsNotSaved(count: number): string {
  return count === 1
    ? '1 recorded action could not be saved and is missing from the zip'
    : `${count} recorded actions could not be saved and are missing from the zip`;
}

/**
 * Summary line for a drain of the pending frame or action writes that
 * failed at Stop: the end of the recording may not have reached storage.
 */
export const FINAL_SAVE_FAILED =
  'The last writes could not be finished, so the end of the recording may be missing from the zip';

/** Summary line for frames the camera could not capture. */
export function imageCaptureFailures(count: number): string {
  return `${count} image capture failure${count === 1 ? '' : 's'}`;
}

/**
 * Summary error when the session metadata write failed. The refused write's
 * empty file is removed (best effort), so the zip has none; "or an empty
 * one" keeps it true when the removal was refused too, and when a retried
 * Stop finds an earlier session.json it could not replace.
 */
export const SESSION_JSON_NOT_SAVED =
  'session.json could not be saved, so the zip has none or an empty one';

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
    tracker: { getTotalFailureCount(): number } | null,
    describe: (count: number) => string,
    errors: string[]
  ) => void;
  /**
   * End the WebXR session (camera, renderer, frame loop). Safe to call when
   * none is running. The app's AR-scoped resources (occupancy grid, QR
   * feeder) are NOT disposed by it; the zip build still reads them.
   */
  endArSession: () => Promise<void>;
  /**
   * Calculates the exact photo positions of the recording and adds them to
   * its zip in the chosen file. Absent when that is switched off; the browser
   * copy then goes as soon as the zip is written.
   */
  startPhotoPositions?: (request: PhotoPositionsRequest) => PhotoPositionsJob;
  /**
   * Offers a zip that was read back from the chosen file as large as written
   * to the splat page. The browser copy goes without waiting for it.
   */
  handOverScan?: HandOverScan;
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
 * Worker running. Every call is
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
  // The last, partial perf window is written now: Stop drains the action
  // writes next, so the note is in the zip.
  runtime.perfSamples?.finish();
  runtime.perfSamples = null;
  runtime.revisitNotes?.finish();
  runtime.revisitNotes = null;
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

/**
 * Await one drain step; a failure is logged and the stop carries on.
 * Resolves to whether it succeeded, for the summary's errors.
 */
async function drain(
  label: string,
  run: () => Promise<void>
): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (err) {
    log.error(`Failed to flush pending ${label}:`, err);
    return false;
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
 * Resolves to the summary's errors (empty when nothing is missing), so a
 * caller that reports the outcome elsewhere (the system-session-end toast)
 * never claims "saved" over a summary that lists missing parts.
 *
 * The leave-page warning stays on: it is lifted only when the zip is ready.
 * Each step is reported to the store (`stopStepReached`) for the Stop
 * button's label.
 */
export async function performStop(
  runtime: SessionRuntime,
  deps: StopRecordingDeps
): Promise<readonly string[]> {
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
  let drained = await drain('frame writes', () =>
    store.flushPendingFrameWrites()
  );
  // Drain the persistence middleware's async WriteQueue BEFORE anything
  // reads this session's `actions/` - an action dispatched moments before
  // Stop could otherwise land after the export listed the directory and
  // silently miss the zip.
  drained =
    (await drain('action writes', () => store.flushPendingActionWrites())) &&
    drained;

  const state = store.getState();
  const sessionMetadata = state.recording.sessionMetadata;
  const gpsEvents = state.gpsData?.gpsEvents;
  // Reference points come from the recorder's flat `refPoints` slice (the
  // canonical post-slice-collapse source). The legacy `gpsData.referencePoints`
  // slice is no longer dispatched to (Step 5.7a-1), so reading it here would
  // always yield an empty list. The flat entries carry `timestamp`, which the
  // summary map needs to classify each marker as prior vs. current. They are
  // read as shown, so the summary map puts a live mark where the live map did.
  const refPoints = selectRefPointDisplayEntries(state);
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
  const metadataSaved = await writeSessionMetadata(
    (record) => store.writeSessionMetadata(record),
    {
      endTime,
      startTime: sessionMetadata?.startTime,
      contextTag: sessionMetadata?.contextTag ?? FALLBACK_SCENARIO,
      gpsPositions,
      frameCount: imageCount,
      userAgent: navigator.userAgent,
      pageUrl: sanitizedPageUrl(globalThis.location?.href),
      getBuildInfo,
    }
  );

  // List the recording again, now with its end time, BEFORE the summary
  // appears (Start listed it first): if the page dies while the zip builds
  // or before it is shared, the setup screen offers it on the next start.
  await noteRecordingNotDelivered({
    sessionName: runtime.currentSessionName,
    scenarioName: scenarioNameOf(store),
    recordedAt: endTime,
  });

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

  // Read the trackers' totals; they are cleared only once the summary shows
  // them. A Stop retried after the tail below threw reads the same counts,
  // and a new Start replaces the trackers, so no count outlives its
  // recording.
  const errors: string[] = metadataSaved ? [] : [SESSION_JSON_NOT_SAVED];
  deps.collectTrackerErrors(
    runtime.writeFailureTracker,
    imagesNotSaved,
    errors
  );
  deps.collectTrackerErrors(
    runtime.captureFailureTracker,
    imageCaptureFailures,
    errors
  );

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
  // The occluder lives until AR exit and meshes only on XR frames, so no
  // window opens after this: write the open window before packaging reads
  // the session log.
  flushOccluderMeshLogs();

  // End the session BEFORE packaging, so its own endSession action is in
  // the zip, and drain that write.
  store.dispatch(endSession());
  drained =
    (await drain('action writes', () => store.flushPendingActionWrites())) &&
    drained;
  if (!drained) errors.push(FINAL_SAVE_FAILED);
  // Read fresh: the drains above can still fail writes, endSession's own
  // among them.
  const failedWriteCount = store.getState().recording.failedWriteCount;
  if (failedWriteCount > 0) errors.push(actionsNotSaved(failedWriteCount));

  // Build summary data (pure derivation: see build-session-summary.ts).
  // The QR verdicts come from the zip build; the summary shows them once
  // the zip is ready.
  const summaryData = buildSessionSummary({
    endTime,
    startTime: sessionMetadata?.startTime,
    imageCount,
    depthSampleCount,
    errors: [...errors],
    qrAnchors: [],
    failedWriteCount,
    gpsPositions,
    odometryPositions: gpsEvents?.odometryPositions ?? [],
    alignmentMatrix: gpsEvents?.alignmentMatrix ?? null,
    alignmentSnapshotNuePositions,
    refPoints,
    measurements: measurementsForSummary(store),
  });

  // The session log stays open until the summary is left, so a retry of zip
  // packaging after this point still gets diagnostics/logs.txt.
  log.info('Session summary:', summaryData);

  hideRecordingControls();
  replaceScreenState('summary');
  showSessionSummary(summaryData);
  runtime.writeFailureTracker?.reset();
  runtime.writeFailureTracker = null;
  runtime.captureFailureTracker?.reset();
  runtime.captureFailureTracker = null;
  store.dispatch(stopStepReached('done'));
  return errors;
}

/** The list of what was measured. A failure costs the list, never the Stop:
 *  the measurements are in the recorded actions either way. */
function measurementsForSummary(
  store: ReturnType<StopRecordingDeps['getStore']>
): MeasurementListItem[] {
  try {
    return measurementList(selectMeasurementsView(store.getState()));
  } catch (err) {
    log.warn('The measurements could not be listed:', err);
    return [];
  }
}

/** The zip's name; a failing lookup must not cost the recording its zip. */
function scenarioNameOf(store: ReturnType<StopRecordingDeps['getStore']>) {
  return store.getState().scenario.currentScenarioName || FALLBACK_SCENARIO;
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
 * while the summary is on screen. With a save file picked the zip is
 * written to that file too.
 *
 * Never rejects; the outcome lands in the store as `ready` or `failed`.
 * A ready zip that only lives in this page is not safe yet: the leave-page
 * warning stays until it is shared (or the user confirms leaving the
 * summary), and the recovery list entry stays until a verified write to
 * the picked file or a confirmed loss releases the recording. A share
 * releases nothing. Only a zip written to the picked save file is
 * released here, and only when its write is verified.
 */
export function startPackaging(
  runtime: SessionRuntime,
  deps: StopRecordingDeps
): Promise<boolean> {
  const store = deps.getStore();
  const sessionName = runtime.currentSessionName;

  /** Write the zip to the picked file and keep the proof of it: the bytes
   *  written, the size read back, and the folder's file count before. */
  async function writeToSaveFile(
    saveHandle: FileSystemFileHandle,
    scenarioName: string,
    session: string,
    options: Parameters<typeof syncScenarioSessionToExternalZip>[3]
  ) {
    const filesInZip = await countRecordingFiles({
      scenarioName,
      sessionName: session,
    });
    const result = await syncScenarioSessionToExternalZip(
      saveHandle,
      scenarioName,
      session,
      options
    );
    const readBack = await Promise.resolve()
      .then(() => saveHandle.getFile())
      .catch(() => null);
    const sizeReadBack = readBack?.size ?? null;
    if (readBack !== null && sizeReadBack === result.blob.size) {
      writtenZip = {
        handle: saveHandle,
        size: readBack.size,
        lastModified: readBack.lastModified,
        blob: result.blob,
      };
    }
    written = {
      kind: 'verified-write',
      bytes: result.blob.size,
      sizeReadBack,
      // An unreadable count proves nothing: -1 is never accepted.
      filesInZip: filesInZip ?? -1,
    };
    return result;
  }
  // The proof of the zip written to the picked file, once it is there.
  let written: Extract<ReleaseProof, { kind: 'verified-write' }> | null = null;
  // The same zip as a file, only when its size was read back as written.
  let writtenZip: WrittenZip | null = null;

  /** Lets the photo positions be calculated and added to the zip; the browser
   *  copy stays until that is over. */
  function startPositions(
    start: NonNullable<StopRecordingDeps['startPhotoPositions']>,
    zip: WrittenZip,
    ref: SessionFolderRef,
    release: (size: number) => Promise<ReleaseOutcome>
  ): void {
    // The zip is in the file, so closing the page loses nothing.
    recordingDelivered();
    let released: Promise<ReleaseOutcome> | null = null;
    const job = start({
      sessionName,
      zip,
      dispatch: store.dispatch,
      onAdded: (file, fileCount) => {
        if (runtime.keptZip?.sessionName !== sessionName) return;
        runtime.keptZip = { sessionName, blob: file };
        store.dispatch(
          zipExtended({
            sessionName,
            zipSizeBytes: file.size,
            zipFileCount: fileCount,
          })
        );
      },
      release: (size) => (released = release(size)),
      keepZipOnly: (built, options) => keepZipOnly(ref, built, options),
    });
    runtime.photoPositions = job;
    // The job holds the zip of Stop in memory, which the summary no longer
    // needs once the new one is on the disk.
    void job.settled.then(() => {
      if (runtime.photoPositions === job) runtime.photoPositions = null;
      // The splat page gets the zip as it is now. Without a release it may
      // not be whole.
      const kept = runtime.keptZip;
      if (released === null || kept?.sessionName !== sessionName) return;
      const { blob } = kept;
      deps.handOverScan?.({ ...zip, blob, size: blob.size }, released);
    });
  }

  return runPackagingJob({
    dispatch: store.dispatch,
    getState: store.getState,
    sessionName,
    zipFilename: zipFilenameForSession(),
    build: (onProgress) => {
      const scenarioName = scenarioNameOf(store);
      const options = {
        contributors: buildZipContributors(runtime, deps),
        onProgress,
      };
      const saveHandle = getSaveFileHandle();
      if (!saveHandle) {
        return exportScenarioSessionAsZip(scenarioName, sessionName, options);
      }
      return writeToSaveFile(saveHandle, scenarioName, sessionName, options);
    },
    keepBlob: (name, blob) => {
      runtime.keptZip = { sessionName: name, blob };
    },
    takeQrAnchors: () => {
      // Never carry these verdicts into a later recording's summary.
      const outcomes = runtime.latestQrAnchorOutcomes;
      runtime.latestQrAnchorOutcomes = [];
      return outcomes;
    },
    onReady: () => {
      // The picked file holds the zip: the browser copy goes when the size
      // read back proves it whole.
      const proof = written;
      if (proof === null) return;
      store.dispatch(zipDelivered(sessionName));
      const ref = { scenarioName: scenarioNameOf(store), sessionName };
      /** What comes of a release is told, never changed. */
      const told = (released: Promise<ReleaseOutcome>) => {
        void released.then(({ kind }) => {
          if (kind === 'refused') store.dispatch(zipDoubted(sessionName));
        });
        return released;
      };
      if (deps.startPhotoPositions === undefined || writtenZip === null) {
        const released = told(recordingWrittenToFile(ref, proof));
        if (writtenZip !== null) deps.handOverScan?.(writtenZip, released);
        return;
      }
      startPositions(deps.startPhotoPositions, writtenZip, ref, (size) =>
        told(
          releaseWrittenRecording(ref, {
            ...proof,
            bytes: size,
            sizeReadBack: size,
            // The release need not look at the bytes. When the job wrote to
            // the zip, or something about it was in doubt, the job compared all
            // of it with what Stop wrote. Else (ended by New Recording or Share,
            // too little room) the file only has the size and time Stop read
            // back, which is what releases a recording without this job too.
            zip: 'compared',
          })
        )
      );
    },
    // A toast: the HUD status line sits under the summary.
    onFailed: (message) =>
      showToast(
        `Packaging the recording failed: ${message}. Tap Retry packaging.`,
        { severity: 'error', duration: TOAST_DURATION_ERROR }
      ),
  });
}
