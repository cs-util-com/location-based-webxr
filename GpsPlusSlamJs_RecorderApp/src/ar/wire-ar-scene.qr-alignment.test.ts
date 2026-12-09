// @vitest-environment jsdom
/**
 * The alignment the Recorder's save-time QR mint reads live.
 */
import { describe, expect, it } from 'vitest';
import { recordGpsEvent, setZeroPos } from 'gps-plus-slam-app-framework/state';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createGpsExtentTracker } from 'gps-plus-slam-app-framework/state/gps-extent-tracker';
import { createLiveRecorderStore } from '../state/live-recorder-store';
import { validateRecordingOptions } from '../state/recording-options';
import { readQrMintAlignment } from './wire-ar-scene';

describe('readQrMintAlignment', () => {
  // Why: the mint places a code through the first alignment whose GPS
  // extent reaches the maturity floor. GPS fixes 40 m apart while the
  // phone walked under 5 m are no baseline for a heading, so the extent
  // it reads must be bounded by the device's own movement.
  it("reads the GPS extent bounded by the device's own movement", () => {
    const store = createLiveRecorderStore({
      storageBackend: new NullStorageBackend(),
      readRecordingOptions: () => validateRecordingOptions({}),
    });
    store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
    for (let i = 0; i < 10; i += 1) {
      store.dispatch(
        recordGpsEvent({
          odomPosition: [i * 0.5, 0, 0],
          odomRotation: [0, 0, 0, 1],
          rawGpsPoint: {
            id: `fix-${String(i)}`,
            latitude: 47.5 + i * 4e-5,
            longitude: 8.7,
            altitude: 400,
            latLongAccuracy: 5,
            timestamp: 1_790_000_000_000 + i * 1000,
          },
        } as never)
      );
    }
    const read = readQrMintAlignment(
      store.getState(),
      createGpsExtentTracker()
    );
    expect(read.alignmentSampleCount).toBe(10);
    expect(read.gpsExtentM).toBeGreaterThan(4);
    expect(read.gpsExtentM).toBeLessThan(5);
  });
});
