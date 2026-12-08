/**
 * The RecorderApp turns the library's revisit alignment on by default: the
 * live store's opt-ins come from the recording options, and the settings
 * toggle reaches the library switch at the next recording.
 */
import { describe, expect, it } from 'vitest';
import {
  resetSlamAppState,
  setZeroPos,
} from 'gps-plus-slam-app-framework/state';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createLiveRecorderStore } from './live-recorder-store';
import {
  DEFAULT_RECORDING_OPTIONS,
  liveStoreOptions,
  validateRecordingOptions,
} from './recording-options';

describe('revisit alignment in the RecorderApp', () => {
  // Why: the Recorder solves its alignment on the
  // revisit-corrected odometry by default; the page's one live store must
  // carry the switch on from the default options, recorded with the
  // session, and off from the next recording once the toggle is off. The
  // store is built once per page, so the toggle reaches the library only
  // through the options read when the next recording resets the state.
  it('the default store has it on, and the toggle switches it off at the next recording', () => {
    expect(DEFAULT_RECORDING_OPTIONS.revisitCorrection.alignment).toBe(true);
    let options = validateRecordingOptions({});
    const store = createLiveRecorderStore({
      storageBackend: new NullStorageBackend(),
      readRecordingOptions: () => options,
    });
    store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
    expect(store.getState().gpsData?.revisitAlignmentEnabled).toBe(true);

    options = validateRecordingOptions({
      revisitCorrection: { enabled: false, alignment: false },
    });
    expect(liveStoreOptions(options).enableRevisitAlignment).toBe(false);
    // The next recording starts as the page starts one.
    store.dispatch(resetSlamAppState());
    store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
    expect(store.getState().gpsData?.revisitAlignmentEnabled).not.toBe(true);

    options = validateRecordingOptions({});
    store.dispatch(resetSlamAppState());
    store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
    expect(store.getState().gpsData?.revisitAlignmentEnabled).toBe(true);
  });

  // Why: the compass opt-ins keep travelling the same way; the new field
  // must be added to them, not replace them.
  it('keeps the compass opt-ins', () => {
    const options = validateRecordingOptions({});
    expect(liveStoreOptions(options)).toMatchObject({
      enableCompassColdStartOverride: options.compassDebug.coldStartOverride,
      enableRevisitAlignment: true,
    });
  });
});
