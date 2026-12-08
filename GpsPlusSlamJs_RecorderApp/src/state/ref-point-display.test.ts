/**
 * Where a reference point is shown: the current alignment times its
 * corrected AR pose for a live mark, its recorded GPS place otherwise.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  buildRecordGpsEventPayload,
  originReset,
  recordGpsEvent,
  selectOdometryPositions,
  setZeroPos,
} from 'gps-plus-slam-app-framework/state';
import { webxrToNUE } from 'gps-plus-slam-app-framework/core';
import { fusedGpsFromOdom } from 'gps-plus-slam-app-framework/utils/fused-path';
import { selectRevisitCorrectionInRawFrameAt } from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import { correctionOf } from 'gps-plus-slam-app-framework/test-utils/revisit-correction-fixtures';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import type { StorageBackend } from 'gps-plus-slam-app-framework/storage/storage-backend';
import {
  endSession,
  startSession,
} from 'gps-plus-slam-app-framework/state/recording-slice';
import { relocalizationObserved } from 'gps-plus-slam-app-framework/state/ar-space-correction-slice';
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

  // Why: a live mark carries the frame its pose was read in (before the
  // name picker). Dispatched after a frame move, it must still show at its
  // snapshot: the new frame's alignment does not hold for its pose.
  it('shows a mark carrying an earlier frame than the current one at its snapshot', () => {
    const store = liveStore();
    store.dispatch(originReset(null));
    store.dispatch(mark({ frameMovesSincePose: 1 }));
    const shown = createRefPointDisplaySelector()(aligned(store.getState()));
    expect(store.getState().refPoints.entries[0]!.frame).toBe(0);
    expect(shown[0]!.gpsPoint).toEqual(SNAPSHOT);
  });

  // Why: a mark recorded before `capturedAt` existed has only its save
  // time, seconds after the pose read: the closest time there is. The raw
  // pose would be the worst choice, since the map is the identity only at
  // or after the last node, so it maps by the latest time possible; an
  // early first-lap mark would sit metres off the corrected path.
  it('maps a mark without its pose time by its save time', () => {
    const store = liveStore();
    store.dispatch(mark({ capturedAt: undefined, timestamp: 15_000 }));
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
    const state = aligned(store.getState());
    const shown = createRefPointDisplaySelector()(state);
    const want = expected(state, 15_000, POSE);
    expect(shown[0]!.gpsPoint?.latitude).toBeCloseTo(want.lat, 12);
    expect(shown[0]!.gpsPoint?.longitude).toBeCloseTo(want.lon, 12);
    const raw = fusedGpsFromOdom(ALIGNMENT, webxrToNUE(POSE), ZERO);
    expect(Math.abs(shown[0]!.gpsPoint!.latitude - raw.lat)).toBeGreaterThan(
      1e-7
    );
  });

  // Why: an oracle that shares no code with the placement. The library
  // corrects the recorded odometry path itself (`getCorrectedOdometryPositions`,
  // what the alignment is solved on and the fused path is drawn from); a
  // mark made with the pose and time of a recorded GPS pair must sit where
  // the alignment puts that pair's corrected position, on the fused path.
  it('a mark at a recorded pair sits on the corrected odometry path', () => {
    const store = liveStore();
    const poses: Vector3[] = [
      [0, 0, 0],
      [0.4, 0.1, -3],
      [1.1, 0.2, -6.5],
      [2, 0.2, -9],
    ];
    poses.forEach((p, i) => {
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
              timestamp: 10_000 * (i + 1) + 300,
            },
            {
              position: { x: p[0], y: p[1], z: p[2] },
              orientation: { x: 0, y: 0, z: 0, w: 1 },
              capturedAt: 10_000 * (i + 1),
            },
            null
          )
        )
      );
    });
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
    // The pairs are at 10, 20, 30 and 40 s; the one at 20 s sits on the
    // middle correction node (nodes at 10, 20 and 30 s).
    const i = 1;
    store.dispatch(mark({ capturedAt: 20_000, position: poses[i]! }));
    const state = aligned(store.getState());
    const path = selectOdometryPositions(state);
    expect(path).not.toBe(state.gpsData!.gpsEvents.odometryPositions);
    const want = fusedGpsFromOdom(ALIGNMENT, path[i]!, ZERO);
    const shown = createRefPointDisplaySelector()(state)[0]!;
    expect(shown.gpsPoint?.latitude).toBeCloseTo(want.lat, 8);
    expect(shown.gpsPoint?.longitude).toBeCloseTo(want.lon, 8);
    // And off the raw pose, so the check is not vacuous.
    const raw = fusedGpsFromOdom(ALIGNMENT, webxrToNUE(poses[i]!), ZERO);
    expect(Math.abs(shown.gpsPoint!.latitude - raw.lat)).toBeGreaterThan(1e-6);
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

  // Why: a replayed mark is read verbatim from the recording, and the map
  // hands the shown place to Leaflet, which throws on NaN out of the store
  // notification (and Stop reads the same place before it writes the zip).
  // A pose or time that is not finite, or a place that comes out not
  // finite, must show the entry as recorded.
  it('shows an entry as recorded when its pose, time or place is not finite', () => {
    const store = liveStore();
    store.dispatch(mark({ id: 'nan-pose', position: [Number.NaN, 0, 0] }));
    store.dispatch(
      mark({ id: 'short', position: [1, 2] as unknown as Vector3 })
    );
    store.dispatch(mark({ id: 'inf-time', capturedAt: Infinity }));
    store.dispatch(mark({ id: 'good' }));
    const state = aligned(store.getState());
    const shown = createRefPointDisplaySelector()(state);
    expect(shown.slice(0, 3).map((e) => e.gpsPoint)).toEqual([
      SNAPSHOT,
      SNAPSHOT,
      SNAPSHOT,
    ]);
    expect(shown[3]!.gpsPoint).not.toEqual(SNAPSHOT);

    const broken = {
      ...state,
      gpsData: {
        ...state.gpsData!,
        gpsEvents: {
          ...state.gpsData!.gpsEvents,
          alignmentMatrix: ALIGNMENT.map(
            () => Number.NaN
          ) as unknown as Matrix4,
        },
      },
    };
    const none = createRefPointDisplaySelector()(broken);
    expect(none).toBe(broken.refPoints.entries);
  });

  // Why: one entry that cannot be placed must not take the others, or the
  // store notification that read them, down with it.
  it('shows an entry that throws while placed as recorded, the others moved', () => {
    const store = liveStore();
    store.dispatch(mark({ id: 'good' }));
    const state = aligned(store.getState());
    const good = state.refPoints.entries[0]!;
    const throwing = Object.defineProperty({ ...good, id: 'bad' }, 'position', {
      get() {
        throw new Error('bad pose');
      },
    });
    const withBad = {
      ...state,
      refPoints: { ...state.refPoints, entries: [throwing, good] },
    };
    const shown = createRefPointDisplaySelector()(withBad);
    expect(shown[0]).toBe(throwing);
    expect(shown[1]!.gpsPoint).not.toEqual(SNAPSHOT);
  });

  // Why: the place is derived again on every alignment change (about once
  // a second); one broken entry must not flood the log and the error
  // reporter with the same warning.
  it('warns once per entry that throws while placed', () => {
    const store = liveStore();
    store.dispatch(mark({ id: 'good' }));
    const state = aligned(store.getState());
    const good = state.refPoints.entries[0]!;
    const throwing = Object.defineProperty({ ...good, id: 'bad' }, 'position', {
      get() {
        throw new Error('bad pose');
      },
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const select = createRefPointDisplaySelector();
      for (let k = 0; k < 3; k++) {
        const alignment = [...ALIGNMENT] as unknown as Matrix4;
        select({
          ...state,
          gpsData: {
            ...state.gpsData!,
            gpsEvents: {
              ...state.gpsData!.gpsEvents,
              alignmentMatrix: alignment,
            },
          },
          refPoints: { ...state.refPoints, entries: [throwing, good] },
        });
      }
      const ours = warn.mock.calls.filter((args) =>
        args.some((a) => String(a).includes('ref point bad shown as recorded'))
      );
      expect(ours).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });

  // Why: a recording does not hold every live frame move (an origin reset
  // is not recorded), so the frame a mark is stamped with must come out
  // the same in a replay of what was written as in the live session. A
  // mark made after an origin reset that a recorded frame move follows is
  // placed by its pose live and in the replay, at the same place.
  it('a recorded mark after an origin reset shows at the same place in its replay', async () => {
    const written: unknown[] = [];
    const backend: StorageBackend = {
      createSession: () => Promise.resolve({ sessionName: 's' }),
      listSessions: () => Promise.resolve([]),
      writeAction: (action) => {
        written.push(JSON.parse(JSON.stringify(action)));
        return Promise.resolve();
      },
      writeFrame: () => Promise.resolve(),
      writeSessionMetadata: () => Promise.resolve(),
    };
    const options = () =>
      validateRecordingOptions({
        revisitCorrection: { enabled: true, alignment: true },
      });
    const live = createLiveRecorderStore({
      storageBackend: backend,
      readRecordingOptions: options,
    });
    live.dispatch(
      startSession({ contextTag: 'park', sessionName: 'r', startTime: 1_000 })
    );
    live.dispatch(setZeroPos(ZERO));
    live.dispatch(originReset(null));
    live.dispatch(
      relocalizationObserved({
        t: 9_000,
        tLast: 8_967,
        lastPose: { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] },
        tPrev: null,
        prevPose: null,
        newPose: { position: [2, 1.5, -3], rotation: [0, 0, 0, 1] },
      })
    );
    live.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
    live.dispatch(mark());
    live.dispatch(endSession());
    await live.flushPendingActionWrites();

    const types = written.map((a) => (a as { type: string }).type);
    expect(types).not.toContain('tracking/originReset');
    expect(types).toContain('refPoints/addRefPointEntry');

    const replay = createLiveRecorderStore({
      storageBackend: new NullStorageBackend(),
      readRecordingOptions: options,
    });
    for (const action of written) replay.dispatch(action as { type: string });

    const liveState = live.getState();
    const replayState = replay.getState();
    expect(liveState.refPoints.frameMoves).toBe(2);
    expect(replayState.refPoints.frameMoves).toBe(1);
    const liveShown = createRefPointDisplaySelector()(aligned(liveState))[0]!;
    const replayShown = createRefPointDisplaySelector()(
      aligned(replayState)
    )[0]!;
    expect(liveShown.gpsPoint).not.toEqual(SNAPSHOT);
    expect(replayShown.gpsPoint?.latitude).toBeCloseTo(
      liveShown.gpsPoint!.latitude,
      12
    );
    expect(replayShown.gpsPoint?.longitude).toBeCloseTo(
      liveShown.gpsPoint!.longitude,
      12
    );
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
