/**
 * What the check page reads out of a series of head poses and of the
 * phone's acceleration: how many different poses a second arrive, whether
 * that is enough, and when a swung phone was stopped.
 *
 * Sidecar: `pose-measures.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { createFrameHistogram } from "gps-plus-slam-app-framework/utils/frame-histogram";
import { interpolatingMedian } from "gps-plus-slam-app-framework/utils/median";
import { nearestRankPercentile } from "gps-plus-slam-app-framework/utils/percentile";
import { Quaternion } from "three";

export interface PoseSample {
  /** The frame's time, ms on the page's clock. */
  readonly t: number;
  /** `null` while tracking is lost. */
  readonly pose: Pose | null;
}

export interface IntervalStats {
  readonly count: number;
  readonly p50Ms: number | null;
  readonly p95Ms: number | null;
  readonly maxMs: number | null;
}

/** How fast the phone was really turned and nodded. */
interface TurnStats {
  readonly peakDegPerS: number | null;
  readonly p95DegPerS: number | null;
  /** Half the swing of the usual nod, degrees; `null` without nods. */
  readonly nodDeg: number | null;
  /** Nods a second while nodding. */
  readonly nodHz: number | null;
}

export interface PoseRate {
  readonly frames: number;
  /** Frames without a tracked pose. */
  readonly lostFrames: number;
  /** Frames whose pose repeats the one before: nothing new to record. */
  readonly repeatedPoses: number;
  readonly frameIntervals: IntervalStats;
  /** Between one pose and the next that differs from it. */
  readonly poseIntervals: IntervalStats;
  /** With the waits before the first and after the last one, ms. */
  readonly longestFrameGapMs: number;
  readonly longestPoseGapMs: number;
  readonly turn: TurnStats;
}

function samePose(a: Pose, b: Pose): boolean {
  return (
    a.position.every((v, i) => v === b.position[i]) &&
    a.rotation.every((v, i) => v === b.rotation[i])
  );
}

/** The samples whose pose is tracked and differs from the last one kept. */
function distinctPoses(
  samples: readonly PoseSample[],
): { t: number; pose: Pose }[] {
  const kept: { t: number; pose: Pose }[] = [];
  for (const { t, pose } of samples) {
    if (pose === null) continue;
    const last = kept.at(-1);
    if (last === undefined || !samePose(last.pose, pose)) {
      kept.push({ t, pose });
    }
  }
  return kept;
}

function intervalStats(times: readonly number[]): IntervalStats {
  const histogram = createFrameHistogram();
  for (let i = 1; i < times.length; i++) {
    histogram.push(times[i]! - times[i - 1]!);
  }
  const { count, p50Ms, p95Ms, maxMs } = histogram.snapshot();
  return { count, p50Ms, p95Ms, maxMs };
}

function longestGapMs(
  times: readonly number[],
  fromMs: number,
  toMs: number,
): number {
  const all = [fromMs, ...times, toMs];
  return Math.max(...all.slice(1).map((t, i) => t - all[i]!));
}

const DEG = 180 / Math.PI;
/** A smaller change of the pitch is a tremble, not the turn of a nod. */
const MIN_NOD_DEG = 4;

/** Where the pitch turns round, each at least `MIN_NOD_DEG` from the next. */
function nodTurns(
  poses: readonly { t: number; pose: Pose }[],
): { t: number; deg: number }[] {
  const turns: { t: number; deg: number }[] = [];
  let direction = 0;
  for (const { t, pose } of poses) {
    const [x, y, z, w] = pose.rotation;
    const deg = DEG * Math.asin(Math.max(-1, Math.min(1, 2 * (w * x - y * z))));
    const last = turns.at(-1);
    if (last === undefined) {
      turns.push({ t, deg });
      continue;
    }
    const change = deg - last.deg;
    if (direction !== 0 && change * direction > 0) {
      turns[turns.length - 1] = { t, deg };
    } else if (Math.abs(change) >= MIN_NOD_DEG) {
      direction = Math.sign(change);
      turns.push({ t, deg });
    }
  }
  // The first and the last one are only where the samples begin and end.
  return turns.slice(1, -1);
}

function measureTurn(poses: readonly { t: number; pose: Pose }[]): TurnStats {
  const speeds = poses.slice(1).flatMap((b, i) => {
    const a = poses[i]!;
    const angle = new Quaternion(...a.pose.rotation).angleTo(
      new Quaternion(...b.pose.rotation),
    );
    return b.t > a.t ? [(DEG * angle * 1000) / (b.t - a.t)] : [];
  });
  const turns = nodTurns(poses);
  const halfNods = turns.slice(1).map((b, i) => ({
    ms: b.t - turns[i]!.t,
    deg: Math.abs(b.deg - turns[i]!.deg) / 2,
  }));
  const nods = halfNods.length > 0;
  return {
    peakDegPerS: speeds.length > 0 ? Math.max(...speeds) : null,
    p95DegPerS: speeds.length > 0 ? nearestRankPercentile(speeds, 0.95) : null,
    nodDeg: nods ? interpolatingMedian(halfNods.map((n) => n.deg)) : null,
    nodHz: nods ? 500 / interpolatingMedian(halfNods.map((n) => n.ms)) : null,
  };
}

/** `samples` are all there is of the time from `fromMs` to `toMs`. */
export function measurePoseRate(
  samples: readonly PoseSample[],
  fromMs: number,
  toMs: number,
): PoseRate {
  const distinct = distinctPoses(samples);
  const frameTimes = samples.map((s) => s.t);
  const poseTimes = distinct.map((s) => s.t);
  const lostFrames = samples.filter((s) => s.pose === null).length;
  return {
    frames: samples.length,
    lostFrames,
    repeatedPoses: samples.length - lostFrames - distinct.length,
    frameIntervals: intervalStats(frameTimes),
    poseIntervals: intervalStats(poseTimes),
    longestFrameGapMs: longestGapMs(frameTimes, fromMs, toMs),
    longestPoseGapMs: longestGapMs(poseTimes, fromMs, toMs),
    turn: measureTurn(distinct),
  };
}

export type PoseRateOutcome =
  "pass" | "degrade" | "fail" | "lost" | "paused" | "no-data";

/** Frame times are rounded; a 60 Hz phone must not fail a 60 Hz rule. */
const ROUNDING_MS = 0.5;

/** The share that the 95 of 100 below already allow to be late. */
const MAX_LOST_SHARE = 0.05;
/** A whole nod at four a second: a gap this long hides a movement. */
const MAX_GAP_MS = 250;

/**
 * `lost`: more than 5 % of the frames had no pose, or none came for 250 ms.
 * `paused`: the same gap, but the phone drew no frame either.
 * `pass`: 95 of 100 poses come in time for `neededHz`. `degrade`: at least
 * half do. `fail`: less than half.
 */
export function judgePoseRate(
  {
    frames,
    lostFrames,
    longestFrameGapMs,
    longestPoseGapMs,
    poseIntervals: { p50Ms, p95Ms },
  }: Omit<PoseRate, "repeatedPoses" | "frameIntervals" | "turn">,
  neededHz: number,
): PoseRateOutcome {
  if (lostFrames > frames * MAX_LOST_SHARE) return "lost";
  // Before "no-data": one pose that never changes has no interval at all.
  if (frames > 0 && longestPoseGapMs >= MAX_GAP_MS) {
    return longestFrameGapMs >= MAX_GAP_MS ? "paused" : "lost";
  }
  if (p50Ms === null || p95Ms === null) return "no-data";
  const allowed = 1000 / neededHz + ROUNDING_MS;
  if (p95Ms <= allowed) return "pass";
  return p50Ms <= allowed ? "degrade" : "fail";
}

export interface SwingStop {
  readonly t: number;
  /** The interval the stop fell into: how exact `t` can be. */
  readonly resolutionMs: number;
  /** How clear it was: the swing's speed, m/s, or the hit's jump, m/s2. */
  readonly strength: number;
}

/** Below this a hand is only drifting, not swinging. */
const MIN_SWING_M_PER_S = 0.3;

/**
 * When a swung phone was stopped hard: the sharpest loss of speed (at least
 * half of it), placed
 * inside its interval by how far the phone still got at its old speed.
 * `null` when nothing swung.
 */
export function findSwingStop(
  samples: readonly PoseSample[],
): SwingStop | null {
  const poses = distinctPoses(samples);
  const speeds: { from: number; to: number; speed: number }[] = [];
  for (let i = 1; i < poses.length; i++) {
    const a = poses[i - 1]!;
    const b = poses[i]!;
    if (b.t <= a.t) continue;
    const metres = Math.hypot(
      ...a.pose.position.map((v, axis) => v - b.pose.position[axis]!),
    );
    speeds.push({ from: a.t, to: b.t, speed: metres / ((b.t - a.t) / 1000) });
  }
  const lastSeen = samples.filter((s) => s.pose !== null).at(-1)?.t ?? 0;
  let stop: SwingStop | null = null;
  let sharpest = 0;
  for (let i = 1; i < speeds.length; i++) {
    const before = speeds[i - 1]!.speed;
    const { from, to, speed } = speeds[i]!;
    // No later pose differs: the phone stands still, or the samples end.
    const after = speeds[i + 1]?.speed ?? (lastSeen > to ? 0 : null);
    if (after === null) break;
    const drop = before - after;
    if (before < MIN_SWING_M_PER_S || drop < before / 2) continue;
    if (drop <= sharpest) continue;
    sharpest = drop;
    const part = Math.min(1, speed / before);
    stop = {
      t: from + part * (to - from),
      resolutionMs: to - from,
      strength: before,
    };
  }
  return stop;
}

export interface AccelerationSample {
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A hit changes the acceleration by more than half of gravity at once. */
const MIN_HIT_M_PER_S2 = 5;

/** A hit rings; its first strong jump is looked for this far back. */
const HIT_RISE_MS = 50;

/** When the phone was hit: where its largest jump in acceleration begins. */
export function findAccelerationHit(
  samples: readonly AccelerationSample[],
): SwingStop | null {
  const jumps = samples.slice(1).map((b, i) => {
    const a = samples[i]!;
    return {
      t: b.t,
      resolutionMs: b.t - a.t,
      size: Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z),
    };
  });
  const largest = jumps.reduce<(typeof jumps)[number] | null>(
    (best, jump) =>
      jump.size > (best?.size ?? MIN_HIT_M_PER_S2) ? jump : best,
    null,
  );
  if (largest === null) return null;
  const first = jumps.find(
    (j) => j.t >= largest.t - HIT_RISE_MS && j.size >= largest.size / 2,
  )!;
  return {
    t: first.t,
    resolutionMs: first.resolutionMs,
    strength: largest.size,
  };
}
