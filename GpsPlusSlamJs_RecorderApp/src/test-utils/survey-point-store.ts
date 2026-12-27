/**
 * A real recorder store for the survey point tests, with fixes put in the
 * way the app records them. Test-only.
 */
import { recordGpsEvent, setZeroPos } from 'gps-plus-slam-app-framework/state';
import { startSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import {
  createRecorderStore,
  type RecorderStore,
} from '../state/recorder-store';
import type { LatLon } from '../survey-points/utm';

export const createSurveyPointTestStore = (): RecorderStore =>
  createRecorderStore({ storageBackend: new NullStorageBackend() });

export const startTestRecording = (store: RecorderStore): void => {
  store.dispatch(
    startSession({ contextTag: 'T', sessionName: 's', startTime: 0 })
  );
};

let fixCount = 0;

/** Records a fix as the GPS handler does: the zero first, then the event. */
export function recordFix(
  store: RecorderStore,
  { lat, lon }: LatLon,
  {
    accuracy = 5,
    odomPosition = [0, 0, 0],
  }: {
    /** Null: the fix states none. */
    accuracy?: number | null;
    odomPosition?: [number, number, number];
  } = {}
): void {
  fixCount += 1;
  if (!store.getState().gpsData) store.dispatch(setZeroPos({ lat, lon }));
  store.dispatch(
    recordGpsEvent({
      odomPosition,
      odomRotation: [0, 0, 0, 1],
      rawGpsPoint: {
        id: `fix-${fixCount}`,
        latitude: lat,
        longitude: lon,
        altitude: 100,
        latLongAccuracy: accuracy ?? undefined,
        timestamp: 1_700_000_000_000 + fixCount * 1000,
      },
    })
  );
}
