/**
 * Where a live reference point is shown, over random alignments, zeros,
 * poses, times and drift corrections, against an oracle built from the
 * library's own functions: the documented raw-frame map `C_last^-1 C(t)`
 * built from `revisitCorrectionTransform` (`libraryRawFramePosition`), the
 * WebXR to NUE axes and the column-major product written out here, and
 * `calcGpsCoords` for the place. The module under test goes through the
 * library's `getRevisitCorrectionInRawFrameAt`, `webxrToNUE` and
 * `fusedGpsFromOdom` instead, so a mistake in either path shows.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { setZeroPos } from 'gps-plus-slam-app-framework/state';
import { calcGpsCoords, type Matrix4 } from 'gps-plus-slam-app-framework/core';
import {
  correctionOf,
  libraryRawFramePosition,
} from 'gps-plus-slam-app-framework/test-utils/revisit-correction-fixtures';
import { uniformIn } from 'gps-plus-slam-app-framework/test-utils/uniform-arbitrary';
import { selectRevisitCorrection } from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createLiveRecorderStore } from './live-recorder-store';
import { validateRecordingOptions } from './recording-options';
import { addRefPointEntry } from './ref-points-slice';
import { createRefPointDisplaySelector } from './ref-point-display';
import {
  alignmentPlacing,
  metresBetween,
} from '../test-utils/ref-point-geometry';

const node = fc.tuple(
  uniformIn(-3, 3),
  uniformIn(-0.5, 0.5),
  uniformIn(-3, 3),
  uniformIn(-30, 30)
);

const scenario = fc.record({
  yaw: uniformIn(-Math.PI, Math.PI),
  shift: fc.tuple(uniformIn(-80, 80), uniformIn(-5, 5), uniformIn(-80, 80)),
  zero: fc.record({ lat: uniformIn(-60, 60), lon: uniformIn(-179, 179) }),
  pose: fc.tuple(uniformIn(-60, 60), uniformIn(-3, 3), uniformIn(-60, 60)),
  nodes: fc.array(node, { minLength: 1, maxLength: 8 }),
  // Where the pose's time falls: before the first node to past the last.
  at: uniformIn(-0.5, 1.5),
  alignmentOn: fc.boolean(),
  // A mark made with an alignment and a zero carries a snapshot.
  snapshot: fc.option(
    fc.record({ lat: uniformIn(-60, 60), lon: uniformIn(-179, 179) }),
    { nil: undefined }
  ),
});

/** A turn about up and a shift, column-major (NUE in, NUE out). */
function alignmentOf(yaw: number, [x, y, z]: readonly number[]): Matrix4 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x!, y!, z!, 1];
}

/** The oracle's place: written out, not through the module's helpers. */
function oraclePlace(
  a: Matrix4,
  zero: { lat: number; lon: number },
  p: readonly [number, number, number]
) {
  // WebXR (x right, y up, z back) to NUE (north, up, east).
  const nue = [-p[2], p[1], p[0]];
  const world = [0, 1, 2].map(
    (r) =>
      a[r]! * nue[0]! + a[4 + r]! * nue[1]! + a[8 + r]! * nue[2]! + a[12 + r]!
  );
  return calcGpsCoords(zero, world);
}

const beforeCorrection = fc.record({
  zero: fc.record({ lat: uniformIn(-60, 60), lon: uniformIn(-179, 179) }),
  spot: fc.tuple(uniformIn(-80, 80), uniformIn(-3, 3), uniformIn(-80, 80)),
  pose: fc.tuple(uniformIn(-60, 60), uniformIn(-3, 3), uniformIn(-60, 60)),
  yawThen: uniformIn(-Math.PI, Math.PI),
  yawChange: uniformIn(-0.3, 0.3),
  // Where the alignment put the mark then, and the drift it followed since.
  error: fc.tuple(uniformIn(-3, 3), uniformIn(-3, 3)),
  drift: fc.tuple(uniformIn(-20, 20), uniformIn(-20, 20)),
  alignmentOn: fc.boolean(),
  // A stored correction that ends at or before the mark (one to four
  // nodes, the last at the mark's time or up to 10 s before it).
  stale: fc.array(node, { minLength: 1, maxLength: 4 }),
  staleEnd: fc.constantFrom(0, 5_000, 10_000),
});

describe('ref point display place (property)', () => {
  // Why: before a correction covers a mark's time, the current alignment
  // times the old raw pose lands where the drift since the mark puts it.
  // For any drift and alignment change, a mark must not be shown farther
  // from the marked spot than its stored snapshot (0.5 m tolerance), with
  // a correction stored that ends at or before the mark.
  it('is never farther from the marked spot than its snapshot before a correction', () => {
    fc.assert(
      fc.property(beforeCorrection, (sc) => {
        const store = createLiveRecorderStore({
          storageBackend: new NullStorageBackend(),
          readRecordingOptions: () =>
            validateRecordingOptions({
              revisitCorrection: { enabled: true, alignment: sc.alignmentOn },
            }),
        });
        store.dispatch(setZeroPos(sc.zero));
        // The mark is at 15 s; the correction ends at or before it, so a
        // rule that counted it as covering the mark would fail here.
        const n = sc.stale.length;
        store.dispatch({
          type: 'gpsData/revisitCorrectionReceived',
          payload: correctionOf(
            sc.stale.map(([x, y, z, yawDeg], i) => [
              15_000 - sc.staleEnd - 5_000 * (n - 1 - i),
              x,
              y,
              z,
              yawDeg,
            ])
          ),
        });
        const nue = [-sc.pose[2], sc.pose[1], sc.pose[0]];
        const spot = sc.spot;
        const aThen = alignmentPlacing(sc.yawThen, nue, [
          spot[0] + sc.error[0],
          spot[1],
          spot[2] + sc.error[1],
        ]);
        const snapshot = oraclePlace(aThen, sc.zero, sc.pose);
        store.dispatch(
          addRefPointEntry({
            id: 'p',
            timestamp: 20_000,
            capturedAt: 15_000,
            rawGpsPoint: {
              latitude: sc.zero.lat,
              longitude: sc.zero.lon,
              altitude: 0,
              timestamp: 15_000,
            } as never,
            gpsPoint: {
              latitude: snapshot.lat,
              longitude: snapshot.lon,
              altitude: 0,
              timestamp: 15_000,
            } as never,
            position: sc.pose,
            rotation: [0, 0, 0, 1],
          })
        );
        const aNow = alignmentPlacing(sc.yawThen + sc.yawChange, nue, [
          spot[0] + sc.drift[0],
          spot[1],
          spot[2] + sc.drift[1],
        ]);
        const state = store.getState();
        const shown = createRefPointDisplaySelector()({
          ...state,
          gpsData: {
            ...state.gpsData!,
            gpsEvents: { ...state.gpsData!.gpsEvents, alignmentMatrix: aNow },
          },
        })[0]!;
        const spotPlace = calcGpsCoords(sc.zero, [...spot]);
        const shownPlace = {
          lat: shown.gpsPoint!.latitude,
          lon: shown.gpsPoint!.longitude,
        };
        expect(metresBetween(shownPlace, spotPlace)).toBeLessThanOrEqual(
          metresBetween(snapshot, spotPlace) + 0.5
        );
      }),
      { numRuns: 200 }
    );
  });

  // Why: the display place is the module the feature rests on; once a
  // correction covers the mark's time it must be where the library puts the
  // fused path for the same pose and time, for any alignment, zero,
  // correction and time. Uncovered (switch off, one node, or at or after
  // the last node), a mark with a snapshot must be shown as recorded and
  // one without by its uncorrected pose (that matches the AR scene and is
  // the rule that takes over once covered). One segment only: a time held
  // by a finished segment is pinned in the unit tests.
  it('equals the alignment times the library-corrected pose once covered', () => {
    fc.assert(
      fc.property(scenario, (sc) => {
        const store = createLiveRecorderStore({
          storageBackend: new NullStorageBackend(),
          readRecordingOptions: () =>
            validateRecordingOptions({
              revisitCorrection: { enabled: true, alignment: sc.alignmentOn },
            }),
        });
        store.dispatch(setZeroPos(sc.zero));
        const correction = correctionOf(
          sc.nodes.map(([x, y, z, yawDeg], i) => [
            10_000 * (i + 1),
            x,
            y,
            z,
            yawDeg,
          ])
        );
        const first = correction.nodeTimes[0]!;
        const last = correction.nodeTimes[correction.nodeTimes.length - 1]!;
        const t = Math.round(first + sc.at * Math.max(last - first, 10_000));
        store.dispatch({
          type: 'gpsData/revisitCorrectionReceived',
          payload: correction,
        });
        store.dispatch(
          addRefPointEntry({
            id: 'p',
            timestamp: t + 5_000,
            capturedAt: t,
            rawGpsPoint: {
              latitude: sc.zero.lat,
              longitude: sc.zero.lon,
              altitude: 0,
              timestamp: t,
            } as never,
            ...(sc.snapshot === undefined
              ? {}
              : {
                  gpsPoint: {
                    latitude: sc.snapshot.lat,
                    longitude: sc.snapshot.lon,
                    altitude: 0,
                    timestamp: t,
                  } as never,
                }),
            position: sc.pose,
            rotation: [0, 0, 0, 1],
          })
        );
        const a = alignmentOf(sc.yaw, sc.shift);
        const state = store.getState();
        const withAlignment = {
          ...state,
          gpsData: {
            ...state.gpsData!,
            gpsEvents: { ...state.gpsData!.gpsEvents, alignmentMatrix: a },
          },
        };
        const shown = createRefPointDisplaySelector()(withAlignment)[0]!;
        // The stored correction: the store quantises the node maps.
        const stored = selectRevisitCorrection(state);
        expect(stored).not.toBeNull();
        // Covered: the switch on, two nodes or more, one after the mark.
        const covered =
          sc.alignmentOn && correction.nodeTimes.length >= 2 && t < last;
        const asRecorded = !covered && sc.snapshot !== undefined;
        expect(shown === state.refPoints.entries[0]).toBe(asRecorded);
        const placed = covered
          ? libraryRawFramePosition(stored!, t, sc.pose)
          : sc.pose;
        const want = asRecorded
          ? sc.snapshot!
          : oraclePlace(a, sc.zero, placed);
        const place = shown.gpsPoint ?? shown.rawGpsPoint;
        // 1e-9 deg is about 0.1 mm.
        expect(place.latitude).toBeCloseTo(want.lat, 9);
        expect(place.longitude).toBeCloseTo(want.lon, 9);
      }),
      { numRuns: 200 }
    );
  });
});
