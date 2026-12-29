/**
 * The lens a walk's photos were taken with, as its depth samples recorded it:
 * which samples count, how far two of them may differ, and whether the lens
 * fits the photos. One rule for every app, because the calculated photo
 * positions depend on it.
 *
 * @see walk-lens.ts.md
 */

import type { Matrix4 } from 'gps-plus-slam-js';

import { DEPTH_SAMPLE_ACTION_TYPE } from '../storage/depth-sample-codec.js';
import type { DepthSample } from '../types/ar-types.js';
import { isFiniteTuple } from '../utils/json-guards.js';
import {
  pinholeFromProjection,
  type PinholeIntrinsics,
} from '../utils/pinhole-from-projection.js';
import type { RecordedAction } from './walk-captures.js';

/**
 * How far two depth samples' lenses may differ and still be one lens: per
 * lens element of the projection (`LENS_ELEMENTS`), relative to the larger
 * magnitude of the two, with a floor of 1 so that elements near zero
 * compare in absolute terms. A session's matrix is constant up to float
 * round-off (about 1e-7 for float32), so 1e-4 passes jitter and refuses
 * any real change of lens: a zoom or crop moves the focal terms by
 * percent, not by parts per ten thousand. One device measured so far
 * (spread 0).
 */
export const PROJ_TOL = 1e-4;

/**
 * How far the lens's pixels may be from square, as `|fx / fy - 1|`: the
 * frustum's shape must match the photos' shape. Real lenses show a
 * fraction of a percent; a frustum made for another frame shape (a square
 * one on 4:3 photos, or landscape on portrait) is off by tens of percent.
 * 2 % sits between. A value that would change it: a device whose genuine
 * pixel aspect is off by more than 2 % (it would be refused), or a frame
 * mismatch smaller than 2 % that visibly stretches a splat.
 */
export const ASPECT_TOL = 0.02;

/**
 * The projection elements the lens is made of: the focal terms (0, 5) and
 * the centre terms (8, 9), the only ones `pinholeFromProjection` reads.
 * The clip planes (10, 14) are left out on purpose: an app may move them
 * mid-session without any change of lens.
 */
const LENS_ELEMENTS = [0, 5, 8, 9] as const;

/** A depth sample that carries its projection. */
export type LensSample = DepthSample & { readonly projectionMatrix: Matrix4 };

/** The depth sample `action` records, when it carries a well-formed
 *  projection matrix, camera pose and point list; else null. The first one of
 *  a recording gives the lens. */
export function lensSampleOf(action: RecordedAction): LensSample | null {
  // An entry of a recording can be any JSON, `null` too.
  if ((action as RecordedAction | null)?.type !== DEPTH_SAMPLE_ACTION_TYPE) {
    return null;
  }
  const s = action.payload as Partial<DepthSample> | null | undefined;
  return typeof s === 'object' &&
    s !== null &&
    isFiniteTuple(s.projectionMatrix, 16) &&
    isFiniteTuple(s.cameraPos, 3) &&
    isFiniteTuple(s.cameraRot, 4) &&
    Array.isArray(s.points)
    ? (s as LensSample)
    : null;
}

/** Largest difference of `m`'s lens elements from `ref`'s, relative to
 *  the larger magnitude of the two with a floor of 1 (see `PROJ_TOL`). */
export function lensSpread(ref: Matrix4, m: Matrix4): number {
  let spread = 0;
  for (const i of LENS_ELEMENTS) {
    const a = ref[i] ?? 0;
    const b = m[i] ?? 0;
    const diff = Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1);
    if (diff > spread) spread = diff;
  }
  return spread;
}

export type LensFit =
  | { readonly kind: 'fits'; readonly intrinsics: PinholeIntrinsics }
  /** The projection gives no lens at all. */
  | { readonly kind: 'no-lens' }
  /** It is the lens of photos of another shape: `|fx / fy - 1|`. */
  | { readonly kind: 'stretched'; readonly stretch: number };

/** The lens of `projection` for photos of the size `frame`, or why it is none
 *  for them. Never throws. */
export function lensFor(
  projection: Matrix4,
  frame: { readonly width: number; readonly height: number }
): LensFit {
  let intrinsics: PinholeIntrinsics;
  try {
    intrinsics = pinholeFromProjection(projection, frame.width, frame.height);
  } catch {
    return { kind: 'no-lens' };
  }
  const stretch = Math.abs(intrinsics.fx / intrinsics.fy - 1);
  return stretch > ASPECT_TOL
    ? { kind: 'stretched', stretch }
    : { kind: 'fits', intrinsics };
}
