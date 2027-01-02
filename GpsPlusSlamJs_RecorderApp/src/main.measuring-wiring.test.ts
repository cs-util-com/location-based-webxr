// @vitest-environment jsdom
/**
 * The measuring mode in the running app, from its button to Stop.
 *
 * Why these tests matter: the parts are tested on their own, but only the app
 * shows that the button, the frames, the store, the marks and the end of a
 * recording fit together. Only the AR session, the storage and the zip are
 * made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { UnknownAction } from '@reduxjs/toolkit';
import type { XrFrameContext } from 'gps-plus-slam-app-framework/ar/xr-frame-loop';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import { endSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import './test-utils/main-module-stubs';
import { createMeasuringPhone } from './test-utils/measuring-phone';
import { loadFullIndexHtml } from './test-utils/html-fixtures';
import { startTestRecording } from './test-utils/survey-point-store';
import type * as recorderStoreModule from './state/recorder-store';
import type { RecorderStore } from './state/recorder-store';
import { stopStepReached } from './state/session-export-slice';
import { unfinishedLoaded } from './state/unfinished-sheet-slice';

type RecorderStoreModule = typeof recorderStoreModule;

const harness = vi.hoisted(
  (): {
    store: unknown;
    written: Array<{ type: string }>;
    scene: unknown;
    arWorldGroup: unknown;
    callbacks: { onSessionEnd?: (info: object) => void } | null;
  } => ({
    store: null,
    written: [],
    scene: null,
    arWorldGroup: null,
    callbacks: null,
  })
);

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
          writeAction: (action) => {
            harness.written.push(action as { type: string });
            return Promise.resolve();
          },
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
  getCurrentArPose: () => null,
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
    arSpaceCorrection: { applyEnabled: true },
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
vi.mock('gps-plus-slam-app-framework/sensors/permission-checker', () => {
  // The start screen of the real page draws every one of them.
  const yes = { supported: true, granted: true };
  return {
    checkAllPermissions: () =>
      Promise.resolve({
        allMandatoryReady: true,
        webxr: yes,
        geolocation: yes,
        camera: yes,
        orientation: yes,
        fileSystem: yes,
      }),
    subscribePermissionChanges: () => ({ unsubscribe: () => {} }),
  };
});
vi.mock('./replay/replay-handlers', () => ({
  createReplayHandlers: () => ({ getIsReplayMode: () => false }),
}));
vi.mock('./ref-points/ref-point-handlers', () => ({
  createRefPointHandlers: () => ({}),
}));
vi.mock('./storage/folder-manager', () => ({
  createFolderManager: () => ({ setCachedOpfsScenarios: () => {} }),
}));
// The Stop of the app, down to what it does to the store.
vi.mock('./recording/recording-session-handlers', () => ({
  createRecordingSessionHandlers: () => ({
    getPerfSampleWindow: () => null,
    handleStopRecording: () => {
      store().dispatch(stopStepReached('stopping'));
      store().dispatch(endSession());
      return Promise.resolve([]);
    },
  }),
}));

const store = () => harness.store as RecorderStore;
const button = () => document.getElementById('btn-measure')!;
const isButtonShown = () => !button().classList.contains('hidden');
const isMeasuring = () =>
  document.getElementById('app')!.hasAttribute('data-measuring');
const marks = () =>
  (harness.arWorldGroup as THREE.Group).getObjectByName('measurements');
const written = () =>
  harness.written
    .map((a) => a.type)
    .filter((type) => type.startsWith('measur'));

/** Lets the app start, enters AR and starts a recording. */
async function record() {
  const main = await import('./main');
  const { runXrFrameUpdates } =
    await import('gps-plus-slam-app-framework/ar/xr-frame-loop');
  for (let i = 0; i < 25; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  store().dispatch(unfinishedLoaded({ entries: [], unlisted: [] }));
  await main.handleEnterARForTesting();
  const phone = createMeasuringPhone((context) =>
    runXrFrameUpdates(context as XrFrameContext)
  );
  vi.spyOn(Date, 'now').mockImplementation(phone.now);
  return { main, phone };
}

const A: Vector3 = [0, 1, -2];
const B: Vector3 = [2, 1, -2];
const C: Vector3 = [2, 1, -3];

beforeEach(() => {
  vi.resetModules();
  // The start block's reducer needs more of this module than the shared
  // stub has; `doMock`, because that stub is registered after this file's.
  vi.doMock('./storage/pending-exports', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    pendingExportStore: { list: () => Promise.resolve([]) },
  }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  harness.scene = new THREE.Scene();
  harness.arWorldGroup = new THREE.Group();
  harness.callbacks = null;
  harness.written = [];
  const page = new DOMParser().parseFromString(
    loadFullIndexHtml(),
    'text/html'
  );
  document.body.replaceChildren(page.getElementById('app')!);
});
afterEach(() => vi.restoreAllMocks());

describe('the measuring mode in the app', () => {
  // Why: this is the whole way of a person, with nothing left out.
  it('measures a line, closes an area, leaves the mode and stops', async () => {
    const { main, phone } = await record();
    expect(isButtonShown()).toBe(false);
    startTestRecording(store());
    expect(isButtonShown()).toBe(true);

    button().click();
    expect(isMeasuring()).toBe(true);
    phone.measure(A);
    phone.measure(B);
    phone.press('.ms-extra');
    expect(phone.text('value')).toBe('2.00 m');
    phone.pressCard('Next measurement');

    [A, B, C].forEach(phone.measure);
    phone.wait(3000);
    phone.aim(A);
    phone.press('.ms-shutter');
    phone.pressCard('Close area');
    expect(phone.text('value')).toBe('1.00 m²');
    phone.pressCard('Next measurement');
    expect(marks()).toBeDefined();

    phone.press('.ms-exit');
    expect(isMeasuring()).toBe(false);
    expect(isButtonShown()).toBe(true);
    // The marks stay, so they can be checked from other sides.
    expect(marks()).toBeDefined();

    await main.handleStopRecordingForTesting();
    expect(isButtonShown()).toBe(false);
    const { measurements } = store().getState().measurements;
    expect(measurements.map((m) => [m.points.length, m.isClosed])).toEqual([
      [2, false],
      [3, true],
    ]);
    // Every step is in the recording, and nothing of the screen is.
    await store().flushPendingActionWrites();
    expect(written().filter((t) => t === 'measurements/rayFired')).toHaveLength(
      15
    );
    expect(written().some((t) => t.startsWith('measuringMode'))).toBe(false);
  });

  // Why: the phone can end the session at any time, also in the middle of a
  // point. The next recording must find the controls as they were.
  it('ends cleanly with the AR session in the middle of a point', async () => {
    const { phone } = await record();
    startTestRecording(store());
    button().click();
    phone.measure(A);
    phone.shoot(B);
    const { getCurrentScreen } = await import('./ui/navigation');
    vi.mocked(getCurrentScreen).mockReturnValue('recording');
    harness.callbacks!.onSessionEnd!({ requestedByApp: false });
    await vi.waitFor(() => expect(isMeasuring()).toBe(false));
    expect(isButtonShown()).toBe(false);
    expect(store().getState().measurements.open).toBeNull();
    phone.aim(A);
    expect(isMeasuring()).toBe(false);
  });

  // Why: most recordings measure nothing, and theirs must hold no trace.
  it('records nothing while it is not used', async () => {
    const { main, phone } = await record();
    startTestRecording(store());
    phone.aim(A);
    await main.handleStopRecordingForTesting();
    await store().flushPendingActionWrites();
    expect(written()).toEqual([]);
    expect(marks()).toBeUndefined();
    const actions = harness.written as UnknownAction[];
    expect(actions.map((a) => a.type)).toEqual([
      'recording/startSession',
      'recording/endSession',
    ]);
  });
});
