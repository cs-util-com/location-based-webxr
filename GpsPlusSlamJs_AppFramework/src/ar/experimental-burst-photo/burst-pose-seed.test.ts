import { describe, expect, it } from 'vitest';
import { quat } from 'gl-matrix';

import type { CameraIntrinsics, Pose } from '../qr/qr-pose.js';
import { transformFromPoses } from './burst-pose-seed.js';

const W = 200;
const H = 100;
const K: CameraIntrinsics = { fx: 400, fy: 400, cx: W / 2, cy: H / 2 };

function pose(
  position: [number, number, number],
  axis: [number, number, number] = [0, 1, 0],
  angleRad = 0
): Pose {
  const q = quat.setAxisAngle(quat.create(), axis, angleRad);
  return { position, rotation: [q[0], q[1], q[2], q[3]] };
}

describe('transformFromPoses', () => {
  // Why this test matters: equal poses must seed the identity, or every
  // frame of a still burst would be misplaced before registration.
  it('is the identity for equal poses', () => {
    const p = pose([1, 2, 3], [0, 1, 0], 0.4);
    const t = transformFromPoses(p, p, K, W, H, 2)!;
    expect(t.dx).toBeCloseTo(0, 9);
    expect(t.dy).toBeCloseTo(0, 9);
    expect(t.rotationRad).toBeCloseTo(0, 9);
  });

  // Why this test matters: the sign convention. A frame whose camera turned
  // right (a negative turn about +y) sees at its centre what the reference
  // sees right of its centre, so its pixels map to larger x in the
  // reference, by f tan(angle).
  it('maps a frame turned right to a positive x shift of f tan(angle)', () => {
    const angle = 0.01;
    const t = transformFromPoses(
      pose([0, 0, 0]),
      pose([0, 0, 0], [0, 1, 0], -angle),
      K,
      W,
      H,
      3
    )!;
    expect(t.dx).toBeCloseTo(K.fx * Math.tan(angle), 6);
    expect(t.dy).toBeCloseTo(0, 6);
    expect(Math.abs(t.rotationRad)).toBeLessThan(1e-9);
  });

  // Why this test matters: a camera tilted up sees higher content at its
  // centre, which the reference shows above its centre: smaller y.
  it('maps a frame tilted up to a negative y shift', () => {
    const t = transformFromPoses(
      pose([0, 0, 0]),
      pose([0, 0, 0], [1, 0, 0], 0.01),
      K,
      W,
      H,
      3
    )!;
    expect(t.dy).toBeCloseTo(-K.fy * Math.tan(0.01), 6);
  });

  // Why this test matters: translation makes parallax; the seed uses the
  // assumed depth, so a 1 cm step right at 2 m is f * 0.01 / 2 pixels.
  it('turns a sideways step into f * step / depth', () => {
    const t = transformFromPoses(
      pose([0, 0, 0]),
      pose([0.01, 0, 0]),
      K,
      W,
      H,
      2
    )!;
    expect(t.dx).toBeCloseTo((K.fx * 0.01) / 2, 6);
  });

  // Why this test matters: roll about the optical axis is the one rotation
  // registration does not refine, so the seed must carry it with the
  // right sign. A camera rolled by +angle about +z (counter-clockwise seen
  // from behind, the view pointing to -z) sees the scene turned the other
  // way, so in image coordinates (y down) the frame-to-reference transform
  // carries -angle: -0.02 rad for a roll of 0.02.
  it('carries roll into rotationRad', () => {
    const t = transformFromPoses(
      pose([0, 0, 0]),
      pose([0, 0, 0], [0, 0, 1], 0.02),
      K,
      W,
      H,
      2
    )!;
    expect(t.rotationRad).toBeCloseTo(-0.02, 6);
    expect(t.dx).toBeCloseTo(0, 6);
    expect(t.dy).toBeCloseTo(0, 6);
  });

  // Why this test matters: poses come from the sensor stack; a non-finite
  // value or a depth of zero must give no seed rather than a NaN transform.
  it('returns null for a non-finite pose, a bad depth or a point behind the reference', () => {
    expect(
      transformFromPoses(pose([NaN, 0, 0]), pose([0, 0, 0]), K, W, H, 2)
    ).toBeNull();
    expect(
      transformFromPoses(pose([0, 0, 0]), pose([0, 0, 0]), K, W, H, 0)
    ).toBeNull();
    expect(
      transformFromPoses(
        pose([0, 0, 0]),
        pose([0, 0, 0], [0, 1, 0], Math.PI),
        K,
        W,
        H,
        2
      )
    ).toBeNull();
  });
});
