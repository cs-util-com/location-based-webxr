/**
 * Unit test for the no-AR recording hooks in `e2e-hooks.ts`. The UI modules
 * are mocked: what matters here is the summary input the hook builds.
 *
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

const { showSessionSummary } = vi.hoisted(() => ({
  showSessionSummary: vi.fn(),
}));
vi.mock('../ui/hud', () => ({
  showRecordingControls: vi.fn(),
  hideRecordingControls: vi.fn(),
  hideSetupModal: vi.fn(),
}));
vi.mock('../ui/session-summary', () => ({ showSessionSummary }));
vi.mock('../ui/toast', () => ({ showToast: vi.fn() }));

import { installE2eTestHooks } from './e2e-hooks';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { addRefPointEntry } from '../state/ref-points-slice';
import { createRecorderStore } from '../state/recorder-store';

/** The app's live store, and its mute switch as main.ts passes it. */
function liveStore() {
  const store = createRecorderStore({
    storageBackend: new NullStorageBackend(),
  });
  const muteLiveWrites = vi.fn();
  return { store, muteLiveWrites };
}

afterEach(() => {
  vi.restoreAllMocks();
  showSessionSummary.mockReset();
});

/** What only the recorded walk of the browser tests needs. */
const NO_WALK = {
  startRecording: () => Promise.resolve(),
  stopRecording: () => Promise.resolve([]),
  captureImage: () => {},
  captureDepth: () => {},
};

describe('packageRecordingWithoutAr', () => {
  function install() {
    const { store, muteLiveWrites } = liveStore();
    installE2eTestHooks({
      getDebugWheel: () => null,
      getStore: () => store,
      muteLiveWrites,
      ...NO_WALK,
    });
    const hooks = window.testHooks as unknown as {
      startRecordingWithoutAr: () => void;
      packageRecordingWithoutAr: () => void;
      finishPackagingWithoutAr: (ok: boolean) => void;
    };
    hooks.startRecordingWithoutAr();
    return { hooks, state: () => store.getState().sessionExport };
  }

  // Why: the packaging spec reads the summary in each state; the hook must
  // hold the job at 1 / 3 files until told, then reach ready or failed
  // through the real job and slice.
  it('waits at 1 / 3 files, then becomes ready', async () => {
    const { hooks, state } = install();
    hooks.packageRecordingWithoutAr();
    await vi.waitFor(() => expect(state().filesDone).toBe(1));
    expect(state().packaging).toBe('packaging');
    hooks.finishPackagingWithoutAr(true);
    await vi.waitFor(() => expect(state().packaging).toBe('ready'));
  });

  it('fails when told to', async () => {
    const { hooks, state } = install();
    hooks.packageRecordingWithoutAr();
    await vi.waitFor(() => expect(state().filesDone).toBe(1));
    hooks.finishPackagingWithoutAr(false);
    await vi.waitFor(() => expect(state().packaging).toBe('failed'));
    expect(state().error).toContain('disk full');
  });
});

describe('startRecordingWithoutAr', () => {
  // Why this test matters: the app has one store for every recording, so
  // the hook records on that store, as a real start does. Its writes must
  // be muted before startSession (Playwright has no recording folder, and
  // each failed write would show in the summary the spec reads), and the
  // recording must start reset, without what the page held before.
  it('mutes the writes, resets the one store and starts a recording on it', () => {
    const { store, muteLiveWrites } = liveStore();
    store.dispatch(
      addRefPointEntry({
        id: '8a1fb46622dffff',
        timestamp: 1,
        rawGpsPoint: {
          id: 'before',
          latitude: 50,
          longitude: 8,
          latLongAccuracy: 4,
          timestamp: 1,
        },
      })
    );
    let recordingAtMute: boolean | undefined;
    muteLiveWrites.mockImplementation(() => {
      recordingAtMute = store.getState().recording.isRecording;
    });
    installE2eTestHooks({
      getDebugWheel: () => null,
      getStore: () => store,
      muteLiveWrites,
      ...NO_WALK,
    });
    (
      window.testHooks as unknown as { startRecordingWithoutAr: () => void }
    ).startRecordingWithoutAr();

    expect(muteLiveWrites).toHaveBeenCalledOnce();
    expect(recordingAtMute).toBe(false);
    const state = store.getState();
    expect(state.recording.isRecording).toBe(true);
    expect(state.routing.currentScreen).toBe('recording');
    expect(state.refPoints.entries).toEqual([]);
  });
});

describe('stopRecordingWithoutAr', () => {
  // Why: a wall clock stepped backwards between start and stop (NTP, a
  // manual change) made Date.now() at stop earlier than the recorded start,
  // and the summary showed a negative duration. The end is clamped to the
  // start so the summary never reads below zero.
  it('never builds a summary whose end is before its start', () => {
    const { store, muteLiveWrites } = liveStore();
    installE2eTestHooks({
      getDebugWheel: () => null,
      getStore: () => store,
      muteLiveWrites,
      ...NO_WALK,
    });
    const hooks = window.testHooks as unknown as {
      startRecordingWithoutAr: () => void;
      stopRecordingWithoutAr: () => void;
    };

    const now = vi.spyOn(Date, 'now').mockReturnValue(5_000_000);
    hooks.startRecordingWithoutAr();
    now.mockReturnValue(4_000_000);
    hooks.stopRecordingWithoutAr();

    expect(showSessionSummary).toHaveBeenCalledOnce();
    const { duration } = showSessionSummary.mock.calls[0][0] as {
      duration: { startTime: number; endTime: number };
    };
    expect(duration.startTime).toBe(5_000_000);
    expect(duration.endTime).toBe(5_000_000);
  });

  // Why: the normal case must keep the real stop time, not the start.
  it('keeps the stop time when the clock moved forward', () => {
    const { store, muteLiveWrites } = liveStore();
    installE2eTestHooks({
      getDebugWheel: () => null,
      getStore: () => store,
      muteLiveWrites,
      ...NO_WALK,
    });
    const hooks = window.testHooks as unknown as {
      startRecordingWithoutAr: () => void;
      stopRecordingWithoutAr: () => void;
    };
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    hooks.startRecordingWithoutAr();
    now.mockReturnValue(1_060_000);
    hooks.stopRecordingWithoutAr();
    const { duration } = showSessionSummary.mock.calls[0][0] as {
      duration: { startTime: number; endTime: number };
    };
    expect(duration.endTime).toBe(1_060_000);
  });
});

describe('the start screen hooks', () => {
  function install() {
    const { store, muteLiveWrites } = liveStore();
    installE2eTestHooks({
      getDebugWheel: () => null,
      getStore: () => store,
      muteLiveWrites,
      ...NO_WALK,
    });
    return { hooks: window.testHooks!, state: () => store.getState() };
  }

  // Why this test matters: a spec names an action as text; a misspelt name
  // must fail at once, not leave the screen as it was.
  it('dispatches an action of the slice by name and refuses an unknown one', () => {
    const { hooks, state } = install();
    hooks.startScreen('startPageOpened', 'about');
    expect(state().startScreen.page).toBe('about');
    expect(() => hooks.startScreen('noSuchAction')).toThrow(/noSuchAction/);
  });

  // Why this test matters: the map and the list are drawn from this state;
  // the fixture must be what a really opened folder leaves there.
  it('lists recordings with the map cells of their way', () => {
    const { hooks, state } = install();
    hooks.listRecordings([
      { filename: 'a.zip', scenario: 'S', path: [{ lat: 50, lng: 8 }] },
    ]);
    const { older } = state().startScreen;
    expect(older.folder.status).toBe('open');
    expect(older.recordings[0]?.cells).toHaveLength(1);
  });
});
