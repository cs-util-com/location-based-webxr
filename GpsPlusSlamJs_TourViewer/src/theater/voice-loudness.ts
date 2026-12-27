/**
 * How loud a recorded voice is from moment to moment, measured against
 * itself, and the picture of the mouth that goes with it.
 *
 * Sidecar: `voice-loudness.ts.md`.
 */

import { percentileOfSorted } from "gps-plus-slam-app-framework/utils/percentile";
import { clamp01 } from "../landing/clamp01";
import type { Sound } from "./mic-recorder";
import { PEAK, SILENCE } from "./voice-sound";

/** Short enough for a syllable, long enough for a low voice, seconds. */
export const STEP_S = 0.04;
/** The part of the steps that are quieter than the voice's loud ones. */
const LOUD_PART = 0.95;
const QUIET_PART = 0.1;
/** A sound that is louder than this is a voice, however steady it is. */
const STEADY_VOICE = 0.02;
/** A softer one is a voice only if its loud steps stand out this many times
 *  over its quiet ones: the hum of a room does not. */
const STANDS_OUT = 3;
/** From here on the mouth is half open, and wide open: parts of the voice's
 *  own loud steps. */
export const HALF_OPEN = 0.15;
const WIDE_OPEN = 0.6;

export interface MeasuredVoice {
  /** Brings its highest peak to that of every other voice. */
  readonly gain: number;
  /** How loud it is at `t` seconds of the recording, 0 to 1 against its own
   *  loud moments; 0 outside of it. */
  at(t: number): number;
  /** The same as a part of full scale. */
  levelAt(t: number): number;
}

/** Whether something this loud is a voice in a recording whose quiet moments
 *  are `quiet`: parts of full scale. */
export const isVoiceFrom = (loud: number, quiet: number): boolean =>
  loud >= STEADY_VOICE || loud >= STANDS_OUT * quiet;

/** `null`: the recording holds no voice at all. */
export function measureVoice({ samples, rate }: Sound): MeasuredVoice | null {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  if (peak < SILENCE) return null;

  const length = Math.max(1, Math.round(STEP_S * rate));
  const steps = new Float32Array(Math.ceil(samples.length / length));
  steps.forEach((_, i) => {
    const step = samples.subarray(i * length, (i + 1) * length);
    let sum = 0;
    for (const s of step) sum += s * s;
    steps[i] = Math.sqrt(sum / step.length);
  });
  const sorted = [...steps].sort((a, b) => a - b);
  const loud = percentileOfSorted(sorted, LOUD_PART) ?? 0;
  const quiet = percentileOfSorted(sorted, QUIET_PART) ?? 0;
  const isVoice = isVoiceFrom(loud, quiet);
  const levelAt = (t: number): number =>
    steps[Math.floor((t * rate) / length)] ?? 0;
  return {
    gain: PEAK / peak,
    at: (t) => (isVoice && loud > 0 ? clamp01(levelAt(t) / loud) : 0),
    levelAt,
  };
}

/** The pictures of a character's sheet: shut, half open, wide open. */
export type Mouth = "idle" | "talk-a" | "talk-b";

/** The picture for a voice this loud. */
export function mouthOf(loudness: number): Mouth {
  if (loudness < HALF_OPEN) return "idle";
  return loudness < WIDE_OPEN ? "talk-a" : "talk-b";
}
