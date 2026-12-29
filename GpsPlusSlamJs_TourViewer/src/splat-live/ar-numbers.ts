/** Timing and tracking within one AR load interval. */
import { percentileOfSorted } from "gps-plus-slam-app-framework/utils/percentile";

export interface ArPosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly emulatedPosition: boolean;
}
export interface ArSample {
  readonly ms: number;
  readonly pose?: ArPosition | null;
  readonly steps?: number;
  readonly reset?: boolean;
}

const SETTLE_MS = 5000;

function tracking(frames: readonly (ArPosition | null)[]) {
  let previous: ArPosition | null | undefined;
  let untracked = 0,
    losses = 0,
    jumps = 0;
  for (const pose of frames) {
    if (!pose || pose.emulatedPosition) {
      untracked++;
      if (previous !== null) losses++;
      previous = null;
      continue;
    }
    if (
      previous &&
      Math.hypot(
        pose.x - previous.x,
        pose.y - previous.y,
        pose.z - previous.z,
      ) > 0.3
    )
      jumps++;
    previous = pose;
  }
  return { untracked, losses, jumps };
}

export function measurePart(samples: readonly ArSample[], durationMs: number) {
  const gaps: number[] = [];
  const frames: (ArPosition | null)[] = [];
  let last: number | undefined;
  let steps = 0,
    resets = 0;
  for (const { ms, pose, steps: count, reset } of samples) {
    if (ms < SETTLE_MS || ms > durationMs) continue;
    steps += count ?? 0;
    if (reset) resets++;
    if (pose === undefined) continue;
    frames.push(pose);
    if (last !== undefined) gaps.push(ms - last);
    last = ms;
  }
  gaps.sort((a, b) => a - b);
  const seconds = Math.max(0, durationMs - SETTLE_MS) / 1000;
  const rate = (n: number) => (seconds > 0 ? n / seconds : 0);
  const percentile = (p: number) =>
    gaps.length ? percentileOfSorted(gaps, p) : null;
  return {
    seconds,
    pictures: frames.length,
    fps: rate(frames.length),
    medianMs: percentile(0.5),
    p95Ms: percentile(0.95),
    longestMs: gaps.at(-1) ?? null,
    over50: gaps.filter((g) => g > 50).length,
    ...tracking(frames),
    resets,
    steps,
    stepsPerS: rate(steps),
  };
}
export type ArResult = ReturnType<typeof measurePart>;
