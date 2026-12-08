/**
 * The app's odometry selectors read the revisit-corrected odometry: with
 * the library's alignment switch on, the recorded positions moved by the
 * revisit correction, as the alignment solve reads them.
 */
import '../test-setup';
import { describe, expect, it } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import {
  getAlignmentMatrix,
  getCorrectedOdometryPositions,
  getRevisitCorrectionInRawFrameAt,
  gpsDataReducer,
  nueToWebXR,
  recordGpsEvent,
  revisitCorrectionReceived,
  setRevisitAlignmentEnabled,
  setZeroPos,
  webxrToNUE,
} from 'gps-plus-slam-js';
import { selectOdometryPositions } from './app-selectors';
import { selectNearbyGpsEvents } from '../ar/targets/nearby-position';
import { buildRecordGpsEventPayload } from './gps-event-coordinator';
import { correctionOf } from '../test-utils/revisit-correction-fixtures';
import { wireStoreSubscribers } from '../composition/store-subscribers';
import type { Quaternion, Vector3 } from 'gps-plus-slam-js';

const T0 = 1_700_000_000_000;

/** A walk of four fixes, each paired with a dated pose, and a correction. */
function walkedStore(alignment: boolean, corrected = true) {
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
  if (corrected) store.dispatch(revisitCorrectionReceived(CORRECTION));
  return store;
}

const CORRECTION = correctionOf([
  [T0 + 10_000, 0, 0, 0, 0],
  [T0 + 30_000, 1.5, 0, -1, 6],
  [T0 + 40_000, 2, 0, -1.5, 8],
]);

/** A fix at `t` paired with the raw pose `z` read at `capturedAt`. */
function fixAt(i: number, t: number, capturedAt: number) {
  return recordGpsEvent(
    buildRecordGpsEventPayload(
      {
        lat: 47.5 + i * 1e-5,
        lon: 8.7,
        altitude: null,
        accuracy: 5,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
        timestamp: t,
      },
      {
        position: { x: 0.3 * i, y: 0, z: -2 * i },
        orientation: { x: 0, y: 0.1 * i, z: 0, w: 1 },
        capturedAt,
      },
      null
    )
  );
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
    const ev = selectNearbyGpsEvents(state);
    expect(ev?.gpsPositions).toBe(state.gpsData!.gpsEvents.gpsPositions);
    expect(ev?.odometryPositions).toBe(
      getCorrectedOdometryPositions(state as never)
    );
    expect(selectNearbyGpsEvents(state as never)).toBe(ev);
    expect(selectNearbyGpsEvents({ gpsData: null })).toBeNull();
  });
  // Why: the Recorder turns the switch on by default, also when no
  // correction ever arrives. The selector then has to hand out the stored
  // array itself, one object per state: the map rebuild and the nearby
  // targets memoise on its reference, and a fresh copy per call would
  // rebuild the whole map twice per GPS event.
  it('with the switch on and no correction, selectOdometryPositions is the stored array', () => {
    const state = walkedStore(true, false).getState();
    const stored = state.gpsData!.gpsEvents.odometryPositions;
    expect(selectOdometryPositions(state)).toBe(stored);
    expect(selectOdometryPositions(state)).toBe(selectOdometryPositions(state));
  });

  // Why: the default-on switch is only safe if it changes nothing while no
  // correction arrives, which is every recording without the revisit
  // worker. The same walk with the switch on and off must solve the same
  // alignment on the same odometry.
  it('with no correction, the switch changes neither the alignment nor the odometry', () => {
    const on = walkedStore(true, false).getState();
    const off = walkedStore(false, false).getState();
    expect(getAlignmentMatrix(on as never)).toEqual(
      getAlignmentMatrix(off as never)
    );
    expect(selectOdometryPositions(on)).toEqual(selectOdometryPositions(off));
  });

  // Why: the corrected positions are in the current raw frame, but the
  // rotations stay raw, and a fused marker is pinned once where it is
  // added. Read from the corrected array, a marker added after a
  // correction would sit in another frame than the ones before it, and a
  // replayed pose would pair a corrected position with a raw rotation. Both
  // read the raw record, one frame.
  it('the fused GPS markers and the replayed pose read the raw odometry', () => {
    const store = walkedStore(true);
    const added: Vector3[] = [];
    const poses: [Vector3, Quaternion][] = [];
    wireStoreSubscribers(store as never, {
      applyAlignmentMatrix: () => undefined,
      gpsEventVisualizer: {
        getZeroRef: () => ({ lat: 47.5, lon: 8.7 }),
        setZeroRef: () => undefined,
        addGpsEvent: (_gps, odom) => added.push(odom),
        addAlignmentSnapshot: () => undefined,
      },
      onNewOdomPose: (p, q) => poses.push([p, q]),
    });
    // A pose read before the last node: the correction moves it.
    store.dispatch(fixAt(5, T0 + 50_000, T0 + 35_000));
    const state = store.getState();
    const raw = state.gpsData!.gpsEvents.odometryPositions;
    const corrected = selectOdometryPositions(state);
    expect(corrected[4]).not.toEqual(raw[4]);
    const rotations = state.gpsData!.gpsEvents.odometryRotations;
    expect(added).toEqual(raw);
    expect(poses).toEqual(raw.map((p, k) => [p, rotations[k]]));
  });

  // Why: the selector is where a corrected path of several segments shows;
  // the registry's property test only draws one segment. Every pose of a
  // walk over two segments must land where the library's own raw-frame map
  // at its time puts it.
  it('maps every pose of a two-segment walk by the library map at its time', () => {
    const store = walkedStore(true);
    store.dispatch(fixAt(5, T0 + 50_000, T0 + 50_000));
    store.dispatch(fixAt(6, T0 + 60_000, T0 + 60_000));
    store.dispatch(
      revisitCorrectionReceived(
        correctionOf(
          [
            [T0 + 50_000, 0.4, 0, 0.2, -3],
            [T0 + 60_000, 0.9, 0, 0.1, -5],
          ],
          { generation: 2, segment: 1, segmentStartT: T0 + 45_000 }
        )
      )
    );
    const state = store.getState();
    const raw = state.gpsData!.gpsEvents.odometryPositions;
    const times = [1, 2, 3, 4, 5, 6].map((k) => T0 + 10_000 * k);
    const corrected = selectOdometryPositions(state);
    expect(corrected).toHaveLength(raw.length);
    corrected.forEach((c, i) => {
      const f = getRevisitCorrectionInRawFrameAt(state as never, times[i]!);
      expect(f).not.toBeNull();
      const want = webxrToNUE(
        f!.correctPosition(times[i]!, nueToWebXR(raw[i]!))
      );
      c.forEach((v, k) => expect(v).toBeCloseTo(want[k]!, 9));
    });
  });
});
