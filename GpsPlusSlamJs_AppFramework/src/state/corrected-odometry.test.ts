/**
 * The app's odometry selectors read the revisit-corrected odometry: with
 * the library's alignment switch on, the recorded positions moved by the
 * revisit correction, as the alignment solve reads them.
 */
import '../test-setup';
import { describe, expect, it } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import {
  getCorrectedOdometryPositions,
  gpsDataReducer,
  recordGpsEvent,
  revisitCorrectionReceived,
  setRevisitAlignmentEnabled,
  setZeroPos,
} from 'gps-plus-slam-js';
import { selectOdometryPositions } from './app-selectors';
import { selectNearbyGpsEvents } from '../ar/targets/nearby-position';
import { buildRecordGpsEventPayload } from './gps-event-coordinator';
import { correctionOf } from '../test-utils/revisit-correction-fixtures';

const T0 = 1_700_000_000_000;

/** A walk of four fixes, each paired with a dated pose, and a correction. */
function walkedStore(alignment: boolean) {
  const store = configureStore({
    reducer: { gpsData: gpsDataReducer },
    middleware: (d) => d({ serializableCheck: false, immutableCheck: false }),
  });
  store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
  if (alignment) store.dispatch(setRevisitAlignmentEnabled(true));
  for (let i = 0; i < 4; i++) {
    const t = T0 + 10_000 * (i + 1);
    store.dispatch(
      recordGpsEvent(
        buildRecordGpsEventPayload(
          {
            lat: 47.5 + i * 1e-5,
            lon: 8.7,
            altitude: null,
            accuracy: 5,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            timestamp: t + 300,
          },
          {
            position: { x: 0, y: 0, z: -2 * i },
            orientation: { x: 0, y: 0, z: 0, w: 1 },
            capturedAt: t,
          },
          null
        )
      )
    );
  }
  store.dispatch(
    revisitCorrectionReceived(
      correctionOf([
        [T0 + 10_000, 0, 0, 0, 0],
        [T0 + 30_000, 1.5, 0, -1, 6],
        [T0 + 40_000, 2, 0, -1.5, 8],
      ])
    )
  );
  return store;
}

describe('corrected odometry selectors', () => {
  // Why: every consumer of the odometry path (the drawn path, the tracking
  // quality, the tour placement) must see the path the alignment was solved
  // on; with the switch on that is the corrected one, not the raw record.
  it('selectOdometryPositions reads the corrected odometry', () => {
    const state = walkedStore(true).getState();
    const corrected = getCorrectedOdometryPositions(state as never);
    expect(corrected).not.toBe(state.gpsData!.gpsEvents.odometryPositions);
    expect(selectOdometryPositions(state as never)).toBe(corrected);
    // Switch off: the stored array itself.
    const off = walkedStore(false).getState();
    expect(selectOdometryPositions(off as never)).toBe(
      off.gpsData!.gpsEvents.odometryPositions
    );
  });

  // Why: the nearby-targets gate judges the visitor's past positions by
  // the same path; and it rebuilds on every new reference, so the series
  // must stay one object while the store does not change.
  it('selectNearbyGpsEvents pairs the fixes with the corrected odometry, reference-stable', () => {
    const state = walkedStore(true).getState();
    const ev = selectNearbyGpsEvents(state as never);
    expect(ev?.gpsPositions).toBe(state.gpsData!.gpsEvents.gpsPositions);
    expect(ev?.odometryPositions).toBe(
      getCorrectedOdometryPositions(state as never)
    );
    expect(selectNearbyGpsEvents(state as never)).toBe(ev);
    expect(selectNearbyGpsEvents({ gpsData: null } as never)).toBeNull();
  });
});
