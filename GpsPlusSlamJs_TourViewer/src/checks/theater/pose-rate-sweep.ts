/**
 * How many poses a second a recorded head motion needs: each synthetic
 * motion is sampled at a lower rate, played back the way a recording is
 * (positions on a straight line, orientations on a slerp), and compared
 * with the original.
 *
 * Sidecar: `pose-rate-sweep.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Quaternion, Vector3 } from "three";
import {
  HEAD_MOTIONS,
  sampleHeadMotion,
  type HeadMotion,
  type HeadMotionParams,
  type HeadTrack,
} from "../../theater/synthetic-head-motion";

/** The rate of the original every lower rate is compared with. */
const ORIGINAL_RATE_HZ = 120;
const DURATION_S = 6;

export const SWEPT_RATES_HZ = [15, 20, 25, 30, 60] as const;

/** Where a sampling grid may start, in parts of its interval. */
const PHASES = [0, 0.25, 0.5, 0.75] as const;

export interface PoseBound {
  readonly cm: number;
  readonly deg: number;
}

/** The middle one decides; the outer two say how much the answer moves. */
export const POSE_BOUNDS: readonly PoseBound[] = [
  { cm: 0.5, deg: 1 },
  { cm: 1, deg: 2 },
  { cm: 2, deg: 4 },
];

export interface PoseError {
  readonly cm: number;
  readonly deg: number;
}

/** The track at `t`; `null` outside it. */
export function interpolatePose(track: HeadTrack, t: number): Pose | null {
  const { times, poses } = track;
  const next = times.findIndex((x) => x >= t);
  if (next < 0) return null;
  const b = poses[next]!;
  if (times[next] === t) return b;
  if (next === 0) return null;
  const a = poses[next - 1]!;
  const from = times[next - 1]!;
  const k = (t - from) / (times[next]! - from);
  const p = new Vector3(...a.position).lerp(new Vector3(...b.position), k);
  const q = new Quaternion(...a.rotation).slerp(
    new Quaternion(...b.rotation),
    k,
  );
  return { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] };
}

/** The largest position and angle error of `track` against `original`. */
export function worstError(original: HeadTrack, track: HeadTrack): PoseError {
  let cm = 0;
  let deg = 0;
  original.times.forEach((t, i) => {
    const played = interpolatePose(track, t);
    if (played === null) return;
    const real = original.poses[i]!;
    const distance = new Vector3(...real.position).distanceTo(
      new Vector3(...played.position),
    );
    const angle = new Quaternion(...real.rotation).angleTo(
      new Quaternion(...played.rotation),
    );
    cm = Math.max(cm, distance * 100);
    deg = Math.max(deg, (angle * 180) / Math.PI);
  });
  return { cm, deg };
}

/** The worst error of `motion` at `rateHz`, over every phase of the grid. */
export function errorAtRate(
  motion: HeadMotion,
  rateHz: number,
  params?: HeadMotionParams,
): PoseError {
  const common = {
    durationS: DURATION_S,
    ...(params === undefined ? {} : { params }),
  };
  const original = sampleHeadMotion(motion, {
    ...common,
    rateHz: ORIGINAL_RATE_HZ,
  });
  const errors = PHASES.map((phase) =>
    worstError(
      original,
      sampleHeadMotion(motion, { ...common, rateHz, startS: phase / rateHz }),
    ),
  );
  return {
    cm: Math.max(...errors.map((e) => e.cm)),
    deg: Math.max(...errors.map((e) => e.deg)),
  };
}

/** The lowest swept rate within `bound`; `null` when none is. */
export function neededRateHz(
  motion: HeadMotion,
  bound: PoseBound,
  params?: HeadMotionParams,
): number | null {
  return (
    SWEPT_RATES_HZ.find((rate) => {
      const e = errorAtRate(motion, rate, params);
      return e.cm <= bound.cm && e.deg <= bound.deg;
    }) ?? null
  );
}

/** The rate every motion needs to stay within `bound`. */
export function neededRateForAll(
  bound: PoseBound,
  params?: HeadMotionParams,
): number | null {
  let needed = 0;
  for (const motion of HEAD_MOTIONS) {
    const rate = neededRateHz(motion, bound, params);
    if (rate === null) return null;
    needed = Math.max(needed, rate);
  }
  return needed;
}
