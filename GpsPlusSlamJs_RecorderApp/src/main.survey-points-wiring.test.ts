// @vitest-environment jsdom
/**
 * The survey points in the running app, with and without `?surveyPoints=1`.
 *
 * Why these tests matter: the feature tells a state's server roughly where
 * the user is, so an ordinary visit must cause no request and show nothing.
 * Both cases run the same steps through one harness, with a scene, a pose
 * and fixes in the source's area: that the feature appears with the
 * parameter proves that its absence without it means something.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import './test-utils/main-module-stubs';
import { fakeWfs, oid, useNodeBlob } from './test-utils/alkis-wfs-fixtures';
import { recordFix, startTestRecording } from './test-utils/survey-point-store';
import type * as recorderStoreModule from './state/recorder-store';
import type { RecorderStore } from './state/recorder-store';
import { unfinishedLoaded } from './state/unfinished-sheet-slice';
import { cellAt, requestBox } from './survey-points/request-cell';
import { latLonToUtm } from './survey-points/utm';

type RecorderStoreModule = typeof recorderStoreModule;

const harness = vi.hoisted(
  (): {
    store: unknown;
    scene: unknown;
    arWorldGroup: unknown;
    callbacks: { onSessionEnd?: (info: object) => void } | null;
  } => ({ store: null, scene: null, arWorldGroup: null, callbacks: null })
);

// The app's own store, with writes that go nowhere.
vi.mock('./state/live-recorder-store', async () => {
  const { createRecorderStore } = await vi.importActual<RecorderStoreModule>(
    './state/recorder-store'
  );
  const nowhere = () => Promise.resolve();
  return {
    createLiveRecorderStore: () => {
      harness.store = createRecorderStore({
        storageBackend: {
          createSession: () => Promise.resolve({ sessionName: 's' }),
          listSessions: () => Promise.resolve([]),
          writeAction: nowhere,
          writeFrame: nowhere,
          writeSessionMetadata: nowhere,
        },
      });
      return harness.store;
    },
  };
});
vi.mock('gps-plus-slam-app-framework/ar/webxr-session', () => ({
  initAR: (...args: unknown[]) => {
    harness.callbacks = args[3] as typeof harness.callbacks;
    return Promise.resolve();
  },
  endARSession: () => Promise.resolve(),
  getScene: () => harness.scene,
  getArWorldGroup: () => harness.arWorldGroup,
  getCamera: () => null,
  getRenderer: () => null,
  getDepthInfoFromFrame: () => null,
  getCurrentArPose: () => ({
    position: { x: 0, y: 1.5, z: 0 },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
  }),
}));
vi.mock('gps-plus-slam-app-framework/ar/relocalization-feed', () => ({
  startRelocalizationFeed: () => ({
    frame: () => {},
    forget: () => {},
    isStopped: () => false,
    dispose: () => {},
  }),
}));
vi.mock('./recording/perf-sample-sources', () => ({
  RECORDER_PERF_SOURCES: {},
  createBatteryReader: () => () => null,
  wirePerfSampleFrames: () => () => {},
}));
vi.mock('./state/recording-options', () => ({
  liveStoreOptions: () => ({}),
  loadRecordingOptions: () => ({
    arCrashIsolation: {},
    qr: { enabled: false },
    images: { enabled: false },
    depth: { enabled: false, intervalMs: 500 },
    occupancy: { cellSizeM: 0.15, minConfidence: 3 },
    frameTileDisplay: { divisor: 2 },
    visualization: {},
    arSpaceCorrection: { applyEnabled: false },
    revisitCorrection: { enabled: false },
  }),
}));
vi.mock('./ui/hud');
vi.mock('./ui/toast');
vi.mock('./ui/confirm-dialog');
vi.mock('./ui/unfinished-sheet');
vi.mock('./ui/hud-tracking-quality-subscriber', () => ({
  subscribeHudToTrackingQuality: () => () => {},
}));
vi.mock('./storage/scenario-storage', () => ({
  ScenarioWrappingStorageBackend: class {},
  initStorage: () => Promise.resolve([]),
  getCurrentScenarioHandle: () => null,
  resetForNewSession: () => {},
}));
vi.mock('gps-plus-slam-app-framework/sensors/gps', () => ({
  startGpsWatch: () => {},
  stopGpsWatch: () => {},
  requestOrientationPermission: () => Promise.resolve(true),
}));
vi.mock('gps-plus-slam-app-framework/sensors/permission-checker', () => ({
  checkAllPermissions: () =>
    Promise.resolve({ allMandatoryReady: true, webxr: { supported: true } }),
  subscribePermissionChanges: () => ({ unsubscribe: () => {} }),
}));
vi.mock('./replay/replay-handlers', () => ({
  createReplayHandlers: () => ({ getIsReplayMode: () => false }),
}));
vi.mock('./ref-points/ref-point-handlers', () => ({
  createRefPointHandlers: () => ({}),
}));
vi.mock('./storage/folder-manager', () => ({
  createFolderManager: () => ({ setCachedOpfsScenarios: () => {} }),
}));
vi.mock('./recording/recording-session-handlers', () => ({
  createRecordingSessionHandlers: () => ({
    getPerfSampleWindow: () => null,
    handleStopRecording: () => Promise.resolve(),
  }),
}));

useNodeBlob();

/** A whole degree inside the area of the first source. */
const HERE = { lat: 51, lon: 8 };
const BOX = requestBox(cellAt('nw', latLonToUtm(HERE, 32)));
const POSITIONS = [1, 2].map((n) => ({
  id: oid('P', n),
  partOf: oid('G', n),
  east: BOX.minE + 100 + n,
  north: BOX.minN + 100,
}));
const POINTS = [1, 2].map((n) => ({ id: oid('G', n), mark: 1000 }));

const store = () => harness.store as RecorderStore;
const symbols = (): number =>
  (harness.scene as THREE.Scene).children.filter((c) =>
    c.name.startsWith('survey-point')
  ).length;

async function settle(): Promise<void> {
  for (let i = 0; i < 25; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** Opens the page with this query, enters AR and starts a recording. */
async function recordOn(search: string, fetchImpl: typeof fetch) {
  window.history.replaceState(null, '', `/${search}`);
  const fetchSpy = vi.fn(fetchImpl);
  vi.stubGlobal('fetch', fetchSpy);
  const main = await import('./main');
  await settle();
  store().dispatch(unfinishedLoaded({ entries: [], unlisted: [] }));
  await main.handleEnterARForTesting();
  expect(harness.callbacks).not.toBeNull();
  startTestRecording(store());
  return { fetchSpy };
}

beforeEach(() => {
  vi.resetModules();
  // The start block's reducer needs more of this module than the shared
  // stub has; `doMock`, because that stub is registered after this file's.
  vi.doMock('./storage/pending-exports', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    pendingExportStore: { list: () => Promise.resolve([]) },
  }));
  harness.scene = new THREE.Scene();
  harness.arWorldGroup = new THREE.Group();
  harness.callbacks = null;
  document.body.innerHTML = `<div id="app"><div id="hud"><div id="hud-pill">
    <div class="hud-pill-head"><div id="status"></div></div>
    <div id="hud-info"></div></div></div></div>`;
});
afterEach(() => {
  vi.unstubAllGlobals();
  useNodeBlob();
});

/** Three fixes in the source's area; what the feature did with them. */
async function threeFixes(search: string) {
  const { fetchSpy } = await recordOn(
    search,
    fakeWfs(POSITIONS, POINTS).fetchImpl
  );
  const before = store().getState().surveyPoints;
  for (const lat of [51, 51.00001, 51.00002]) {
    recordFix(store(), { lat, lon: HERE.lon });
    await settle();
  }
  return {
    requests: fetchSpy.mock.calls.length,
    note: document.getElementById('survey-points-note') !== null,
    symbols: symbols() > 0,
    sliceTouched: store().getState().surveyPoints !== before,
    phase: store().getState().surveyPoints.phase,
  };
}

describe('the survey points in the app', () => {
  // Why: this is the promise to everyone who opens the recorder without
  // the parameter: nothing is asked, shown or stored.
  it.each(['', '?debug=1', '?surveyPoints=0'])(
    'do nothing at all for "%s"',
    async (search) => {
      expect(await threeFixes(search)).toEqual({
        requests: 0,
        note: false,
        symbols: false,
        sliceTouched: false,
        phase: 'idle',
      });
    }
  );

  // Why: the same steps with the parameter reach the server, the note and
  // the scene, so the case above cannot pass on a broken harness.
  it('load and show with the parameter', async () => {
    expect(await threeFixes('?surveyPoints=1')).toEqual({
      requests: 2,
      note: true,
      symbols: true,
      sliceTouched: true,
      phase: 'ready',
    });
  });

  // Why: the AR scope is only torn down at the next Enter AR, so the end
  // of the session itself must stop the request.
  it('ask at the first good fix, and the end of the AR session aborts it', async () => {
    const signals: AbortSignal[] = [];
    const { fetchSpy } = await recordOn('?surveyPoints=1', (_url, init) => {
      signals.push(init!.signal!);
      return new Promise(() => {});
    });
    recordFix(store(), HERE, { accuracy: 150 });
    expect(fetchSpy).not.toHaveBeenCalled();
    recordFix(store(), HERE);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    harness.callbacks!.onSessionEnd!({ requestedByApp: false });
    expect(signals[0]!.aborted).toBe(true);
    recordFix(store(), { lat: 51.01, lon: 8 });
    await settle();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
