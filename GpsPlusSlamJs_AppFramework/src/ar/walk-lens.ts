/**
 * The lens a walk's photos were taken with, as its depth samples recorded it:
 * which samples count, and how far two of them may differ. One rule for every
 * app, because the calculated photo positions depend on it.
 *
 * @see walk-lens.ts.md
 */

import type { Matrix4 } from 'gps-plus-slam-js';

import { DEPTH_SAMPLE_ACTION_TYPE } from '../storage/depth-sample-codec.js';
import type { DepthSample } from '../types/ar-types.js';
import { isFiniteTuple } from '../utils/json-guards.js';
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
  if (action.type !== DEPTH_SAMPLE_ACTION_TYPE) return null;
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
