/**
 * Which pauses of a play are too long, and the times of its takes with all of
 * them short. A pause that somebody made by hand is left.
 *
 * Sidecar: `pause-tidy.ts.md`.
 */

import {
  lanesOf,
  pauseOf,
  ROOM_S,
  ROUNDING_S,
  type EditedTake,
  type Lane,
  type LaneSpeech,
  type Rest,
  type SpeechBlocks,
  type SpeechId,
} from "./speech-lanes";
import {
  moveOf,
  NATURAL_S,
  timesOf,
  TOGETHER_S,
  type Retimed,
} from "./speech-moves";

/** A longer pause is too long, from voice to voice, seconds. */
export const LONG_S = 0.7;
/** Nobody hears that a pause is shorter by less, seconds. */
const LEAST_S = 0.05;

/** The pause before `speech`: how long it is, and what it becomes. */
export interface ShortPause {
  readonly speech: SpeechId;
  readonly fromS: number;
  readonly toS: number;
}

export interface Tidied {
  /** In the order in which they are heard. */
  readonly pauses: readonly ShortPause[];
  readonly times: readonly Retimed[];
}

/** The second of its recording by which a speech is known: near its start,
 *  since the pause before it is meant. Its end may be cut off. */
const startOf = ({ from }: LaneSpeech): number => from + ROOM_S;

const isMarked = (
  takes: readonly EditedTake[],
  { takeId, from, len, cutA, cutB }: LaneSpeech,
): boolean =>
  takes
    .find((take) => take.takeId === takeId)!
    .pulledAtS?.some((s) => s > from - cutA && s < from + len + cutB) === true;

/** `times` of a move by hand, which also say that the pause before `speech` was
 *  made by one. */
export function withMark(
  takes: readonly EditedTake[],
  blocks: SpeechBlocks,
  { takeId, index }: SpeechId,
  times: readonly Retimed[],
): readonly Retimed[] {
  const speech = lanesOf(takes, blocks)
    .flatMap((lane) => lane.speeches)
    .find((one) => one.takeId === takeId && one.index === index);
  if (speech === undefined || isMarked(takes, speech)) return times;
  return times.map((one) => {
    if (one.takeId !== takeId) return one;
    const { pulledAtS = [] } = one.to;
    const marks = [...pulledAtS, startOf(speech)].sort((a, b) => a - b);
    return { ...one, to: { ...one.to, pulledAtS: marks } };
  });
}

/** Whether the pause before `speech` was made by hand: that of one that begins
 *  together with it is the same. */
function isByHand(
  takes: readonly EditedTake[],
  lanes: readonly Lane[],
  { at }: LaneSpeech,
): boolean {
  return lanes
    .flatMap((lane) => lane.speeches)
    .filter((one) => one.at > at - ROUNDING_S && one.at <= at + TOGETHER_S)
    .some((one) => isMarked(takes, one));
}

/** Whether somebody may speak in a rest without that it is known: the sound of
 *  a take that plays then cannot be read. */
const isUnheard = (lanes: readonly Lane[], { from, to }: Rest): boolean =>
  lanes
    .flatMap((lane) => lane.takes)
    .some(({ isRead, at, len }) => !isRead && at < to && at + len > from);

/** The play with every pause that is longer than `LONG_S` as short as an answer
 *  has it, or as far as that goes. `takes` are all kept: none waits. */
export function tidyOf(
  takes: readonly EditedTake[],
  blocks: SpeechBlocks,
): Tidied {
  // What follows a pause comes nearer as one, so no other pause changes, and
  // each can be asked for in the play as it is.
  const lanes = lanesOf(takes, blocks);
  const inTurn = lanes
    .flatMap((lane) => lane.speeches)
    .sort((a, b) => a.at - b.at);
  const pauses: ShortPause[] = [];
  let now = takes;
  for (const one of inTurn) {
    const rest = pauseOf(lanes, one)!;
    const { pauseS, after } = rest;
    if (after === null || pauseS <= LONG_S + ROUNDING_S) continue;
    if (isUnheard(lanes, rest) || isByHand(takes, lanes, one)) continue;
    const speech = { takeId: one.takeId, index: one.index };
    const move = { speech, byS: NATURAL_S - pauseS };
    const { byS, times } = moveOf(now, blocks, move);
    if (byS > -LEAST_S) continue;
    now = now.map((take) => {
      const to = times.find(({ takeId }) => takeId === take.takeId)?.to;
      if (to === undefined) return take;
      const { pauses: _pauses, ...others } = take;
      return { ...others, ...to, shownS: to.lengthS };
    });
    pauses.push({ speech, fromS: pauseS, toS: pauseS + byS });
  }
  const times = takes.flatMap((take, i) =>
    take === now[i]
      ? []
      : [{ takeId: take.takeId, from: timesOf(take), to: timesOf(now[i]!) }],
  );
  return { pauses, times };
}
