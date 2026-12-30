/**
 * The last moment of aiming: whether the hand is still, and the ray it aims,
 * averaged so that a single shaky frame counts little.
 *
 * @see steady-aim.ts.md
 */
import type { AimRay } from 'gps-plus-slam-app-framework/utils/measured-point';
import { distance } from 'gps-plus-slam-app-framework/utils/spacing';
import {
  angleBetweenDeg,
  meanOf,
  unitOf,
} from 'gps-plus-slam-app-framework/utils/vector3';

export interface AimSample extends AimRay {
  /** Epoch ms, the XR frame's clock. */
  readonly capturedAt: number;
}

export interface SteadyAim {
  /** One sample per XR frame, oldest first. */
  add(sample: AimSample): void;
  /** Forget everything: the tracking moved or was lost. */
  clear(): void;
  /** The ray aimed right now, or null without a sample. */
  now(): AimSample | null;
  isStill(): boolean;
  /** The ray of a shot: the average while the hand is still, else the last
   *  one, because an average over a movement aims at neither end of it. */
  shot(): AimSample | null;
}

/** Long enough to average about ten frames, short enough to stay unnoticed. */
const WINDOW_MS = 300;
/** What a hand does while it holds still; a judgement, not measured. */
const STILL_DEG = 0.5;
const STILL_M = 0.015;

export function createSteadyAim(): SteadyAim {
  let samples: AimSample[] = [];

  function average(): AimRay {
    return {
      origin: meanOf(samples.map((s) => s.origin)),
      direction: unitOf(meanOf(samples.map((s) => unitOf(s.direction)))),
    };
  }
  function isStill(): boolean {
    const [first, last] = [samples[0], samples.at(-1)];
    if (!first || !last) return false;
    // A hand cannot be judged by a single frame.
    if (last.capturedAt - first.capturedAt < WINDOW_MS / 2) return false;
    const { origin, direction } = average();
    return samples.every(
      (s) =>
        angleBetweenDeg(s.direction, direction) <= STILL_DEG &&
        distance(s.origin, origin) <= STILL_M
    );
  }
  const now = (): AimSample | null => samples.at(-1) ?? null;

  return {
    add(sample) {
      samples = samples.filter(
        (s) => sample.capturedAt - s.capturedAt <= WINDOW_MS
      );
      samples.push(sample);
    },
    clear() {
      samples = [];
    },
    now,
    isStill,
    shot() {
      const last = now();
      return last && isStill() ? { ...last, ...average() } : last;
    },
  };
}
