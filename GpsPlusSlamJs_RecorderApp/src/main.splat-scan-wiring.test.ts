// @vitest-environment jsdom
/**
 * The recorder opened with `?for=splat`, and without it.
 *
 * Why these tests matter: the mode shares every line with the normal
 * recorder, so two things can go wrong unseen: the mode leaks into a user's
 * own settings, or it leaks into ordinary recordings. Both cases run the same
 * steps through one harness.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import './test-utils/main-module-stubs';
import type * as recorderStoreModule from './state/recorder-store';
import type { ArSessionResources } from './ar/ar-session-resources';
import type { RecorderStore } from './state/recorder-store';
import { setCurrentScenarioName } from './state/scenario-slice';
import {
  permissionsRead,
  saveFileSettled,
  scanBegun,
  selectStartScreen,
} from './state/start-screen-slice';
import { unfinishedLoaded } from './state/unfinished-sheet-slice';
import {
  DEFAULT_RECORDING_OPTIONS,
  loadRecordingOptions,
} from './state/recording-options';
import { loadFullIndexHtml } from './test-utils/html-fixtures';
import { photosSummary } from './ui/settings-summaries';
import { splatScanOptions } from './state/splat-scan-options';
import { startSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import { poseReceived } from 'gps-plus-slam-app-framework/state/tracking-slice';
import type { CapturedImage } from 'gps-plus-slam-app-framework/ar/image-capture';
import type { ArSessionCallbacks } from 'gps-plus-slam-app-framework/ar/webxr-session';
import type { RecordingSessionDeps } from './recording/recording-session-handlers';

type RecorderStoreModule = typeof recorderStoreModule;

// Each test imports main.ts afresh, with three.js and the framework; under
// load the first import alone takes longer than the default of 5 s.
vi.setConfig({ testTimeout: 30_000 });

const harness = vi.hoisted(() => {
  const seen: { store: unknown; sessionDeps: unknown } = {
    store: null,
    sessionDeps: null,
  };
  return Object.assign(seen, {
    initAR: vi.fn(),
    wireArScene: vi.fn(),
    stop: vi.fn(() => Promise.resolve([])),
    webxr: true,
    initStorage: vi.fn(),
    checkAll: vi.fn(),
    requestAll: vi.fn(),
    subscribe: vi.fn(),
    depthSamples: 0,
  });
});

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
  initAR: harness.initAR,
  endARSession: () => Promise.resolve(),
  getScene: () => new THREE.Scene(),
  getArWorldGroup: () => new THREE.Group(),
  getCamera: () => null,
  getRenderer: () => null,
  getDepthSampleCount: () => harness.depthSamples,
  getCurrentArPose: () => null,
}));
vi.mock('./ar/wire-ar-scene', () => ({ wireArScene: harness.wireArScene }));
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
const { clearBroken } = vi.hoisted(() => ({
  clearBroken: vi.fn(() => Promise.resolve()),
}));
vi.mock(
  'gps-plus-slam-app-framework/storage/scan-handover',
  async (original) => ({
    ...(await original<object>()),
    clearBrokenHandOvers: clearBroken,
  })
);
vi.mock('./ui/hud');
vi.mock('./ui/toast');
vi.mock('./ui/confirm-dialog');
vi.mock('./ui/unfinished-sheet');
vi.mock('./ui/hud-tracking-quality-subscriber', () => ({
  subscribeHudToTrackingQuality: () => () => {},
}));
vi.mock('./storage/scenario-storage', () => ({
  ScenarioWrappingStorageBackend: class {},
  initStorage: harness.initStorage,
  getCurrentScenarioHandle: () => null,
  resetForNewSession: () => {},
}));
vi.mock('gps-plus-slam-app-framework/sensors/gps', () => ({
  startGpsWatch: () => {},
  stopGpsWatch: () => {},
  requestOrientationPermission: () => Promise.resolve(true),
}));
vi.mock('gps-plus-slam-app-framework/sensors/permission-checker', () => ({
  checkAllPermissions: harness.checkAll,
  requestAllPermissions: harness.requestAll,
  subscribePermissionChanges: harness.subscribe,
}));
vi.mock('./replay/replay-handlers', () => ({
  createReplayHandlers: () => ({
    getIsReplayMode: () => false,
    setIsReplayMode: () => {},
  }),
}));
vi.mock('./ref-points/ref-point-handlers', () => ({
  createRefPointHandlers: () => ({}),
}));
const scenario = vi.hoisted(() => ({
  set: vi.fn(),
  load: vi.fn(() => Promise.resolve()),
}));
vi.mock('./storage/folder-manager', () => ({
  createFolderManager: () => ({
    setCachedOpfsScenarios: () => {},
    setCurrentScenarioName: scenario.set,
    handleScenarioChange: scenario.load,
  }),
}));
vi.mock('./recording/recording-session-handlers', () => ({
  createRecordingSessionHandlers: (deps: unknown) => {
    harness.sessionDeps = deps;
    return {
      getPerfSampleWindow: () => null,
      recordCaptureSuccess: () => {},
      recordWriteSuccess: () => {},
      recordWriteFailure: () => {},
      handleStopRecording: harness.stop,
    };
  },
}));

const STORAGE_KEY = 'gps-plus-slam-recorder-options';
/** What the user has set, written as an older version might have: with a gap
 *  and an unknown key, which a load and save would both change. */
const OWN = JSON.stringify({
  images: { enabled: false, intervalMs: 9000 },
  arCrashIsolation: { applyChromiumProjectionLayerWorkaround: true },
  somethingOld: 1,
});

const app = () => document.getElementById('app')!;
const callbacks = () =>
  harness.initAR.mock.calls.at(-1)![3] as ArSessionCallbacks;
const wiredOptions = (): unknown =>
  (harness.wireArScene.mock.calls.at(-1)![0] as { options: unknown }).options;

const wiredCoverage = (): unknown =>
  (harness.wireArScene.mock.calls.at(-1)![0] as { viewCoverage: unknown })
    .viewCoverage;

async function settle(): Promise<void> {
  for (let i = 0; i < 25; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** Opens the page with this query and enters AR. */
async function open(search: string) {
  window.history.replaceState(null, '', `/${search}`);
  const main = await import('./main');
  await settle();
  (harness.store as RecorderStore).dispatch(
    unfinishedLoaded({ entries: [], unlisted: [] })
  );
  if (harness.webxr) await main.handleEnterARForTesting();
  return { hud: await import('./ui/hud') };
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.doMock('./storage/pending-exports', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    pendingExportStore: { list: () => Promise.resolve([]) },
  }));
  harness.webxr = true;
  harness.initStorage.mockResolvedValue(['Park', 'Pier']);
  const permissions = () =>
    Promise.resolve({
      allMandatoryReady: true,
      webxr: { supported: harness.webxr },
      geolocation: { granted: false },
      camera: { granted: true },
    });
  harness.checkAll.mockImplementation(permissions);
  harness.requestAll.mockImplementation(permissions);
  harness.subscribe.mockReturnValue({ unsubscribe: () => {} });
  localStorage.clear();
  localStorage.setItem(STORAGE_KEY, OWN);
  document.body.innerHTML = `<div id="app"><div id="hud"><div id="hud-pill">
    <div class="hud-pill-head"><div id="status"></div></div>
    <div id="hud-info"></div></div></div></div>`;
});

/** A recording that tracks, as the store sees it. */
function startScan(): void {
  const store = harness.store as RecorderStore;
  store.dispatch(
    startSession({ contextTag: 't', sessionName: 's', startTime: 1 })
  );
  store.dispatch(
    poseReceived({
      pose: {
        position: { x: 0, y: 0, z: 0 },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      },
      sensorOrientation: null,
    })
  );
}

const photo = (frameIndex: number): CapturedImage => ({
  blob: new Blob(['x']),
  timestamp: 1,
  frameIndex,
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  screenRotation: 0,
  width: 4,
  height: 4,
});

/** The scenarios the start screen offers. */
const offered = () =>
  selectStartScreen((harness.store as RecorderStore).getState()).scenarios;

/** What each question about permissions was told to insist on. */
async function insistedOn(search: string) {
  await open(search);
  const main = await import('./main');
  await main.handleRequestPermissionsForTesting();
  return [
    harness.checkAll.mock.calls[0]![0],
    harness.requestAll.mock.calls[0]![0],
    harness.subscribe.mock.calls[0]![1],
  ] as unknown[];
}

describe('?for=splat', () => {
  // Why: indoors the location adds nothing to a splat. One question that still
  // insists would lock Enter AR again, at the latest when the page gets the
  // focus back.
  it('asks for the location and goes on without it, everywhere', async () => {
    const insisted = await insistedOn('?for=splat');
    expect(insisted).toHaveLength(3);
    for (const needed of insisted) {
      expect(needed).toEqual(['webxr', 'camera', 'fileSystem']);
    }
  });

  it('records with its own options and leaves the stored ones byte-equal', async () => {
    const { hud } = await open('?for=splat&positions=exact');
    const expected = splatScanOptions({
      ...DEFAULT_RECORDING_OPTIONS,
      arCrashIsolation: {
        ...DEFAULT_RECORDING_OPTIONS.arCrashIsolation,
        applyChromiumProjectionLayerWorkaround: true,
      },
    });
    const deps = harness.sessionDeps as RecordingSessionDeps;
    expect(wiredOptions()).toEqual(expected);
    // What the recording captures by, and writes into its first action.
    expect(deps.getRecordingOptions()).toEqual(expected);
    expect(deps.quietGps).toBe(true);
    expect(deps.startPhotoPositions).toBeUndefined();
    expect(deps.handOverScan).toBeTypeOf('function');
    expect(clearBroken).toHaveBeenCalledOnce();
    expect(scenario.set).toHaveBeenLastCalledWith('Splat scans');
    expect(scenario.load).not.toHaveBeenCalled();
    expect(offered()).toEqual([]);
    expect(vi.mocked(hud.initUI).mock.calls[0]![1]).toBe('Done');
    expect(app().dataset.scanFor).toBe('splat');
    expect(localStorage.getItem(STORAGE_KEY)).toBe(OWN);
  });

  // Why: a photo counts from the moment it is captured, also before the first
  // GPS fix, when the store keeps none.
  it('draws the lines that turn green, and tells them of each photo', async () => {
    await open('?for=splat');
    expect(wiredCoverage()).toBe(true);
    // The recording carries the options: they do not know of the lines.
    const { occupancy } = (
      harness.sessionDeps as RecordingSessionDeps
    ).getRecordingOptions();
    expect(occupancy.occluderDebugStyle).toBe('wireframe');
    const { resources } = harness.wireArScene.mock.calls.at(-1)![0] as {
      resources: ArSessionResources;
    };
    const onCapture = vi.fn();
    resources.viewCoverage = { onCapture };
    const image = photo(1);
    callbacks().imageCapture!.onCaptured(image);
    expect(onCapture.mock.calls).toEqual([[image]]);
  });

  // Why: the start screen covers the camera picture; it may go only once AR
  // is there, or a phone without a session shows a black page.
  it('takes the start screen away only once AR is open', async () => {
    const page = new DOMParser().parseFromString(
      loadFullIndexHtml(),
      'text/html'
    );
    document.body.append(page.getElementById('setup-modal')!);
    const { hud } = await open('?for=splat');
    const store = harness.store as RecorderStore;
    const yes = { supported: true, granted: true };
    store.dispatch(
      permissionsRead({
        webxr: yes,
        camera: yes,
        geolocation: yes,
        orientation: yes,
        fileSystem: yes,
        allMandatoryReady: true,
      })
    );
    store.dispatch(scanBegun());
    store.dispatch(saveFileSettled({ status: 'chosen', name: 'a.zip' }));
    let opened!: () => void;
    harness.initAR.mockImplementationOnce(
      () => new Promise<void>((resolve) => (opened = resolve))
    );
    document.getElementById('start-go')!.click();
    await vi.waitFor(() => expect(opened).toBeDefined());
    expect(hud.hideSetupModal).not.toHaveBeenCalled();
    opened();
    await vi.waitFor(() => expect(hud.hideSetupModal).toHaveBeenCalledOnce());
  });

  // Why: these two are facts with a line of their own; the recorder's error
  // texts would stand beside it and talk about features.
  it('shows no error for lost tracking or missing depth', async () => {
    const { hud } = await open('?for=splat');
    callbacks().tracking!.onLost!();
    callbacks().depth!.onUnavailable!();
    expect(hud.showError).not.toHaveBeenCalled();
  });

  // Why: without this wire a phone without depth would scan for minutes for
  // nothing, or say that the scan ends and go on.
  it('stops the recording when no depth comes', async () => {
    await open('?for=splat');
    vi.useFakeTimers();
    try {
      startScan();
      callbacks().depth!.onUnavailable!();
      vi.advanceTimersByTime(20_000);
      expect(harness.stop).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  // Why: the count tells a person that the scan works, and "A little slower"
  // rests on the same calls.
  it('counts the photos, and does not blame the speed for black ones', async () => {
    await open('?for=splat');
    const deps = harness.sessionDeps as RecordingSessionDeps;
    const capture = callbacks().imageCapture!;
    vi.useFakeTimers();
    try {
      startScan();
      capture.onCaptured(photo(7));
      expect(document.getElementById('splat-scan-photos')!.textContent).toBe(
        '7 photos'
      );
      const line = () => document.getElementById('splat-scan-line')!;
      const black = { accept: false, reason: 'black' as const };
      deps.setImageQualityAnalyzer(() => Promise.resolve(black as never));
      for (let i = 0; i < 6; i += 1) {
        vi.advanceTimersByTime(1000);
        expect(await capture.qualityAnalyzer!({} as never)).toBe(black);
      }
      expect(line().textContent).not.toBe('A little slower.');
      vi.advanceTimersByTime(3000);
      expect(line().textContent).toBe('A little slower.');
    } finally {
      vi.useRealTimers();
    }
  });

  // Why: what the phone cannot do is said by the recorder as before, and
  // replay needs the folder picker that the mode hides.
  it('gives the normal page back where AR is not supported', async () => {
    harness.webxr = false;
    await open('?for=splat');
    expect(app().dataset.scanFor).toBeUndefined();
    expect(document.getElementById('splat-scan-line')).toBeNull();
  });

  // Why: the page is the normal recorder's then, and its settings page edits
  // the user's own settings. The row must not say what a scan would use.
  it("shows the user's own settings where AR is not supported", async () => {
    harness.webxr = false;
    const page = new DOMParser().parseFromString(
      loadFullIndexHtml(),
      'text/html'
    );
    document.body.append(page.getElementById('setup-modal')!);
    await open('?for=splat');
    const row = document.querySelector('[data-row="settings"]');
    expect(row?.textContent).toContain(photosSummary(loadRecordingOptions()));
  });
});

describe('any other address', () => {
  // Why: a normal recording without a position is worth nothing.
  it('insists on the location, as every caller that names nothing', async () => {
    const insisted = await insistedOn('');
    expect(insisted).toEqual(insisted.map(() => undefined));
  });

  it.each(['', '?for=mesh', '?for='])(
    'is the normal recorder for "%s"',
    async (search) => {
      const { hud } = await open(search);
      const deps = harness.sessionDeps as RecordingSessionDeps;
      expect(deps.getRecordingOptions().images).toMatchObject({
        enabled: false,
        intervalMs: 9000,
      });
      expect(wiredOptions()).toMatchObject({
        visualization: { frameTiles: true },
      });
      expect(deps.quietGps).toBe(false);
      // Every recording can go to the splat page, once the person asks.
      expect(deps.handOverScan).toBeTypeOf('function');
      expect(clearBroken).not.toHaveBeenCalled();
      expect(wiredCoverage()).toBe(false);
      expect(scenario.set).not.toHaveBeenCalled();
      expect(offered()).toEqual(['Park', 'Pier']);
      expect(vi.mocked(hud.initUI).mock.calls[0]![1]).toBeUndefined();
      expect(app().dataset.scanFor).toBeUndefined();
      callbacks().tracking!.onLost!();
      callbacks().depth!.onUnavailable!();
      expect(hud.showError).toHaveBeenCalledTimes(2);
    }
  );

  // Why: most people record at the place of last time. Its points must be
  // there without a visit to the scenario page.
  it('starts with the first saved scenario and its reference points', async () => {
    await open('');
    expect(scenario.load.mock.calls).toEqual([['Park']]);
  });

  it('starts with the default scenario while none is saved', async () => {
    harness.initStorage.mockResolvedValue([]);
    await open('');
    expect(scenario.load).not.toHaveBeenCalled();
  });

  // Why: the screen can be used before the storage has answered.
  it('leaves a scenario alone that was chosen before the list came', async () => {
    harness.initStorage.mockImplementation(() => {
      (harness.store as RecorderStore).dispatch(setCurrentScenarioName('Mill'));
      return Promise.resolve(['Park']);
    });
    await open('');
    expect(scenario.load).not.toHaveBeenCalled();
  });
});
