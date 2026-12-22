import { describe, expect, it } from 'vitest';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import {
  endSession,
  startSession,
} from 'gps-plus-slam-app-framework/state/recording-slice';
import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createRecorderStore } from './recorder-store';
import {
  SIZE_WARNING_SHARE,
  recordingBytesWritten,
  selectRecordingBytes,
  selectSizeWarningDue,
  sizeWarningShown,
} from './recording-size-slice';
import { stopStepReached } from './session-export-slice';

/**
 * Why these tests matter: other pages refuse a zip above the archive limit,
 * so a walk that grows past it in silence cannot be opened there. The
 * warning must come before the limit, once per recording, from the bytes
 * that really reached storage, and never for a recording that is over.
 */

const WARN_AT = SIZE_WARNING_SHARE * DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes;
const start = () =>
  startSession({ contextTag: 'T', sessionName: 's', startTime: 1 });

function recordingStore() {
  const store = createRecorderStore({
    storageBackend: new NullStorageBackend(),
  });
  store.dispatch(start());
  return store;
}

describe('recordingSize slice', () => {
  it('adds up the bytes written and is due from the share of the limit on', () => {
    const store = recordingStore();
    store.dispatch(recordingBytesWritten(Math.ceil(WARN_AT) - 10));
    expect(selectSizeWarningDue(store.getState())).toBe(false);
    store.dispatch(recordingBytesWritten(10));
    expect(selectRecordingBytes(store.getState())).toBe(Math.ceil(WARN_AT));
    expect(selectSizeWarningDue(store.getState())).toBe(true);
    // The warning leaves room to stop before the limit itself.
    expect(WARN_AT).toBeLessThan(DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes);
  });

  it('is due once per recording', () => {
    const store = recordingStore();
    store.dispatch(recordingBytesWritten(WARN_AT + 1));
    store.dispatch(sizeWarningShown());
    store.dispatch(recordingBytesWritten(1000));
    expect(selectSizeWarningDue(store.getState())).toBe(false);
  });

  it.each([
    ['the reset for a new recording', () => resetSlamAppState()],
    ['a new session', start],
  ])('starts at zero and warns again after %s', (_name, begin) => {
    const store = recordingStore();
    store.dispatch(recordingBytesWritten(WARN_AT + 1));
    store.dispatch(sizeWarningShown());
    store.dispatch(begin());
    expect(selectRecordingBytes(store.getState())).toBe(0);
    store.dispatch(start());
    store.dispatch(recordingBytesWritten(WARN_AT + 1));
    expect(selectSizeWarningDue(store.getState())).toBe(true);
  });

  it('is not due before a recording, while it stops, or after it', () => {
    const idle = createRecorderStore({
      storageBackend: new NullStorageBackend(),
    });
    idle.dispatch(recordingBytesWritten(WARN_AT + 1));
    expect(selectSizeWarningDue(idle.getState())).toBe(false);

    const stopping = recordingStore();
    stopping.dispatch(stopStepReached('stopping'));
    stopping.dispatch(recordingBytesWritten(WARN_AT + 1));
    expect(selectSizeWarningDue(stopping.getState())).toBe(false);

    const ended = recordingStore();
    ended.dispatch(endSession());
    ended.dispatch(recordingBytesWritten(WARN_AT + 1));
    expect(selectSizeWarningDue(ended.getState())).toBe(false);
  });

  // Why: one NaN would poison the sum, and the warning would never come.
  it.each([Number.NaN, Infinity, -5, undefined as unknown as number])(
    'ignores %s as a byte count',
    (bytes) => {
      const store = recordingStore();
      store.dispatch(recordingBytesWritten(100));
      store.dispatch(recordingBytesWritten(bytes));
      expect(selectRecordingBytes(store.getState())).toBe(100);
    }
  );
});
