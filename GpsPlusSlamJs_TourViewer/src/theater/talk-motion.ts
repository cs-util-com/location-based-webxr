/**
 * How a figure without mouths speaks: its head stretches and leans as loud as
 * the voice is.
 *
 * Sidecar: `talk-motion.ts.md`.
 */

import { STEP_S } from "./voice-loudness";

/** What the voice does to a figure at one moment. */
export interface Talk {
  /** How much taller the head is, part of its height. */
  readonly stretch: number;
  /** How far the head leans about the neck, radians. */
  readonly lean: number;
  /** How much taller the whole figure is, part of its height. */
  readonly rise: number;
}

export const SILENT: Talk = { stretch: 0, lean: 0, rise: 0 };

/** At full loudness. */
export const LOUDEST: Talk = { stretch: 0.1, lean: 0.05, rise: 0.014 };
/** How fast it leans from side to side, radians a second. */
const SWAY = 5;
/** What is left of a loud moment one step later: up at once, down a little
 *  slower, as a jaw does. */
const FALL = 0.52;
/** So many steps later nothing of it is seen. */
const STEPS = 8;

/** At the second `t` of a voice that is `loudnessAt` loud, 0 to 1. It depends
 *  on the second alone, so a moment looks the same however one comes to it. */
export function talkAt(loudnessAt: (t: number) => number, t: number): Talk {
  let loud = 0;
  for (let i = 0; i < STEPS; i++) {
    const then = Math.max(0, loudnessAt(t - i * STEP_S));
    // Of a soft voice as much is seen as one hears of it.
    loud = Math.max(loud, Math.sqrt(Math.min(1, then)) * FALL ** i);
  }
  return {
    stretch: LOUDEST.stretch * loud,
    lean: LOUDEST.lean * loud * Math.sin(SWAY * t),
    rise: LOUDEST.rise * loud,
  };
}
