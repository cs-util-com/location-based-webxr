import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import { installOPFSMocks } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import {
  createRecorderStore,
  type RecorderStore,
} from '../state/recorder-store';
import {
  recordingBytesWritten,
  selectRecordingBytes,
} from '../state/recording-size-slice';
import {
  initStorage,
  resetScenarioStorage,
  ScenarioWrappingStorageBackend,
} from '../storage/scenario-storage';
import {
  countRecordingBytes,
  SIZE_WARNING_MESSAGE,
} from './recording-size-warning';

/**
 * Why these tests matter: the warning rests on a chain (a file is written,
 * its bytes are counted, the store crosses the share, the message shows),
 * and a break anywhere in it is silent: the recording just grows past the
 * size the splat trainer opens.
 */
describe('countRecordingBytes', () => {
  let cleanup: () => void;

  beforeEach(async () => {
    resetScenarioStorage();
    cleanup = installOPFSMocks().cleanup;
    await initStorage();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  async function recording() {
    const warn = vi.fn();
    const backend = new ScenarioWrappingStorageBackend({
      onBytesWritten: (bytes) => count(bytes),
    });
    const store: RecorderStore = createRecorderStore({
      storageBackend: backend,
    });
    const count = countRecordingBytes(store, warn);
    await backend.createSession(new Date(0), 'Sc');
    store.dispatch(
      startSession({ contextTag: 'Sc', sessionName: 's', startTime: 1 })
    );
    await store.flushPendingActionWrites();
    return { store, warn };
  }

  it('counts the bytes of the actions and photos that reached storage', async () => {
    const { store } = await recording();
    const afterStart = selectRecordingBytes(store.getState());
    expect(afterStart).toBeGreaterThan(0);
    await store.writeFrame(new Blob([new Uint8Array(1234)]), 1);
    expect(selectRecordingBytes(store.getState())).toBe(afterStart + 1234);
  });

  it('warns once, at the write that nears the limit', async () => {
    const { store, warn } = await recording();
    await store.writeFrame(new Blob(['x']), 1);
    expect(warn).not.toHaveBeenCalled();
    // As if the walk so far had filled the archive up to the limit.
    store.dispatch(
      recordingBytesWritten(DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes)
    );
    await store.writeFrame(new Blob(['x']), 2);
    await store.writeFrame(new Blob(['x']), 3);
    expect(warn.mock.calls).toEqual([[SIZE_WARNING_MESSAGE]]);
  });

  // Why: the message must name the limit the reader holds, not a number
  // copied from it, and say what to do.
  it('names the limit and the way out', () => {
    expect(SIZE_WARNING_MESSAGE).toContain('1.0 GB');
    // The tour viewer refuses a long recording for its number of files well
    // before this size, so the text must not promise that it opens there.
    expect(SIZE_WARNING_MESSAGE).not.toMatch(/tour viewer/i);
    expect(SIZE_WARNING_MESSAGE).toMatch(/stop .*start a new recording/i);
  });
});
