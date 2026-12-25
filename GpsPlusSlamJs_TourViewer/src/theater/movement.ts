/**
 * Corrects how a recorded head moved: takes out the tilt that the phone was
 * held with all the time, and smooths what is left without a lag.
 *
 * Sidecar: `movement.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, MathUtils, Quaternion } from "three";
import type { MovementSettings } from "./movement-settings";
import { PAUSE_S, type PoseTrack } from "./pose-track";
import { turnsOf } from "./quiet-stretches";

/** No phone is held further off than this unless somebody means it, degrees,
 *  for the nod and for the tilt to the side. */
export const MOST_TILT_DEG = 25;
/** What is faster than this is smoothed away, from the smallest setting to
 *  the largest. */
export const CUTOFF_HZ = { least: 10, most: 2 } as const;
/** The height keeps what is so many times faster, or steps and hops would go
 *  long before the shaking of a hand does. */
export const HEIGHT_TIMES = 2;

/** Four of the filters below in a row let half of the power through at this
 *  part of the frequency of each. */
const PART_OF_EACH = Math.sqrt(2 ** 0.25 - 1);
/** So much of the way is mirrored at each end to begin with, seconds. */
const MIRRORED_S = 0.5;

interface Tilt {
  /** Radians, as those of `turnsOf`. */
  readonly pitch: number;
  readonly roll: number;
}

/** The value that is passed for half of the time. */
function middleOf(values: readonly number[], weights: readonly number[]) {
  const order = [...values.keys()].sort((a, b) => values[a]! - values[b]!);
  const half = weights.reduce((sum, w) => sum + w, 0) / 2;
  let sum = 0;
  for (const i of order) {
    sum += weights[i]!;
    if (sum >= half) return values[i]!;
  }
  return 0;
}

/**
 * How the phone was held against level, all the time: the middle of its nod
 * and of its tilt to the side over the whole recording, each at most
 * `mostDeg`. A tilt that somebody acts for less than half of the time is
 * hardly in it.
 */
export function heldTilt(
  { times, poses }: PoseTrack,
  mostDeg = MOST_TILT_DEG,
): Tilt {
  const pitches: number[] = [];
  const rolls: number[] = [];
  // Frames do not come evenly: each counts for the time until the next.
  const spans: number[] = [];
  for (const [i, pose] of poses.entries()) {
    if (pose === null) continue;
    const { pitch, roll } = turnsOf(pose.rotation);
    pitches.push(pitch);
    rolls.push(roll);
    spans.push(Math.min(PAUSE_S, (times[i + 1] ?? times[i]!) - times[i]!));
  }
  const most = MathUtils.degToRad(mostDeg);
  const limited = (angle: number) => MathUtils.clamp(angle, -most, most);
  return {
    pitch: limited(middleOf(pitches, spans)),
    roll: limited(middleOf(rolls, spans)),
  };
}

/** `track` as if the phone had not been held with this tilt. */
function without({ pitch, roll }: Tilt, track: PoseTrack): PoseTrack {
  if (pitch === 0 && roll === 0) return track;
  // The phone sat on the head like this: its own turn comes last.
  const back = new Quaternion()
    .setFromEuler(new Euler(pitch, 0, roll, "YXZ"))
    .invert();
  const q = new Quaternion();
  const poses = track.poses.map((pose): Pose | null => {
    if (pose === null) return null;
    q.set(...pose.rotation).multiply(back);
    return { ...pose, rotation: [q.x, q.y, q.z, q.w] };
  });
  return { times: track.times, poses };
}

/** `values` without what is faster than `hz`, nothing earlier or later: the
 *  filter goes over them forwards and backwards. */
function lowPassed(
  times: readonly number[],
  values: readonly number[],
  hz: number,
): number[] {
  const end = values.length - 1;
  const last = times[end]!;
  const mirrored = (at: (i: number) => number): number[] => {
    const from: number[] = [];
    for (let i = 1; i <= end && at(i) <= MIRRORED_S; i++) from.push(i);
    return from;
  };
  // Mirrored about its end, so that a way does not begin with a stop.
  const before = mirrored((i) => times[i]! - times[0]!).reverse();
  const after = mirrored((i) => last - times[end - i]!);
  const mirror = (list: readonly number[]): number[] => [
    ...before.map((i) => 2 * list[0]! - list[i]!),
    ...list,
    ...after.map((i) => 2 * list[end]! - list[end - i]!),
  ];
  const t = mirror(times);
  const y = mirror(values);
  const rate = (2 * Math.PI * hz) / PART_OF_EACH;
  const pass = (from: number, step: 1 | -1): void => {
    for (let i = from + step; i >= 0 && i < y.length; i += step) {
      const k = 1 - Math.exp(-rate * Math.abs(t[i]! - t[i - step]!));
      y[i] = y[i - step]! + k * (y[i]! - y[i - step]!);
    }
  };
  for (const _ of [1, 2]) pass(0, 1);
  for (const _ of [1, 2]) pass(y.length - 1, -1);
  return y.slice(before.length, before.length + values.length);
}

/** The poses of a stretch without a gap, smoothed. */
function smoothedRun(
  times: readonly number[],
  poses: readonly Pose[],
  hz: number,
): Pose[] {
  // Two rotations that are the same may differ in the sign: not in a row.
  const turns: Pose["rotation"][] = [];
  for (const { rotation: q } of poses) {
    const p = turns.at(-1) ?? q;
    const dot = p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3];
    turns.push(dot < 0 ? [-q[0], -q[1], -q[2], -q[3]] : q);
  }
  const channel = (at: (i: number) => number, cutoff = hz) =>
    lowPassed(
      times,
      poses.map((_, i) => at(i)),
      cutoff,
    );
  const x = channel((i) => poses[i]!.position[0]);
  const y = channel((i) => poses[i]!.position[1], HEIGHT_TIMES * hz);
  const z = channel((i) => poses[i]!.position[2]);
  const [a, b, c, d] = ([0, 1, 2, 3] as const).map((part) =>
    channel((i) => turns[i]![part]),
  ) as [number[], number[], number[], number[]];
  return poses.map((_, i) => {
    const q = new Quaternion(a[i], b[i], c[i], d[i]).normalize();
    return {
      position: [x[i]!, y[i]!, z[i]!],
      rotation: [q.x, q.y, q.z, q.w],
    };
  });
}

/** `track` without what is faster than `hz`. What lies on two sides of a gap
 *  is not mixed. */
export function smoothedTrack(track: PoseTrack, hz: number): PoseTrack {
  const { times } = track;
  const poses = [...track.poses];
  let from = 0;
  while (from < poses.length) {
    let to = from;
    while (
      to < poses.length &&
      poses[to] !== null &&
      (to === from || times[to]! - times[to - 1]! <= PAUSE_S)
    ) {
      to += 1;
    }
    if (to > from) {
      const run = poses.slice(from, to) as Pose[];
      poses.splice(
        from,
        to - from,
        ...smoothedRun(times.slice(from, to), run, hz),
      );
    }
    from = Math.max(to, from + 1);
  }
  return { times, poses };
}

/** What is faster than this is smoothed away with `smooth` above 0, hertz. */
export const cutoffHzOf = (smooth: number): number =>
  CUTOFF_HZ.least * (CUTOFF_HZ.most / CUTOFF_HZ.least) ** smooth;

/** `track` as `settings` have it. With nothing to correct the very same one. */
export function correctedTrack(
  track: PoseTrack,
  { upright, smooth }: MovementSettings,
): PoseTrack {
  const straight = upright ? without(heldTilt(track), track) : track;
  return smooth > 0 ? smoothedTrack(straight, cutoffHzOf(smooth)) : straight;
}
