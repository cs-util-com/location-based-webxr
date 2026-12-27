/**
 * What is heard of a take in which rests last another time than they were
 * recorded: its own sound around every rest, and where that does not reach,
 * other quiet of the same take. Silence there would be heard as a hole.
 *
 * Sidecar: `rest-sound.ts.md`.
 */

import { mulberry32 } from "gps-plus-slam-app-framework/utils/mulberry32";
import { stretchesOf, type ClipTime } from "./clip-time";
import type { SpeechBlock } from "./speech-lanes";

/** A piece of a recording that is heard as fast as it was recorded. */
export interface HeardPiece {
  /** Seconds after the start of the take in the scene. */
  readonly atS: number;
  readonly lengthS: number;
  /** The second of the recording at `atS`. */
  readonly voiceS: number;
  /** It becomes louder from its start on, and lower to its end, evenly within
   *  so many seconds; not at all unless given. */
  readonly fadeInS?: number;
  readonly fadeOutS?: number;
}

/** One quiet goes over into the other within this, seconds. */
const FADE_S = 0.04;
/** Pieces of other quiet are at most and at least this long. */
const PIECE_S = 0.7;
const LEAST_S = 0.12;
/** The longest ones only: a short one would be heard to repeat. */
const MOST_SPANS = 4;
/** What plays for less between two rests is no speech, seconds. */
const LEAST_HEARD_S = 2 * FADE_S;
/** Sums of seconds differ by less. */
const ROUNDING_S = 1e-6;

interface Span {
  readonly fromS: number;
  readonly toS: number;
}

/** Where nobody speaks in a recording, the longest first. */
function quietSpans(blocks: readonly SpeechBlock[], recordedS: number): Span[] {
  const spans: Span[] = [];
  let fromS = 0;
  for (const block of [...blocks, { fromS: recordedS, toS: recordedS }]) {
    const toS = Math.min(block.fromS, recordedS);
    if (toS - fromS >= LEAST_S) spans.push({ fromS, toS });
    fromS = Math.max(fromS, block.toS);
  }
  return spans
    .sort((a, b) => b.toS - b.fromS - (a.toS - a.fromS))
    .slice(0, MOST_SPANS);
}

/** The fades of a piece of `lengthS`. One that has no time for both is at the
 *  start or the end of its take, and the one next to its neighbour counts. */
function fadesOf(lengthS: number, isStart: boolean, isEnd: boolean) {
  let fadeInS = FADE_S;
  if (lengthS < 2 * FADE_S && isStart) {
    fadeInS = isEnd ? lengthS / 2 : Math.max(0, lengthS - FADE_S);
  }
  return { fadeInS, fadeOutS: Math.min(FADE_S, lengthS - fadeInS) };
}

/** Pieces of `spans` from `atS` to `untilS` of a take that lasts `takeS`, each
 *  going over into the next one. The same each time that it is asked. */
function room(
  atS: number,
  untilS: number,
  takeS: number,
  spans: readonly Span[],
): readonly HeardPiece[] {
  const pieces: HeardPiece[] = [];
  const roll = mulberry32(1 + Math.round(1000 * atS));
  for (let at = atS; spans.length > 0;) {
    const span = spans[Math.floor(roll() * spans.length)]!;
    const has = span.toS - span.fromS;
    const leftS = untilS - at;
    const mostS = Math.min(has, PIECE_S);
    const isLast = leftS <= mostS;
    // The last one needs time to fade in and out again.
    const isNearlyLast = !isLast && leftS - mostS < FADE_S;
    const lengthS = isLast ? leftS : mostS - (isNearlyLast ? FADE_S : 0);
    pieces.push({
      ...{ atS: at, lengthS, voiceS: span.fromS + roll() * (has - lengthS) },
      ...fadesOf(lengthS, at <= 0, at + lengthS >= takeS),
    });
    if (isLast) break;
    at += lengthS - FADE_S;
  }
  return pieces;
}

/** A stretch of the take that is heard as it was recorded, and grows into the
 *  rests around it. */
interface Kept {
  atS: number;
  untilS: number;
  takeS: number;
  fadeInS: number;
  fadeOutS: number;
}

/** How much of the recording from `fromS` to `toS` is quiet at its start and
 *  at its end, seconds. */
function quietIn(
  blocks: readonly SpeechBlock[] | null,
  fromS: number,
  toS: number,
): readonly [startS: number, endS: number] {
  if (blocks === null) return [0, 0];
  const said = blocks.filter(
    (one) => one.toS > fromS + ROUNDING_S && one.fromS < toS - ROUNDING_S,
  );
  const firstS = said[0]?.fromS ?? toS;
  const lastS = said.at(-1)?.toS ?? fromS;
  return [Math.max(0, firstS - fromS), Math.max(0, toS - lastS)];
}

/** `before` and `after` grow into the rest between them, from both sides as
 *  far as their own quiet reaches. Gives what is left to be filled between
 *  them; `null` when they meet. */
function grow(
  before: Kept,
  after: Kept,
  blocks: readonly SpeechBlock[] | null,
): Span | null {
  const restS = after.atS - before.untilS;
  const fromS = before.takeS + before.untilS - before.atS;
  const quiet = quietIn(blocks, fromS, after.takeS);
  const mostS = (restS + FADE_S) / 2;
  let [ownS, backS] = [Math.min(mostS, quiet[0]), Math.min(mostS, quiet[1])];
  const isMet = ownS + backS - restS > FADE_S - ROUNDING_S;
  if (!isMet && ownS + backS > restS) {
    // Too near for one fade: what lies between them has two.
    if (ownS > backS) ownS = restS - backS;
    else backS = restS - ownS;
  }
  before.untilS += ownS;
  after.atS -= backS;
  after.takeS -= backS;
  before.fadeOutS = after.fadeInS = FADE_S;
  if (isMet) return null;
  return { fromS: before.untilS - FADE_S, toS: after.atS + FADE_S };
}

/** The same with nothing before it: up to the start of the take. */
function growToStart(
  after: Kept,
  blocks: readonly SpeechBlock[] | null,
): Span | null {
  const [, quietS] = quietIn(blocks, 0, after.takeS);
  const backS = Math.min(after.atS, quietS);
  after.atS -= backS;
  after.takeS -= backS;
  // Else it begins with its recording.
  if (after.takeS > 0) after.fadeInS = FADE_S;
  const isMet = after.atS < ROUNDING_S;
  return isMet ? null : { fromS: 0, toS: after.atS + FADE_S };
}

/** The same with nothing behind it: up to the end of a take of `lengthS`, of
 *  whose recording `toS` is the last second that could be heard. */
function growToEnd(
  before: Kept,
  lengthS: number,
  toS: number,
  blocks: readonly SpeechBlock[] | null,
): Span | null {
  const leftS = lengthS - before.untilS;
  if (leftS < ROUNDING_S) return null;
  const fromS = before.takeS + before.untilS - before.atS;
  const [quietS] = quietIn(blocks, fromS, Math.max(fromS, toS));
  before.untilS += Math.min(leftS, quietS);
  if (quietS >= leftS) return null;
  before.fadeOutS = FADE_S;
  return { fromS: before.untilS - FADE_S, toS: lengthS };
}

/**
 * The pieces that are heard of `clip`, which lasts `lengthS` in the scene.
 * `blocks` is what is said in its recording of `recordedS` seconds: nothing of
 * it is heard in a rest, so what was cropped stays silent. `null` when it is
 * not known: then the rests are silent.
 */
export function heardPieces(
  clip: Omit<ClipTime, "startS">,
  lengthS: number,
  blocks: readonly SpeechBlock[] | null,
  recordedS: number,
): readonly HeardPiece[] {
  const kept = stretchesOf(clip, lengthS)
    .filter(({ atS, untilS }) => untilS - atS >= LEAST_HEARD_S)
    .map((one): Kept => ({ ...one, fadeInS: 0, fadeOutS: 0 }));
  const [first, last] = [kept[0], kept.at(-1)];
  const left: (Span | null)[] = [];
  if (first === undefined || last === undefined) {
    left.push({ fromS: 0, toS: lengthS });
  } else {
    // A rest may reach further than what there is of the recording.
    const lastS = Math.min(clip.pauses?.at(-1)?.toS ?? recordedS, recordedS);
    left.push(growToStart(first, blocks));
    kept
      .slice(1)
      .forEach((after, i) => left.push(grow(kept[i]!, after, blocks)));
    left.push(growToEnd(last, lengthS, lastS, blocks));
  }
  const spans = blocks === null ? [] : quietSpans(blocks, recordedS);
  const filled = left.flatMap(
    (rest) => rest && room(rest.fromS, rest.toS, lengthS, spans),
  );
  return [
    ...kept.map(({ atS, untilS, takeS, fadeInS, fadeOutS }) => ({
      ...{ atS, lengthS: untilS - atS, voiceS: takeS },
      ...(fadeInS > 0 && { fadeInS }),
      ...(fadeOutS > 0 && { fadeOutS }),
    })),
    ...filled.filter((piece) => piece !== null),
  ].sort((a, b) => a.atS - b.atS);
}
