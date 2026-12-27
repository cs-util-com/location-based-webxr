/**
 * Where somebody speaks in a take, from its own loudness alone: the pieces of
 * it that can be moved about in a scene.
 *
 * Sidecar: `speech-blocks.ts.md`.
 */

import { percentileOfSorted } from "gps-plus-slam-app-framework/utils/percentile";
import { isVoiceFrom, STEP_S, type MeasuredVoice } from "./voice-loudness";

/** Something that is said without a rest in it, with a little room at each
 *  end. Seconds of the recording. */
export interface SpeechBlock {
  readonly fromS: number;
  readonly toS: number;
}

/** What is known of the speeches of some takes; `null` where the sound of one
 *  cannot be read. */
export type SpeechBlocks = Readonly<
  Record<string, readonly SpeechBlock[] | null>
>;

/** The room that a speech keeps at each end: quiet that is heard as a rest. */
export const ROOM_S = 0.1;

export interface SpeechLimits {
  /** So much quiet ends a speech, seconds. */
  readonly quietS: number;
  /** A voice is at least this part of its own loud moments. */
  readonly level: number;
  /** It stands out this many times over the room. */
  readonly overRoom: number;
}
const LIMITS: SpeechLimits = { quietS: 0.3, level: 0.05, overRoom: 2 };

/** A take in which hardly anybody speaks has loud moments too: they are its
 *  loudest ones of this length, seconds. */
const LOUDEST_S = 0.2;
/** This part of a take is quieter than its loud moments, and this than what is
 *  said in it. */
const LOUD_PART = 0.98;
const QUIET_PART = 0.1;
/** A take without rests has no room to stand out over: more than this part of
 *  its loudest moments is never asked for. */
const MOST_LEVEL = 0.3;
/** Shorter than this is a click and no word, seconds. */
const CLICK_S = 0.05;

/** Whole milliseconds, so that there and back is the same. */
const ms = (s: number): number => Math.round(s * 1000) / 1000;

/** The speeches of a recording of `recordedS` seconds, in their order; none
 *  lies over another. `voice` is how loud it is; `null` when nothing is heard
 *  in it at all. */
export function speechBlocks(
  voice: Pick<MeasuredVoice, "levelAt"> | null,
  recordedS: number,
  { quietS, level, overRoom }: SpeechLimits = LIMITS,
): readonly SpeechBlock[] {
  if (voice === null) return [];
  const steps = Array.from({ length: Math.ceil(recordedS / STEP_S) }, (_, i) =>
    voice.levelAt((i + 0.5) * STEP_S),
  );
  const sorted = [...steps].sort((a, b) => a - b);
  const partOf = (part: number): number =>
    percentileOfSorted(sorted, part) ?? 0;
  const quiet = partOf(QUIET_PART);
  const loudest = sorted.at(-Math.round(LOUDEST_S / STEP_S)) ?? 0;
  if (!isVoiceFrom(loudest, quiet)) return [];
  const least = Math.min(
    Math.max(level * partOf(LOUD_PART), overRoom * quiet),
    MOST_LEVEL * loudest,
  );

  const said: { from: number; to: number; loud: number }[] = [];
  steps.forEach((step, i) => {
    if (step <= least) return;
    const last = said.at(-1);
    // Sums of steps are rounded.
    if (last && (i - last.to) * STEP_S < quietS - 1e-9) {
      last.to = i + 1;
      last.loud += 1;
    } else said.push({ from: i, to: i + 1, loud: 1 });
  });
  const words = said.filter(({ loud }) => loud * STEP_S >= CLICK_S);
  return words.map(({ from, to }, i) => {
    // Two that are nearer than their rooms share what is between them.
    const before = words[i - 1];
    const after = words[i + 1];
    const leastS = before ? ((before.to + from) / 2) * STEP_S : 0;
    const mostS = after ? ((after.from + to) / 2) * STEP_S : recordedS;
    return {
      fromS: ms(Math.max(leastS, from * STEP_S - ROOM_S)),
      toS: Math.min(recordedS, ms(Math.min(mostS, to * STEP_S + ROOM_S))),
    };
  });
}
