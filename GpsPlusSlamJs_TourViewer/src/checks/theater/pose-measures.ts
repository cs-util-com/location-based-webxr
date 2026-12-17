/**
 * What the check page reads out of a series of head poses and of the
 * phone's acceleration: how many different poses a second arrive, whether
 * that is enough, and when a swung phone was stopped.
 *
 * Sidecar: `pose-measures.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { createFrameHistogram } from "gps-plus-slam-app-framework/utils/frame-histogram";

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

export interface PoseRate {
  readonly frames: number;
  /** Frames without a tracked pose. */
  readonly lostFrames: number;
  /** Frames whose pose repeats the one before: nothing new to record. */
  readonly repeatedPoses: number;
  readonly frameIntervals: IntervalStats;
  /** Between one pose and the next that differs from it. */
  readonly poseIntervals: IntervalStats;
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

export function measurePoseRate(samples: readonly PoseSample[]): PoseRate {
  const distinct = distinctPoses(samples);
  const lostFrames = samples.filter((s) => s.pose === null).length;
  return {
    frames: samples.length,
    lostFrames,
    repeatedPoses: samples.length - lostFrames - distinct.length,
    frameIntervals: intervalStats(samples.map((s) => s.t)),
    poseIntervals: intervalStats(distinct.map((s) => s.t)),
  };
}

export type PoseRateOutcome = "pass" | "degrade" | "fail" | "no-data";

/** Frame times are rounded; a 60 Hz phone must not fail a 60 Hz rule. */
const ROUNDING_MS = 0.5;

/**
 * `pass`: 95 of 100 poses come in time for `neededHz`. `degrade`: at least
 * half do. `fail`: less than half.
 */
export function judgePoseRate(
  { p50Ms, p95Ms }: IntervalStats,
  neededHz: number,
): PoseRateOutcome {
  if (p50Ms === null || p95Ms === null) return "no-data";
  const allowed = 1000 / neededHz + ROUNDING_MS;
  if (p95Ms <= allowed) return "pass";
  return p50Ms <= allowed ? "degrade" : "fail";
}

export interface SwingStop {
  readonly t: number;
  /** The interval the stop fell into: how exact `t` can be. */
  readonly resolutionMs: number;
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
    stop = { t: from + part * (to - from), resolutionMs: to - from };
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
  return { t: first.t, resolutionMs: first.resolutionMs };
}
