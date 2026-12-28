/**
 * Where in an own turn the voice lies: from the first word to the last one,
 * without the sound of the finger that ends the turn. The wait before and
 * after is a pause of the scene. Seconds and dB.
 *
 * Sidecar: `voice-span.ts.md`.
 */

export interface VoiceSpan {
  readonly fromS: number;
  readonly toS: number;
}

/** How loud a piece of the sound was; `t` is its end. */
export interface LoudFrame {
  readonly t: number;
  readonly db: number;
}

export interface OwnTurn {
  readonly beganS: number;
  readonly tapS: number;
  /** How loud the room is without a voice; `null` while that is not known. */
  readonly roomDb: number | null;
  /** The speaker played until just before it. */
  readonly isAfterVoice?: boolean;
  /** How long the piece of each frame is. */
  readonly stepS?: number;
}

/** A voice is so much louder than the room. */
const MARGIN_DB = 8;
/** Below this nothing is a voice, however quiet the room. */
const LEAST_DB = -58;
/** Kept around the voice, so that its first and last sound are whole. */
export const BEFORE_S = 0.15;
export const AFTER_S = 0.2;
/** The finger is on the glass before the page hears of the tap: nothing from
 *  here on is taken. */
export const TAP_LEAD_S = 0.06;
/** A sound that begins so late before the tap, after quiet, is the finger. */
const TAP_S = 0.2;
/** Shorter gaps are none: a value or two between two sounds. */
const JOIN_S = 0.05;
/** So much quiet has to be before the sound of the finger. */
const BEFORE_TAP_S = 0.08;
/** Shorter than this and alone for so long: a knock and no word. */
const KNOCK_S = 0.1;
const ALONE_S = 0.3;
/** The voice before sounds on for so long into the own turn. */
const ECHO_S = 0.3;

/** Stretches of frames that are louder than `leastDb`. */
function soundsIn(
  frames: readonly LoudFrame[],
  leastDb: number,
  stepS: number,
): VoiceSpan[] {
  const sounds: { fromS: number; toS: number }[] = [];
  for (const { t, db } of frames) {
    if (db <= leastDb) continue;
    const last = sounds.at(-1);
    if (last && t - stepS - last.toS < JOIN_S) last.toS = t;
    else sounds.push({ fromS: t - stepS, toS: t });
  }
  return sounds;
}

/** The stretches of `turn` of which nobody knows how loud they were. */
function unmeasuredIn(
  own: readonly LoudFrame[],
  { beganS, tapS }: OwnTurn,
  stepS: number,
): VoiceSpan[] {
  const starts = [...own.map(({ t }) => t - stepS), tapS];
  return starts.flatMap((toS, i) => {
    const fromS = own[i - 1]?.t ?? beganS;
    return toS - fromS > JOIN_S ? [{ fromS, toS }] : [];
  });
}

/** `sounds`, with what was not measured near one as a part of it: a word may
 *  lie in it, and what is no voice becomes a silent rest. */
function withUnmeasured(
  sounds: readonly VoiceSpan[],
  gaps: readonly VoiceSpan[],
): VoiceSpan[] {
  if (gaps.length === 0) return [...sounds];
  const groups: { parts: VoiceSpan[]; isHeard: boolean }[] = [];
  let last: VoiceSpan | undefined;
  for (const one of [...sounds, ...gaps].sort((a, b) => a.fromS - b.fromS)) {
    const hasGap = gaps.includes(one) || (last && gaps.includes(last));
    if (!hasGap || quietBetween(last, one) >= ALONE_S) {
      groups.push({ parts: [], isHeard: false });
    }
    const group = groups.at(-1)!;
    group.parts.push(one);
    group.isHeard ||= sounds.includes(one);
    last = one;
  }
  return groups
    .filter(({ isHeard }) => isHeard)
    .map(({ parts }) => ({
      fromS: parts[0]!.fromS,
      toS: parts.at(-1)!.toS,
    }));
}

/** Whether `sound`, the first or the last one, is a knock: `quietS` lies
 *  between it and its neighbour. */
const isKnock = ({ fromS, toS }: VoiceSpan, quietS: number): boolean =>
  toS - fromS < KNOCK_S && quietS > ALONE_S;

const quietBetween = (a?: VoiceSpan, b?: VoiceSpan): number =>
  a && b ? b.fromS - a.toS : Infinity;

/** `sounds` without the last bit of the voice before, and without knocks at
 *  either end. */
function wordsIn(
  sounds: readonly VoiceSpan[],
  { beganS, isAfterVoice }: OwnTurn,
): readonly VoiceSpan[] {
  const words = [...sounds];
  const first = words[0];
  const isEcho =
    isAfterVoice === true &&
    first !== undefined &&
    first.fromS < beganS + JOIN_S &&
    first.toS < beganS + ECHO_S;
  if (isEcho && quietBetween(first, words[1]) >= BEFORE_TAP_S) words.shift();
  while (words[0] && isKnock(words[0], quietBetween(words[0], words[1]))) {
    words.shift();
  }
  for (let last = words.at(-1); last; last = words.at(-1)) {
    if (!isKnock(last, quietBetween(words.at(-2), last))) break;
    words.pop();
  }
  return words;
}

/** The voice in `turn`, `null` where none was. */
export function voiceSpan(
  frames: readonly LoudFrame[],
  turn: OwnTurn,
): VoiceSpan | null {
  const { beganS, tapS, roomDb, stepS = 0.02 } = turn;
  const own = frames.filter(({ t }) => t > beganS && t <= tapS);
  const leastDb = Math.max(LEAST_DB, (roomDb ?? LEAST_DB) + MARGIN_DB);
  const sounds = withUnmeasured(
    soundsIn(own, leastDb, stepS),
    unmeasuredIn(own, turn, stepS),
  );
  let endS = tapS - TAP_LEAD_S;

  const finger = sounds.at(-1);
  const before = sounds.at(-2);
  if (
    finger &&
    finger.fromS >= tapS - TAP_S &&
    quietBetween(before, finger) >= BEFORE_TAP_S
  ) {
    sounds.pop();
    // A piece of sound less: the finger may have come within it.
    endS = Math.min(endS, Math.max(before?.toS ?? 0, finger.fromS - stepS));
  }
  const words = wordsIn(sounds, turn);
  const last = words.at(-1);
  if (words[0] === undefined || last === undefined) return null;
  const fromS = Math.max(beganS, words[0].fromS - BEFORE_S);
  return { fromS, toS: Math.max(fromS, Math.min(endS, last.toS + AFTER_S)) };
}
