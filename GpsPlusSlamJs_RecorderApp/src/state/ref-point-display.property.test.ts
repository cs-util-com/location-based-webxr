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

describe('ref point display place (property)', () => {
  // Why: the display place is the module the feature rests on; it must be
  // where the library puts the fused path for the same pose and time, for
  // any alignment, zero, correction and time, with the switch on or off.
  it('equals the alignment times the library-corrected pose', () => {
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
        const pose = sc.alignmentOn
          ? libraryRawFramePosition(stored!, t, sc.pose)
          : sc.pose;
        const want = oraclePlace(a, sc.zero, pose);
        // 1e-9 deg is about 0.1 mm.
        expect(shown.gpsPoint!.latitude).toBeCloseTo(want.lat, 9);
        expect(shown.gpsPoint!.longitude).toBeCloseTo(want.lon, 9);
      }),
      { numRuns: 200 }
    );
  });
});
