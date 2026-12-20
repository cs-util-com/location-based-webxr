/**
 * Where a reference point is shown: the current alignment times its
 * corrected AR pose for a live mark once a correction covers its time;
 * before that, its stored snapshot; its recorded GPS place otherwise.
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
  type AddRefPointEntryPayload,
  type RefPointEntry,
} from './ref-points-slice';
import {
  createRefPointDisplaySelector,
  type RootWithRefPointDisplay,
} from './ref-point-display';
import type { Matrix4, Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  alignmentPlacing,
  metresBetween,
} from '../test-utils/ref-point-geometry';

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

function mark(extra: Partial<AddRefPointEntryPayload> = {}) {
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

/** A place as the geometry helpers read it. */
function latLon(p: { latitude: number; longitude: number }) {
  return { lat: p.latitude, lon: p.longitude };
}

describe('ref point display before the first correction', () => {
  // Why: before any drift correction covers a mark's time, the current
  // alignment has followed GPS along the recent drifted path, so the old
  // raw pose lands where the drift puts it (7 to 17 m off on real walks,
  // against 3 m for the snapshot). The mark must not be shown farther
  // from the spot the user marked than its stored snapshot.
  // A correction that ends before the mark is stored, so a rule that
  // counted any stored correction as covering would fail here.
  it('is not shown farther from the marked spot than its snapshot', () => {
    const store = liveStore();
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: correctionOf([
        [5_000, 0, 0, 0, 0],
        [10_000, 0.8, 0.1, -0.5, 4],
      ]),
    });
    const nue = webxrToNUE(POSE);
    // The spot the user marked, in the world frame (NUE metres).
    const spot: Vector3 = [30, 0, -20];
    const spotPlace = fusedGpsFromOdom(
      alignmentPlacing(0, [0, 0, 0], [0, 0, 0]),
      spot,
      ZERO
    );
    // At the mark the alignment put the pose 1 m north of the spot.
    const aThen = alignmentPlacing(0.3, nue, [spot[0] + 1, spot[1], spot[2]]);
    const atMark = fusedGpsFromOdom(aThen, nue, ZERO);
    const snapshot = {
      ...RAW_GPS,
      latitude: atMark.lat,
      longitude: atMark.lon,
    };
    store.dispatch(mark({ gpsPoint: snapshot }));
    // Since then the odometry drifted 10 m and the alignment, following GPS
    // along the drifted path, turned a little as well.
    const aNow = alignmentPlacing(0.45, nue, [
      spot[0] + 6,
      spot[1],
      spot[2] - 8,
    ]);
    const state = store.getState();
    const shown = createRefPointDisplaySelector()({
      ...state,
      gpsData: {
        ...state.gpsData!,
        gpsEvents: { ...state.gpsData!.gpsEvents, alignmentMatrix: aNow },
      },
    })[0]!;
    const snapshotOff = metresBetween(latLon(snapshot), spotPlace);
    expect(snapshotOff).toBeCloseTo(1, 2);
    expect(
      metresBetween(latLon(shown.gpsPoint!), spotPlace)
    ).toBeLessThanOrEqual(snapshotOff + 0.5);
  });

  // Why: a correction covers a mark only up to its last node; a mark made
  // after it is mapped by the identity, so it would again be the current
  // alignment times the old raw pose. It keeps its snapshot until a later
  // correction reaches past its time, then follows `A_now * f(p)` at once.
  it('keeps the snapshot of a mark after the last node until a correction covers it', () => {
    const store = liveStore();
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
    store.dispatch(mark({ capturedAt: 35_000 }));
    const select = createRefPointDisplaySelector();
    expect(select(aligned(store.getState()))[0]!.gpsPoint).toEqual(SNAPSHOT);

    const later = correctionOf(
      [
        [10_000, 0, 0, 0, 0],
        [20_000, 0.8, 0.1, -0.5, 4],
        [30_000, 1.6, 0.3, -1.1, 9],
        [40_000, 2.1, 0.3, -1.6, 12],
      ],
      { generation: 2 }
    );
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: later,
    });
    const state = aligned(store.getState());
    const shown = select(state)[0]!;
    const want = expected(state, 35_000, POSE);
    expect(shown.gpsPoint?.latitude).toBeCloseTo(want.lat, 12);
    expect(shown.gpsPoint?.longitude).toBeCloseTo(want.lon, 12);
    expect(shown.gpsPoint).not.toEqual(SNAPSHOT);
  });
  // Why: the map is the identity at the last node, so a mark made right
  // at it would be the current alignment times the old raw pose, the
  // drifted place. Coverage is strict: such a mark keeps its snapshot.
  it('keeps the snapshot of a mark at the last node time', () => {
    const store = liveStore();
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
    store.dispatch(mark({ capturedAt: 30_000 }));
    const shown = createRefPointDisplaySelector()(
      aligned(store.getState())
    )[0]!;
    expect(shown.gpsPoint).toEqual(SNAPSHOT);
  });

  // Why: the worker starts a new segment without a frame move (a node
  // desync, a capture clock restart). The alignment solve still maps a
  // pair at the mark's time by the finished segment that holds it, so the
  // mark must follow that map; read from the new one-node segment alone,
  // it would keep its snapshot off the corrected AR content.
  it('follows the finished segment that holds its time after a new segment starts', () => {
    const store = liveStore();
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: correctionOf([[50_000, 0.2, 0, 0.1, 1]], {
        segment: 1,
        generation: 2,
      }),
    });
    store.dispatch(mark());
    store.dispatch(mark({ id: '8a20', capturedAt: 35_000 }));
    const state = aligned(store.getState());
    const [held, between] = createRefPointDisplaySelector()(state);
    const want = expected(state, 15_000, POSE);
    expect(held!.gpsPoint?.latitude).toBeCloseTo(want.lat, 12);
    expect(held!.gpsPoint?.longitude).toBeCloseTo(want.lon, 12);
    expect(held!.gpsPoint).not.toEqual(SNAPSHOT);
    // After the finished segment's last node and before the new one's
    // first, the library moves nothing under a one-node new segment, so
    // the snapshot is no farther off than the mapped place there.
    const identity = fusedGpsFromOdom(ALIGNMENT, webxrToNUE(POSE), ZERO);
    const mapped = expected(state, 35_000, POSE);
    expect(mapped.lat).toBeCloseTo(identity.lat, 12);
    expect(mapped.lon).toBeCloseTo(identity.lon, 12);
    expect(between!.gpsPoint).toEqual(SNAPSHOT);
  });

  // Why: under a new segment of two nodes or more the library moves a pose
  // between the segments by the later chain, yet no node corrects the
  // drift from that time to the new segment's start, as after the last
  // node of a single segment. Such a mark keeps its snapshot; one in the
  // new segment before its last node follows the map.
  it('keeps the snapshot of a mark between segments under a longer new segment', () => {
    const store = liveStore();
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: correctionOf(
        [
          [50_000, 0, 0, 0, 0],
          [60_000, 0.9, 0.1, -0.6, 5],
          [70_000, 1.5, 0.2, -1.2, 8],
        ],
        { segment: 1, generation: 2 }
      ),
    });
    store.dispatch(mark({ capturedAt: 35_000 }));
    store.dispatch(mark({ id: '8a21', capturedAt: 55_000 }));
    store.dispatch(mark({ id: '8a22', capturedAt: 50_000 }));
    const state = aligned(store.getState());
    const [between, inNew, atStart] = createRefPointDisplaySelector()(state);
    // The lookup gives a new segment's start to the finished segment, so a
    // mark exactly there keeps its snapshot too.
    expect(atStart!.gpsPoint).toEqual(SNAPSHOT);
    // The library does move the pose at 35 s here.
    const identity = fusedGpsFromOdom(ALIGNMENT, webxrToNUE(POSE), ZERO);
    const mapped = expected(state, 35_000, POSE);
    expect(Math.abs(mapped.lat - identity.lat)).toBeGreaterThan(1e-7);
    expect(between!.gpsPoint).toEqual(SNAPSHOT);
    const want = expected(state, 55_000, POSE);
    expect(inNew!.gpsPoint?.latitude).toBeCloseTo(want.lat, 12);
    expect(inNew!.gpsPoint?.longitude).toBeCloseTo(want.lon, 12);
  });

  // Why: a mark made while there was no alignment or zero carries no
  // snapshot, so "as recorded" is its single raw GPS fix (5 to 15 m of
  // noise), off the AR scene. Its pose under the alignment matches the
  // scene and is the rule that takes over once a correction covers it.
  it('places a mark without a snapshot by its pose until a correction covers it', () => {
    const store = liveStore();
    const { gpsPoint: _none, ...noSnapshot } = mark().payload;
    store.dispatch(addRefPointEntry(noSnapshot));
    const shown = createRefPointDisplaySelector()(
      aligned(store.getState())
    )[0]!;
    const want = fusedGpsFromOdom(ALIGNMENT, webxrToNUE(POSE), ZERO);
    expect(shown.gpsPoint?.latitude).toBeCloseTo(want.lat, 12);
    expect(shown.gpsPoint?.longitude).toBeCloseTo(want.lon, 12);
  });

  // Why: a correction with one node clamps every time to that node, so its
  // raw-frame map is the identity everywhere and moves no pose: a mark
  // before that node is not covered by it. Counted covered, the mark would
  // be the current alignment times the old raw pose, the drifted place.
  it('keeps the snapshot under a correction with a single node', () => {
    const store = liveStore();
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: correctionOf([[30_000, 1.6, 0.3, -1.1, 9]]),
    });
    store.dispatch(mark());
    const shown = createRefPointDisplaySelector()(
      aligned(store.getState())
    )[0]!;
    expect(shown.gpsPoint).toEqual(SNAPSHOT);
  });
});

describe('ref point display place', () => {
  // Why: the point must stay on the spot the user marked. After a drift
  // correction the AR content moves onto the corrected path; a point left
  // at the fused snapshot from the mark, or at the alignment times its raw
  // pose, would sit off that spot by the drift at its time.
  it('A marked point sits at the alignment times its corrected pose after a correction.', () => {
    const store = liveStore();
    store.dispatch(mark());
    const select = createRefPointDisplaySelector();
    // No correction covers the mark yet: it shows its snapshot.
    const before = select(aligned(store.getState()))[0]!;
    expect(before.gpsPoint).toEqual(SNAPSHOT);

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

  // Why: with the alignment switch off the alignment is solved on the raw
  // pairs, as before the first correction, so it follows GPS along the
  // drifted path and would put the old raw pose off by the drift since the
  // mark. No correction covers the mark then, and it keeps its snapshot.
  it('keeps the snapshot with the alignment switch off', () => {
    const store = liveStore(false);
    store.dispatch(mark());
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
    const state = aligned(store.getState());
    const shown = createRefPointDisplaySelector()(state);
    expect(shown).toBe(state.refPoints.entries);
    expect(shown[0]!.gpsPoint).toEqual(SNAPSHOT);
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
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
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
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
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
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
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
    store.dispatch({
      type: 'gpsData/revisitCorrectionReceived',
      payload: DRIFT,
    });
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
