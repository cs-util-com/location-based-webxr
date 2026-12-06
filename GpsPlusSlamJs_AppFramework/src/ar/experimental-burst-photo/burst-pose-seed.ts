/**
 * EXPERIMENTAL burst photo merge: the alignment seed from two camera poses.
 * The WebXR pose of each frame predicts where the frame lands in the
 * reference, for a scene assumed to lie at one depth; image registration
 * then refines the translation.
 *
 * Sidecar: `burst-pose-seed.ts.md`.
 */

import {
  projectViewPoint,
  type CameraIntrinsics,
  type Pose,
} from '../qr/qr-pose.js';
import type { BurstTransform } from './burst-transform.js';

function finiteAll(values: readonly number[]): boolean {
  return values.every((v) => Number.isFinite(v));
}

type V3 = [number, number, number];

/**
 * Rotate `v` by the unit quaternion (x, y, z, w), in float64 (gl-matrix
 * works in float32, which leaves 1e-5 px of noise in a still burst):
 * v + 2w (q x v) + 2 q x (q x v).
 */
function rotateByQuat(q: readonly number[], v: V3): V3 {
  const [qx, qy, qz, qw] = q as [number, number, number, number];
  const tx = 2 * (qy * v[2] - qz * v[1]);
  const ty = 2 * (qz * v[0] - qx * v[2]);
  const tz = 2 * (qx * v[1] - qy * v[0]);
  return [
    v[0] + qw * tx + (qy * tz - qz * ty),
    v[1] + qw * ty + (qz * tx - qx * tz),
    v[2] + qw * tz + (qx * ty - qy * tx),
  ];
}

function normalizeQuat(q: readonly number[]): number[] | null {
  const n = Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!);
  return n > 0 ? q.map((c) => c / n) : null;
}

/**
 * The transform from the frame taken at `framePose` to the reference taken
 * at `refPose` (camera-to-world poses in WebXR's camera convention: +x
 * right, +y up, looking down -z), both imaged with `intrinsics` on a
 * `width` x `height` image, for a scene at `sceneDepthM` metres in front
 * of the frame's camera.
 *
 * The frame's centre pixel and a point a quarter width to its right are
 * cast to that depth and projected into the reference: their images give
 * the translation and the roll. Returns `null` for a non-finite input, a
 * depth or focal length that is not positive, or a point that does not
 * project in front of the reference camera.
 */
export function transformFromPoses(
  refPose: Pose,
  framePose: Pose,
  intrinsics: CameraIntrinsics,
  width: number,
  height: number,
  sceneDepthM: number
): BurstTransform | null {
  if (
    !finiteAll([
      ...refPose.position,
      ...refPose.rotation,
      ...framePose.position,
      ...framePose.rotation,
      intrinsics.fx,
      intrinsics.fy,
      intrinsics.cx,
      intrinsics.cy,
      width,
      height,
      sceneDepthM,
    ]) ||
    !(sceneDepthM > 0) ||
    !(intrinsics.fx > 0) ||
    !(intrinsics.fy > 0) ||
    !(width > 0) ||
    !(height > 0)
  ) {
    return null;
  }
  const qFrame = normalizeQuat(framePose.rotation);
  const qRef = normalizeQuat(refPose.rotation);
  if (!qFrame || !qRef) return null;
  const qRefInv = [-qRef[0]!, -qRef[1]!, -qRef[2]!, qRef[3]!];

  const toReference = (px: number, py: number) => {
    const ray: V3 = [
      ((px - intrinsics.cx) / intrinsics.fx) * sceneDepthM,
      (-(py - intrinsics.cy) / intrinsics.fy) * sceneDepthM,
      -sceneDepthM,
    ];
    const world = rotateByQuat(qFrame, ray);
    const inRef = rotateByQuat(qRefInv, [
      world[0] + framePose.position[0] - refPose.position[0],
      world[1] + framePose.position[1] - refPose.position[1],
      world[2] + framePose.position[2] - refPose.position[2],
    ]);
    return projectViewPoint(inRef, intrinsics);
  };

  const cx = width / 2;
  const cy = height / 2;
  const q0 = toReference(cx, cy);
  const q1 = toReference(cx + width / 4, cy);
  if (!q0 || !q1) return null;
  return {
    dx: q0.x - cx,
    dy: q0.y - cy,
    rotationRad: Math.atan2(q1.y - q0.y, q1.x - q0.x),
  };
}
