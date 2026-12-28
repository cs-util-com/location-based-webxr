/**
 * Where the figures of the others are while somebody acts with the text. Each
 * was recorded for itself, and here nobody knows when its next line comes. So
 * every figure has its own second of the scene: with its voice it goes as it
 * was recorded, then on to where its next line begins, and there it waits.
 *
 * Sidecar: `script-stage.ts.md`.
 */

import { BREATH_S, soundingAt, type ScriptRun } from "./script-turns";
import type { LineVoice, TakeOfLines } from "./script-voices";
import { endOf } from "./speech-lanes";

export interface Cue {
  /** The second of the scene, as the scene is now, that is seen of it. */
  readonly sceneS: number;
  readonly isSpeaking: boolean;
  /** It waits, and moves as one that stands. */
  readonly isStill: boolean;
}

const still = (sceneS: number): Cue => ({
  ...{ sceneS, isSpeaking: false, isStill: true },
});

/** `takes` are those of `actorId`; `voices` those of all others. `null` for an
 *  actor without a take. */
export function cueOf(
  run: ScriptRun,
  voices: ReadonlyMap<string, LineVoice>,
  { actorId, takes }: { actorId: string; takes: readonly TakeOfLines[] },
  now: number,
): Cue | null {
  if (takes.length === 0) return null;
  const voiceAt = (index: number): LineVoice | null => {
    const line = run.lines[index];
    const voice = line && voices.get(line.id);
    return voice?.take.actorId === actorId ? voice : null;
  };
  const sounding = soundingAt(run, now);
  const voice = sounding && voiceAt(sounding.index);
  if (sounding && voice) {
    const s = Math.min(voice.lengthS, Math.max(0, now - sounding.beganS));
    return { sceneS: voice.atS + s, isSpeaking: true, isStill: false };
  }
  const last = run.said.filter((one) => voiceAt(one.index)).at(-1);
  const lastVoice = last ? voiceAt(last.index) : null;
  const said = last && lastVoice && { ...lastVoice, endS: last.endS };
  const nextAt = run.lines.findIndex(
    (_line, index) => index > (last?.index ?? -1) && voiceAt(index) !== null,
  );
  const next = voiceAt(nextAt);
  const beganS = Math.min(...takes.map((take) => take.startS));
  if (!said && !next) return still(beganS);
  const toS = next?.atS ?? (said ? endOf(said.take) : beganS);
  /** As far as it came by `s` when it simply went on. */
  const goneOn = (s: number): number =>
    Math.min(toS, said ? said.atS + said.lengthS + s - said.endS : beganS + s);
  if (run.at !== nextAt || run.beganS === null) {
    const sceneS = Math.max(goneOn(now), Math.min(toS, beganS));
    return { sceneS, isSpeaking: false, isStill: sceneS >= toS };
  }
  // The breath before its voice is all the time it has for the rest of the way.
  const fromS = goneOn(run.beganS - BREATH_S);
  const part = Math.min(1, Math.max(0, 1 - (run.beganS - now) / BREATH_S));
  const sceneS = fromS + (toS - fromS) * part;
  return { sceneS, isSpeaking: false, isStill: sceneS >= toS };
}
