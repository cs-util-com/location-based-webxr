/**
 * How the phone moved while a voice was recorded, on the clock of its sound.
 *
 * Sidecar: `pose-track.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { interpolatePose } from "../theater/pose-rate-sweep";

/** The pose `seconds` into the recorded sound. */
export type PoseAt = (seconds: number) => Pose;

export interface TrackRecorder {
  /** One frame, its time on the page's clock; `null`: the phone was lost. */
  add(timeMs: number, pose: Pose | null): void;
  /** The track of a sound that began at `startedMs` on the page's clock. */
  from(startedMs: number): PoseAt;
}

/** No slow frame takes this long: the phone was locked or in a call. */
const PAUSE_MS = 250;

/** Records from `timeMs` on, where the phone was at `pose`. */
export function recordTrack(timeMs: number, pose: Pose): TrackRecorder {
  const times = [timeMs];
  const poses = [pose];
  const put = (t: number, p: Pose): void => {
    times.push(t);
    poses.push(p);
  };
  return {
    add(t, seen) {
      const last = times.at(-1)!;
      const held = poses.at(-1)!;
      if (t <= last) return;
      // Where the phone went meanwhile is unknown, so it rests and then jumps.
      if (t - last > PAUSE_MS) put(t - 1, held);
      put(t, seen ?? held);
    },
    from(startedMs) {
      const first = times[0]!;
      const last = times.at(-1)!;
      return (seconds) => {
        const t = startedMs + seconds * 1000;
        const inside = Math.min(last, Math.max(first, t));
        return interpolatePose({ times, poses }, inside)!;
      };
    },
  };
}
