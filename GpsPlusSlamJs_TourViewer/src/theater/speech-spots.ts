/**
 * The places of a play that a finger changes: which speech, and which end of
 * it; where one listens to it again; and what is said about it.
 *
 * Sidecar: `speech-spots.ts.md`.
 */

import { called, calledFirst } from "./actor-words";
import {
  pauseOf,
  ROOM_S,
  type Lane,
  type LaneSpeech,
  type SpeechId,
} from "./speech-lanes";

/** A speech that is moved, or the `end` of it that is cropped. */
export interface SpeechSpot extends SpeechId {
  readonly end?: "start" | "end";
}

/** So much is heard before a gap that was changed, seconds. */
export const LEAD_S = 2;
/** Times that differ by less are the same, seconds. */
const SAME_S = 1e-4;
/** They talk at once by more than a person hears, seconds. */
const AT_ONCE_S = 0.05;

export const isSameSpeech = (a: SpeechId, b: SpeechId): boolean =>
  a.takeId === b.takeId && a.index === b.index;

/** The speech in its lane; `null` when it is in none. */
export const speechIn = (
  lanes: readonly Lane[],
  speech: SpeechId,
): LaneSpeech | null =>
  lanes
    .flatMap((lane) => lane.speeches)
    .find((one) => isSameSpeech(one, speech)) ?? null;

/** Where one listens to a change: the playing starts at `from`, and `to` is
 *  where the changed gap is over. After its end was cropped, that gap is the
 *  one behind the speech. `null` for a speech that is not there. */
export function replayOf(
  lanes: readonly Lane[],
  spot: SpeechSpot,
): { readonly from: number; readonly to: number } | null {
  const speech = speechIn(lanes, spot);
  if (speech === null) return null;
  const { at, len, cutB } = speech;
  if (spot.end === "end") {
    const overS = at + len - Math.max(0, ROOM_S - cutB);
    return { from: Math.max(0, overS - LEAD_S), to: at + len };
  }
  const { from, to } = pauseOf(lanes, spot)!;
  return { from: Math.max(0, Math.min(from, to) - LEAD_S), to };
}

/** What a step of the history changed, seen from the lanes before and after
 *  it: the first speech of `actorId` that has another time, or an end that
 *  was cropped or put back. `null` when none has. */
export function changedSpot(
  before: readonly Lane[],
  after: readonly Lane[],
  actorId: string,
): SpeechSpot | null {
  const differ = (a: number, b: number): boolean => Math.abs(a - b) > SAME_S;
  const own = after.filter((lane) => lane.actorId === actorId);
  for (const speech of own.flatMap((lane) => lane.speeches)) {
    const { takeId, index } = speech;
    const was = speechIn(before, speech);
    if (was === null) continue;
    if (differ(was.cutA, speech.cutA)) return { takeId, index, end: "start" };
    if (differ(was.cutB, speech.cutB)) return { takeId, index, end: "end" };
    if (differ(was.at, speech.at)) return { takeId, index };
  }
  return null;
}

/** Seconds as they are read beside a gap: `0.4 s`. */
export const secondsText = (s: number): string =>
  `${Math.max(0, s).toFixed(1)}\u00a0s`;

/** Why a pull went no further: the actor who allowed no more. */
export interface Stop {
  readonly by: string;
  /** Since that one would no longer have begun before it. */
  readonly passes: boolean;
}

/** What a place is, as a number and a few words. */
export interface SpotWords {
  readonly number: string;
  readonly words: string;
  /** The voices there talk at once. */
  readonly isAtOnce: boolean;
}

/** `null` for a speech that is not there. */
export function spotWords(
  lanes: readonly Lane[],
  spot: SpeechSpot,
  nameOf: (actorId: string) => string,
  stop: Stop | null = null,
): SpotWords | null {
  const speech = speechIn(lanes, spot);
  if (speech === null) return null;
  const actorOf = ({ takeId }: SpeechId): string =>
    lanes.find((lane) => lane.takes.some((take) => take.takeId === takeId))!
      .actorId;
  const own = nameOf(actorOf(spot));
  if (spot.end !== undefined) {
    const { len, cutA, cutB } = speech;
    const wholeS = len + cutA + cutB;
    const words =
      len > wholeS - AT_ONCE_S
        ? `${own}, all that was said`
        : `${own}, of ${secondsText(wholeS)}`;
    return { number: secondsText(len), words, isAtOnce: false };
  }
  const { pauseS, after } = pauseOf(lanes, spot)!;
  const isAtOnce = pauseS < -AT_ONCE_S;
  const number = secondsText(Math.abs(pauseS));
  const say = (words: string): SpotWords => ({ number, words, isAtOnce });
  if (stop !== null) {
    const who = calledFirst(nameOf(stop.by));
    return say(
      stop.passes
        ? `${who} began first and stays first`
        : `${who} has no pause left here`,
    );
  }
  if (after === null) return say(`before ${called(own)} begins`);
  const last = nameOf(actorOf(after));
  const isOwn = last === own;
  if (isAtOnce) return say(isOwn ? "at once" : `${last} and ${own} at once`);
  return say(isOwn ? `${own} pauses` : `${last}, then ${own}`);
}
