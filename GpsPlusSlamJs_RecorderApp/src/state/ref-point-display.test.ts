/**
 * Where a reference point is shown: the current alignment times its
 * corrected AR pose for a live mark, its recorded GPS place otherwise.
 */
import { describe, expect, it } from 'vitest';
import { originReset, setZeroPos } from 'gps-plus-slam-app-framework/state';
import { webxrToNUE } from 'gps-plus-slam-app-framework/core';
import { fusedGpsFromOdom } from 'gps-plus-slam-app-framework/utils/fused-path';
import { selectRevisitCorrectionInRawFrameAt } from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import { correctionOf } from 'gps-plus-slam-app-framework/test-utils/revisit-correction-fixtures';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createLiveRecorderStore } from './live-recorder-store';
import { validateRecordingOptions } from './recording-options';
import {
  addRefPointEntry,
  setImportedRefPointEntries,
  type RefPointEntry,
} from './ref-points-slice';
import {
  createRefPointDisplaySelector,
  type RootWithRefPointDisplay,
} from './ref-point-display';
import type { Matrix4, Vector3 } from 'gps-plus-slam-app-framework/core';

const ZERO = { lat: 47.5, lon: 8.7 };

/** A turned and shifted alignment (column-major 4x4). */
const ALIGNMENT: Matrix4 = (() => {
  const c = Math.cos(0.6);
  const s = Math.sin(0.6);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 12, -1, 7, 1];
})();

/** Drift that grows over three nodes, turned; on the capture clock (ms). */
const DRIFT = correctionOf([
  [10_000, 0, 0, 0, 0],
  [20_000, 0.8, 0.1, -0.5, 4],
  [30_000, 1.6, 0.3, -1.1, 9],
]);

const RAW_GPS = {
  latitude: 47.5001,
  longitude: 8.7002,
  altitude: 400,
  timestamp: 15_010,
} as RefPointEntry['rawGpsPoint'];
const SNAPSHOT = { ...RAW_GPS, latitude: 47.50012, longitude: 8.70018 };
const POSE: Vector3 = [2, 0.4, -5];

function liveStore(alignmentOn = true) {
  const store = createLiveRecorderStore({
    storageBackend: new NullStorageBackend(),
    readRecordingOptions: () =>
      validateRecordingOptions({
        revisitCorrection: { enabled: true, alignment: alignmentOn },
      }),
  });
  store.dispatch(setZeroPos(ZERO));
  return store;
}

function mark(extra: Partial<RefPointEntry> = {}) {
  return addRefPointEntry({
    id: '8a1f',
    timestamp: 40_000,
    capturedAt: 15_000,
    name: 'bench',
    rawGpsPoint: RAW_GPS,
    position: POSE,
    rotation: [0, 0, 0, 1],
    gpsPoint: SNAPSHOT,
    ...extra,
  });
}

/** The store's state with an alignment in force. */
function aligned(state: RootWithRefPointDisplay): RootWithRefPointDisplay {
  const gpsData = state.gpsData!;
  return {
    ...state,
    gpsData: {
      ...gpsData,
      gpsEvents: { ...gpsData.gpsEvents, alignmentMatrix: ALIGNMENT },
    },
  };
}

/** The library's placement rule: alignment times the corrected pose. */
function expected(state: RootWithRefPointDisplay, t: number, p: Vector3) {
  const f = selectRevisitCorrectionInRawFrameAt(state, t);
  const corrected = f === null ? p : f.correctPosition(t, p);
  return fusedGpsFromOdom(ALIGNMENT, webxrToNUE(corrected), ZERO);
}

describe('ref point display place', () => {
  // Why: the point must stay on the spot the user marked. After a drift
  // correction the AR content moves onto the corrected path; a point left
  // at the fused snapshot from the mark, or at the alignment times its raw
  // pose, would sit off that spot by the drift at its time.
  it('A marked point sits at the alignment times its corrected pose after a correction.', () => {
    const store = liveStore();
    store.dispatch(mark());
    const select = createRefPointDisplaySelector();
    const before = select(aligned(store.getState()))[0]!;
    expect(before.gpsPoint?.latitude).toBeCloseTo(
      fusedGpsFromOdom(ALIGNMENT, webxrToNUE(POSE), ZERO).lat,
      12
    );

    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
    const state = aligned(store.getState());
    const after = select(state)[0]!;
    const want = expected(state, 15_000, POSE);
    expect(selectRevisitCorrectionInRawFrameAt(state, 15_000)).not.toBeNull();
    expect(after.gpsPoint?.latitude).toBeCloseTo(want.lat, 12);
    expect(after.gpsPoint?.longitude).toBeCloseTo(want.lon, 12);
    // It moved by the correction, by more than a decimetre.
    const movedM =
      Math.hypot(
        (after.gpsPoint!.latitude - before.gpsPoint!.latitude) * 111_000,
        (after.gpsPoint!.longitude - before.gpsPoint!.longitude) * 75_000
      ) || 0;
    expect(movedM).toBeGreaterThan(0.1);
    // The entry keeps the snapshot as recorded.
    expect(store.getState().refPoints.entries[0]!.gpsPoint).toEqual(SNAPSHOT);
  });

  // Why: the map is solved on the raw pairs with the alignment switch off,
  // so the point must then sit at the alignment times its raw pose.
  it('uses the raw pose with the alignment switch off', () => {
    const store = liveStore(false);
    store.dispatch(mark());
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
    const shown = createRefPointDisplaySelector()(aligned(store.getState()));
    const want = fusedGpsFromOdom(ALIGNMENT, webxrToNUE(POSE), ZERO);
    expect(shown[0]!.gpsPoint?.latitude).toBeCloseTo(want.lat, 12);
  });

  // Why: an imported point has no pose; it must stay at its GPS place.
  it('leaves an imported point without a pose at its GPS place', () => {
    const store = liveStore();
    const imported: RefPointEntry = {
      id: '8a2e',
      timestamp: 0,
      name: 'gate',
      rawGpsPoint: RAW_GPS,
    };
    store.dispatch(setImportedRefPointEntries([imported]));
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
    const state = aligned(store.getState());
    const shown = createRefPointDisplaySelector()(state);
    expect(shown).toBe(state.refPoints.entries);
    expect(shown[0]!.gpsPoint).toBeUndefined();
  });

  // Why: after a frame move the raw pose belongs to a frame that no longer
  // exists; the current alignment would put it somewhere else entirely.
  it('shows a mark from before a frame move at its recorded snapshot', () => {
    const store = liveStore();
    store.dispatch(mark());
    store.dispatch(originReset(null));
    store.dispatch(mark({ id: '8a30', capturedAt: 16_000 }));
    const shown = createRefPointDisplaySelector()(aligned(store.getState()));
    expect(shown[0]!.gpsPoint).toEqual(SNAPSHOT);
    expect(shown[1]!.gpsPoint).not.toEqual(SNAPSHOT);
  });

  // Why: the views re-render when the array changes, and the store fires
  // on every recorded pose; an unrelated dispatch must give the same array.
  it('gives the same array while nothing it reads changed', () => {
    const store = liveStore();
    store.dispatch(mark());
    const select = createRefPointDisplaySelector();
    const first = select(store.getState());
    store.dispatch({ type: 'unrelated/tick' });
    expect(select(store.getState())).toBe(first);
    const state = aligned(store.getState());
    const shown = select(state);
    expect(shown).not.toBe(first);
    expect(select(state)).toBe(shown);
  });

  // Why: reference points are ground truth to check the alignment against;
  // they must never feed it. A mark leaves the library state untouched.
  it('a mark leaves the alignment and the library state as they are', () => {
    const store = liveStore();
    const gpsData = store.getState().gpsData;
    store.dispatch(mark());
    expect(store.getState().gpsData).toBe(gpsData);
  });
});
