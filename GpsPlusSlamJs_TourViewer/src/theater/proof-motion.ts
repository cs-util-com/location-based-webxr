/**
 * What a figure does to show that its picture and its head fit together: it
 * nods twice and says something.
 *
 * Sidecar: `proof-motion.ts.md`.
 */

import { talkAt, type Talk } from "./talk-motion";
import { mouthOf, type Mouth } from "./voice-loudness";

/** Two nods, and what is said after them, seconds. */
const NODS = { count: 2, lastS: 1.2 } as const;
const SAYS_S = 2.2;
/** How far down the head goes, radians. */
const DOWN = 0.45;
/** So many syllables a second. */
const SYLLABLES = 4;

export interface Proof {
  /** Of the head, radians; up is above 0. */
  readonly pitch: number;
  readonly mouth: Mouth;
  readonly talk: Talk;
  readonly isSpeaking: boolean;
  readonly isOver: boolean;
}

/** A made-up voice, 0 to 1, that swells with each syllable and takes a breath
 *  in the middle. */
function loudnessAt(t: number): number {
  if (t <= 0 || t >= SAYS_S) return 0;
  const phrase = Math.abs(Math.sin((2 * Math.PI * t) / SAYS_S));
  const syllable = Math.sin(Math.PI * SYLLABLES * t) ** 2;
  return 0.9 * Math.sqrt(phrase) * syllable;
}

/** `t` seconds after it was asked for. */
export function proofAt(t: number): Proof {
  const said = t - NODS.lastS;
  const isNodding = t > 0 && said < 0;
  const turns = (NODS.count * t) / NODS.lastS;
  return {
    pitch: isNodding ? -DOWN * Math.sin(Math.PI * turns) ** 2 : 0,
    mouth: mouthOf(loudnessAt(said)),
    talk: talkAt(loudnessAt, said),
    isSpeaking: said >= 0 && said < SAYS_S,
    isOver: said >= SAYS_S,
  };
}
