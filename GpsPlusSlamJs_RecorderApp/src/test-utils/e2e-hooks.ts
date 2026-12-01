/**
 * Playwright e2e hooks — the `window.testHooks` surface plus the map-browser
 * fixture builders. Extracted from main.ts (2026-07-11 lifecycle-scope plan
 * step 3) so the production entry file stays free of fixture scaffolding.
 *
 * main.ts calls `installE2eTestHooks` via a dynamic import guarded by
 * `import.meta.env.DEV && !VITEST`, so none of this reaches a production
 * bundle or unit-test module graph.
 *
 * CONTRACT: `window.testHooks` is assigned as ONE object literal and its key
 * set is pinned bidirectionally against `REQUIRED_TEST_HOOKS` in
 * `playwright-tests/test-helpers.js` (the coverage-guard spec fails within
 * seconds naming any hook that drifts — see the guard-hardening note in the
 * 2026-07-10 quality-review follow-ups doc §4). Add/remove keys in BOTH
 * places in the same commit.
 */

import {
  populateScenarios,
  showRecordingControls,
  hideRecordingControls,
  validateEnterButton,
  updatePermissionStatus,
  setPermissionsReady,
  setSaveLocationSelected,
  setFolderImportExpanded,
  setFolderImportProgress,
} from '../ui/hud';
import { hideSetupModal } from '../ui/hud-setup-panel';
import { showSessionSummary } from '../ui/session-summary';
import { showToast } from '../ui/toast';
import type { DebugWheel } from '../ui/hud-debug-wheel';
import { createMapBrowser } from '../ui/map-browser';
import { type RecordingCoverage } from '../ui/recording-index';
import { gpsPathToCoverageCells } from 'gps-plus-slam-app-framework/geo';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import {
  startSession,
  endSession,
} from 'gps-plus-slam-app-framework/state/recording-slice';
import {
  createRecorderStore,
  type RecorderStore,
} from '../state/recorder-store';
import { selectRefPointEntries } from '../state/ref-points-slice';
import { navigateTo } from '../state/routing-slice';
import { buildSessionSummary } from '../recording/build-session-summary';
import { runPackagingJob } from '../recording/packaging-job';

/** A fixture tour: a named GPS path Playwright hands in as plain JSON. */
interface FixtureTour {
  filename: string;
  scenario: string;
  path: Array<{ lat: number; lng: number }>;
}

/**
 * Reduce a fixture tour (GPS path of `{lat,lng}`) to a `RecordingCoverage` so
 * Playwright can mount/stream the browser without a real recordings folder.
 */
function fixtureToRecordingCoverage(
  f: FixtureTour,
  index: number
): RecordingCoverage {
  const cells = gpsPathToCoverageCells(f.path);
  return {
    entry: {
      filename: f.filename,
      fileHandle: {} as FileSystemFileHandle,
      date: new Date(Date.UTC(2026, 0, 1 + index)),
      h3Cells: cells,
    },
    scenario: f.scenario,
    cells,
    backfilled: false,
  };
}

/** The few main.ts internals the hooks need, injected to avoid a cycle. */
export interface E2eHookDeps {
  /** main.ts's shared full-bleed map-browser root (also used by the real replay path). */
  ensureMapBrowserRoot: () => HTMLElement;
  /** The in-recording settings wheel, or null without `?debug=1` (2026-09-02). */
  getDebugWheel: () => DebugWheel | null;
  /** main.ts's current store, the one every HUD handler dispatches into. */
  getStore: () => RecorderStore;
  /** Swap main.ts's store (and its `storeRef`), as a recording start does. */
  setStore: (store: RecorderStore) => void;
  /** Stand in for an AR session's revisit correction log (null: none). */
  setRevisitLog: (text: string | null) => void;
}

/**
 * Expose test hooks on window for e2e testing. Playwright tests call real
 * functions instead of simulating DOM changes.
 */
export function installE2eTestHooks(deps: E2eHookDeps): void {
  const { ensureMapBrowserRoot, getDebugWheel, getStore, setStore } = deps;
  // Settles the zip build that `packageRecordingWithoutAr` started.
  let finishPackaging: ((ok: boolean) => void) | null = null;
  window.testHooks = {
    populateScenarios,
    // The revisit correction log copy entry (HUD menu entry): Playwright
    // has no AR session to write a log, so a spec injects one.
    setRevisitLog: deps.setRevisitLog,
    // The in-recording settings wheel: lets a spec read what the wheel holds
    // after a tap, and prove it is absent without the flag (null) - dispatch
    // itself is unit-tested, e2e proves gating + wiring.
    // Hide the setup modal the way Enter AR does, so a spec can reach the HUD
    // controls the modal covers (the HUD menu) without a real AR session.
    hideSetupModal,
    getDebugWheelValues: () => {
      const wheel = getDebugWheel();
      return wheel ? { ...wheel.values(), touched: wheel.touched() } : null;
    },
    validateEnterButton,
    showRecordingControls,
    showSessionSummary,
    /**
     * A recording without AR (Playwright has no WebXR session): a fresh
     * recorder store that writes nothing (NullStorageBackend), the real
     * `startSession`, and the RECORDING controls. Every HUD tap after it runs
     * the real handler against the real store, so a spec can tap a recording
     * control and read the outcome in the real summary.
     */
    startRecordingWithoutAr: () => {
      const store = createRecorderStore({
        storageBackend: new NullStorageBackend(),
      });
      store.dispatch(
        startSession({
          contextTag: 'e2e',
          sessionName: 'e2e',
          startTime: Date.now(),
        })
      );
      // A real start lands on the recording screen; a store left on
      // 'setup' would make the unfinished-zips sheet draw over the summary.
      store.dispatch(navigateTo('recording'));
      setStore(store);
      hideSetupModal();
      showRecordingControls();
    },
    /**
     * End that recording and show the summary built by the real
     * `buildSessionSummary` from the store's slices. No AR means no GPS,
     * odometry, images or zip, so those inputs are empty. `errors` are the
     * stop-summary lines a real Stop would add (a failed final save).
     */
    stopRecordingWithoutAr: (errors: readonly string[] = []) => {
      const store = getStore();
      const state = store.getState();
      store.dispatch(endSession());
      store.dispatch(navigateTo('summary'));
      hideRecordingControls();
      const startTime = state.recording.sessionMetadata?.startTime;
      // A wall clock stepped backwards must not give a negative duration.
      const endTime = Math.max(Date.now(), startTime ?? -Infinity);
      showSessionSummary(
        buildSessionSummary({
          endTime,
          startTime,
          imageCount: 0,
          depthSampleCount: 0,
          errors: [...errors],
          qrAnchors: [],
          failedWriteCount: state.recording.failedWriteCount,
          gpsPositions: [],
          odometryPositions: [],
          alignmentMatrix: null,
          alignmentSnapshotNuePositions: [],
          refPoints: selectRefPointEntries(state.refPoints),
        })
      );
    },
    /**
     * Package that recording through the real `runPackagingJob` and the
     * real `sessionExport` slice, with a stand-in zip build that reports 1
     * of 3 files and then waits for `finishPackagingWithoutAr`. Lets a spec
     * see the summary while it packages, then ready or failed.
     */
    packageRecordingWithoutAr: () => {
      const store = getStore();
      void runPackagingJob({
        dispatch: store.dispatch,
        getState: store.getState,
        sessionName: 'e2e',
        zipFilename: 'e2e.zip',
        build: (onProgress) =>
          new Promise((resolve, reject) => {
            onProgress({ filesDone: 1, filesTotal: 3, bytesDone: 1 });
            finishPackaging = (ok) => {
              finishPackaging = null;
              if (!ok) {
                reject(new Error('disk full'));
                return;
              }
              onProgress({ filesDone: 3, filesTotal: 3, bytesDone: 3 });
              resolve({ blob: new Blob(['e2e']), fileCount: 3 });
            };
          }),
        keepBlob: () => {},
        takeQrAnchors: () => [],
        onReady: () => {},
        onFailed: () => {},
      });
    },
    /** Let that build finish: `true` gives the zip, `false` fails it. */
    finishPackagingWithoutAr: (ok: boolean) => {
      finishPackaging?.(ok);
    },
    updatePermissionStatus,
    setPermissionsReady,
    // Toast (2026-08-24). The toast is the ONLY UI in this app rewritten onto
    // the framework's shared mechanism, and it had no e2e coverage at all â
    // the suite mentioned the word once, in a comment. Its two new behaviours
    // (attach-on-show, and a text write deferred by one task) are exactly the
    // kind that a jsdom suite can assert and a real browser can still get
    // wrong, so the hook exists to let a spec watch the real element.
    showToast,
    // Mandatory storage selection hooks (Task 1a-fix)
    setSaveLocationSelected,
    setFolderImportExpanded,
    // Folder-import indexing progress bar (D2, 2026-07-05)
    setFolderImportProgress,
    /**
     * Map-centric recording browser (Step 4B). Mounts the full-bleed browser
     * with fixture tours (GPS paths → H3 coverage), so Playwright can exercise
     * the layout, tiles, name search, and single-tour playback without a real
     * recordings folder. `onPlayTour` records the picked filename to
     * `window.__mapBrowserPlayed`; the instance is exposed for tile-selection
     * assertions on `window.__mapBrowserInstance`.
     */
    mountMapBrowser: (fixture: FixtureTour[]) => {
      const container = ensureMapBrowserRoot();
      const recordings: RecordingCoverage[] = fixture.map((f, i) =>
        fixtureToRecordingCoverage(f, i)
      );
      window.__mapBrowserPlayed = [];
      const instance = createMapBrowser(container, {
        recordings,
        onPlayTour: (r) => window.__mapBrowserPlayed?.push(r.entry.filename),
        onClose: () => {
          instance?.destroy();
          container.remove();
          window.__mapBrowserInstance = undefined;
        },
      });
      window.__mapBrowserInstance = instance ?? undefined;
      return instance !== null;
    },
    /**
     * Slice A — mount the browser EMPTY and prime the progress pill to
     * `0 / total`, so the e2e test can then stream recordings in via
     * {@link streamMapBrowserRecording} and assert progressive behaviour
     * (map interactive before indexing, pill counts up then hides).
     */
    mountMapBrowserEmpty: (total: number) => {
      const container = ensureMapBrowserRoot();
      window.__mapBrowserPlayed = [];
      const instance = createMapBrowser(container, {
        onPlayTour: (r) => window.__mapBrowserPlayed?.push(r.entry.filename),
        onClose: () => {
          instance?.destroy();
          container.remove();
          window.__mapBrowserInstance = undefined;
        },
      });
      instance?.setIndexingProgress(0, total);
      window.__mapBrowserInstance = instance ?? undefined;
      return instance !== null;
    },
    /**
     * Slice A — stream one fixture recording into the already-mounted browser
     * and advance the progress pill to `done / total`. Mirrors what the real
     * `streamRecordingIndex` → `addRecording`/`setIndexingProgress` wiring does.
     */
    streamMapBrowserRecording: (
      item: FixtureTour,
      done: number,
      total: number
    ) => {
      const instance = window.__mapBrowserInstance;
      if (!instance) {
        return false;
      }
      instance.addRecording(fixtureToRecordingCoverage(item, done));
      instance.setIndexingProgress(done, total);
      return true;
    },
    /**
     * Slice B (B1) — mount the browser with backfillable (legacy) recordings and
     * a **deferred** `onBackfill` so Playwright can observe the transitional
     * "Embedding…" state, then release the promise with `outcome` to assert the
     * final state. Marks indexing complete so the CTA appears immediately.
     * `window.__mapBrowserBackfillCalls` counts invocations;
     * `window.__releaseBackfill()` resolves the in-flight backfill.
     */
    mountMapBrowserBackfill: (
      fixture: FixtureTour[],
      outcome: {
        embedded: number;
        skipped: number;
        failed: number;
        permissionDenied: boolean;
      }
    ) => {
      const container = ensureMapBrowserRoot();
      window.__mapBrowserPlayed = [];
      window.__mapBrowserBackfillCalls = 0;
      let release: (() => void) | undefined;
      window.__releaseBackfill = () => release?.();
      const instance = createMapBrowser(container, {
        onPlayTour: (r) => window.__mapBrowserPlayed?.push(r.entry.filename),
        onClose: () => {
          instance?.destroy();
          container.remove();
          window.__mapBrowserInstance = undefined;
        },
        onBackfill: () => {
          window.__mapBrowserBackfillCalls =
            (window.__mapBrowserBackfillCalls ?? 0) + 1;
          return new Promise((resolve) => {
            release = () => resolve(outcome);
          });
        },
      });
      window.__mapBrowserInstance = instance ?? undefined;
      if (instance) {
        fixture.forEach((f, i) => {
          // Mark as legacy/backfilled so it counts toward the CTA.
          instance.addRecording({
            ...fixtureToRecordingCoverage(f, i),
            backfilled: true,
          });
        });
        // Mark indexing complete so the CTA appears.
        instance.setIndexingProgress(fixture.length, fixture.length);
      }
      return instance !== null;
    },
  };
}
