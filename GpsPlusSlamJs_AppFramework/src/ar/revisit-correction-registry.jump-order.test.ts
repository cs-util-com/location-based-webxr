import '../test-setup';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import * as THREE from 'three';
import { configureStore } from '@reduxjs/toolkit';
import {
  gpsDataReducer,
  revisitCorrectionReceived,
  setZeroPos,
  type Quaternion,
  type RevisitCorrection,
  type Vector3,
} from 'gps-plus-slam-js';
import { createArSpaceCorrectionRegistry } from './ar-space-correction-registry';
import { createRevisitCorrectionRegistry } from './revisit-correction-registry';
import { WEBXR_TO_NUE } from './webxr-nue-basis';
import {
  arSpaceCorrectionReducer,
  relocalizationObserved,
} from '../state/ar-space-correction-slice';
import { odometryFrameReducer } from '../state/odometry-frame-slice';
import {
  correctionOf,
  probeDistance,
  rawProbes,
  sceneWithContainer,
} from '../test-utils/revisit-correction-fixtures';

/** A yaw (deg) and a shift, raw WebXR: a jump, or a camera pose. */
type YawShift = readonly [yaw: number, x: number, y: number, z: number];

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

const matrixOf = ([yaw, x, y, z]: YawShift): THREE.Matrix4 =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(UP, (yaw * Math.PI) / 180),
    ONE
  );

function poseOf(m: THREE.Matrix4): { position: Vector3; rotation: Quaternion } {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  m.decompose(p, q, new THREE.Vector3());
  return { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] };
}

/** A store and both registries, wired as the RecorderApp wires them. */
function scene() {
  const { group, container } = sceneWithContainer();
  const store = configureStore({
    reducer: {
      gpsData: gpsDataReducer,
      odometryFrame: odometryFrameReducer,
      arSpaceCorrection: arSpaceCorrectionReducer,
    },
    middleware: (d) => d({ serializableCheck: false, immutableCheck: false }),
  });
  store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
  const arSpace = createArSpaceCorrectionRegistry({ group });
  arSpace.attach(store);
  const revisit = createRevisitCorrectionRegistry({
    group,
    onPlaced: (object, t) => {
      arSpace.untrack(object);
      arSpace.track(object, { capturedAt: t });
    },
  });
  revisit.attach(store);

  /** Put an object at the raw pose `raw`, captured at `t`. */
  const put = (raw: THREE.Matrix4, t: number): THREE.Object3D => {
    const object = new THREE.Object3D();
    container.updateMatrix();
    new THREE.Matrix4()
      .copy(container.matrix)
      .invert()
      .multiply(WEBXR_TO_NUE)
      .multiply(raw)
      .decompose(object.position, object.quaternion, object.scale);
    container.add(object);
    revisit.register(object, t);
    return object;
  };
  /** The platform switches frames by `jump` while the camera stands still. */
  const relocalize = (t: number, camera: THREE.Matrix4, jump: THREE.Matrix4) =>
    store.dispatch(
      relocalizationObserved({
        t,
        tLast: t - 16,
        lastPose: poseOf(camera),
        tPrev: null,
        prevPose: null,
        newPose: poseOf(jump.clone().multiply(camera)),
      })
    );
  const correct = (c: RevisitCorrection) =>
    store.dispatch(revisitCorrectionReceived(c));
  return { group, put, relocalize, correct };
}

/** The drift `[yaw, x, y, z]` a segment measured by its last node. */
function segmentCorrection(
  segment: number,
  t0: number,
  [yaw, x, y, z]: YawShift,
  segmentStartT?: number
): RevisitCorrection {
  return correctionOf(
    [
      [t0, 0, 0, 0, 0],
      [t0 + 8_000, x, y, z, yaw],
    ],
    {
      segment,
      generation: segment + 1,
      ...(segmentStartT === undefined ? {} : { segmentStartT }),
    }
  );
}

/**
 * Two jumps and three segments. Around each jump the camera stands still, so
 * an object put at the camera just before it and one put there just after it
 * are at one physical place. Returns how far apart each pair ends.
 */
function gapsAtTheJumps(
  cameras: readonly [YawShift, YawShift],
  jumps: readonly [YawShift, YawShift],
  drifts: readonly [YawShift, YawShift, YawShift],
  startsBeforeJump: boolean
): number[] {
  const s = scene();
  const times = [24_000, 44_000] as const;
  // The feed dates a new segment by its first capture or by the last one
  // before the jump: both must place alike.
  const startOf = (t: number) => (startsBeforeJump ? t - 500 : t + 300);
  s.correct(segmentCorrection(0, 10_000, drifts[0]));
  const pairs = times.map((t, i) => {
    const camera = matrixOf(cameras[i]!);
    const jump = matrixOf(jumps[i]!);
    const before = s.put(camera, t - 16);
    s.relocalize(t, camera, jump);
    const after = s.put(jump.clone().multiply(camera), t);
    s.correct(segmentCorrection(i + 1, t + 2_000, drifts[i + 1]!, startOf(t)));
    return { before, after };
  });
  return pairs.map(({ before, after }) =>
    probeDistance(rawProbes(before, s.group), rawProbes(after, s.group))
  );
}

describe('a revisit correction across a relocalization', () => {
  // Why this test matters: the jump belongs between the drift measured before
  // it and the drift measured after it. Applied after both, it turns the
  // later drift's shift by the jump's yaw (and the jump's shift by the
  // drift's yaw), so content from before the jump slides off content placed
  // after it although both were captured at one place. 5 deg each at 100 m
  // is 0.76 m.
  it('keeps content from before and after the jump at one place', () => {
    const gaps = gapsAtTheJumps(
      [
        [20, 60, 1.5, -80],
        [70, 20, 1.4, -90],
      ],
      [
        [5, 2, 0, 1],
        [-4, -1, 0.2, 3],
      ],
      [
        [3, 0.5, 0, -0.4],
        [5, 1, 0, 0.5],
        [-2, 0.6, 0.1, -0.8],
      ],
      true
    );
    expect(Math.max(...gaps)).toBeLessThan(1e-9);
  });

  // Why this test matters: one hand-picked walk can hide a wrong order (pure
  // shifts commute); any yaw, shift, place and segment start must agree.
  it('does so for any jumps, drifts, places and segment starts', () => {
    const yawShift = (yaw: number, shift: number): fc.Arbitrary<YawShift> => {
      const d = (max: number) => fc.double({ min: -max, max, noNaN: true });
      return fc.tuple(d(yaw), d(shift), d(1), d(shift));
    };
    const camera = yawShift(180, 200);
    const jump = yawShift(180, 20);
    const drift = yawShift(15, 5);
    fc.assert(
      fc.property(
        fc.tuple(camera, camera),
        fc.tuple(jump, jump),
        fc.tuple(drift, drift, drift),
        fc.boolean(),
        (cameras, jumps, drifts, startsBeforeJump) => {
          const gaps = gapsAtTheJumps(cameras, jumps, drifts, startsBeforeJump);
          expect(Math.max(...gaps)).toBeLessThan(1e-9);
        }
      )
    );
  });
});
